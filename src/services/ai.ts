import { GoogleGenAI, Modality, Type, GenerateContentResponse } from "@google/genai";

const getAI = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("API Key não configurada");
  return new GoogleGenAI({ apiKey });
};
export const searchAI = async (prompt: string) => {
  const ai = getAI();
  // Detecta se o prompt parece ser código para evitar erros na ferramenta de busca
  const isCode = prompt.includes('import ') || prompt.includes('def ') || prompt.includes('function ') || (prompt.includes('{') && prompt.includes('}'));
  
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        // Só usa busca se não parecer código, para evitar erros de processamento
        tools: !isCode ? [{ googleSearch: {} }] : [],
      },
    });
    
    return {
      text: response.text || "Não foi possível gerar uma resposta para este comando.",
      sources: response.candidates?.[0]?.groundingMetadata?.groundingChunks?.map(c => c.web).filter(Boolean) || []
    };
  } catch (error: any) {
    console.error("Erro na busca:", error);
    // Fallback para processamento simples se a busca falhar ou for negada
    try {
      const fallbackResponse = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
      });
      return {
        text: (fallbackResponse.text || "") + (error.status === 403 ? "\n\n*(Nota: Processado sem busca em tempo real devido a restrições de permissão)*" : ""),
        sources: []
      };
    } catch (fallbackError) {
      throw new Error("Falha crítica ao processar o comando. Tente um prompt mais simples.");
    }
  }
};

export const generateBatchImages = async (prompt: string, style: string = "") => {
  const ai = getAI();
  const styledPrompt = style ? `${prompt}, style: ${style}` : prompt;
  
  // We'll generate 4 images for the "batch" to stay within reasonable limits
  const promises = Array(4).fill(null).map(() => 
    ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: { parts: [{ text: styledPrompt }] },
      config: { imageConfig: { aspectRatio: "1:1" } },
    })
  );

  const results = await Promise.all(promises);
  return results.map(res => {
    const part = res.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
    return part ? `data:image/png;base64,${part.inlineData.data}` : null;
  }).filter(Boolean) as string[];
};

export const IMAGE_STYLES = [
  { id: 'anime', label: 'Anime/Sakuga', prompt: 'anime style, high quality animation, sakuga, vibrant colors, studio ghibli meets mappa style' },
  { id: 'realistic', label: 'Ultra Realista', prompt: 'ultra realistic, 8k, highly detailed, cinematic lighting, photography, masterpiece, sharp focus' },
  { id: 'game', label: 'Jogos/CGI', prompt: 'video game graphics, unreal engine 5, highly detailed CGI, ray tracing, 4k' },
  { id: 'hollywood', label: 'Hollywood', prompt: 'hollywood movie scene, cinematic, dramatic lighting, professional cinematography, anamorphic lens flares' },
  { id: 'drawing', label: 'Desenho/Sketch', prompt: 'hand drawn, artistic sketch, pencil and charcoal, rough lines, expressive' },
  { id: 'cyberpunk', label: 'Cyberpunk', prompt: 'cyberpunk aesthetic, neon lights, futuristic city, rainy night, high tech low life' },
  { id: 'fantasy', label: 'Fantasia', prompt: 'epic fantasy art, magical atmosphere, ethereal lighting, intricate details, mythical' },
  { id: 'pixel', label: 'Pixel Art', prompt: 'high quality pixel art, 16-bit style, retro gaming aesthetic, vibrant colors' },
];

export const VOICE_OPTIONS = [
  { id: 'Zephyr', label: 'Zephyr (Neutro)', gender: 'M' },
  { id: 'Kore', label: 'Kore (Suave)', gender: 'F' },
  { id: 'Fenrir', label: 'Fenrir (Profundo)', gender: 'M' },
  { id: 'Puck', label: 'Puck (Jovem)', gender: 'M' },
  { id: 'Charon', label: 'Charon (Sério)', gender: 'M' },
];

export const createCharacter = async (params: {
  name: string;
  type: string;
  role: string;
  personality: string;
  features: {
    clothes?: string;
    nose?: string;
    mouth?: string;
    eyes?: string;
    eyebrows?: string;
    earrings?: string;
    helmet?: string;
    shorts?: string;
    shirt?: string;
    blouse?: string;
    flipflops?: string;
    cap?: string;
    hair?: string;
    glasses?: string;
    body?: string;
    background?: string;
  }
}) => {
  const ai = getAI();
  
  const { name, type, role, personality, features } = params;
  
  const featuresList = Object.entries(features)
    .filter(([_, value]) => value)
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ');

  // 1. Generate visual description
  const promptText = `Crie uma descrição visual detalhada e curta (máximo 500 caracteres) em inglês para um personagem: 
  Nome: ${name}, Tipo/Raça: ${type}, Profissão: ${role}, Personalidade: ${personality}.
  Características adicionais: ${featuresList}.
  Foque em características físicas únicas, vestimentas, acessórios e uma pose característica. Estilo: Digital Art / Concept Art.`;
  
  const textResponse = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: promptText,
  });
  
  const visualDescription = textResponse.text || "";
  
  // 2. Generate images based on description
  const images = await generateBatchImages(visualDescription, "digital art, highly detailed, character portrait, full body if specified");
  
  return {
    description: visualDescription,
    images
  };
};

export const generateTTS = async (text: string, voice: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr' = 'Zephyr') => {
  const ai = getAI();
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: [{ parts: [{ text }] }],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voice },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) throw new Error("Falha ao gerar áudio");
  return base64Audio;
};

export const translateAndDub = async (text: string, targetLang: string, voice: any = 'Zephyr') => {
  const ai = getAI();
  const prompt = `Traduza o seguinte texto para ${targetLang} e retorne APENAS a tradução: "${text}"`;
  const translationResponse = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: prompt,
  });
  
  const translatedText = translationResponse.text || "";
  const audioBase64 = await generateTTS(translatedText, voice);
  
  return { translatedText, audioBase64 };
};
