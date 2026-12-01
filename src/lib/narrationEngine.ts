// Real-time Action Narration & Human-in-the-Loop Voice Prompt Engine
import { fetchWithFirebaseAuth, safeParseJsonResponse } from './apiClient';
import { cleanTextForSpeech } from './voiceRegistry';

let activeFallbackAudio: HTMLAudioElement | null = null;

async function playBrowserCloudTtsFallback(text: string): Promise<void> {
  try {
    const res = await fetchWithFirebaseAuth('/api/tts', {
      method: 'POST',
      body: JSON.stringify({
        text: text.slice(0, 420),
        targetLanguage: 'Auto',
      }),
    });
    if (!res.ok) return;
    const parsed = await safeParseJsonResponse<{
      audioBase64?: string;
      mimeType?: string;
    }>(res, '/api/tts');
    if (!parsed.ok || !parsed.data?.audioBase64) return;
    const data = parsed.data;
    if (activeFallbackAudio) {
      activeFallbackAudio.pause();
      activeFallbackAudio = null;
    }
    const audio = new Audio(
      `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
    );
    activeFallbackAudio = audio;
    audio.onended = () => {
      if (activeFallbackAudio === audio) activeFallbackAudio = null;
    };
    await audio.play();
  } catch {
    // Browser autoplay policy blocked; non-fatal
  }
}

export function speakNarration(
  text: string,
  lang: 'en-IN' | 'hi-IN' | 'hinglish' = 'hinglish',
  enabled = true,
  flush = true
): void {
  const clean = cleanTextForSpeech(text) || text.trim();
  if (!enabled || !clean || typeof window === 'undefined') return;

  // Prefer Native Android OS Text-to-Speech inside APK so narration continues
  // seamlessly even after minimizing/switching into Instagram, YouTube, Zomato, or Swiggy.
  if (window.AndroidOSBridge?.speakNarration) {
    try {
      window.AndroidOSBridge.speakNarration(clean, lang, flush);
      return;
    } catch {
      // Fallback to Web Speech API
    }
  }

  if (!('speechSynthesis' in window)) {
    void playBrowserCloudTtsFallback(clean);
    return;
  }

  try {
    if (flush) {
      window.speechSynthesis.cancel();
      if (activeFallbackAudio) {
        activeFallbackAudio.pause();
        activeFallbackAudio = null;
      }
    }
    const voices = window.speechSynthesis.getVoices?.() ?? [];
    if (voices.length === 0 && /Android/i.test(navigator.userAgent || '')) {
      void playBrowserCloudTtsFallback(clean);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = lang === 'en-IN' ? 'en-IN' : 'hi-IN';
    utterance.rate = 1.03;
    utterance.pitch = 1.0;

    let started = false;
    let settled = false;
    const watchdog = window.setTimeout(() => {
      if (!started && !settled) {
        settled = true;
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        void playBrowserCloudTtsFallback(clean);
      }
    }, 850);

    utterance.onstart = () => {
      started = true;
      window.clearTimeout(watchdog);
    };
    utterance.onend = () => {
      settled = true;
      window.clearTimeout(watchdog);
    };
    utterance.onerror = () => {
      window.clearTimeout(watchdog);
      if (!settled) {
        settled = true;
        void playBrowserCloudTtsFallback(clean);
      }
    };
    window.speechSynthesis.speak(utterance);
  } catch {
    void playBrowserCloudTtsFallback(clean);
  }
}

export function stopNarration(): void {
  if (typeof window === 'undefined') return;
  try {
    window.AndroidOSBridge?.stopNarration?.();
  } catch {
    // ignore
  }
  if (activeFallbackAudio) {
    activeFallbackAudio.pause();
    activeFallbackAudio.currentTime = 0;
    activeFallbackAudio = null;
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

