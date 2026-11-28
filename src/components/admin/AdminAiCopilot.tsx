import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Bot,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { apiUrl, getFirebaseAuthHeaders } from '../../lib/apiClient';
import { auth } from '../../lib/firebase';

export interface CopilotProposedAction {
  id: string;
  tool: string;
  title: string;
  summary: string;
  riskLevel: 'read' | 'medium' | 'high';
  requiresConfirmation: boolean;
  params: Record<string, unknown>;
}

interface ActionRuntimeState {
  status: 'pending' | 'executing' | 'executed' | 'cancelled' | 'error';
  resultNote?: string;
}

interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelUsed?: string;
  proposedActions?: CopilotProposedAction[];
  createdAt: number;
}

interface AdminAiCopilotProps {
  isOpen: boolean;
  onClose: () => void;
  adminEmail: string;
  isFounder: boolean;
  snapshot: Record<string, unknown>;
  onExecuteAction: (action: CopilotProposedAction) => Promise<string>;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const STARTER_COMMANDS = [
  'Aaj sabse zyada aur sabse kam token kisne kharch kiya?',
  'Pending UTRs aur verified revenue check karo',
  'Aaj sabhi users ko 2000 token ka offer chalu kar do',
  'Users CSV export karo',
];

function renderInlineFormatting(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 font-mono text-[11px] text-amber-700 dark:text-amber-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const AdminAiCopilot: React.FC<AdminAiCopilotProps> = ({
  isOpen,
  onClose,
  adminEmail,
  isFounder,
  snapshot,
  onExecuteAction,
}) => {
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [actionStates, setActionStates] = useState<Record<string, ActionRuntimeState>>({});
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isListening, setIsListening] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      window.setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }
  }, [isOpen, messages.length, isListening]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  if (!isOpen) return null;

  const runAction = async (action: CopilotProposedAction) => {
    setActionStates((prev) => ({
      ...prev,
      [action.id]: { status: 'executing' },
    }));
    try {
      const note = await onExecuteAction(action);
      setActionStates((prev) => ({
        ...prev,
        [action.id]: { status: 'executed', resultNote: note },
      }));
    } catch (err) {
      setActionStates((prev) => ({
        ...prev,
        [action.id]: {
          status: 'error',
          resultNote: err instanceof Error ? err.message : 'Execution failed.',
        },
      }));
    }
  };

  const handleCancelAction = (actionId: string) => {
    setActionStates((prev) => ({
      ...prev,
      [actionId]: { status: 'cancelled', resultNote: 'Cancelled by Admin.' },
    }));
  };

  const handleSend = async (rawText?: string) => {
    const command = (rawText ?? input).trim();
    if (!command || isSending) return;

    if (!rawText) setInput('');
    setErrorMsg('');

    const userMsg: CopilotMessage = {
      id: `adm_u_${Date.now()}`,
      role: 'user',
      content: command,
      createdAt: Date.now(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setIsSending(true);

    try {
      let headers = await getFirebaseAuthHeaders();
      let res = await fetch(apiUrl('/api/admin/ai-command'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          adminEmail,
          command,
          history: messages.slice(-6).map((m) => ({
            role: m.role,
            content: m.content,
          })),
          snapshot,
        }),
      });

      if ((res.status === 401 || res.status === 403) && auth.currentUser) {
        await auth.currentUser.getIdToken(true);
        headers = await getFirebaseAuthHeaders();
        res = await fetch(apiUrl('/api/admin/ai-command'), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            adminEmail,
            command,
            history: messages.slice(-6).map((m) => ({
              role: m.role,
              content: m.content,
            })),
            snapshot,
          }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Admin AI Copilot request failed.');
      }

      const proposed = Array.isArray(data.proposedActions)
        ? (data.proposedActions as CopilotProposedAction[])
        : [];

      const initialStates: Record<string, ActionRuntimeState> = {};
      for (const act of proposed) {
        initialStates[act.id] = {
          status: act.requiresConfirmation ? 'pending' : 'executing',
        };
      }
      if (Object.keys(initialStates).length > 0) {
        setActionStates((prev) => ({ ...prev, ...initialStates }));
      }

      const assistantMsg: CopilotMessage = {
        id: `adm_a_${Date.now()}`,
        role: 'assistant',
        content: String(data.replyText || 'Done.'),
        modelUsed: typeof data.modelUsed === 'string' ? data.modelUsed : undefined,
        proposedActions: proposed,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, assistantMsg]);

      // Automatically apply safe read/navigation/export actions immediately
      for (const act of proposed) {
        if (!act.requiresConfirmation) {
          void runAction(act);
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach Admin AI Copilot.';
      setErrorMsg(msg);
    } finally {
      setIsSending(false);
    }
  };

  const handleVoiceToggle = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec =
      speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;

    if (!SpeechRec) {
      setErrorMsg('Browser speech recognition is unavailable here. Please type command.');
      return;
    }

    try {
      setErrorMsg('');
      const rec = new SpeechRec();
      rec.lang = 'hi-IN';
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (ev) => {
        let combined = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          combined += ev.results[i]?.[0]?.transcript || '';
          if (i < ev.results.length - 1) combined += ' ';
        }
        if (combined.trim()) {
          setInput(combined.trim());
        }
      };

      rec.onerror = () => {
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      setErrorMsg('Unable to access microphone.');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex justify-end"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Super-Admin AI Command Copilot"
        className="w-full max-w-lg h-full bg-white dark:bg-[#0F1520] border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
      >
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                Admin AI Command Copilot
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isFounder ? 'Founder Full Control' : 'Delegated Admin Mode'} · Live IST Analytics
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setActionStates({});
                  setErrorMsg('');
                }}
                title="Clear Copilot thread"
                aria-label="Clear Copilot thread"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin AI Copilot"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="py-6 space-y-5">
              <div className="rounded-2xl bg-slate-50 dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Natural-Language Admin Console</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Ask about today&apos;s IST token usage, pending UTR verifications, user plans, or command offers, promos, broadcast banners, 58-app switches, and pricing. Changes always show a Confirm card before applying.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                  Quick Commands
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {STARTER_COMMANDS.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => void handleSend(cmd)}
                      className="text-left px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#131A26] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  {isUser ? (
                    <div className="max-w-[85%] rounded-2xl bg-slate-900 dark:bg-amber-400 text-white dark:text-slate-950 px-3.5 py-2.5 text-xs sm:text-[13px] font-medium leading-relaxed">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0 mt-0.5">
                          <Bot className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        </div>
                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                            {msg.content.split('\n').map((line, i) => (
                              <React.Fragment key={i}>
                                {renderInlineFormatting(line)}
                                {i < msg.content.split('\n').length - 1 && <br />}
                              </React.Fragment>
                            ))}
                          </div>
                          {msg.modelUsed && (
                            <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                              {msg.modelUsed}
                            </p>
                          )}
                        </div>
                      </div>

                      {msg.proposedActions && msg.proposedActions.length > 0 && (
                        <div className="pl-9 space-y-2.5">
                          {msg.proposedActions.map((act) => {
                            const state = actionStates[act.id] || {
                              status: act.requiresConfirmation ? 'pending' : 'executed',
                            };
                            return (
                              <div
                                key={act.id}
                                className="rounded-xl bg-slate-50 dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                                        {act.title}
                                      </span>
                                      {act.riskLevel === 'high' && (
                                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                          <AlertTriangle className="w-2.5 h-2.5" />
                                          HIGH
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                      {act.summary}
                                    </p>
                                  </div>
                                </div>

                                {state.status === 'pending' && (
                                  <div className="flex items-center gap-2 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => void runAction(act)}
                                      className="min-h-[34px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                                    >
                                      Confirm &amp; Apply
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCancelAction(act.id)}
                                      className="min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-200/80 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                )}

                                {state.status === 'executing' && (
                                  <div className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Applying to Firestore &amp; backend…</span>
                                  </div>
                                )}

                                {state.status === 'executed' && (
                                  <div className="flex items-start gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                    <span>{state.resultNote || 'Applied successfully.'}</span>
                                  </div>
                                )}

                                {state.status === 'cancelled' && (
                                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                    <XCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>{state.resultNote || 'Cancelled.'}</span>
                                  </div>
                                )}

                                {state.status === 'error' && (
                                  <div className="flex items-start gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                    <span>{state.resultNote || 'Failed to execute.'}</span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {isSending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
              <span>Analyzing live dashboard metrics…</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Bottom Command Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] shrink-0"
        >
          <div className="flex items-end gap-2 rounded-2xl bg-slate-100 dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 px-3 py-2">
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ask stats or command any Admin action…"
              className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-500 dark:placeholder-slate-400 focus:outline-none resize-none max-h-28 py-1.5 leading-relaxed"
            />
            <button
              type="button"
              onClick={handleVoiceToggle}
              aria-label={isListening ? 'Stop listening' : 'Speak Admin command'}
              className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl cursor-pointer shrink-0 transition-colors ${
                isListening
                  ? 'bg-emerald-500 text-white animate-pulse'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {isListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            </button>
            <button
              type="submit"
              disabled={!input.trim() || isSending}
              aria-label="Send Admin command"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 disabled:opacity-40 cursor-pointer shrink-0"
            >
              <ArrowUp className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
