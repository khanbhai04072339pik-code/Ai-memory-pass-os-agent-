export type VoiceCategory =
  | 'Indian Natural Voices'
  | 'Global Voices'
  | 'Flagship Conversational Voices';

export type GeminiPrebuiltVoice = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export interface VoiceProfile {
  id: string;
  name: string;
  gender: 'Female' | 'Male';
  accent: string;
  category: VoiceCategory;
  description: string;
  sampleLine: string;
  prebuiltVoiceName: GeminiPrebuiltVoice;
  ttsModel: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  stylePrompt: string;
}

export const DEFAULT_VOICE_ID = 'aria-flagship';

export const VOICE_CATEGORIES: VoiceCategory[] = [
  'Flagship Conversational Voices',
  'Indian Natural Voices',
  'Global Voices',
];

export const NATURAL_VOICE_REGISTRY: VoiceProfile[] = [
  // Flagship Conversational Voices (Gemini 3.8 Flash TTS Voice Design)
  {
    id: 'aria-flagship',
    name: 'Aria · Live Warmth',
    gender: 'Female',
    accent: 'Natural Conversational',
    category: 'Flagship Conversational Voices',
    description: 'Ultra-natural, warm conversational companion with fluid pacing',
    sampleLine: 'Namaste! Main Aria hoon. Aaj main aapki kis tarah madad kar sakti hoon?',
    prebuiltVoiceName: 'Zephyr',
    ttsModel: 'gemini-3.8-flash-tts',
    stylePrompt:
      'Ultra-natural, human-like flagship conversational AI companion with warm emotional inflection, gentle natural pauses, and effortless everyday flow',
  },
  {
    id: 'nova-flagship',
    name: 'Nova · Crisp Companion',
    gender: 'Female',
    accent: 'Studio Conversational',
    category: 'Flagship Conversational Voices',
    description: 'Bright, intelligent flagship voice with effortless human rhythm',
    sampleLine: 'Hi there! Ready whenever you are — just tell me what you need done.',
    prebuiltVoiceName: 'Kore',
    ttsModel: 'gemini-3.8-flash-tts',
    stylePrompt:
      'Bright, crisp, modern flagship conversational assistant with clear articulation, friendly warmth, and natural human cadence',
  },
  {
    id: 'orion-flagship',
    name: 'Orion · Executive Calm',
    gender: 'Male',
    accent: 'Deep Conversational',
    category: 'Flagship Conversational Voices',
    description: 'Deep, calm, human-like flagship male voice with steady clarity',
    sampleLine: 'All systems are synced and ready. What would you like me to handle first?',
    prebuiltVoiceName: 'Charon',
    ttsModel: 'gemini-3.8-flash-tts',
    stylePrompt:
      'Deep, thoughtful, ultra-natural flagship male voice with calm confidence, subtle conversational warmth, and zero robotic stiffness',
  },
  {
    id: 'atlas-flagship',
    name: 'Atlas · Dynamic Partner',
    gender: 'Male',
    accent: 'Expressive Conversational',
    category: 'Flagship Conversational Voices',
    description: 'Rich vocal texture with engaging, natural conversational energy',
    sampleLine: 'Bilkul! Main abhi aapke liye yeh task step-by-step complete kar deta hoon.',
    prebuiltVoiceName: 'Fenrir',
    ttsModel: 'gemini-3.8-flash-tts',
    stylePrompt:
      'Expressive, dynamic, human-like male voice partner with rich vocal resonance and lively natural storytelling flow',
  },

  // Indian Natural Voices
  {
    id: 'ananya-in',
    name: 'Ananya · Hindi & Indian English',
    gender: 'Female',
    accent: 'Indian (Warm)',
    category: 'Indian Natural Voices',
    description: 'Warm, natural Indian female voice fluent in Hindi, Hinglish & English',
    sampleLine: 'Namaste sir! Zomato order aur reminders sab aapke command par ready hain.',
    prebuiltVoiceName: 'Kore',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    stylePrompt:
      'Warm, natural, polite Indian female speaker with gentle Hindi and Indian English cadence, smooth rhythm, and friendly conversational tone',
  },
  {
    id: 'aarav-in',
    name: 'Aarav · Calm Hinglish',
    gender: 'Male',
    accent: 'Indian (Calm)',
    category: 'Indian Natural Voices',
    description: 'Grounded, reassuring Indian male voice for daily tasks & calls',
    sampleLine: 'Haan bhai, main samajh gaya. Security Shield confirm hote hi aage badhta hoon.',
    prebuiltVoiceName: 'Charon',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    stylePrompt:
      'Calm, grounded, trustworthy Indian male voice speaking Indian English and Hinglish naturally with clear relaxed diction',
  },
  {
    id: 'kavya-in',
    name: 'Kavya · Melodic Hindi',
    gender: 'Female',
    accent: 'Indian (Soft)',
    category: 'Indian Natural Voices',
    description: 'Soft, empathetic Indian female tone ideal for notes & voice alarms',
    sampleLine: 'Dopahar ke 12 baj gaye hain, ab aapka lunch break aur paani peene ka waqt hai.',
    prebuiltVoiceName: 'Zephyr',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    stylePrompt:
      'Soft, empathetic, melodic young Indian female speaker with natural Hindi/English pronunciation and gentle warmth',
  },
  {
    id: 'rohan-in',
    name: 'Rohan · Tech Companion',
    gender: 'Male',
    accent: 'Indian (Upbeat)',
    category: 'Indian Natural Voices',
    description: 'Crisp, upbeat Indian male voice built for fast autonomous execution',
    sampleLine: 'Done! App open karke prompt inject kar diya hai, bas aapka approval chahiye.',
    prebuiltVoiceName: 'Puck',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    stylePrompt:
      'Upbeat, crisp, modern young Indian male assistant speaking Hinglish and English with high clarity and energetic warmth',
  },

  // Global Voices
  {
    id: 'clara-uk',
    name: 'Clara · British Studio',
    gender: 'Female',
    accent: 'British English',
    category: 'Global Voices',
    description: 'Warm, poised British female voice with crisp studio polish',
    sampleLine: 'Good evening. Everything in your workspace is synchronized and secure.',
    prebuiltVoiceName: 'Kore',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    stylePrompt:
      'Warm, poised British female speaker with refined conversational cadence, soft breath, and crisp clarity',
  },
  {
    id: 'marcus-us',
    name: 'Marcus · Deep Studio',
    gender: 'Male',
    accent: 'American English',
    category: 'Global Voices',
    description: 'Rich, smooth American male voice with late-night broadcast warmth',
    sampleLine: 'Let me walk you through the details clearly and get this wrapped up.',
    prebuiltVoiceName: 'Fenrir',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    stylePrompt:
      'Deep, smooth, resonant American male speaker with relaxed studio warmth and steady conversational rhythm',
  },
  {
    id: 'elena-eu',
    name: 'Elena · Bright Global',
    gender: 'Female',
    accent: 'International English',
    category: 'Global Voices',
    description: 'Articulate, friendly international female voice',
    sampleLine: 'I have organized your notes and queued the next workflow step for review.',
    prebuiltVoiceName: 'Zephyr',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    stylePrompt:
      'Bright, articulate, friendly international female voice with natural human pacing and expressive clarity',
  },
  {
    id: 'noah-au',
    name: 'Noah · Relaxed Friendly',
    gender: 'Male',
    accent: 'Australian / Global',
    category: 'Global Voices',
    description: 'Approachable, easygoing global male voice',
    sampleLine: 'No worries at all, I have drafted that message and left it ready to send.',
    prebuiltVoiceName: 'Puck',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    stylePrompt:
      'Relaxed, friendly, approachable Australian/global male speaker with warm conversational ease',
  },
];

export function getVoiceById(voiceId?: string | null): VoiceProfile {
  if (voiceId) {
    const found = NATURAL_VOICE_REGISTRY.find((v) => v.id === voiceId);
    if (found) return found;
  }
  return NATURAL_VOICE_REGISTRY[0];
}

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Code snippet attached. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
