import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlarmClock,
  AlertCircle,
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  BookmarkCheck,
  Camera,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  PhoneIncoming,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  WalletCards,
  X,
  XCircle,
} from 'lucide-react';
import { cleanTextForSpeech } from '../lib/voiceRegistry';
import { fetchWithFirebaseAuth, safeParseJsonResponse } from '../lib/apiClient';
import { RobotMascot } from './RobotMascot';
import type {
  AgentAction,
  ChatImageAttachment,
  ChatMessage,
  ComposerMode,
  DeliveredAppArtifact,
  FeatureKillSwitchConfig,
  GeneratedChatImage,
  PlanTier,
  ProcessingStep,
  QuotaExceededError,
  StreamingReplyState,
} from '../types';

interface ChatCanvasProps {
  activeChatId: string | null;
  messages: ChatMessage[];
  isThinking: boolean;
  processingSteps?: ProcessingStep[];
  streamingReply?: StreamingReplyState | null;
  composerMode: ComposerMode;
  onChangeComposerMode: (mode: ComposerMode) => void;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish';
  preferredVoice?: string;
  userName?: string;
  currentPlan?: PlanTier;
  quotaRemainingLabel?: string;
  featureKillSwitch?: FeatureKillSwitchConfig;
  quotaError?: QuotaExceededError | null;
  onDismissQuotaError?: () => void;
  onOpenUpgrade?: () => void;
  onOpenAppControl?: () => void;
  onOpenHisabNotes?: () => void;
  onOpenCallShield?: () => void;
  onOpenVoiceAlarms?: () => void;
  onOpenLiveVoice?: () => void;
  onSendMessage: (
    text: string,
    options?: {
      mode?: ComposerMode;
      attachedImage?: ChatImageAttachment;
    }
  ) => Promise<void> | void;
  onStopGenerating?: () => void;
  onOpenShieldForAction: (action: AgentAction, messageId: string) => void;
  onOpenCheckoutForAction?: (action: AgentAction, messageId: string) => void;
}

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

