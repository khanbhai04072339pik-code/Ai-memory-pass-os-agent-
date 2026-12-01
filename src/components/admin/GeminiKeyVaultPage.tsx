import React, { useMemo, useState } from 'react';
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
  RotateCw,
  Search,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { isValidGeminiKeyFormat, parseBulkApiKeysInput } from '../../lib/keyVaultFallback';
import type { KeyVaultPersistenceInfo, ServerKeySlotSummary } from '../../types';

export interface KeyVaultActionResult {
  ok?: boolean;
  error?: string;
  note?: string;
  offlineFallback?: boolean;
  addedCount?: number;
  updatedCount?: number;
  rejectedCount?: number;
  testResult?: { ok: boolean; latencyMs: number; message: string };
}

export type KeyVaultActionPayload = {
  action: 'add' | 'bulk_add' | 'activate' | 'toggle' | 'remove' | 'test' | 'reset' | 'rotate_next';
  label?: string;
  apiKey?: string;
  keys?: Array<{ apiKey: string; label?: string }>;
  slotId?: string;
  activateImmediately?: boolean;
};

interface GeminiKeyVaultPageProps {
  slots: ServerKeySlotSummary[];
  activeSlotId: string | null;
  isBusy: boolean;
  persistence?: KeyVaultPersistenceInfo | null;
  onRefresh?: () => Promise<void> | void;
  onAction: (payload: KeyVaultActionPayload) => Promise<KeyVaultActionResult | void>;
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
  slots = [],
  activeSlotId,
  isBusy,
  persistence,
  onRefresh,
  onAction,
}) => {
  const safeSlots = Array.isArray(slots) ? slots : [];
  const [labelInput, setLabelInput] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [showKeyText, setShowKeyText] = useState(false);
  const [activateOnAdd, setActivateOnAdd] = useState(false);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkKeysText, setBulkKeysText] = useState('');
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [queueSearch, setQueueSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'healthy' | 'cooldown' | 'exhausted'>('all');

  const [testingSlotId, setTestingSlotId] = useState<string | null>(null);
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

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

  const activeSlot = safeSlots.find((s) => s.id === activeSlotId || s.isActive) || null;
  const healthyCount = safeSlots.filter((s) => s.enabled && s.status === 'healthy').length;
  const cooldownCount = safeSlots.filter((s) => s.enabled && s.status === 'cooldown').length;
  const exhaustedOrPausedCount = safeSlots.filter(
    (s) => !s.enabled || s.status === 'exhausted' || s.status === 'unconfigured'
  ).length;
  const totalRequests = safeSlots.reduce((sum, s) => sum + (s.requestCount || 0), 0);

  const bulkPreview = useMemo(
    () => parseBulkApiKeysInput(bulkKeysText, safeSlots.length),
    [bulkKeysText, safeSlots.length]
  );

  const filteredSlots = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return safeSlots.filter((slot) => {
      if (statusFilter === 'healthy' && !(slot.enabled && slot.status === 'healthy')) return false;
      if (statusFilter === 'cooldown' && !(slot.enabled && slot.status === 'cooldown')) return false;
      if (
        statusFilter === 'exhausted' &&
        slot.enabled &&
        slot.status !== 'exhausted' &&
        slot.status !== 'unconfigured'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        slot.label.toLowerCase().includes(q) ||
        slot.maskedKey.toLowerCase().includes(q) ||
        slot.id.toLowerCase().includes(q) ||
        slot.status.toLowerCase().includes(q)
      );
    });
  }, [safeSlots, queueSearch, statusFilter]);

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const cleanKey = keyInput.trim();
    if (!isValidGeminiKeyFormat(cleanKey)) {
      setVaultBanner({
        ok: false,
        message: 'Enter a valid Gemini API key (e.g. AIza… or AQ…, minimum 20 characters, no spaces).',
      });
      return;
    }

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
      message:
        res?.note ||
        (res?.offlineFallback
          ? 'Backend unavailable — key securely encrypted and saved to Firestore + local backup so it will sync automatically.'
          : 'Key saved to encrypted server vault & synced to Firestore cloud backup.'),
    });
    setLabelInput('');
    setKeyInput('');
    setActivateOnAdd(false);
  };

  const handleBulkAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const { entries, invalidLines, duplicateInPasteCount } = bulkPreview;
    if (entries.length === 0) {
      setVaultBanner({
        ok: false,
        message:
          invalidLines.length > 0
            ? `No valid Gemini keys found (${invalidLines.length} invalid line(s)). Keys should be AIza… or AQ… with at least 20 characters.`
            : 'Paste at least one valid Gemini API key.',
      });
      return;
    }

    setVaultBanner(null);
    const chunkSize = 200;
    let totalAdded = 0;
    let totalUpdated = 0;
    let totalRejected = invalidLines.length;
    let savedOffline = false;
    let firstError = '';

    try {
      for (let start = 0; start < entries.length; start += chunkSize) {
        const chunk = entries.slice(start, start + chunkSize);
        const batchNumber = Math.floor(start / chunkSize) + 1;
        const totalBatches = Math.ceil(entries.length / chunkSize);
        setBulkProgress(
          totalBatches > 1
            ? `Importing batch ${batchNumber}/${totalBatches} (${chunk.length} keys)…`
            : `Importing ${chunk.length} key(s) cleanly…`
        );
        const res = await onAction({
          action: 'bulk_add',
          keys: chunk,
        });
        if (!res || res.ok === false) {
          firstError = res?.error || 'Bulk import batch failed.';
          break;
        }
        totalAdded += res.addedCount ?? chunk.length;
        totalUpdated += res.updatedCount ?? 0;
        totalRejected += res.rejectedCount ?? 0;
        if (res.offlineFallback) savedOffline = true;
      }
    } finally {
      setBulkProgress(null);
    }

    if (firstError && totalAdded === 0 && totalUpdated === 0) {
      setVaultBanner({
        ok: false,
        message: firstError,
      });
      return;
    }

    if (invalidLines.length > 0) {
      setBulkKeysText(invalidLines.join('\n'));
    } else {
      setBulkKeysText('');
      setBulkOpen(false);
    }

    const parts: string[] = [];
    if (totalAdded > 0) parts.push(`${totalAdded} added`);
    if (totalUpdated > 0) parts.push(`${totalUpdated} refreshed`);
    if (duplicateInPasteCount > 0) parts.push(`${duplicateInPasteCount} duplicate(s) merged`);
    if (totalRejected > 0) parts.push(`${totalRejected} invalid skipped`);

    setVaultBanner({
      ok: true,
      message: savedOffline
        ? `Vault saved offline to encrypted Firestore + local fallback (${parts.join(', ')}). Will auto-sync when backend reconnects.`
        : `Bulk import complete: ${parts.join(', ')}. All keys are safely preserved & encrypted.`,
    });
  };

  const handleRowAction = async (payload: KeyVaultActionPayload) => {
    if (isBusy || (payload.slotId && busySlotId === payload.slotId)) return;
    if (payload.slotId) setBusySlotId(payload.slotId);
    setVaultBanner(null);
    try {
      const res = await onAction(payload);
      if (payload.action === 'remove') {
        setConfirmRemoveId(null);
      }
      if (res && res.ok === false) {
        setVaultBanner({
          ok: false,
          message: res.error || `Failed to run ${payload.action} on key slot.`,
        });
      } else if (res?.note) {
        setVaultBanner({ ok: true, message: res.note });
      }
    } finally {
      setBusySlotId(null);
    }
  };

  const handleTestSlot = async (slot: ServerKeySlotSummary) => {
    if (isBusy || testingSlotId === slot.id) return;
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
      } else if (res && res.ok === false) {
        setTestBanner({
          ok: false,
          label: slot.label,
          message: res.error || 'Key validation request failed.',
          latencyMs: 0,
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
            {safeSlots.length}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Append-only pool (supports 200+ keys)
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Pool Health Breakdown</span>
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400">
            {healthyCount}{' '}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">healthy</span>
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono">
            {cooldownCount} cooldown · {exhaustedOrPausedCount} paused/exhausted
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
            AES-256 disk + Firestore + local backup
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
                persistence?.offlineMode
                  ? 'text-amber-700 dark:text-amber-300'
                  : persistence?.cloudBackupSynced
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-300'
              }
            >
              {persistence?.offlineMode
                ? `Saved in Firestore & Encrypted Local Fallback (${persistence.pendingOfflineCount || 0} pending sync)`
                : persistence?.cloudBackupSynced
                  ? 'Synced to Firestore (adminVault/geminiKeys)'
                  : 'Encrypted local + Firestore backup ready'}
            </span>
          </span>
          <span className="text-slate-600 dark:text-slate-300 font-mono">
            Env Keys: {persistence?.envSlotsCount ?? safeSlots.filter((s) => s.source === 'env').length} · Admin Vault Keys:{' '}
            {persistence?.adminSlotsCount ?? safeSlots.filter((s) => s.source === 'admin').length}
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
          <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          <span>429/quota errors auto-switch sequentially &amp; recover after 90s</span>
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
            {testBanner.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>
              <strong>{testBanner.label}</strong>: {testBanner.message}
              {testBanner.latencyMs > 0 ? ` (${testBanner.latencyMs}ms)` : ''}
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
              Add Gemini API Keys (200+ Key Pool + Sequential Auto-Rotation)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Adding keys always appends/merges without deleting existing slots. Keys are AES-256 encrypted, backed up to Firestore &amp; auto-rotated on quota limits.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setBulkOpen((v) => !v)}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer disabled:opacity-50"
            >
              {bulkOpen ? 'Single Key Form' : 'Bulk Paste (100–200+ Keys)'}
            </button>
            <button
              type="button"
              disabled={isBusy || safeSlots.length < 2}
              onClick={() => void handleRowAction({ action: 'rotate_next' })}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Rotate Next</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleRowAction({ action: 'reset' })}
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
                    minLength={20}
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
                  disabled={isBusy || keyInput.trim().length < 20}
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
              <span>Switch to this new key immediately after adding (existing keys remain in pool)</span>
            </label>
          </form>
        ) : (
          <form onSubmit={handleBulkAdd} className="space-y-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Paste multiple Gemini API keys (one per line, comma-separated, or <code>Label: AIza…</code> — supports 200+ keys at once)
              <textarea
                rows={6}
                value={bulkKeysText}
                onChange={(e) => setBulkKeysText(e.target.value)}
                placeholder={'AIzaSy...\nBackup Account 2: AIzaSy...\nKEY_3=AIzaSy...'}
                className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
              />
            </label>

            {bulkKeysText.trim().length > 0 && (
              <div className="text-xs font-mono text-slate-600 dark:text-slate-300 flex flex-wrap gap-3">
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {bulkPreview.entries.length} valid key(s) detected
                </span>
                {bulkPreview.duplicateInPasteCount > 0 && (
                  <span>· {bulkPreview.duplicateInPasteCount} duplicate(s) collapsed</span>
                )}
                {bulkPreview.invalidLines.length > 0 && (
                  <span className="text-rose-600 dark:text-rose-400">
                    · {bulkPreview.invalidLines.length} invalid line(s)
                  </span>
                )}
              </div>
            )}

            {bulkProgress && (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{bulkProgress}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={isBusy || bulkPreview.entries.length === 0}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>
                Import {bulkPreview.entries.length > 0 ? bulkPreview.entries.length : ''} Key(s) in One Batch
              </span>
            </button>
          </form>
        )}
      </div>

      {/* Configured Key Queue */}
      <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Failover Priority Queue ({safeSlots.length} Keys)
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                Sequential circular rotation switches automatically on quota/errors. Removing a key requires explicit confirmation.
              </p>
            </div>
            {onRefresh && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onRefresh()}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 self-start sm:self-auto"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                <span>Refresh Vault</span>
              </button>
            )}
          </div>

          {safeSlots.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={queueSearch}
                  onChange={(e) => setQueueSearch(e.target.value)}
                  placeholder="Search vault by label, masked key, or status…"
                  className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(['all', 'healthy', 'cooldown', 'exhausted'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusFilter(tab)}
                    className={`min-h-[34px] px-3 py-1 rounded-xl font-semibold capitalize cursor-pointer border ${
                      statusFilter === tab
                        ? 'bg-amber-500 text-white border-amber-500 dark:bg-amber-400 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {tab === 'exhausted' ? 'Exhausted / Paused' : tab}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {safeSlots.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No Gemini API keys configured yet. Add your first key above.
          </div>
        ) : filteredSlots.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No key slots match the current search/filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-700/80 max-h-[680px] overflow-y-auto">
            {filteredSlots.map((slot) => {
              const isCurrentActive = slot.isActive || slot.id === activeSlotId;
              const isTesting = testingSlotId === slot.id;
              const isRowBusy = isBusy || busySlotId === slot.id;
              const isConfirmingRemove = confirmRemoveId === slot.id;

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
                        disabled={isRowBusy}
                        onClick={() => void handleRowAction({ action: 'activate', slotId: slot.id })}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>Activate Now</span>
                      </button>
                    )}

                    {slot.status !== 'unconfigured' && (
                      <button
                        type="button"
                        disabled={isRowBusy || isTesting}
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
                        disabled={isRowBusy}
                        onClick={() => void handleRowAction({ action: 'toggle', slotId: slot.id })}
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

                    {isConfirmingRemove ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => void handleRowAction({ action: 'remove', slotId: slot.id })}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Confirm {slot.source === 'env' ? 'Bypass' : 'Delete'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => setConfirmRemoveId(null)}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isRowBusy}
                        onClick={() => setConfirmRemoveId(slot.id)}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{slot.source === 'env' ? 'Bypass' : 'Remove'}</span>
                      </button>
                    )}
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
