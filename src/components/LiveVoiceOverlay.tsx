import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Mic, MicOff, Radio, Volume2, X } from 'lucide-react';
import { cleanTextForSpeech, getVoiceById } from '../lib/voiceRegistry';
import { stopNarration } from '../lib/narrationEngine';
import { fetchWithFirebaseAuth, safeParseJsonResponse } from '../lib/apiClient';
import type { ChatMessage, ProcessingStep } from '../types';

type LivePhase =
  | 'listening'
  | 'transcribing'
  | 'thinking'
  | 'speaking'
  | 'paused'
  | 'muted';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface LiveVoiceOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  isThinking: boolean;
  processingSteps?: ProcessingStep[];
  streamingReplyText?: string;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish';
  preferredVoice?: string;
  continuousBackgroundVoice?: boolean;
  onToggleContinuousBackgroundVoice?: (next: boolean) => void;
  onSendMessage: (text: string) => Promise<void> | void;
  onOpenVoiceSettings?: () => void;
}

const BAR_COUNT = 13;

export const LiveVoiceOverlay: React.FC<LiveVoiceOverlayProps> = ({
  isOpen,
  onClose,
  messages,
  isThinking,
  processingSteps = [],
  streamingReplyText = '',
  voiceLanguage,
  preferredVoice,
  continuousBackgroundVoice = false,
  onToggleContinuousBackgroundVoice,
  onSendMessage,
  onOpenVoiceSettings,
}) => {
  const [phase, setPhase] = useState<LivePhase>('paused');
  const [micLevel, setMicLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [spokenHint, setSpokenHint] = useState('');
  const [liveReplyCaption, setLiveReplyCaption] = useState('');

  const isOpenRef = useRef(isOpen);
  const isMutedRef = useRef(false);
  const phaseRef = useRef<LivePhase>('paused');
  const waitingReplyRef = useRef(false);
  const lastSpokenMessageIdRef = useRef<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const finalTranscriptRef = useRef('');
  const audioContextRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const silenceRetryCountRef = useRef(0);

  const activeVoice = getVoiceById(preferredVoice);

  const updatePhase = (next: LivePhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  const stopMeter = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setMicLevel(0);
  };

  const stopPlayback = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    stopNarration();
  };

  const stopCapture = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    if (mediaRecorderRef.current?.state === 'recording') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    stopMeter();
  };

  const startLiveMeter = async (existingStream?: MediaStream) => {
    try {
      const stream =
        existingStream ||
        (await navigator.mediaDevices.getUserMedia({ audio: true }));
      if (!existingStream) {
        micStreamRef.current = stream;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!isOpenRef.current || isMutedRef.current || phaseRef.current !== 'listening') {
          setMicLevel(0);
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length / 255;
        setMicLevel(Math.min(1, avg * 2.4));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Visualizer falls back cleanly to CSS/motion pulse
    }
  };

  const dispatchTurn = (text: string) => {
    const clean = text.trim();
    if (!clean || !isOpenRef.current || isMutedRef.current) {
      if (isOpenRef.current && isMutedRef.current) {
        updatePhase('muted');
      } else if (isOpenRef.current) {
        updatePhase('paused');
      }
      return;
    }
    silenceRetryCountRef.current = 0;
    setSpokenHint('');
    waitingReplyRef.current = true;
    updatePhase('thinking');
    void onSendMessage(clean);
  };

  const startMediaFallback = async () => {
    if (isMutedRef.current) {
      updatePhase('muted');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isOpenRef.current || isMutedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        if (isMutedRef.current) updatePhase('muted');
        return;
      }
      micStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stopMeter();
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (!isOpenRef.current || isMutedRef.current || blob.size < 120) {
          if (isOpenRef.current && isMutedRef.current) {
            updatePhase('muted');
          } else if (isOpenRef.current && phaseRef.current === 'listening') {
            updatePhase('paused');
          }
          return;
        }
        updatePhase('transcribing');
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const raw = String(reader.result || '');
              const idx = raw.indexOf(',');
              resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
            };
            reader.onerror = () => reject(new Error('Failed to read audio'));
            reader.readAsDataURL(blob);
          });
          const res = await fetchWithFirebaseAuth('/api/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: recorder.mimeType || 'audio/webm',
              voiceLanguage,
            }),
          });
          const parsed = await safeParseJsonResponse<{
            transcript?: string;
            error?: string;
          }>(res, '/api/transcribe');
          const transcript = parsed.data?.transcript;
          if (!parsed.ok || !transcript) {
            throw new Error(parsed.errorMessage || 'Did not catch that.');
          }
          dispatchTurn(transcript);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Voice transcription failed.');
          updatePhase(isMutedRef.current ? 'muted' : 'paused');
        }
      };

      mediaRecorderRef.current = recorder;
      updatePhase('listening');
      recorder.start();
      void startLiveMeter(stream);
    } catch {
      setErrorMsg('Allow microphone permission to use Live Voice Mode.');
      updatePhase('paused');
    }
  };

  const startListening = () => {
    if (!isOpenRef.current || isMutedRef.current) {
      if (isOpenRef.current && isMutedRef.current) {
        updatePhase('muted');
      }
      return;
    }
    setErrorMsg('');
    stopPlayback();
    stopCapture();

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      void startMediaFallback();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = voiceLanguage === 'hi-IN' ? 'hi-IN' : 'en-IN';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      finalTranscriptRef.current = '';

      rec.onresult = (ev) => {
        let combined = '';
        for (let i = 0; i < ev.results.length; i++) {
          combined += ev.results[i]?.[0]?.transcript || '';
        }
        finalTranscriptRef.current = combined.trim();
        if (finalTranscriptRef.current) {
          silenceRetryCountRef.current = 0;
        }
        setSpokenHint(combined.trim());
      };

      rec.onerror = (ev) => {
        stopMeter();
        if (isMutedRef.current) {
          updatePhase('muted');
          return;
        }
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          setErrorMsg('Microphone permission denied. Enable mic access in your browser/app settings.');
          updatePhase('paused');
        } else if (ev?.error === 'no-speech' || ev?.error === 'audio-capture') {
          if (ev?.error === 'no-speech' && silenceRetryCountRef.current < 1 && isOpenRef.current && phaseRef.current === 'listening') {
            silenceRetryCountRef.current += 1;
            window.setTimeout(() => {
              if (isOpenRef.current && !isMutedRef.current && phaseRef.current === 'listening') {
                startListening();
              }
            }, 300);
            return;
          }
          setErrorMsg(
            ev?.error === 'audio-capture'
              ? 'No active microphone detected on this device.'
              : 'No voice detected. Tap the orb to speak again.'
          );
          updatePhase('paused');
        } else if (ev?.error !== 'aborted') {
          void startMediaFallback();
        }
      };

      rec.onend = () => {
        stopMeter();
        const spoken = finalTranscriptRef.current.trim();
        finalTranscriptRef.current = '';
        if (!isOpenRef.current) return;
        if (isMutedRef.current) {
          updatePhase('muted');
          return;
        }
        if (spoken) {
          dispatchTurn(spoken);
        } else if (phaseRef.current === 'listening') {
          if (silenceRetryCountRef.current < 1) {
            silenceRetryCountRef.current += 1;
            window.setTimeout(() => {
              if (isOpenRef.current && !isMutedRef.current && phaseRef.current === 'listening') {
                startListening();
              }
            }, 250);
            return;
          }
          updatePhase('paused');
        }
      };

      recognitionRef.current = rec;
      updatePhase('listening');
      rec.start();
      void startLiveMeter();
    } catch {
      void startMediaFallback();
    }
  };

  const speakWithBrowserFallback = (cleanSpoken: string) => {
    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      isOpenRef.current &&
      !isMutedRef.current
    ) {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(cleanSpoken);
      utt.lang = voiceLanguage === 'hi-IN' ? 'hi-IN' : 'en-IN';
      utt.onend = () => {
        if (isMutedRef.current) {
          updatePhase('muted');
        } else if (isOpenRef.current && phaseRef.current === 'speaking') {
          silenceRetryCountRef.current = 0;
          startListening();
        }
      };
      utt.onerror = () => {
        if (isMutedRef.current) {
          updatePhase('muted');
        } else if (isOpenRef.current && phaseRef.current === 'speaking') {
          silenceRetryCountRef.current = 0;
          startListening();
        } else if (isOpenRef.current) {
          updatePhase('paused');
        }
      };
      window.speechSynthesis.speak(utt);
    } else if (isOpenRef.current && !isMutedRef.current) {
      silenceRetryCountRef.current = 0;
      startListening();
    } else {
      updatePhase(isMutedRef.current ? 'muted' : 'paused');
    }
  };

  const speakResponseInLiveMode = async (text: string) => {
    if (!isOpenRef.current || isMutedRef.current) {
      if (isOpenRef.current && isMutedRef.current) updatePhase('muted');
      return;
    }
    stopPlayback();
    updatePhase('speaking');
    const cleanSpoken = cleanTextForSpeech(text) || text;

    try {
      const res = await fetchWithFirebaseAuth('/api/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: cleanSpoken,
          targetLanguage: 'Auto',
          voiceId: preferredVoice,
        }),
      });
      const parsed = await safeParseJsonResponse<{
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      }>(res, '/api/tts');
      if (!parsed.ok || !parsed.data?.audioBase64 || !isOpenRef.current || isMutedRef.current) {
        if (isMutedRef.current) {
          updatePhase('muted');
          return;
        }
        throw new Error(parsed.errorMessage || 'TTS failed');
      }
      const data = parsed.data;

      const audio = new Audio(
        `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
      );
      activeAudioRef.current = audio;

      audio.onended = () => {
        activeAudioRef.current = null;
        if (isMutedRef.current) {
          updatePhase('muted');
        } else if (isOpenRef.current && phaseRef.current === 'speaking') {
          silenceRetryCountRef.current = 0;
          startListening();
        }
      };
      audio.onerror = () => {
        activeAudioRef.current = null;
        if (isMutedRef.current) {
          updatePhase('muted');
        } else if (isOpenRef.current && phaseRef.current === 'speaking') {
          speakWithBrowserFallback(cleanSpoken);
        } else if (isOpenRef.current) {
          updatePhase('paused');
        }
      };
      await audio.play();
    } catch {
      speakWithBrowserFallback(cleanSpoken);
    }
  };

  // Start Live Voice session cleanly when modal opens
  useEffect(() => {
    if (isOpen) {
      isMutedRef.current = false;
      waitingReplyRef.current = false;
      silenceRetryCountRef.current = 0;
      const lastMsg = messages[messages.length - 1];
      lastSpokenMessageIdRef.current = lastMsg?.id ?? null;
      setLiveReplyCaption('');
      startListening();
    } else {
      isMutedRef.current = false;
      waitingReplyRef.current = false;
      silenceRetryCountRef.current = 0;
      stopCapture();
      stopPlayback();
      updatePhase('paused');
      setSpokenHint('');
      setLiveReplyCaption('');
      setErrorMsg('');
    }
    return () => {
      stopCapture();
      stopPlayback();
    };
  }, [isOpen]);

  // Speak AI response automatically once agent finishes thinking
  useEffect(() => {
    if (!isOpen || !waitingReplyRef.current || isThinking || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (
      latest.role === 'assistant' &&
      latest.id !== lastSpokenMessageIdRef.current &&
      latest.content.trim()
    ) {
      lastSpokenMessageIdRef.current = latest.id;
      waitingReplyRef.current = false;
      if (isMutedRef.current) {
        updatePhase('muted');
        return;
      }
      setLiveReplyCaption(cleanTextForSpeech(latest.content) || latest.content);
      void speakResponseInLiveMode(latest.content);
    }
  }, [isOpen, isThinking, messages]);

  const handleSingleTapMuteToggle = () => {
    if (isMutedRef.current || phase === 'muted') {
      isMutedRef.current = false;
      setSpokenHint('');
      startListening();
    } else {
      isMutedRef.current = true;
      waitingReplyRef.current = false;
      finalTranscriptRef.current = '';
      setSpokenHint('');
      stopCapture();
      stopPlayback();
      updatePhase('muted');
    }
  };

  const handleOrbTap = () => {
    if (phase === 'muted') {
      isMutedRef.current = false;
      startListening();
      return;
    }
    if (phase === 'listening') {
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      } else {
        recognitionRef.current?.stop();
      }
      return;
    }
    if (phase === 'speaking') {
      stopPlayback();
      startListening();
      return;
    }
    if (phase === 'paused') {
      startListening();
    }
  };

  const handleExit = () => {
    isMutedRef.current = false;
    waitingReplyRef.current = false;
    stopCapture();
    stopPlayback();
    onClose();
  };

  const isMuted = phase === 'muted';

  const orbScale =
    phase === 'listening'
      ? 1 + micLevel * 0.28
      : phase === 'speaking'
        ? 1.08
        : phase === 'thinking'
          ? 0.96
          : isMuted
            ? 0.94
            : 1;

  const activeProcessingStep =
    processingSteps.length > 0
      ? processingSteps[processingSteps.length - 1].label
      : '';

  const statusHeading =
    isMuted
      ? 'Muted'
      : phase === 'listening'
        ? 'Listening…'
        : phase === 'transcribing'
          ? 'Understanding voice…'
          : phase === 'thinking'
            ? activeProcessingStep || 'Thinking…'
            : phase === 'speaking'
              ? 'Speaking…'
              : 'Tap orb or mic to speak';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          role="dialog"
          aria-modal="true"
          aria-label="Live Voice Mode"
          className="fixed inset-0 z-50 bg-white/95 dark:bg-[#050816]/95 backdrop-blur-2xl flex flex-col justify-between p-5 sm:p-8"
        >
          {/* Minimal Top Header */}
          <div className="flex items-center justify-between gap-3 max-w-2xl w-full mx-auto">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-blue-600 dark:text-cyan-400">
                Live Voice
              </p>
              <button
                type="button"
                onClick={() => {
                  if (onOpenVoiceSettings) {
                    handleExit();
                    onOpenVoiceSettings();
                  }
                }}
                className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:underline truncate cursor-pointer text-left"
              >
                {activeVoice.name} · {activeVoice.accent}
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onToggleContinuousBackgroundVoice && (
                <button
                  type="button"
                  onClick={() =>
                    onToggleContinuousBackgroundVoice(!continuousBackgroundVoice)
                  }
                  title="Keep voice guidance floating when opening Instagram, YouTube, Zomato or Swiggy"
                  className={`min-h-[36px] px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    continuousBackgroundVoice
                      ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-sm'
                      : 'cosmic-card text-slate-600 dark:text-slate-300 hover:border-cyan-400/50'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {continuousBackgroundVoice ? 'Cross-App Voice ON' : 'Cross-App HUD'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handleExit}
                aria-label="Exit Live Voice Mode and return to chat"
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full cosmic-card text-slate-800 dark:text-slate-100 hover:border-cyan-400/50 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Center Cosmic Voice Orb & Wave */}
          <div className="flex-1 flex flex-col items-center justify-center text-center px-4 select-none">
            <div className="relative flex items-center justify-center w-72 h-72 sm:w-80 sm:h-80">
              {/* Ambient Glow */}
              <motion.div
                animate={{
                  scale:
                    phase === 'listening'
                      ? [1.1, 1.32 + micLevel * 0.34, 1.1]
                      : phase === 'speaking'
                        ? [1.14, 1.38, 1.14]
                        : phase === 'thinking' || phase === 'transcribing'
                          ? [1.05, 1.2, 1.05]
                          : 1.0,
                  opacity: isMuted ? 0.14 : phase === 'paused' ? 0.22 : 0.52,
                }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                className={`absolute inset-2 rounded-full blur-3xl ${
                  isMuted
                    ? 'bg-rose-500/30 dark:bg-rose-500/25'
                    : phase === 'listening'
                      ? 'bg-cyan-400/45 dark:bg-cyan-500/35'
                      : phase === 'speaking'
                        ? 'bg-blue-500/50 dark:bg-indigo-500/40'
                        : phase === 'thinking' || phase === 'transcribing'
                          ? 'bg-amber-400/40 dark:bg-amber-500/30'
                          : 'bg-blue-400/25 dark:bg-blue-500/15'
                }`}
              />

              {/* Outer Ring */}
              <motion.div
                animate={{
                  scale:
                    phase === 'listening'
                      ? [1.02, 1.16 + micLevel * 0.25, 1.02]
                      : phase === 'speaking'
                        ? [1.04, 1.22, 1.04]
                        : phase === 'thinking' || phase === 'transcribing'
                          ? [1.0, 1.12, 1.0]
                          : 1,
                  opacity: isMuted || phase === 'paused' ? 0.25 : 0.6,
                }}
                transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                className={`absolute w-60 h-60 sm:w-64 sm:h-64 rounded-full border ${
                  isMuted
                    ? 'border-rose-400/35'
                    : phase === 'listening'
                      ? 'border-cyan-400/45'
                      : phase === 'speaking'
                        ? 'border-blue-400/50'
                        : phase === 'thinking' || phase === 'transcribing'
                          ? 'border-amber-400/45'
                          : 'border-slate-300 dark:border-blue-400/25'
                }`}
              />

              {/* Mid Ripple Ring */}
              <motion.div
                animate={{
                  scale:
                    phase === 'listening'
                      ? 1.04 + micLevel * 0.22
                      : phase === 'speaking'
                        ? [1.05, 1.15, 1.05]
                        : 1,
                  rotate: phase === 'thinking' || phase === 'speaking' ? 360 : 0,
                  opacity: isMuted || phase === 'paused' ? 0.3 : 0.8,
                }}
                transition={
                  phase === 'thinking' || phase === 'speaking'
                    ? {
                        rotate: { duration: 12, repeat: Infinity, ease: 'linear' },
                        scale: { duration: 1.4, repeat: Infinity, ease: 'easeInOut' },
                      }
                    : { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
                }
                className={`absolute w-48 h-48 sm:w-52 sm:h-52 rounded-full border-2 border-dashed ${
                  isMuted
                    ? 'border-rose-400/40'
                    : phase === 'listening'
                      ? 'border-cyan-400/65'
                      : phase === 'speaking'
                        ? 'border-blue-400/65'
                        : phase === 'thinking' || phase === 'transcribing'
                          ? 'border-amber-400/65'
                          : 'border-slate-300 dark:border-blue-400/25'
                }`}
              />

              {/* Central Cosmic Orb */}
              <motion.button
                type="button"
                onClick={handleOrbTap}
                animate={{ scale: orbScale }}
                transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                aria-label={statusHeading}
                className={`relative z-10 w-40 h-40 sm:w-44 sm:h-44 rounded-full flex flex-col items-center justify-center gap-2 shadow-2xl cursor-pointer transition-colors ${
                  isMuted
                    ? 'bg-slate-900 dark:bg-[#0d142a] border border-rose-500/45 text-rose-400'
                    : phase === 'listening'
                      ? 'bg-gradient-to-br from-cyan-400 via-blue-500 to-indigo-600 text-white shadow-cyan-500/40'
                      : phase === 'speaking'
                        ? 'bg-gradient-to-br from-blue-400 via-indigo-500 to-violet-600 text-white shadow-blue-500/45'
                        : phase === 'thinking' || phase === 'transcribing'
                          ? 'bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-slate-950 shadow-amber-500/40'
                          : 'cosmic-card cosmic-card-glow text-slate-900 dark:text-slate-100'
                }`}
              >
                {isMuted ? (
                  <MicOff className="w-10 h-10 opacity-90" />
                ) : (
                  <div className="flex items-center justify-center gap-1 h-12">
                    {Array.from({ length: BAR_COUNT }).map((_, i) => {
                      const centerOffset = 1 - Math.abs(i - Math.floor(BAR_COUNT / 2)) / 7;
                      const barHeight =
                        phase === 'listening'
                          ? Math.max(8, Math.round(11 + micLevel * 34 * centerOffset))
                          : phase === 'speaking'
                            ? [10, Math.round(18 + 24 * centerOffset), 10]
                            : phase === 'thinking' || phase === 'transcribing'
                              ? [8, Math.round(14 + 14 * centerOffset), 8]
                              : 6;
                      return (
                        <motion.span
                          key={i}
                          animate={{ height: barHeight }}
                          transition={
                            phase === 'listening'
                              ? { duration: 0.08 }
                              : {
                                  duration: 0.72,
                                  repeat: Infinity,
                                  delay: i * 0.06,
                                  ease: 'easeInOut',
                                }
                          }
                          className="w-1 rounded-full bg-current opacity-95"
                        />
                      );
                    })}
                  </div>
                )}
              </motion.button>
            </div>

            <h2 className="mt-5 font-display text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100 max-w-md text-balance">
              {statusHeading}
            </h2>

            <p className="mt-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-md min-h-[40px] line-clamp-3 leading-relaxed">
              {errorMsg
                ? errorMsg
                : isMuted
                  ? 'Microphone is muted. Tap Unmute once to resume talking.'
                  : phase === 'listening' && spokenHint
                    ? `“${spokenHint}”`
                    : phase === 'thinking' && streamingReplyText
                      ? streamingReplyText
                      : phase === 'speaking' && liveReplyCaption
                        ? liveReplyCaption
                        : phase === 'speaking'
                          ? 'Tap the orb anytime to interrupt.'
                          : 'Speak in Hindi, Hinglish or English — e.g. "Zomato open karo" or "Voice change karni hai".'}
            </p>
          </div>

          {/* Minimal Bottom Controls: Single-Tap Mute/Unmute + Interrupt/Close */}
          <div className="max-w-md w-full mx-auto flex items-center justify-center gap-5 pb-[env(safe-area-inset-bottom)]">
            <button
              type="button"
              onClick={handleSingleTapMuteToggle}
              aria-pressed={isMuted}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`min-h-[56px] px-6 rounded-full text-sm font-medium flex items-center gap-2.5 transition-all cursor-pointer shadow-lg ${
                isMuted
                  ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30'
                  : 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white hover:opacity-95 shadow-blue-500/25'
              }`}
            >
              {isMuted ? (
                <>
                  <MicOff className="w-5 h-5" />
                  <span>Unmute</span>
                </>
              ) : (
                <>
                  <Mic className="w-5 h-5" />
                  <span>Mute</span>
                </>
              )}
            </button>

            {phase === 'speaking' && (
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  isMutedRef.current = false;
                  startListening();
                }}
                aria-label="Interrupt speaking"
                className="min-h-[56px] px-5 rounded-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-sm font-semibold flex items-center gap-2 shadow-lg shadow-cyan-500/25 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                <span>Interrupt</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExit}
              aria-label="Close Live Voice Mode"
              className="min-h-[56px] min-w-[56px] rounded-full cosmic-card text-slate-800 dark:text-slate-100 hover:border-cyan-400/50 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