const CodeBlockWithCopy: React.FC<{
  language?: string;
  code: string;
}> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-slate-200 dark:border-blue-400/20 bg-slate-50 dark:bg-[#060a17] text-slate-900 dark:text-slate-100">
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-100 dark:bg-[#0d1631] border-b border-slate-200 dark:border-blue-400/15 text-[11px] font-mono text-slate-600 dark:text-cyan-300">
        <span>{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-black/[0.06] dark:hover:bg-white/[0.1] text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-500" />
              <span>Copied!</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const GeneratedImageCard: React.FC<{
  image: GeneratedChatImage;
  onZoom: (image: GeneratedChatImage) => void;
}> = ({ image, onZoom }) => {
  const [failed, setFailed] = useState(false);

  const handleDownload = () => {
    try {
      const a = document.createElement('a');
      a.href = image.dataUrl;
      a.download = `ai-memory-pass-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      // Download fallback unavailable
    }
  };

  if (failed) {
    return (
      <div className="rounded-2xl cosmic-card p-4 text-xs text-slate-500 dark:text-slate-400">
        Image could not be rendered: {image.prompt}
      </div>
    );
  }

  return (
    <div className="group relative max-w-md rounded-2xl overflow-hidden cosmic-card cosmic-card-glow">
      <button
        type="button"
        onClick={() => onZoom(image)}
        className="block w-full text-left cursor-zoom-in focus:outline-none"
      >
        <img
          src={image.dataUrl}
          alt={image.prompt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-auto max-h-[420px] object-cover block"
        />
      </button>

      <div className="flex items-center justify-between gap-2 px-3 py-2 cosmic-glass border-t border-slate-200 dark:border-blue-400/15">
        <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
          {image.prompt}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onZoom(image)}
            aria-label="Expand image"
            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            aria-label="Download image"
            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

const MarkdownMessage: React.FC<{
  content: string;
  showCursor?: boolean;
  onZoomImage?: (img: GeneratedChatImage) => void;
}> = ({ content, showCursor = false, onZoomImage }) => {
  return (
    <div className="text-[15.5px] text-[#0d0d0d] dark:text-[#ececec] leading-[1.7] space-y-2.5 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="font-display text-xl font-semibold text-[#0d0d0d] dark:text-white mt-4 mb-2 leading-snug">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-display text-lg font-semibold text-[#0d0d0d] dark:text-white mt-4 mb-1.5 leading-snug">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-display text-base font-semibold text-[#0d0d0d] dark:text-white mt-3.5 mb-1.5 leading-snug">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1.5 my-2.5">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1.5 my-2.5">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[#0d0d0d] dark:text-white">
              {children}
            </strong>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-3 rounded-xl border border-black/[0.08] dark:border-white/[0.1] bg-black/[0.02] dark:bg-white/[0.03] px-4 py-2.5 text-[#374151] dark:text-[#d1d5db]">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-xl border border-black/[0.08] dark:border-white/[0.1]">
              <table className="w-full text-left text-xs sm:text-sm border-collapse tabular-nums">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-black/[0.03] dark:bg-white/[0.05] text-[#0d0d0d] dark:text-white font-semibold">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2 border-b border-black/[0.08] dark:border-white/[0.08]">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 border-b border-black/[0.05] dark:border-white/[0.05]">
              {children}
            </td>
          ),
          hr: () => (
            <hr className="my-4 border-black/[0.08] dark:border-white/[0.08]" />
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-600 dark:text-sky-400 underline underline-offset-2 hover:opacity-80"
            >
              {children}
            </a>
          ),
          img: ({ src, alt }) => {
            if (!src) return null;
            const imgObj: GeneratedChatImage = {
              dataUrl: src,
              prompt: alt || 'Generated image',
            };
            return onZoomImage ? (
              <div className="my-2.5">
                <GeneratedImageCard image={imgObj} onZoom={onZoomImage} />
              </div>
            ) : (
              <img
                src={src}
                alt={alt || 'Generated image'}
                referrerPolicy="no-referrer"
                className="my-2.5 rounded-2xl max-w-md w-full h-auto border border-black/[0.08] dark:border-white/10"
              />
            );
          },
          code: ({ className, children }) => {
            const raw = String(children ?? '').replace(/\n$/, '');
            const match = /language-([a-zA-Z0-9_-]+)/.exec(className || '');
            const isBlock = Boolean(match) || raw.includes('\n');
            if (isBlock) {
              return <CodeBlockWithCopy language={match?.[1]} code={raw} />;
            }
            return (
              <code className="px-1.5 py-0.5 rounded-md bg-black/[0.06] dark:bg-white/[0.1] font-mono text-[13px] text-[#0d0d0d] dark:text-[#ececec]">
                {children}
              </code>
            );
          },
          pre: ({ children }) => <>{children}</>,
        }}
      >
        {content}
      </ReactMarkdown>
      {showCursor && (
        <span
          aria-hidden="true"
          className="inline-block w-2 h-4 align-middle ml-1 rounded-[2px] bg-[#0d0d0d] dark:bg-[#ececec] animate-pulse"
        />
      )}
    </div>
  );
};

async function readImageFileCompressed(file: File): Promise<ChatImageAttachment> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  if (file.size <= 1_400_000) {
    return {
      dataUrl,
      mimeType: file.type || 'image/jpeg',
      name: file.name,
    };
  }

  return await new Promise<ChatImageAttachment>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.84),
          mimeType: 'image/jpeg',
          name: file.name,
        });
      } else {
        resolve({ dataUrl, mimeType: file.type || 'image/jpeg', name: file.name });
      }
    };
    img.onerror = () =>
      resolve({ dataUrl, mimeType: file.type || 'image/jpeg', name: file.name });
    img.src = dataUrl;
  });
}

export const ChatCanvas: React.FC<ChatCanvasProps> = ({
  activeChatId,
  messages,
  isThinking,
  processingSteps = [],
  streamingReply = null,
  composerMode,
  onChangeComposerMode,
  voiceLanguage,
  preferredVoice,
  userName,
  currentPlan = 'free',
  quotaRemainingLabel,
  featureKillSwitch,
  quotaError = null,
  onDismissQuotaError,
  onOpenUpgrade,
  onOpenAppControl,
  onOpenHisabNotes,
  onOpenCallShield,
  onOpenVoiceAlarms,
  onOpenLiveVoice,
  onSendMessage,
  onStopGenerating,
  onOpenShieldForAction,
  onOpenCheckoutForAction,
}) => {
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] =
    useState<ChatImageAttachment | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState('');

  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [loadingTtsId, setLoadingTtsId] = useState<string | null>(null);
  const [previewArtifact, setPreviewArtifact] =
    useState<DeliveredAppArtifact | null>(null);
  const [zoomedImage, setZoomedImage] = useState<GeneratedChatImage | null>(
    null
  );
  const [copiedArtifactId, setCopiedArtifactId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const userPinnedToBottomRef = useRef<boolean>(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastAutoSpokenIdRef = useRef<string | null>(null);
  const pendingAutoSpeakRef = useRef<boolean>(false);
  const lastInputViaVoiceRef = useRef<boolean>(false);
  const baseInputBeforeVoiceRef = useRef<string>('');
  const finalSpeechTranscriptRef = useRef<string>('');

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userPinnedToBottomRef.current = distanceFromBottom < 120;
  };

  useEffect(() => {
    userPinnedToBottomRef.current = true;
    bottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [activeChatId]);

  useEffect(() => {
    if (userPinnedToBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [
    messages.length,
    isThinking,
    processingSteps.length,
    streamingReply?.text,
    streamingReply?.generatedImage,
  ]);

  useEffect(() => {
    if (!plusMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        plusMenuRef.current &&
        !plusMenuRef.current.contains(e.target as Node)
      ) {
        setPlusMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlusMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [plusMenuOpen]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (!pendingAutoSpeakRef.current || isThinking || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (
      latest.role === 'assistant' &&
      latest.id !== lastAutoSpokenIdRef.current &&
      latest.content.trim()
    ) {
      lastAutoSpokenIdRef.current = latest.id;
      pendingAutoSpeakRef.current = false;
      void speakMessage(latest.id, latest.content);
    }
  }, [messages, isThinking]);

  const stopSpeaking = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
    setLoadingTtsId(null);
  };

  const speakWithBrowserFallback = (msgId: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = cleanTextForSpeech(text) || text;
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = voiceLanguage === 'hi-IN' ? 'hi-IN' : 'en-IN';
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
  };

  const speakMessage = async (msgId: string, text: string) => {
    if (speakingMsgId === msgId || loadingTtsId === msgId) {
      stopSpeaking();
      return;
    }

    stopSpeaking();
    setLoadingTtsId(msgId);
    setVoiceError('');

    try {
      const res = await fetchWithFirebaseAuth('/api/tts', {
        method: 'POST',
        body: JSON.stringify({
          text,
          targetLanguage: 'Auto',
          voiceId: preferredVoice,
        }),
      });
      const parsed = await safeParseJsonResponse<{
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      }>(res, '/api/tts');
      if (!parsed.ok || !parsed.data?.audioBase64) {
        throw new Error(parsed.errorMessage || 'TTS failed');
      }
      const data = parsed.data;

      const audio = new Audio(
        `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
      );
      activeAudioRef.current = audio;
      setLoadingTtsId(null);
      setSpeakingMsgId(msgId);

      audio.onended = () => {
        activeAudioRef.current = null;
        setSpeakingMsgId(null);
      };
      audio.onerror = () => {
        activeAudioRef.current = null;
        setSpeakingMsgId(null);
      };
      await audio.play();
    } catch {
      setLoadingTtsId(null);
      speakWithBrowserFallback(msgId, text);
    }
  };

  const appendDictationToInput = (spoken: string) => {
    const clean = spoken.trim();
    if (!clean) return;
    const base = baseInputBeforeVoiceRef.current.trim();
    const nextValue = base ? `${base} ${clean}` : clean;
    lastInputViaVoiceRef.current = true;
    setInput(nextValue);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if ((!trimmed && !attachedImage) || isThinking) return;
    const messageText = trimmed || 'Analyze this image.';
    const sendMode = composerMode;
    const imageToSend = attachedImage || undefined;

    setVoiceError('');
    setInput('');
    setAttachedImage(null);
    userPinnedToBottomRef.current = true;
    pendingAutoSpeakRef.current = autoSpeak || lastInputViaVoiceRef.current;
    lastInputViaVoiceRef.current = false;
    baseInputBeforeVoiceRef.current = '';

    if (composerMode === 'image') {
      onChangeComposerMode('chat');
    }
    void onSendMessage(messageText, {
      mode: sendMode,
      attachedImage: imageToSend,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const startMediaRecorderFallback = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      setVoiceError('');
      setIsListening(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setIsListening(false);
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (blob.size < 1000) return;

        setIsTranscribing(true);
        try {
          const base64Audio = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = String(reader.result || '');
              resolve(res.split(',')[1] || '');
            };
            reader.onerror = () => reject(new Error('Audio read error'));
            reader.readAsDataURL(blob);
          });

          const resp = await fetchWithFirebaseAuth('/api/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: base64Audio,
              mimeType: 'audio/webm',
              voiceLanguage,
            }),
          });
          const parsed = await safeParseJsonResponse<{
            transcript?: string;
            error?: string;
          }>(resp, '/api/transcribe');
          if (!parsed.ok || !parsed.data) {
            throw new Error(parsed.errorMessage || 'Transcription failed');
          }
          const data = parsed.data;
          if (data.transcript) {
            appendDictationToInput(String(data.transcript));
            textareaRef.current?.focus();
          }
        } catch (err) {
          setVoiceError(
            err instanceof Error ? err.message : 'Unable to transcribe audio.'
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
    } catch {
      setIsListening(false);
      setVoiceError('Microphone permission denied.');
    }
  };

  const handleVoiceToggle = () => {
    setVoiceError('');
    if (isListening) {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    stopSpeaking();
    baseInputBeforeVoiceRef.current = input;
    finalSpeechTranscriptRef.current = '';

    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec =
      speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;

    if (!SpeechRec) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = voiceLanguage === 'hi-IN' ? 'hi-IN' : 'en-IN';
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i]?.[0]?.transcript || '';
          if (i < event.results.length - 1) combined += ' ';
        }
        const cleaned = combined.trim();
        finalSpeechTranscriptRef.current = cleaned;
        if (cleaned) {
          const base = baseInputBeforeVoiceRef.current.trim();
          lastInputViaVoiceRef.current = true;
          setInput(base ? `${base} ${cleaned}` : cleaned);
        }
      };

      rec.onerror = (ev) => {
        setIsListening(false);
        const errCode = ev.error || '';
        if (errCode === 'aborted') {
          return;
        }
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          setVoiceError('Microphone permission denied. Allow mic access in Settings.');
        } else if (errCode === 'no-speech') {
          setVoiceError('No speech detected. Tap the mic and speak clearly.');
        } else if (errCode === 'audio-capture') {
          setVoiceError('Microphone is unavailable or busy.');
        } else {
          void startMediaRecorderFallback();
        }
      };

      rec.onend = () => {
        setIsListening(false);
        const spoken = finalSpeechTranscriptRef.current.trim();
        finalSpeechTranscriptRef.current = '';
        if (spoken) {
          appendDictationToInput(spoken);
        }
        textareaRef.current?.focus();
      };

      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      void startMediaRecorderFallback();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const compressed = await readImageFileCompressed(file);
      setAttachedImage(compressed);
      textareaRef.current?.focus();
    } catch {
      // Ignore invalid file read
    }
  };

  const hasStreamingText = Boolean(
    streamingReply && streamingReply.text.length > 0
  );
  const lastAssistantIdx = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return i;
    }
    return -1;
  }, [messages]);

  const handleRegenerate = (assistantIndex: number) => {
    if (isThinking) return;
    for (let i = assistantIndex - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') {
        void onSendMessage(messages[i].content, {
          mode: composerMode,
          attachedImage: messages[i].attachedImage,
        });
        break;
      }
    }
  };

  const canSend =
    (input.trim().length > 0 || Boolean(attachedImage)) &&
    !isThinking &&
    !isTranscribing;

  const firstName = userName?.trim().split(/\s+/)[0] || '';
  const planBadgeText =
    currentPlan === 'ultra' ? 'Ultra Pro' : currentPlan === 'pro' ? 'Pro' : 'Free';

  return (
    <div className="flex-1 flex flex-col min-h-0 w-full bg-transparent text-slate-900 dark:text-slate-100 transition-colors">
      {/* Main Scrollable Thread */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 sm:px-6"
      >
        <div className="max-w-3xl mx-auto w-full py-5 sm:py-6 min-h-full flex flex-col">
          {messages.length === 0 && !isThinking && !hasStreamingText ? (
            /* Cosmic Home Dashboard & Welcome Screen */
            <div className="my-auto py-4 flex flex-col items-center text-center">
              <RobotMascot variant="hero" className="mb-3" />

              <h2
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                {firstName ? `Hello, ${firstName}` : 'Ready when you are'}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-300 max-w-md">
                Ask anything, generate images, track Auto-Hisab, or automate 58 daily Android &amp; web apps.
              </p>

              {/* Live Status Strip */}
              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono tabular-nums">
                <span className="px-2.5 py-1 rounded-lg cosmic-card text-slate-600 dark:text-cyan-300">
                  Voice: {voiceLanguage}
                </span>
                <span className="px-2.5 py-1 rounded-lg cosmic-card text-slate-600 dark:text-slate-200">
                  Plan: {planBadgeText}
                </span>
                {quotaRemainingLabel && (
                  <span className="px-2.5 py-1 rounded-lg cosmic-card text-emerald-700 dark:text-emerald-300">
                    Quota: {quotaRemainingLabel}
                  </span>
                )}
              </div>

              {/* Compact Upgrade Strip for Free / Pro */}
              {currentPlan !== 'ultra' && onOpenUpgrade && (
                <button
                  type="button"
                  onClick={onOpenUpgrade}
                  className="mt-4 w-full max-w-xl rounded-2xl cosmic-card cosmic-gold-glow px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:brightness-105 transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                    <p className="text-xs text-slate-700 dark:text-slate-200 truncate">
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        {currentPlan === 'free' ? 'Unlock Pro (₹399) & Ultra Pro (₹599)' : 'Upgrade to Ultra Pro (₹599/mo)'}
                      </span>{' '}
                      · Direct UPI &amp; instant quota boost
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                    View Plans →
                  </span>
                </button>
              )}

              {/* 4 Quick Action Cards */}
              <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full max-w-xl text-left">
                <button
                  type="button"
                  onClick={() => {
                    onChangeComposerMode(composerMode === 'image' ? 'chat' : 'image');
                    textareaRef.current?.focus();
                  }}
                  className="min-h-[76px] p-3 rounded-2xl cosmic-card hover:border-cyan-400/50 transition-all cursor-pointer flex flex-col justify-between"
                >
                  <ImagePlus className="w-4 h-4 text-cyan-500" />
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                      Create Image
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      AI Studio Art
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenAppControl?.()}
                  className="min-h-[76px] p-3 rounded-2xl cosmic-card hover:border-cyan-400/50 transition-all cursor-pointer flex flex-col justify-between"
                >
                  <Smartphone className="w-4 h-4 text-blue-500" />
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                      58-App Hub
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      OS Automation
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenHisabNotes?.()}
                  className="min-h-[76px] p-3 rounded-2xl cosmic-card hover:border-cyan-400/50 transition-all cursor-pointer flex flex-col justify-between"
                >
                  <WalletCards className="w-4 h-4 text-emerald-500" />
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                      Hisab &amp; Notes
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      ₹ Ledger Vault
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onOpenVoiceAlarms ? onOpenVoiceAlarms() : onOpenCallShield?.()
                  }
                  className="min-h-[76px] p-3 rounded-2xl cosmic-card hover:border-cyan-400/50 transition-all cursor-pointer flex flex-col justify-between"
                >
                  {onOpenVoiceAlarms ? (
                    <AlarmClock className="w-4 h-4 text-amber-500" />
                  ) : (
                    <PhoneIncoming className="w-4 h-4 text-rose-500" />
                  )}
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                      {onOpenVoiceAlarms ? 'Voice Alarms' : 'Call Shield'}
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      Proactive Alerts
                    </p>
                  </div>
                </button>
              </div>

              {/* 4 Sample Prompt Chips */}
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl text-left">
                {[
                  {
                    label: 'Create an image of a futuristic car in Mumbai',
                    mode: 'image' as ComposerMode,
                  },
                  {
                    label: 'Order Veg Biryani on Zomato',
                    mode: 'chat' as ComposerMode,
                  },
                  {
                    label: 'Book an Ola cab to airport',
                    mode: 'chat' as ComposerMode,
                  },
                  {
                    label: 'Explain React server components simply',
                    mode: 'chat' as ComposerMode,
                  },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() =>
                      void onSendMessage(item.label, { mode: item.mode })
                    }
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl cosmic-card hover:border-cyan-400/50 text-[13px] text-slate-700 dark:text-slate-200 transition-all cursor-pointer truncate"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const isThisSpeaking = speakingMsgId === msg.id;
                const isThisLoadingTts = loadingTtsId === msg.id;
                const isLastAssistant = idx === lastAssistantIdx;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      isUser ? 'items-end' : 'items-start'
                    }`}
                  >
                    {isUser ? (
                      <div className="max-w-[85%] sm:max-w-[75%] flex flex-col items-end gap-2">
                        {msg.attachedImage && (
                          <img
                            src={msg.attachedImage.dataUrl}
                            alt={msg.attachedImage.name || 'Uploaded photo'}
                            className="max-h-56 w-auto rounded-2xl border border-slate-200 dark:border-blue-400/20 object-cover"
                          />
                        )}
                        <div className="rounded-3xl rounded-br-md bg-gradient-to-br from-blue-600 to-indigo-600 px-4 py-2.5 text-[15px] text-white leading-relaxed whitespace-pre-wrap shadow-[0_4px_16px_rgba(37,99,235,0.28)]">
                          {msg.content}
                        </div>
                      </div>
                    ) : (
                      <div className="w-full flex items-start gap-3">
                        <RobotMascot variant="avatar" className="w-7 h-7 shrink-0 mt-0.5" />

                        <div className="flex-1 min-w-0 space-y-2.5">
                          {msg.generatedImage && (
                            <div className="pt-0.5">
                              <GeneratedImageCard
                                image={msg.generatedImage}
                                onZoom={setZoomedImage}
                              />
                            </div>
                          )}

                          <MarkdownMessage
                            content={msg.content}
                            onZoomImage={setZoomedImage}
                          />

                          {/* Action Icons Below Reply */}
                          <div className="flex items-center gap-1 pt-0.5 text-slate-500 dark:text-slate-400">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(msg.content);
                                  setCopiedMsgId(msg.id);
                                  setTimeout(() => setCopiedMsgId(null), 1500);
                                } catch {
                                  // Clipboard unavailable
                                }
                              }}
                              aria-label="Copy response"
                              title="Copy"
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                            >
                              {copiedMsgId === msg.id ? (
                                <Check className="w-4 h-4 text-emerald-500" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => void speakMessage(msg.id, msg.content)}
                              aria-label={isThisSpeaking ? 'Stop reading' : 'Read aloud'}
                              title={isThisSpeaking ? 'Stop' : 'Read aloud'}
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                            >
                              {isThisLoadingTts ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : isThisSpeaking ? (
                                <Square className="w-3.5 h-3.5 fill-current text-rose-500" />
                              ) : (
                                <Volume2 className="w-4 h-4" />
                              )}
                            </button>

                            {isLastAssistant && !isThinking && (
                              <button
                                type="button"
                                onClick={() => handleRegenerate(idx)}
                                aria-label="Regenerate response"
                                title="Regenerate"
                                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                              >
                                <RotateCcw className="w-4 h-4" />
                              </button>
                            )}
                          </div>

                          {msg.memorySaved && (
                            <div className="rounded-xl cosmic-card px-3.5 py-2.5 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <BookmarkCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                                <p className="text-xs text-slate-700 dark:text-slate-200 truncate">
                                  Saved ({msg.memorySaved.kind}): {msg.memorySaved.title}
                                </p>
                              </div>
                              {typeof msg.memorySaved.amount === 'number' && (
                                <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-white shrink-0">
                                  ₹{msg.memorySaved.amount.toLocaleString('en-IN')}
                                </span>
                              )}
                            </div>
                          )}

                          {msg.action && (
                            <div className="rounded-2xl cosmic-card cosmic-card-glow p-4 space-y-3">
                              <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="text-xs text-slate-500 dark:text-cyan-400">
                                    {msg.action.app} · {msg.action.actionType}
                                  </p>
                                  <p className="text-sm font-medium text-slate-900 dark:text-white mt-0.5 truncate">
                                    {msg.action.target}
                                  </p>
                                </div>
                                {msg.action.status === 'running' && (
                                  <span className="flex items-center gap-1.5 text-xs text-amber-500 shrink-0">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Running…</span>
                                  </span>
                                )}
                                {msg.action.status === 'checkout_ready' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenCheckoutForAction?.(msg.action!, msg.id)
                                    }
                                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1 hover:bg-amber-300 cursor-pointer shrink-0"
                                  >
                                    <span>Review &amp; Pay</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {msg.action.status === 'paused_update' && (
                                  <span className="flex items-center gap-1.5 text-xs text-amber-500 shrink-0">
                                    <AlertCircle className="w-4 h-4" />
                                    <span>Paused</span>
                                  </span>
                                )}
                                {msg.action.status === 'executed' && (
                                  <span className="flex items-center gap-1.5 text-xs text-emerald-500 shrink-0">
                                    <CheckCircle2 className="w-4 h-4" />
                                    <span>
                                      {msg.action.deliveredArtifact ||
                                      msg.action.capturedOutput
                                        ? 'Completed'
                                        : 'Dispatched'}
                                    </span>
                                  </span>
                                )}
                                {msg.action.status === 'failed' && (
                                  <span className="flex items-center gap-1.5 text-xs text-rose-500 shrink-0">
                                    <AlertCircle className="w-4 h-4" />
                                    <span>Failed</span>
                                  </span>
                                )}
                                {msg.action.status === 'cancelled' && (
                                  <span className="flex items-center gap-1.5 text-xs text-[#6e6e80] dark:text-[#9b9b9b] shrink-0">
                                    <XCircle className="w-4 h-4" />
                                    <span>Cancelled</span>
                                  </span>
                                )}
                                {msg.action.status === 'pending_approval' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenShieldForAction(msg.action!, msg.id)
                                    }
                                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0d0d0d] dark:bg-white text-white dark:text-[#0d0d0d] text-xs font-semibold flex items-center gap-1 hover:opacity-90 cursor-pointer shrink-0"
                                  >
                                    <span>Grant &amp; Run</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <p className="text-xs text-[#374151] dark:text-[#d1d5db] bg-white dark:bg-[#212121] border border-black/[0.06] dark:border-white/[0.06] rounded-xl px-3 py-2">
                                {msg.action.payload}
                              </p>

                              {msg.action.executionNote && (
                                <p className="text-xs text-[#6e6e80] dark:text-[#9b9b9b]">
                                  {msg.action.executionNote}
                                </p>
                              )}

                              {msg.action.capturedOutput && (
                                <div className="rounded-xl bg-white dark:bg-[#212121] border border-emerald-500/30 p-3 space-y-1">
                                  <p className="text-[11px] font-semibold text-emerald-500">
                                    Delivered Output
                                  </p>
                                  <p className="text-xs text-[#0d0d0d] dark:text-[#ececec] whitespace-pre-wrap leading-relaxed">
                                    {msg.action.capturedOutput}
                                  </p>
                                </div>
                              )}

                              {msg.action.deliveredArtifact && (
                                <div className="rounded-xl bg-white dark:bg-[#212121] border border-black/[0.08] dark:border-white/[0.1] p-3.5 space-y-2.5">
                                  <div className="flex items-center gap-2">
                                    <Code2 className="w-4 h-4 text-[#0d0d0d] dark:text-white shrink-0" />
                                    <p className="text-sm font-semibold text-[#0d0d0d] dark:text-white truncate">
                                      {msg.action.deliveredArtifact.title}
                                    </p>
                                  </div>
                                  <p className="text-xs text-[#6e6e80] dark:text-[#9b9b9b]">
                                    {msg.action.deliveredArtifact.summary}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-2 pt-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPreviewArtifact(
                                          msg.action!.deliveredArtifact!
                                        )
                                      }
                                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0d0d0d] dark:bg-white text-white dark:text-[#0d0d0d] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <Play className="w-3.5 h-3.5 fill-current" />
                                      <span>Open Live App</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await navigator.clipboard.writeText(
                                            msg.action!.deliveredArtifact!.htmlCode
                                          );
                                          setCopiedArtifactId(msg.id);
                                          setTimeout(
                                            () => setCopiedArtifactId(null),
                                            1500
                                          );
                                        } catch {
                                          // Clipboard unavailable
                                        }
                                      }}
                                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-black/[0.1] dark:border-white/[0.12] text-xs font-medium text-[#0d0d0d] dark:text-[#ececec] flex items-center gap-1.5 cursor-pointer"
                                    >
                                      {copiedArtifactId === msg.id ? (
                                        <>
                                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                                          <span>Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3.5 h-3.5" />
                                          <span>Copy Code</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {(isThinking || (streamingReply && streamingReply.isStreaming)) && (
                <div className="w-full flex items-start gap-3">
                  <RobotMascot variant="avatar" className="w-7 h-7 shrink-0 mt-0.5" />

                  <div className="flex-1 min-w-0 space-y-2.5">
                    {streamingReply?.generatedImage && (
                      <GeneratedImageCard
                        image={streamingReply.generatedImage}
                        onZoom={setZoomedImage}
                      />
                    )}

                    {hasStreamingText ? (
                      <MarkdownMessage
                        content={streamingReply!.text}
                        showCursor={true}
                        onZoomImage={setZoomedImage}
                      />
                    ) : (
                      <div className="flex items-center gap-2 pt-1 text-sm text-slate-600 dark:text-cyan-300">
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>
                          {processingSteps[processingSteps.length - 1]?.label ||
                            'Thinking…'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {/* Cosmic Floating Pill Composer */}
      <div className="shrink-0 bg-transparent px-3 sm:px-6 pt-1.5 pb-2.5 transition-colors">
        <div className="max-w-3xl mx-auto space-y-2">
          {quotaError && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-200">
                  {quotaError.scope === 'daily'
                    ? `Daily Limit Reached (${quotaError.dailyUsed ?? quotaError.used}/${quotaError.dailyLimit ?? quotaError.limit})`
                    : `Monthly Quota Reached (${quotaError.monthlyUsed ?? quotaError.used}/${quotaError.monthlyLimit ?? quotaError.limit})`}
                </p>
                <p className="text-xs text-amber-700/90 dark:text-amber-300/90 mt-0.5">
                  {quotaError.error}
                  {quotaError.resetAt ? ` (Resets ${quotaError.resetAt})` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onOpenUpgrade && (
                  <button
                    type="button"
                    onClick={() => {
                      onDismissQuotaError?.();
                      onOpenUpgrade();
                    }}
                    className="min-h-[34px] px-3 py-1 rounded-xl bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>{quotaError.activePlan === 'free' ? 'Upgrade' : 'Renew / Upgrade'}</span>
                  </button>
                )}
                {onDismissQuotaError && (
                  <button
                    type="button"
                    onClick={onDismissQuotaError}
                    aria-label="Dismiss limit notice"
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-amber-600 dark:text-amber-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />

          <form
            onSubmit={handleSubmit}
            className="relative w-full rounded-3xl cosmic-glass border border-slate-200/90 dark:border-blue-400/25 focus-within:border-cyan-400/60 shadow-[0_8px_28px_rgba(3,8,28,0.16)] dark:shadow-[0_10px_34px_rgba(3,8,28,0.55)] px-2.5 py-2 transition-all"
          >
            {/* Active Attachment or Active Tool Indicator Inside Pill */}
            {(attachedImage || composerMode !== 'chat' || isTranscribing || voiceError) && (
              <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
                {attachedImage && (
                  <div className="relative inline-flex items-center gap-2 rounded-xl cosmic-card p-1 pr-2">
                    <img
                      src={attachedImage.dataUrl}
                      alt={attachedImage.name || 'Attachment'}
                      className="w-9 h-9 rounded-lg object-cover"
                    />
                    <span className="text-xs text-slate-700 dark:text-slate-200 max-w-[140px] truncate">
                      {attachedImage.name || 'Image'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachedImage(null)}
                      aria-label="Remove attached image"
                      className="w-5 h-5 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {composerMode === 'image' && (
                  <button
                    type="button"
                    onClick={() => onChangeComposerMode('chat')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-medium cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>Create image</span>
                    <X className="w-3 h-3" />
                  </button>
                )}

                {composerMode === 'deep' && (
                  <button
                    type="button"
                    onClick={() => onChangeComposerMode('chat')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-500 text-white text-xs font-medium cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Deep reasoning</span>
                    <X className="w-3 h-3" />
                  </button>
                )}

                {isTranscribing && (
                  <span className="text-xs text-slate-500 dark:text-cyan-300 flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Transcribing voice…</span>
                  </span>
                )}

                {voiceError && !isListening && !isTranscribing && (
                  <span className="text-xs text-rose-500 truncate">
                    {voiceError}
                  </span>
                )}
              </div>
            )}

            <div className="flex items-end gap-1.5">
              {/* Left: + Attachment & Tools Menu */}
              <div ref={plusMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setPlusMenuOpen((v) => !v)}
                  aria-label="Open attachments and tools"
                  aria-expanded={plusMenuOpen}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-slate-600 dark:text-slate-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                >
                  <Plus
                    className={`w-5 h-5 transition-transform duration-150 ${
                      plusMenuOpen ? 'rotate-45' : ''
                    }`}
                  />
                </button>

                {plusMenuOpen && (
                  <div className="absolute left-0 bottom-full mb-3 w-64 rounded-2xl cosmic-card cosmic-card-glow p-1.5 z-50 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl text-[13px] text-slate-900 dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer"
                    >
                      <ImageIcon className="w-4 h-4 text-blue-500 dark:text-cyan-400" />
                      <span>Upload photo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        cameraInputRef.current?.click();
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl text-[13px] text-slate-900 dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4 text-blue-500 dark:text-cyan-400" />
                      <span>Capture camera photo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        onChangeComposerMode(
                          composerMode === 'image' ? 'chat' : 'image'
                        );
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl text-[13px] text-slate-900 dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <ImagePlus className="w-4 h-4 text-blue-500 dark:text-cyan-400" />
                        <span>Create image</span>
                      </span>
                      {composerMode === 'image' && (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        onChangeComposerMode(
                          composerMode === 'deep' ? 'chat' : 'deep'
                        );
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl text-[13px] text-slate-900 dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <Sparkles className="w-4 h-4 text-violet-500 dark:text-violet-400" />
                        <span>Deep reasoning</span>
                      </span>
                      {composerMode === 'deep' && (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      )}
                    </button>

                    {onOpenAppControl && (
                      <button
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          onOpenAppControl();
                        }}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl text-[13px] text-slate-900 dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Smartphone className="w-4 h-4 text-blue-500 dark:text-cyan-400" />
                        <span>58-App Actions</span>
                      </button>
                    )}

                    {onOpenLiveVoice && (
                      <button
                        type="button"
                        disabled={featureKillSwitch?.liveVoiceMode === false}
                        onClick={() => {
                          setPlusMenuOpen(false);
                          onOpenLiveVoice();
                        }}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl text-[13px] text-slate-900 dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                      >
                        <AudioLines className="w-4 h-4 text-blue-500 dark:text-cyan-400" />
                        <span>Live voice mode</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (autoSpeak) stopSpeaking();
                        setAutoSpeak((v) => !v);
                        setPlusMenuOpen(false);
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl text-[13px] text-slate-900 dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        {autoSpeak ? (
                          <Volume2 className="w-4 h-4 text-emerald-500" />
                        ) : (
                          <VolumeX className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                        )}
                        <span>Auto-read replies</span>
                      </span>
                      {autoSpeak && (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Center: Auto-Expanding Textarea */}
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (!isListening) {
                    lastInputViaVoiceRef.current = false;
                  }
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  isListening
                    ? 'Listening… speak now'
                    : composerMode === 'image'
                      ? 'Describe the image to generate…'
                      : 'Message AI Memory Pass'
                }
                className="flex-1 min-w-0 bg-transparent px-1 py-2 text-[15px] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-400 focus:outline-none resize-none [field-sizing:content] min-h-[40px] max-h-40 leading-relaxed"
              />

              {/* Right: Voice Mic + Circular Send / Stop Button */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleVoiceToggle}
                  disabled={isThinking || isTranscribing}
                  aria-label={
                    isListening
                      ? 'Stop voice input'
                      : 'Voice input'
                  }
                  title={isListening ? 'Listening… tap to stop' : 'Dictate'}
                  className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full transition-all cursor-pointer disabled:opacity-45 ${
                    isListening
                      ? 'bg-emerald-500 text-white animate-pulse'
                      : 'text-slate-600 dark:text-slate-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]'
                  }`}
                >
                  {isListening ? (
                    <Mic className="w-4 h-4" />
                  ) : (
                    <MicOff className="w-4 h-4" />
                  )}
                </button>

                {isThinking && onStopGenerating ? (
                  <button
                    type="button"
                    onClick={onStopGenerating}
                    aria-label="Stop generating"
                    title="Stop generating"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-gradient-to-r from-rose-600 to-rose-500 text-white hover:opacity-90 transition-opacity cursor-pointer shadow-md"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </button>
                ) : canSend ? (
                  <button
                    type="submit"
                    aria-label="Send message"
                    title="Send"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 text-white hover:brightness-110 transition-all cursor-pointer shadow-[0_4px_16px_rgba(37,99,235,0.4)]"
                  >
                    <ArrowUp className="w-4 h-4 stroke-[2.5]" />
                  </button>
                ) : onOpenLiveVoice && featureKillSwitch?.liveVoiceMode !== false ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (isListening) {
                        recognitionRef.current?.stop();
                        if (mediaRecorderRef.current?.state === 'recording') {
                          mediaRecorderRef.current.stop();
                        }
                        setIsListening(false);
                      }
                      stopSpeaking();
                      onOpenLiveVoice();
                    }}
                    aria-label="Start Live Voice"
                    title="Live voice conversation"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 text-white hover:brightness-110 transition-all cursor-pointer shadow-[0_4px_16px_rgba(37,99,235,0.35)]"
                  >
                    <AudioLines className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled
                    aria-label="Send message"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-black/15 dark:bg-white/15 text-white/70 dark:text-slate-400 cursor-not-allowed"
                  >
                    <ArrowUp className="w-4 h-4 stroke-[2.5]" />
                  </button>
                )}
              </div>
            </div>
          </form>

          <p className="text-center text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
            AI Memory Pass can make mistakes. Unsaved chats are never stored.
          </p>
        </div>
      </div>

      {/* Generated Image Lightbox */}
      {zoomedImage && (
        <div
          onClick={() => setZoomedImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl w-full cosmic-card cosmic-card-glow rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-blue-400/15">
              <p className="text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                {zoomedImage.prompt}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={zoomedImage.dataUrl}
                  download={`ai-memory-pass-${Date.now()}.png`}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 hover:brightness-110"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setZoomedImage(null)}
                  aria-label="Close image preview"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-2 sm:p-4 flex items-center justify-center bg-black/60 max-h-[82dvh]">
              <img
                src={zoomedImage.dataUrl}
                alt={zoomedImage.prompt}
                referrerPolicy="no-referrer"
                className="max-h-[76dvh] w-auto max-w-full rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Live Delivered App Preview Modal */}
      {previewArtifact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6 bg-black/65 backdrop-blur-sm">
          <div className="w-full max-w-4xl h-[88dvh] cosmic-card cosmic-card-glow rounded-2xl flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-blue-400/15 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {previewArtifact.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {previewArtifact.appType} · Live Preview
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewArtifact.lovableUrl && (
                  <a
                    href={previewArtifact.lovableUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-900 dark:text-white flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open in Lovable</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewArtifact(null)}
                  aria-label="Close live app preview"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <iframe
              title={previewArtifact.title}
              srcDoc={previewArtifact.htmlCode}
              sandbox="allow-scripts allow-forms"
              className="flex-1 w-full bg-white border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
};
