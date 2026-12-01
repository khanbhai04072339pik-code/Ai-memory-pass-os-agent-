import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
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
import { fetchWithFirebaseAuth, safeParseJsonResponse } from '../lib/apiClient';
import type { CallLogEntry } from '../types';

interface CallSecretaryModalProps {
  isOpen: boolean;
  displayMode?: 'modal' | 'screen';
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
  displayMode = 'modal',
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
  const [riskFilter, setRiskFilter] = useState<'all' | 'scam' | 'suspicious' | 'safe'>('all');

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
      const parsed = await safeParseJsonResponse<{
        error?: string;
        fullTranscript?: string;
        riskLevel?: 'safe' | 'suspicious' | 'scam';
        fraudIndicators?: unknown[];
        summary?: string;
        callerLabel?: string;
        secretaryReply?: string;
      }>(res, '/api/calls/screen');
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.errorMessage || 'Call screening failed.');
      }
      const data = parsed.data;

      setLiveTranscript(data.fullTranscript || '');
      setLiveRisk(data.riskLevel || 'safe');
      setLiveIndicators(
        Array.isArray(data.fraudIndicators)
          ? data.fraudIndicators.map((x) => String(x))
          : []
      );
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

  const [isToggling, setIsToggling] = useState(false);
  const [isSavingToVault, setIsSavingToVault] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const safeCallLogs = Array.isArray(callLogs) ? callLogs : [];

  const handleSaveToVault = async () => {
    if (!liveTranscript || isSavingToVault) return;
    setError('');
    setIsSavingToVault(true);
    try {
      await onSaveScreenedCall({
        callerNumber: callerNumber.trim() || 'Unknown Number',
        callerLabel: liveLabel || 'Unknown Caller',
        riskLevel: liveRisk || 'safe',
        fraudIndicators: Array.isArray(liveIndicators) ? liveIndicators : [],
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
    } finally {
      setIsSavingToVault(false);
    }
  };

  const handleToggleSecretarySafe = async () => {
    if (isToggling) return;
    setError('');
    setIsToggling(true);
    try {
      await onToggleCallSecretary(!callSecretaryEnabled);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update Call Secretary setting.'
      );
    } finally {
      setIsToggling(false);
    }
  };

  const handleDeleteLogSafe = async (id: string) => {
    if (deletingId) return;
    setError('');
    setDeletingId(id);
    try {
      await onDeleteCallLog(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete call log.');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredCallLogs = safeCallLogs.filter((log) =>
    riskFilter === 'all' ? true : log.riskLevel === riskFilter
  );

  const panelBody = (
    <div
      className={
        displayMode === 'screen'
          ? 'flex-1 flex flex-col min-h-0 w-full max-w-4xl mx-auto'
          : 'relative z-10 w-full max-w-2xl max-h-[90dvh] flex flex-col cosmic-card cosmic-card-glow rounded-t-3xl sm:rounded-2xl overflow-hidden'
      }
    >
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-blue-400/15 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {displayMode === 'screen' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to Chat"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl cosmic-card text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            <PhoneIncoming className="w-5 h-5 text-cyan-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                AI Call Secretary &amp; Fraud Shield
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
                <Lock className="w-3 h-3 text-emerald-500 shrink-0" />
                <span>AES-256 Encrypted Transcripts · Auto-Scam Detection</span>
              </p>
            </div>
          </div>
        </div>
        {displayMode === 'modal' && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Call Secretary"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
        {error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Background Auto-Screen Toggle */}
        <div className="rounded-2xl cosmic-card p-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Screen Unknown Numbers Autonomously
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Answers unsaved callers via CallScreeningService, scans for OTP/KYC/Lottery scams &amp; saves encrypted logs.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={callSecretaryEnabled}
            disabled={isToggling}
            onClick={() => void handleToggleSecretarySafe()}
            className={`w-12 h-7 rounded-full p-1 transition-all cursor-pointer shrink-0 disabled:opacity-60 ${
              callSecretaryEnabled
                ? 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                : 'bg-slate-300 dark:bg-[#1e293b]'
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
          className="rounded-2xl cosmic-card cosmic-card-glow p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Live Unknown Call Screener
            </p>
            <span className="text-[11px] text-cyan-600 dark:text-cyan-400">
              AI speaks &amp; scans in real time
            </span>
          </div>

          <input
            type="text"
            value={callerNumber}
            onChange={(e) => setCallerNumber(e.target.value)}
            placeholder="Unknown caller number (e.g. +91 98XXXXXX10)"
            className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400"
          />

          <div className="flex gap-2">
            <input
              type="text"
              value={callerUtterance}
              onChange={(e) => setCallerUtterance(e.target.value)}
              placeholder="What caller says (e.g. 'Sir bank KYC update ke liye OTP bataiye')"
              className="flex-1 rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-400 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={!callerUtterance.trim() || isScreening}
              className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 hover:brightness-110 disabled:opacity-50 cursor-pointer shrink-0"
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
            <div className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-900 dark:text-white">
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

              <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                {liveTranscript}
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSavingToVault}
                  onClick={() => void handleSaveToVault()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 cursor-pointer disabled:opacity-60"
                >
                  {isSavingToVault ? 'Saving…' : 'Encrypt & Save to Vault'}
                </button>
              </div>
            </div>
          )}
        </form>

        {/* Encrypted Call Logs */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Encrypted Call Logs ({filteredCallLogs.length}/{safeCallLogs.length}) · Kept until you delete
            </p>
            <div className="flex items-center gap-1.5">
              {(['all', 'scam', 'suspicious', 'safe'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setRiskFilter(tier)}
                  className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize cursor-pointer transition-all ${
                    riskFilter === tier
                      ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                      : 'cosmic-card text-slate-600 dark:text-slate-300 hover:border-cyan-400/40'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          {filteredCallLogs.length === 0 ? (
            <div className="rounded-2xl cosmic-card p-6 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {safeCallLogs.length === 0
                  ? 'No screened unknown calls logged yet.'
                  : `No ${riskFilter} call logs found.`}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCallLogs.map((log) => (
                <div
                  key={log.id}
                  className={`rounded-2xl border p-4 space-y-2 ${
                    log.riskLevel === 'scam'
                      ? 'bg-rose-500/10 border-rose-500/35'
                      : log.riskLevel === 'suspicious'
                        ? 'bg-amber-500/10 border-amber-500/35'
                        : 'cosmic-card'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {log.riskLevel === 'safe' ? (
                          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                        )}
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {log.callerLabel} · {log.callerNumber}
                        </p>
                        <span
                          className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md ${
                            log.riskLevel === 'scam'
                              ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                              : log.riskLevel === 'suspicious'
                                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {log.riskLevel}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                        <span>
                          {new Date(log.createdAt).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </span>
                        {log.isEncrypted && (
                          <span className="text-emerald-600 dark:text-emerald-400">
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
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === log.id}
                        onClick={() => void handleDeleteLogSafe(log.id)}
                        aria-label="Delete call log"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {Array.isArray(log.fraudIndicators) && log.fraudIndicators.length > 0 && (
                    <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
                      Flagged Scam Signals: {log.fraudIndicators.join(', ')}
                    </p>
                  )}

                  <p className="text-xs text-slate-700 dark:text-slate-200">
                    {log.summary}
                  </p>

                  <details className="text-xs text-slate-600 dark:text-slate-400">
                    <summary className="cursor-pointer font-medium hover:text-slate-900 dark:hover:text-white">
                      View Full Transcript
                    </summary>
                    <p className="mt-2 whitespace-pre-wrap bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15 rounded-xl p-2.5 text-[11px] leading-relaxed">
                      {log.transcript}
                    </p>
                  </details>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (displayMode === 'screen') {
    return isOpen ? panelBody : null;
  }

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
            className="contents"
          >
            {panelBody}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
