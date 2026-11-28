import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import type { KeyVaultPersistenceInfo, ServerKeySlotSummary } from '../../types';

export interface KeyVaultActionResult {
  ok?: boolean;
  error?: string;
  note?: string;
  testResult?: { ok: boolean; latencyMs: number; message: string };
}

interface GeminiKeyVaultPageProps {
  slots: ServerKeySlotSummary[];
  activeSlotId: string | null;
  isBusy: boolean;
  persistence?: KeyVaultPersistenceInfo | null;
  onAction: (payload: {
    action: 'add' | 'activate' | 'toggle' | 'remove' | 'test' | 'reset';
    label?: string;
    apiKey?: string;
    slotId?: string;
    activateImmediately?: boolean;
  }) => Promise<KeyVaultActionResult | void>;
}

function formatLastUsed(ms?: number): string {
  if (!ms) return 'Never used';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function formatCooldownRemaining(cooldownUntil?: number): string {
  if (!cooldownUntil) return '';
  const secs = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
  return secs > 0 ? `auto-recovers in ${secs}s` : 'recovering…';
}

export const GeminiKeyVaultPage: React.FC<GeminiKeyVaultPageProps> = ({
  slots,
  activeSlotId,
  isBusy,
  persistence,
  onAction,
}) => {
  const [labelInput, setLabelInput] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [showKeyText, setShowKeyText] = useState(false);
  const [activateOnAdd, setActivateOnAdd] = useState(false);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkKeysText, setBulkKeysText] = useState('');
  const [testingSlotId, setTestingSlotId] = useState<string | null>(null);
  const [testBanner, setTestBanner] = useState<{
    ok: boolean;
    label: string;
    message: string;
    latencyMs: number;
  } | null>(null);
  const [vaultBanner, setVaultBanner] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const activeSlot = slots.find((s) => s.id === activeSlotId || s.isActive) || null;
  const healthyCount = slots.filter((s) => s.enabled && s.status === 'healthy').length;
  const totalRequests = slots.reduce((sum, s) => sum + (s.requestCount || 0), 0);

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = keyInput.trim();
    if (!cleanKey) return;
    setVaultBanner(null);
    const res = await onAction({
      action: 'add',
      label: labelInput.trim() || undefined,
      apiKey: cleanKey,
      activateImmediately: activateOnAdd,
    });
    if (res && res.ok === false) {
      setVaultBanner({
        ok: false,
        message: res.error || 'Could not add this API key. Check the format and try again.',
      });
      return;
    }
    setVaultBanner({
      ok: true,
      message: res?.note || 'Key saved to encrypted server vault & synced to Firestore cloud backup.',
    });
    setLabelInput('');
    setKeyInput('');
    setActivateOnAdd(false);
  };

  const handleBulkAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = bulkKeysText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 16);
    if (lines.length === 0) return;

    setVaultBanner(null);
    const baseCount = slots.length;
    let addedCount = 0;
    const failedLines: string[] = [];
    let lastErr = '';

    for (let i = 0; i < lines.length; i += 1) {
      const res = await onAction({
        action: 'add',
        label: `Vault Key #${baseCount + i + 1}`,
        apiKey: lines[i],
        activateImmediately: false,
      });
      if (res && res.ok === false) {
        failedLines.push(lines[i]);
        lastErr = res.error || lastErr;
      } else {
        addedCount += 1;
      }
    }

    if (failedLines.length === 0) {
      setBulkKeysText('');
      setBulkOpen(false);
      setVaultBanner({
        ok: true,
        message: `Added ${addedCount} of ${lines.length} Gemini key(s) & synced encrypted cloud backup.`,
      });
    } else {
      setBulkKeysText(failedLines.join('\n'));
      setVaultBanner({
        ok: false,
        message: `Added ${addedCount} of ${lines.length} key(s). ${failedLines.length} failed${lastErr ? `: ${lastErr}` : '.'}`,
      });
    }
  };

  const handleTestSlot = async (slot: ServerKeySlotSummary) => {
    setTestingSlotId(slot.id);
    setTestBanner(null);
    try {
      const res = await onAction({ action: 'test', slotId: slot.id });
      if (res && res.testResult) {
        setTestBanner({
          ok: res.testResult.ok,
          label: slot.label,
          message: res.testResult.message,
          latencyMs: res.testResult.latencyMs,
        });
      }
    } finally {
      setTestingSlotId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Currently Active Key</span>
            <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2.5 text-base font-semibold text-slate-900 dark:text-white truncate">
            {activeSlot ? activeSlot.label : 'None Configured'}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-600 dark:text-slate-300 truncate">
            {activeSlot ? activeSlot.maskedKey : 'Add a key below'}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Total Keys in Vault</span>
            <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {slots.length}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Unlimited backup slots supported
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Healthy Standby Keys</span>
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400">
            {healthyCount}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            90s auto-recovery + instant failover
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Total Routed Calls</span>
            <Activity className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {totalRequests.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            AES-256 disk + Firestore encrypted backup
          </p>
        </div>
      </div>

      {/* Vault Persistence & Encrypted Cloud Backup Health Strip */}
      <div className="rounded-2xl bg-slate-50 dark:bg-[#0F1520] border border-slate-200 dark:border-slate-700/80 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
            <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Cloud Backup:{' '}
            <span
              className={
                persistence?.cloudBackupSynced
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-300'
              }
            >
              {persistence?.cloudBackupSynced
                ? 'Synced to Firestore (adminVault/geminiKeys)'
                : 'Auto-sync ready'}
            </span>
          </span>
          <span className="text-slate-600 dark:text-slate-300 font-mono">
            Env Keys: {persistence?.envSlotsCount ?? slots.filter((s) => s.source === 'env').length} · Admin Vault Keys:{' '}
            {persistence?.adminSlotsCount ?? slots.filter((s) => s.source === 'admin').length}
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
          <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          <span>Temp 429 quota limits auto-recover after 90s cooldown</span>
        </span>
      </div>

      {vaultBanner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3 ${
            vaultBanner.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {vaultBanner.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{vaultBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setVaultBanner(null)}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {testBanner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3 ${
            testBanner.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              <strong>{testBanner.label}</strong>: {testBanner.message} ({testBanner.latencyMs}ms)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTestBanner(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Add Gemini Keys Panel */}
      <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700/80 pb-4">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
              Add Gemini API Keys (Unlimited Pool + Auto-Failover)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Add AIza… or AQ… Gemini API keys. Keys are AES-256 encrypted, backed up to Firestore, and auto-switched on quota errors.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBulkOpen((v) => !v)}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              {bulkOpen ? 'Single Key Form' : 'Bulk Paste Keys'}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onAction({ action: 'reset' })}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Reset Cooldowns</span>
            </button>
          </div>
        </div>

        {!bulkOpen ? (
          <form onSubmit={handleAddSingle} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <label className="md:col-span-4 block text-xs font-medium text-slate-700 dark:text-slate-200">
                Key Label / Account Note
                <input
                  type="text"
                  maxLength={60}
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  placeholder="e.g. Zeeshan Key #2 (Paid)"
                  className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500 dark:focus:border-amber-400"
                />
              </label>

              <label className="md:col-span-5 block text-xs font-medium text-slate-700 dark:text-slate-200">
                Gemini API Key (AIza… / AQ…)
                <div className="relative mt-1.5">
                  <input
                    type={showKeyText ? 'text' : 'password'}
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                    placeholder="AIzaSy..."
                    required
                    minLength={16}
                    className="w-full min-h-[42px] pl-3.5 pr-10 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500 dark:focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeyText((v) => !v)}
                    aria-label={showKeyText ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                  >
                    {showKeyText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={isBusy || keyInput.trim().length < 16}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Add Key</span>
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={activateOnAdd}
                onChange={(e) => setActivateOnAdd(e.target.checked)}
                className="w-4 h-4 rounded accent-amber-500 cursor-pointer"
              />
              <span>Switch to this new key immediately after adding (replace current active slot)</span>
            </label>
          </form>
        ) : (
          <form onSubmit={handleBulkAdd} className="space-y-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Paste multiple Gemini API keys (one key per line)
              <textarea
                rows={4}
                value={bulkKeysText}
                onChange={(e) => setBulkKeysText(e.target.value)}
                placeholder={'AIzaSy...\nAIzaSy...\nAIzaSy...'}
                className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
              />
            </label>
            <button
              type="submit"
              disabled={isBusy || !bulkKeysText.trim()}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Import All Keys to Vault</span>
            </button>
          </form>
        )}
      </div>

      {/* Configured Key Queue */}
      <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Failover Priority Queue ({slots.length} Keys)
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Click <strong>Activate Now</strong> to switch immediately before exhaustion, or <strong>Remove / Bypass</strong> to drop a key and promote the next slot.
            </p>
          </div>
        </div>

        {slots.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No Gemini API keys configured yet. Add your first key above.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-700/80">
            {slots.map((slot) => {
              const isCurrentActive = slot.isActive || slot.id === activeSlotId;
              const isTesting = testingSlotId === slot.id;
              return (
                <div
                  key={slot.id}
                  className={`p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                    isCurrentActive
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/25'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                        #{slot.priority}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {slot.label}
                      </span>
                      {isCurrentActive && (
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          · ACTIVE NOW
                        </span>
                      )}
                      {!slot.enabled && (
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          · PAUSED
                        </span>
                      )}
                      {slot.enabled && slot.status === 'cooldown' && (
                        <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 uppercase">
                          · COOLDOWN{' '}
                          {slot.cooldownUntil
                            ? `(${formatCooldownRemaining(slot.cooldownUntil)})`
                            : ''}
                        </span>
                      )}
                      {slot.enabled && slot.status !== 'healthy' && slot.status !== 'cooldown' && (
                        <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 uppercase">
                          · {slot.status}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-100">
                        {slot.maskedKey}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{slot.source === 'env' ? 'Environment Secret' : 'Admin Vault (Encrypted)'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{slot.requestCount} calls</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{slot.errorCount} errors</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatLastUsed(slot.lastUsedAt)}</span>
                    </div>

                    {slot.lastError && (
                      <p className="text-xs text-rose-700 dark:text-rose-300 font-mono break-all">
                        Last error: {slot.lastError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isCurrentActive && slot.status !== 'unconfigured' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onAction({ action: 'activate', slotId: slot.id })}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>Activate Now</span>
                      </button>
                    )}

                    {slot.status !== 'unconfigured' && (
                      <button
                        type="button"
                        disabled={isBusy || isTesting}
                        onClick={() => void handleTestSlot(slot)}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isTesting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        )}
                        <span>Test Key</span>
                      </button>
                    )}

                    {slot.status !== 'unconfigured' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onAction({ action: 'toggle', slotId: slot.id })}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {slot.enabled ? (
                          <>
                            <Pause className="w-3.5 h-3.5" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Resume</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onAction({ action: 'remove', slotId: slot.id })}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{slot.source === 'env' ? 'Bypass' : 'Remove'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
