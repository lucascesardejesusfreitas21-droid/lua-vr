/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  Search, 
  Image as ImageIcon, 
  Video, 
  Languages, 
  Send, 
  Loader2, 
  Globe, 
  Download, 
  Play, 
  Volume2,
  Sparkles,
  ExternalLink,
  AlertCircle,
  Key,
  Clock
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { cn } from './lib/utils';
import { searchAI, generateBatchImages, generateTTS, translateAndDub, IMAGE_STYLES, createCharacter, VOICE_OPTIONS } from './services/ai';
import { GoogleGenAI } from "@google/genai";

type Tab = 'search' | 'image' | 'video' | 'dub' | 'character' | 'history';

interface HistoryItem {
  id: string;
  type: Tab;
  prompt: string;
  timestamp: number;
  result: any;
}

declare global {
  interface Window {
    aistudio: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('search');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedStyle, setSelectedStyle] = useState<string>('');
  const [selectedVoice, setSelectedVoice] = useState<string>('Zephyr');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [results, setResults] = useState<{
    search?: { text: string; sources: any[] };
    images?: string[];
    video?: string;
    dub?: { translatedText: string; audioBase64: string };
    character?: { description: string; images: string[] };
  }>({});
  const [charForm, setCharForm] = useState({ 
    name: '', 
    type: '', 
    role: '', 
    personality: '',
    features: {
      clothes: '',
      nose: '',
      mouth: '',
      eyes: '',
      eyebrows: '',
      earrings: '',
      helmet: '',
      shorts: '',
      shirt: '',
      blouse: '',
      flipflops: '',
      cap: '',
      hair: '',
      glasses: '',
      body: '',
      background: ''
    }
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const savedHistory = localStorage.getItem('omni-ai-history');
    if (savedHistory) {
      setHistory(JSON.parse(savedHistory));
    }
  }, []);

  const addToHistory = (type: Tab, prompt: string, result: any) => {
    // Don't store large base64 data in history to save space
    let resultToStore = result;
    if (type === 'dub' && result?.audioBase64) {
      resultToStore = { ...result, audioBase64: null, hasAudio: true };
    }

    const newItem: HistoryItem = {
      id: Math.random().toString(36).substr(2, 9),
      type,
      prompt,
      timestamp: Date.now(),
      result: resultToStore
    };
    
    // Limit to 20 items to avoid quota issues
    const updatedHistory = [newItem, ...history].slice(0, 20);
    setHistory(updatedHistory);
    
    try {
      localStorage.setItem('omni-ai-history', JSON.stringify(updatedHistory));
    } catch (e) {
      console.warn("LocalStorage quota exceeded, clearing old history");
      // If still failing, store only the last 5
      const minimalHistory = updatedHistory.slice(0, 5);
      setHistory(minimalHistory);
      localStorage.setItem('omni-ai-history', JSON.stringify(minimalHistory));
    }
  };

  const clearHistory = () => {
    setHistory([]);
    localStorage.removeItem('omni-ai-history');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;

    setLoading(true);
    setError(null);

    try {
      if (activeTab === 'search') {
        const res = await searchAI(input);
        setResults(prev => ({ ...prev, search: res }));
        addToHistory('search', input, res);
      } else if (activeTab === 'image') {
        const stylePrompt = IMAGE_STYLES.find(s => s.id === selectedStyle)?.prompt || '';
        const urls = await generateBatchImages(input, stylePrompt);
        setResults(prev => ({ ...prev, images: urls }));
        addToHistory('image', input, urls);
      } else if (activeTab === 'dub') {
        const res = await translateAndDub(input, 'Inglês', selectedVoice);
        setResults(prev => ({ ...prev, dub: res }));
        addToHistory('dub', input, res);
      } else if (activeTab === 'character') {
        const res = await createCharacter(charForm);
        setResults(prev => ({ ...prev, character: res }));
        addToHistory('character', `${charForm.name} (${charForm.type})`, res);
      } else if (activeTab === 'video') {
        await handleVideoGeneration();
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || "Ocorreu um erro inesperado.");
    } finally {
      setLoading(false);
    }
  };

  const [videoStatus, setVideoStatus] = useState<string>('');

  const handleVideoGeneration = async () => {
    // Check if API key is selected for Veo models
    const hasKey = await window.aistudio.hasSelectedApiKey();
    if (!hasKey) {
      setError("A geração de vídeo requer uma chave de API paga. Por favor, selecione sua chave.");
      await window.aistudio.openSelectKey();
      // Proceed after selection (assuming success as per guidelines)
    }

    // Use API_KEY if available (selected by user), fallback to GEMINI_API_KEY
    const apiKey = (process.env as any).API_KEY || process.env.GEMINI_API_KEY;
    
    if (!apiKey) {
      throw new Error("Chave de API não encontrada. Por favor, verifique as configurações.");
    }

    const ai = new GoogleGenAI({ apiKey });
    const stylePrompt = IMAGE_STYLES.find(s => s.id === selectedStyle)?.prompt || '';
    const finalPrompt = stylePrompt ? `${input}, style: ${stylePrompt}` : input;
    
    try {
      setVideoStatus('Iniciando geração de vídeo...');
      let operation = await ai.models.generateVideos({
        model: 'veo-3.1-fast-generate-preview',
        prompt: finalPrompt,
        config: {
          numberOfVideos: 1,
          resolution: '720p',
          aspectRatio: '16:9'
        }
      });

      setVideoStatus('O vídeo está sendo processado. Isso pode levar alguns minutos...');
      
      let attempts = 0;
      while (!operation.done) {
        attempts++;
        // Update status every few polls to keep user engaged
        if (attempts % 3 === 0) {
          setVideoStatus(`Ainda processando... (Tentativa ${attempts})`);
        }
        
        await new Promise(resolve => setTimeout(resolve, 10000)); // Poll every 10s for Veo
        operation = await ai.operations.getVideosOperation({ operation: operation });
      }

      setVideoStatus('Download do vídeo em andamento...');
      const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
      
      if (downloadLink) {
        const response = await fetch(downloadLink, {
          method: 'GET',
          headers: {
            'x-goog-api-key': apiKey!,
          },
        });
        
        if (!response.ok) {
          if (response.status === 403) {
            throw new Error("Erro 403: Permissão negada. O modelo Veo requer uma chave de API de um projeto com faturamento ativado.");
          }
          throw new Error(`Erro ao baixar vídeo: ${response.statusText} (${response.status})`);
        }

        const blob = await response.blob();
        const videoUrl = URL.createObjectURL(blob);
        setResults(prev => ({ ...prev, video: videoUrl }));
        addToHistory('video', input, videoUrl);
        setVideoStatus('');
      } else {
        throw new Error("O link de download do vídeo não foi gerado.");
      }
    } catch (err: any) {
      setVideoStatus('');
      console.error("Erro detalhado na geração de vídeo:", err);
      
      const isPermissionError = err.message?.includes('403') || err.status === 403 || JSON.stringify(err).includes('403');
      
      if (isPermissionError) {
        setError("Erro de Permissão (403): Sua chave de API não tem permissão para o modelo Veo ou o faturamento não está ativo. Tente selecionar uma chave diferente.");
        // Prompt to re-select key on permission error
        await window.aistudio.openSelectKey();
      } else if (err.message?.includes('429')) {
        setError("Limite de taxa excedido (429). Por favor, aguarde um momento antes de tentar novamente.");
      } else {
        setError(`Falha na geração de vídeo: ${err.message || "Erro desconhecido"}`);
      }
      throw err;
    }
  };

  const playAudio = async (base64: string) => {
    try {
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      const binaryString = window.atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      // Gemini TTS returns 16-bit PCM
      const pcmData = new Int16Array(bytes.buffer);
      const float32Data = new Float32Array(pcmData.length);
      for (let i = 0; i < pcmData.length; i++) {
        float32Data[i] = pcmData[i] / 32768.0;
      }

      const audioBuffer = audioContext.createBuffer(1, float32Data.length, 24000);
      audioBuffer.getChannelData(0).set(float32Data);

      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContext.destination);
      source.start();
    } catch (err) {
      console.error("Erro ao reproduzir áudio:", err);
      setError("Falha ao reproduzir áudio. Verifique as permissões do navegador.");
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#050505]">
      {/* Header */}
      <header className="h-16 border-bottom border-zinc-800 flex items-center justify-between px-6 glass-panel sticky top-0 z-50">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center">
            <Sparkles className="text-black w-5 h-5" />
          </div>
          <h1 className="font-display font-bold text-xl tracking-tight">OmniAI <span className="text-emerald-500">Estúdio</span></h1>
        </div>
        
        <nav className="flex gap-1 p-1 bg-zinc-900/80 rounded-2xl border border-white/5">
          <TabButton active={activeTab === 'search'} onClick={() => setActiveTab('search')} icon={<Search size={16} />} label="Busca" />
          <TabButton active={activeTab === 'image'} onClick={() => setActiveTab('image')} icon={<ImageIcon size={16} />} label="Imagens" />
          <TabButton active={activeTab === 'video'} onClick={() => setActiveTab('video')} icon={<Video size={16} />} label="Vídeos" />
          <TabButton active={activeTab === 'character'} onClick={() => setActiveTab('character')} icon={<Sparkles size={16} />} label="Personagens" />
          <TabButton active={activeTab === 'dub'} onClick={() => setActiveTab('dub')} icon={<Languages size={16} />} label="Dublagem" />
          <TabButton active={activeTab === 'history'} onClick={() => setActiveTab('history')} icon={<Clock size={16} />} label="Histórico" />
        </nav>

        <div className="flex items-center gap-4">
          <button 
            onClick={() => window.aistudio.openSelectKey()}
            className="flex items-center gap-2 px-4 py-2 bg-zinc-900 border border-white/5 rounded-xl text-xs font-medium hover:bg-zinc-800 transition-colors text-zinc-400 hover:text-emerald-400"
            title="Configurar Chave de API (Necessário para Vídeos)"
          >
            <Key size={14} />
            <span className="hidden md:inline">Configurar Chave</span>
          </button>
          <button className="hidden sm:flex items-center gap-2 px-4 py-2 bg-zinc-900 border border-white/5 rounded-xl text-xs font-medium hover:bg-zinc-800 transition-colors">
            <Globe size={14} className="text-emerald-500" />
            Login Google
          </button>
          <div className="text-xs font-mono text-zinc-500 uppercase tracking-widest">v2.0.26</div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto p-6 flex flex-col gap-8">
        {/* Input Section */}
        <section className="space-y-4">
          <div className="flex flex-col gap-2">
            <h2 className="font-display text-3xl font-bold">
              {activeTab === 'search' && "O que você quer descobrir hoje?"}
              {activeTab === 'image' && "Crie imagens incríveis"}
              {activeTab === 'video' && ""}
              {activeTab === 'character' && "Criação de Personagens"}
              {activeTab === 'dub' && "Tradução e Dublagem Instantânea"}
              {activeTab === 'history' && "Seu Histórico de Criações"}
            </h2>
            <p className="text-zinc-500">
              {activeTab === 'search' && "Pesquise em toda a internet com inteligência artificial."}
              {activeTab === 'image' && "Descreva a imagem que você imagina e nós a criamos."}
              {activeTab === 'video' && ""}
              {activeTab === 'character' && "Crie heróis, vilões ou YouTubers com IA."}
              {activeTab === 'dub' && "Traduza textos e gere áudio com vozes naturais."}
              {activeTab === 'history' && "Reveja suas gerações recentes salvas localmente."}
            </p>
          </div>

          {activeTab === 'history' ? (
            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-mono text-zinc-500 uppercase tracking-widest">Gerações Recentes</h3>
                <button 
                  onClick={clearHistory}
                  className="text-xs text-red-400 hover:text-red-300 transition-colors flex items-center gap-1"
                >
                  Limpar Tudo
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3">
                {history.length === 0 ? (
                  <div className="p-12 text-center text-zinc-600 border border-dashed border-zinc-800 rounded-2xl">
                    Nenhuma geração encontrada ainda.
                  </div>
                ) : (
                  history.map((item) => (
                    <div 
                      key={item.id}
                      className="p-4 glass-panel rounded-2xl flex items-center justify-between group cursor-pointer hover:bg-white/5 transition-all"
                      onClick={() => {
                        setActiveTab(item.type);
                        if (item.type === 'search') setResults(prev => ({ ...prev, search: item.result }));
                        if (item.type === 'image') setResults(prev => ({ ...prev, images: item.result }));
                        if (item.type === 'video') setResults(prev => ({ ...prev, video: item.result }));
                        if (item.type === 'dub') setResults(prev => ({ ...prev, dub: item.result }));
                        if (item.type === 'character') setResults(prev => ({ ...prev, character: item.result }));
                      }}
                    >
                      <div className="flex items-center gap-4 overflow-hidden">
                        <div className="w-10 h-10 rounded-xl bg-zinc-800 flex items-center justify-center shrink-0">
                          {item.type === 'search' && <Search size={16} className="text-emerald-500" />}
                          {item.type === 'image' && <ImageIcon size={16} className="text-blue-500" />}
                          {item.type === 'video' && <Video size={16} className="text-purple-500" />}
                          {item.type === 'character' && <Sparkles size={16} className="text-amber-500" />}
                          {item.type === 'dub' && <Languages size={16} className="text-pink-500" />}
                        </div>
                        <div className="overflow-hidden">
                          <p className="text-sm font-medium text-zinc-200 truncate">{item.prompt}</p>
                          <p className="text-xs text-zinc-500">{new Date(item.timestamp).toLocaleString()}</p>
                        </div>
                      </div>
                      <ExternalLink size={14} className="text-zinc-600 group-hover:text-emerald-500 transition-colors" />
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : activeTab === 'character' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-zinc-900/30 p-6 rounded-2xl border border-zinc-800">
                <div className="space-y-2">
                  <label className="text-xs font-mono uppercase text-zinc-500">Nome do Personagem</label>
                  <input 
                    type="text" 
                    value={charForm.name} 
                    onChange={e => setCharForm({...charForm, name: e.target.value})}
                    placeholder="Ex: Auron" 
                    className="w-full neo-input"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-mono uppercase text-zinc-500">Raça / Tipo / Franquia</label>
                  <input 
                    type="text" 
                    value={charForm.type} 
                    onChange={e => setCharForm({...charForm, type: e.target.value})}
                    placeholder="Ex: Elfo, YouTuber, Rick and Morty..." 
                    className="w-full neo-input"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-mono uppercase text-zinc-500">Profissão / Função</label>
                  <input 
                    type="text" 
                    value={charForm.role} 
                    onChange={e => setCharForm({...charForm, role: e.target.value})}
                    placeholder="Ex: Arqueiro Místico" 
                    className="w-full neo-input"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-mono uppercase text-zinc-500">Personalidade</label>
                  <input 
                    type="text" 
                    value={charForm.personality} 
                    onChange={e => setCharForm({...charForm, personality: e.target.value})}
                    placeholder="Ex: Misterioso e Sábio" 
                    className="w-full neo-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-zinc-900/20 p-6 rounded-2xl border border-zinc-800/50">
                <h3 className="sm:col-span-3 text-sm font-display font-bold text-zinc-400 border-b border-zinc-800 pb-2 mb-2">Detalhes Físicos e Roupas</h3>
                
                {[
                  { label: 'Cabelos', key: 'hair' },
                  { label: 'Olhos', key: 'eyes' },
                  { label: 'Sobrancelha', key: 'eyebrows' },
                  { label: 'Nariz', key: 'nose' },
                  { label: 'Boca', key: 'mouth' },
                  { label: 'Corpo Inteiro / Porte', key: 'body' },
                  { label: 'Óculos', key: 'glasses' },
                  { label: 'Brinco', key: 'earrings' },
                  { label: 'Capacete', key: 'helmet' },
                  { label: 'Camisa / Blusa', key: 'shirt' },
                  { label: 'Short / Calça', key: 'shorts' },
                  { label: 'Chinelo / Calçado', key: 'flipflops' },
                  { label: 'Boné / Chapéu', key: 'cap' },
                  { label: 'Fundo / Luzes', key: 'background' },
                ].map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="text-[10px] font-mono uppercase text-zinc-600">{field.label}</label>
                    <input 
                      type="text" 
                      value={(charForm.features as any)[field.key]} 
                      onChange={e => setCharForm({
                        ...charForm, 
                        features: { ...charForm.features, [field.key]: e.target.value }
                      })}
                      placeholder="..." 
                      className="w-full bg-zinc-900/50 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-emerald-500/50"
                    />
                  </div>
                ))}
              </div>

              <button
                onClick={handleSubmit}
                disabled={loading || !charForm.name}
                className="w-full h-14 bg-emerald-500 text-black rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-emerald-400 transition-colors disabled:opacity-50 shadow-lg shadow-emerald-500/20"
              >
                {loading ? <Loader2 className="animate-spin" size={20} /> : <><Sparkles size={20} /> Criar Personagem Completo</>}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="relative group">
                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-emerald-500 transition-colors">
                  {activeTab === 'search' && <Search size={20} />}
                  {activeTab === 'image' && <ImageIcon size={20} />}
                  {activeTab === 'video' && <Video size={20} />}
                  {activeTab === 'dub' && <Languages size={20} />}
                </div>
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    activeTab === 'search' ? "Pesquisar ou colar código (ex: Rick and Morty prompt)..." :
                    activeTab === 'image' ? "Ex: Rick and Morty no estilo Van Gogh..." :
                    activeTab === 'video' ? "Descreva o vídeo que deseja gerar..." :
                    "Digite o texto para traduzir e dublar..."
                  }
                  className="w-full h-16 neo-input pl-12 pr-16 text-lg font-light"
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 bg-emerald-500 text-black rounded-lg flex items-center justify-center hover:bg-emerald-400 transition-colors disabled:opacity-50"
                >
                  {loading ? <Loader2 className="animate-spin" size={20} /> : <Send size={20} />}
                </button>
              </div>

              {activeTab === 'image' && (
                <div className="flex flex-wrap gap-2">
                  {IMAGE_STYLES.map(style => (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setSelectedStyle(style.id === selectedStyle ? '' : style.id)}
                      className={cn(
                        "px-3 py-1.5 rounded-full text-xs font-medium border transition-all",
                        selectedStyle === style.id 
                          ? "bg-emerald-500 border-emerald-500 text-black" 
                          : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700"
                      )}
                    >
                      {style.label}
                    </button>
                  ))}
                </div>
              )}

              {activeTab === 'search' && (
                <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                  <span className="text-xs font-mono text-zinc-600 uppercase flex items-center mr-2">Sugestões:</span>
                  <button 
                    type="button"
                    onClick={() => setInput("Tendências de IA para 2026")}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 hover:border-emerald-500/50 hover:text-emerald-400 transition-all whitespace-nowrap"
                  >
                    🚀 Tendências IA
                  </button>
                  <button 
                    type="button"
                    onClick={() => setInput("Melhores ferramentas de design 2026")}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 hover:border-emerald-500/50 hover:text-emerald-400 transition-all whitespace-nowrap"
                  >
                    🎨 Design Tools
                  </button>
                </div>
              )}
              {activeTab === 'dub' && (
                <div className="flex flex-wrap gap-2">
                  <span className="text-xs font-mono text-zinc-600 uppercase flex items-center mr-2">Voz:</span>
                  {VOICE_OPTIONS.map(voice => (
                    <button
                      key={voice.id}
                      type="button"
                      onClick={() => setSelectedVoice(voice.id)}
                      className={cn(
                        "px-3 py-1.5 rounded-full text-xs font-medium border transition-all",
                        selectedVoice === voice.id 
                          ? "bg-emerald-500 border-emerald-500 text-black" 
                          : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700"
                      )}
                    >
                      {voice.label}
                    </button>
                  ))}
                </div>
              )}
            </form>
          )}

          {error && (
            <motion.div 
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-400"
            >
              <AlertCircle size={20} />
              <p className="text-sm">{error}</p>
            </motion.div>
          )}
        </section>

        {/* Results Section */}
        <section className="flex-1 min-h-[400px]">
          <AnimatePresence mode="wait">
            {loading ? (
              <motion.div 
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="h-full flex flex-col items-center justify-center gap-4 text-zinc-500"
              >
                <div className="relative">
                  <div className="w-16 h-16 border-4 border-emerald-500/20 border-t-emerald-500 rounded-full animate-spin" />
                  <Sparkles className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-emerald-500" />
                </div>
                <p className="font-mono text-sm animate-pulse uppercase">
                  {activeTab === 'video' && videoStatus ? videoStatus : "PROCESSANDO SOLICITAÇÃO..."}
                </p>
              </motion.div>
            ) : (
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="h-full"
              >
                {activeTab === 'search' && results.search && (
                  <div className="space-y-6">
                    <div className="glass-panel p-8 rounded-2xl">
                      <div className="markdown-body">
                        <Markdown>{results.search.text}</Markdown>
                      </div>
                    </div>
                    {results.search.sources.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-xs font-mono uppercase tracking-widest text-zinc-500 flex items-center gap-2">
                          <Globe size={14} /> Fontes Encontradas
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {results.search.sources.map((source: any, i: number) => (
                            <a 
                              key={i} 
                              href={source.uri} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="p-3 bg-zinc-900/50 border border-zinc-800 rounded-xl flex items-center justify-between hover:bg-zinc-800 transition-colors group"
                            >
                              <div className="flex flex-col gap-0.5 overflow-hidden">
                                <span className="text-sm font-medium text-zinc-200 truncate">{source.title}</span>
                                <span className="text-xs text-zinc-500 truncate">{new URL(source.uri).hostname}</span>
                              </div>
                              <ExternalLink size={14} className="text-zinc-600 group-hover:text-emerald-500 shrink-0" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'image' && results.images && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {results.images.map((img, i) => (
                        <motion.div 
                          key={i}
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: i * 0.1 }}
                          className="relative group rounded-2xl overflow-hidden border border-zinc-800 bg-zinc-900 aspect-square"
                        >
                          <img 
                            src={img} 
                            alt={`Gerada ${i}`} 
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4">
                            <a 
                              href={img} 
                              download={`omni-ai-${i}.png`}
                              className="w-10 h-10 bg-white text-black rounded-full flex items-center justify-center hover:scale-110 transition-transform"
                            >
                              <Download size={18} />
                            </a>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                    <p className="text-sm text-zinc-500 text-center italic">"{input}" {selectedStyle && `+ Estilo: ${selectedStyle}`}</p>
                  </div>
                )}

                {activeTab === 'video' && results.video && (
                  <div className="flex flex-col items-center gap-6">
                    <div className="rounded-2xl overflow-hidden border border-zinc-800 bg-zinc-900 aspect-video max-w-3xl w-full">
                      <video 
                        src={results.video} 
                        controls 
                        className="w-full h-full"
                      />
                    </div>
                    <div className="flex gap-4">
                      <button className="neo-button bg-emerald-500 text-black flex items-center gap-2">
                        <Download size={18} /> Baixar Vídeo
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === 'dub' && results.dub && (
                  <div className="space-y-6 max-w-2xl mx-auto">
                    <div className="glass-panel p-8 rounded-2xl space-y-6">
                      <div className="space-y-2">
                        <label className="text-xs font-mono uppercase text-zinc-500">Tradução (Inglês)</label>
                        <p className="text-xl text-zinc-100 leading-relaxed">{results.dub.translatedText}</p>
                      </div>
                      
                      <div className="pt-6 border-t border-zinc-800 flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <button 
                            onClick={() => playAudio(results.dub!.audioBase64)}
                            className="w-14 h-14 bg-emerald-500 text-black rounded-full flex items-center justify-center hover:scale-105 transition-transform shadow-lg shadow-emerald-500/20"
                          >
                            <Play size={24} fill="currentColor" />
                          </button>
                          <div>
                            <p className="font-medium text-zinc-200">Ouvir Dublagem</p>
                            <p className="text-sm text-zinc-500">Voz: Zephyr (Natural)</p>
                          </div>
                        </div>
                        <Volume2 className="text-zinc-700" size={32} />
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'character' && results.character && (
                  <div className="space-y-8">
                    <div className="glass-panel p-6 rounded-2xl border-emerald-500/20">
                      <h3 className="text-xs font-mono uppercase text-emerald-500 mb-2">Descrição Visual Gerada</h3>
                      <p className="text-zinc-300 italic">"{results.character.description}"</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {results.character.images.map((img, i) => (
                        <motion.div 
                          key={i}
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: i * 0.1 }}
                          className="relative group rounded-2xl overflow-hidden border border-zinc-800 bg-zinc-900 aspect-square"
                        >
                          <img 
                            src={img} 
                            alt={`Personagem ${i}`} 
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4">
                            <a 
                              href={img} 
                              download={`personagem-${i}.png`}
                              className="w-10 h-10 bg-white text-black rounded-full flex items-center justify-center hover:scale-110 transition-transform"
                            >
                              <Download size={18} />
                            </a>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                )}

                {!loading && !results[activeTab] && (
                  <div className="h-full flex flex-col items-center justify-center text-zinc-600 gap-4">
                    <div className="w-20 h-20 border-2 border-dashed border-zinc-800 rounded-3xl flex items-center justify-center">
                      {activeTab === 'search' && <Search size={32} />}
                      {activeTab === 'image' && <ImageIcon size={32} />}
                      {activeTab === 'video' && <Video size={32} />}
                      {activeTab === 'dub' && <Languages size={32} />}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </main>

      {/* Footer */}
      <footer className="p-8 border-t border-zinc-800 text-center space-y-4">
        <div className="text-zinc-400 text-sm font-display font-medium">
          Desenvolvido por <span className="text-emerald-500">Lucas Cesar de Jesus Freitas</span>
        </div>
        <div className="text-zinc-600 text-[10px] font-mono uppercase tracking-[0.2em] max-w-2xl mx-auto leading-relaxed">
          Compatível com Google Chrome • Celular • Tablet • Notebook • PC • iOS • Android • Qualquer Dispositivo
        </div>
        <div className="text-zinc-700 text-[9px] font-mono uppercase tracking-widest">
          OmniAI Estúdio © 2026 • Powered by Gemini API
        </div>
      </footer>
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200",
        active 
          ? "bg-emerald-500 text-black shadow-lg shadow-emerald-500/10" 
          : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
      )}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
