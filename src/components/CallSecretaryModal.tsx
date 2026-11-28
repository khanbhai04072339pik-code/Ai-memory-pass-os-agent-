import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  PhoneIncoming,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  Trash2,
  Lock,
  Loader2,
  Send,
} from 'lucide-react';
import { speakNarration } from '../lib/narrationEngine';
import { fetchWithFirebaseAuth } from '../lib/apiClient';
import type { CallLogEntry } from '../types';

interface CallSecretaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  ownerName: string;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish';
  callSecretaryEnabled: boolean;
  onToggleCallSecretary: (enabled: boolean) => Promise<void>;
  callLogs: CallLogEntry[];
  onSaveScreenedCall: (entry: {
    callerNumber: string;
    callerLabel: string;
    riskLevel: 'safe' | 'suspicious' | 'scam';
    fraudIndicators: string[];
    summary: string;
    transcript: string;
  }) => Promise<void>;
  onDeleteCallLog: (id: string) => Promise<void>;
  onReportScamCall?: (report: {
    callerNumber: string;
    callerLabel: string;
    riskLevel: 'suspicious' | 'scam';
    fraudIndicators: string[];
    summary: string;
  }) => Promise<void>;
}

export const CallSecretaryModal: React.FC<CallSecretaryModalProps> = ({
  isOpen,
  onClose,
  ownerName,
  voiceLanguage,
  callSecretaryEnabled,
  onToggleCallSecretary,
  callLogs,
  onSaveScreenedCall,
  onDeleteCallLog,
  onReportScamCall,
}) => {
  const [callerNumber, setCallerNumber] = useState('+91 98765 43210');
  const [callerUtterance, setCallerUtterance] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [liveRisk, setLiveRisk] = useState<'safe' | 'suspicious' | 'scam' | null>(null);
  const [liveIndicators, setLiveIndicators] = useState<string[]>([]);
  const [liveSummary, setLiveSummary] = useState('');
  const [liveLabel, setLiveLabel] = useState('');
  const [isScreening, setIsScreening] = useState(false);
  const [error, setError] = useState('');

  const handleScreenTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callerUtterance.trim() || isScreening) return;
    setError('');
    setIsScreening(true);

    try {
      const res = await fetchWithFirebaseAuth('/api/calls/screen', {
        method: 'POST',
        body: JSON.stringify({
          callerNumber: callerNumber.trim() || 'Unknown Number',
          callerUtterance: callerUtterance.trim(),
          transcriptSoFar: liveTranscript,
          ownerName,
          voiceLanguage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Call screening failed.');
      }

      setLiveTranscript(data.fullTranscript || '');
      setLiveRisk(data.riskLevel || 'safe');
      setLiveIndicators(Array.isArray(data.fraudIndicators) ? data.fraudIndicators : []);
      setLiveSummary(data.summary || '');
      setLiveLabel(data.callerLabel || 'Unknown Caller');
      setCallerUtterance('');

      if (data.riskLevel === 'scam' || data.riskLevel === 'suspicious') {
        void onReportScamCall?.({
          callerNumber: callerNumber.trim() || 'Unknown Number',
          callerLabel: String(data.callerLabel || 'Suspicious Caller'),
          riskLevel: data.riskLevel,
          fraudIndicators: Array.isArray(data.fraudIndicators)
            ? data.fraudIndicators.map((x: unknown) => String(x))
            : [],
          summary: String(data.summary || 'Suspicious call detected by AI Secretary.'),
        }).catch(() => undefined);
      }

      speakNarration(data.secretaryReply || '', voiceLanguage, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to screen call.');
    } finally {
      setIsScreening(false);
    }
  };

  const handleSaveToVault = async () => {
    if (!liveTranscript) return;
    setError('');
    try {
      await onSaveScreenedCall({
        callerNumber: callerNumber.trim() || 'Unknown Number',
        callerLabel: liveLabel || 'Unknown Caller',
        riskLevel: liveRisk || 'safe',
        fraudIndicators: liveIndicators,
        summary: liveSummary || 'Call screened by AI Secretary.',
        transcript: liveTranscript,
      });
      setLiveTranscript('');
      setLiveRisk(null);
      setLiveIndicators([]);
      setLiveSummary('');
      setLiveLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save encrypted call log.');
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            className="relative z-10 w-full max-w-2xl max-h-[90dvh] flex flex-col bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <PhoneIncoming className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F4F5F7]">
                    AI Call Secretary &amp; Fraud Shield
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9CA3AF] flex items-center gap-1">
                    <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    <span>AES-256 Encrypted Transcripts · Auto-Scam Detection</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Call Secretary"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              {/* Background Auto-Screen Toggle */}
              <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                    Screen Unknown Numbers Autonomously
                  </p>
                  <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5">
                    Answers unsaved callers via CallScreeningService, scans for OTP/KYC/Lottery scams &amp; saves encrypted logs.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={callSecretaryEnabled}
                  onClick={() => void onToggleCallSecretary(!callSecretaryEnabled)}
                  className={`w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                    callSecretaryEnabled
                      ? 'bg-emerald-500'
                      : 'bg-slate-300 dark:bg-[#282E3A]'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      callSecretaryEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Live Call Screening Console */}
              <form
                onSubmit={handleScreenTurn}
                className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                    Live Unknown Call Screener
                  </p>
                  <span className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">
                    AI speaks &amp; scans in real time
                  </span>
                </div>

                <input
                  type="text"
                  value={callerNumber}
                  onChange={(e) => setCallerNumber(e.target.value)}
                  placeholder="Unknown caller number (e.g. +91 98XXXXXX10)"
                  className="w-full rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2 text-sm font-mono text-slate-900 dark:text-[#F4F5F7] focus:outline-none focus:border-amber-500"
                />

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={callerUtterance}
                    onChange={(e) => setCallerUtterance(e.target.value)}
                    placeholder="What caller says (e.g. 'Sir bank KYC update ke liye OTP bataiye')"
                    className="flex-1 rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="submit"
                    disabled={!callerUtterance.trim() || isScreening}
                    className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {isScreening ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Respond</span>
                  </button>
                </div>

                {liveTranscript && (
                  <div className="rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-900 dark:text-[#F4F5F7]">
                        {liveLabel}
                      </span>
                      <span
                        className={`text-xs font-semibold flex items-center gap-1 ${
                          liveRisk === 'scam'
                            ? 'text-rose-600 dark:text-rose-400'
                            : liveRisk === 'suspicious'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {liveRisk === 'scam' || liveRisk === 'suspicious' ? (
                          <ShieldAlert className="w-4 h-4" />
                        ) : (
                          <ShieldCheck className="w-4 h-4" />
                        )}
                        <span>
                          {liveRisk === 'scam'
                            ? 'SCAM DETECTED'
                            : liveRisk === 'suspicious'
                              ? 'SUSPICIOUS'
                              : 'SAFE CALLER'}
                        </span>
                      </span>
                    </div>

                    {liveIndicators.length > 0 && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">
                        Fraud indicators: {liveIndicators.join(', ')}
                      </p>
                    )}

                    <p className="text-xs text-slate-700 dark:text-[#D1D5DB] whitespace-pre-wrap leading-relaxed">
                      {liveTranscript}
                    </p>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleSaveToVault}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 cursor-pointer"
                      >
                        Encrypt &amp; Save to Vault
                      </button>
                    </div>
                  </div>
                )}
              </form>

              {/* Encrypted Call Logs */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-slate-600 dark:text-[#9CA3AF]">
                    Encrypted Call Logs ({callLogs.length}) · Kept until you delete
                  </p>
                </div>

                {callLogs.length === 0 ? (
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-6 text-center">
                    <p className="text-sm text-slate-600 dark:text-[#9CA3AF]">
                      No screened unknown calls logged yet.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {callLogs.map((log) => (
                      <div
                        key={log.id}
                        className={`rounded-2xl border p-4 space-y-2 ${
                          log.riskLevel === 'scam'
                            ? 'bg-rose-50/70 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30'
                            : log.riskLevel === 'suspicious'
                              ? 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30'
                              : 'bg-slate-50 dark:bg-[#13161B] border-slate-200 dark:border-white/[0.08]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {log.riskLevel === 'safe' ? (
                                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                              )}
                              <p className="text-sm font-semibold text-slate-900 dark:text-[#F4F5F7] truncate">
                                {log.callerLabel} · {log.callerNumber}
                              </p>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-0.5 flex items-center gap-1.5">
                              <span>
                                {new Date(log.createdAt).toLocaleString('en-IN', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })}
                              </span>
                              {log.isEncrypted && (
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  · AES-256 Encrypted
                                </span>
                              )}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                speakNarration(log.summary, voiceLanguage, true)
                              }
                              aria-label="Speak call summary"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteCallLog(log.id)}
                              aria-label="Delete call log"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-[#6B7280] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {log.fraudIndicators.length > 0 && (
                          <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
                            Flagged Scam Signals: {log.fraudIndicators.join(', ')}
                          </p>
                        )}

                        <p className="text-xs text-slate-800 dark:text-[#E5E7EB]">
                          {log.summary}
                        </p>

                        <details className="text-xs text-slate-600 dark:text-[#9CA3AF]">
                          <summary className="cursor-pointer font-medium hover:text-slate-900 dark:hover:text-white">
                            View Full Transcript
                          </summary>
                          <p className="mt-2 whitespace-pre-wrap bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.06] rounded-xl p-2.5 text-[11px] leading-relaxed">
                            {log.transcript}
                          </p>
                        </details>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
