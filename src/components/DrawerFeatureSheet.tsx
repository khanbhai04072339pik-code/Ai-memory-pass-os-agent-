import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  X,
  Copy,
  Check,
  Plus,
  Trash2,
  Sun,
  Moon,
  Volume2,
  Square,
  RefreshCw,
  Database,
  Search,
  Pencil,
  Loader2,
} from 'lucide-react';
import { apiUrl, fetchWithFirebaseAuth, safeParseJsonResponse } from '../lib/apiClient';
import {
  auth,
  getFirestoreHealthSnapshot,
  verifyFirestoreConnection,
  type FirestoreHealthSnapshot,
} from '../lib/firebase';
import type { ThemeMode } from '../lib/theme';
import {
  DEFAULT_VOICE_ID,
  NATURAL_VOICE_REGISTRY,
  VOICE_CATEGORIES,
  type VoiceProfile,
} from '../lib/voiceRegistry';
import {
  type ActiveDrawerSheet,
  type AgentSettings,
  type CodeSnippet,
  type FeatureKillSwitchConfig,
  type HisabEntry,
  type NoteEntry,
} from '../types';

interface DrawerFeatureSheetProps {
  activeSheet: Exclude<
    ActiveDrawerSheet,
    'upgrade' | 'alarms' | 'activity-history'
  >;
  displayMode?: 'modal' | 'screen';
  focusSection?: 'voice' | 'theme' | null;
  featureKillSwitch?: FeatureKillSwitchConfig;
  onClose: () => void;
  theme: ThemeMode;
  onSetTheme: (mode: ThemeMode) => void;
  codeSnippets: CodeSnippet[];
  onAddCode: (item: { title: string; language: string; code: string }) => Promise<void>;
  onDeleteCode: (id: string) => Promise<void>;
  hisabEntries: HisabEntry[];
  onAddHisab: (item: {
    title: string;
    amount: number;
    type: 'expense' | 'income';
    category: string;
  }) => Promise<void>;
  onDeleteHisab: (id: string) => Promise<void>;
  notes: NoteEntry[];
  onAddNote: (item: { title: string; content: string }) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  settings: AgentSettings;
  onUpdateSettings: (next: AgentSettings) => Promise<void>;
}

const formatINR = (amount: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);

export const DrawerFeatureSheet: React.FC<DrawerFeatureSheetProps> = ({
  activeSheet,
  displayMode = 'modal',
  focusSection = null,
  featureKillSwitch,
  onClose,
  theme,
  onSetTheme,
  codeSnippets,
  onAddCode,
  onDeleteCode,
  hisabEntries,
  onAddHisab,
  onDeleteHisab,
  notes,
  onAddNote,
  onDeleteNote,
  settings,
  onUpdateSettings,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [hisabTab, setHisabTab] = useState<'hisab' | 'notes'>('hisab');
  const [actionError, setActionError] = useState('');
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  const safeCodeSnippets = Array.isArray(codeSnippets) ? codeSnippets : [];
  const safeHisabEntries = Array.isArray(hisabEntries) ? hisabEntries : [];
  const safeNotes = Array.isArray(notes) ? notes : [];

  // Code Vault form & filters
  const [codeTitle, setCodeTitle] = useState('');
  const [codeLang, setCodeLang] = useState('typescript');
  const [codeBody, setCodeBody] = useState('');
  const [showAddCode, setShowAddCode] = useState(false);
  const [editingSnippetId, setEditingSnippetId] = useState<string | null>(null);
  const [replaceOriginalOnEdit, setReplaceOriginalOnEdit] = useState(true);
  const [codeSearchQuery, setCodeSearchQuery] = useState('');
  const [codeLangFilter, setCodeLangFilter] = useState<string>('all');

  // Hisab form & filters
  const [hisabTitle, setHisabTitle] = useState('');
  const [hisabAmount, setHisabAmount] = useState('');
  const [hisabType, setHisabType] = useState<'expense' | 'income'>('expense');
  const [hisabFilter, setHisabFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [hisabSearchQuery, setHisabSearchQuery] = useState('');

  // Notes form & filter
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteSearchQuery, setNoteSearchQuery] = useState('');

  // Voice preview state
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const [loadingPreviewVoiceId, setLoadingPreviewVoiceId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Cloud & Service Health state
  const [firestoreHealth, setFirestoreHealth] = useState<FirestoreHealthSnapshot>(() =>
    getFirestoreHealthSnapshot()
  );
  const [backendHealth, setBackendHealth] = useState<{
    ok: boolean;
    geminiReady: boolean;
    activeSlotMasked: string;
    firebaseAdminReady: boolean;
    error: string | null;
  } | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  const voiceSectionRef = useRef<HTMLDivElement>(null);
  const themeSectionRef = useRef<HTMLDivElement>(null);

  const runHealthDiagnostics = async () => {
    setIsCheckingHealth(true);
    try {
      const [fsRes, apiRes] = await Promise.all([
        verifyFirestoreConnection(),
        fetch(apiUrl('/api/health'))
          .then(async (r) => {
            const parsed = await safeParseJsonResponse<{
              ok?: boolean;
              geminiEnvConfigured?: boolean;
              healthyKeySlots?: number;
              activeSlotMasked?: string;
              firebaseAdminReady?: boolean;
              error?: string;
            }>(r, '/api/health');
            const d = parsed.data || {};
            return {
              ok: Boolean(parsed.ok && d.ok),
              geminiReady: Boolean(d.geminiEnvConfigured || Number(d.healthyKeySlots || 0) > 0),
              activeSlotMasked: String(d.activeSlotMasked || (parsed.ok ? 'Not configured' : 'Offline')),
              firebaseAdminReady: Boolean(d.firebaseAdminReady),
              error: parsed.ok ? null : String(parsed.errorMessage || `HTTP ${r.status}`),
            };
          })
          .catch((e) => ({
            ok: false,
            geminiReady: false,
            activeSlotMasked: 'Offline',
            firebaseAdminReady: false,
            error: e instanceof Error ? e.message : 'Backend unreachable',
          })),
      ]);
      setFirestoreHealth(fsRes);
      setBackendHealth(apiRes);
    } finally {
      setIsCheckingHealth(false);
    }
  };

  const stopVoicePreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      previewAudioRef.current = null;
    }
    setPreviewingVoiceId(null);
    setLoadingPreviewVoiceId(null);
  };

  useEffect(() => {
    setActionError('');
    setEditingSnippetId(null);
    setReplaceOriginalOnEdit(true);
    setCodeSearchQuery('');
    setCodeLangFilter('all');
    setHisabFilter('all');
    setHisabSearchQuery('');
    setNoteSearchQuery('');
    if (activeSheet !== 'agent-settings') {
      stopVoicePreview();
    } else {
      void runHealthDiagnostics();
      if (focusSection) {
        const targetRef =
          focusSection === 'voice' ? voiceSectionRef : themeSectionRef;
        window.setTimeout(() => {
          targetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 160);
      }
    }
    return () => {
      stopVoicePreview();
    };
  }, [activeSheet, focusSection]);

  const handlePreviewVoice = async (voice: VoiceProfile) => {
    if (previewingVoiceId === voice.id || loadingPreviewVoiceId === voice.id) {
      stopVoicePreview();
      return;
    }
    stopVoicePreview();
    setLoadingPreviewVoiceId(voice.id);
    setActionError('');
    try {
      const res = await fetchWithFirebaseAuth('/api/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: voice.sampleLine,
          targetLanguage: 'Auto',
          voiceId: voice.id,
        }),
      });
      const parsed = await safeParseJsonResponse<{
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      }>(res, '/api/tts');
      if (!parsed.ok || !parsed.data?.audioBase64) {
        throw new Error(parsed.errorMessage || 'Voice preview failed.');
      }
      const data = parsed.data;
      const audio = new Audio(
        `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
      );
      previewAudioRef.current = audio;
      setLoadingPreviewVoiceId(null);
      setPreviewingVoiceId(voice.id);
      audio.onended = () => {
        previewAudioRef.current = null;
        setPreviewingVoiceId(null);
      };
      audio.onerror = () => {
        previewAudioRef.current = null;
        setPreviewingVoiceId(null);
      };
      await audio.play();
    } catch (err) {
      setLoadingPreviewVoiceId(null);
      setActionError(err instanceof Error ? err.message : 'Unable to preview voice.');
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const sheetTitle: Record<
    Exclude<
      ActiveDrawerSheet,
      'upgrade' | 'alarms' | 'activity-history' | null
    >,
    string
  > = {
    'code-vault': 'Code Vault',
    'hisab-notes': 'Auto-Hisab & Personal Notes',
    'agent-settings': 'Voice, Appearance & Cloud Health',
  };

  const totalSpent = safeHisabEntries
    .filter((e) => e.type === 'expense')
    .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
  const totalIncome = safeHisabEntries
    .filter((e) => e.type === 'income')
    .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
  const netBalance = totalIncome - totalSpent;

  const runGuardedSettingsUpdate = async (next: AgentSettings, key: string) => {
    if (busyActionKey) return;
    setBusyActionKey(key);
    setActionError('');
    try {
      await onUpdateSettings(next);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to save settings to cloud.'
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const availableLanguages = Array.from(
    new Set(
      safeCodeSnippets
        .map((s) => (s.language || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );

  const filteredCodeSnippets = safeCodeSnippets.filter((snippet) => {
    const langMatch =
      codeLangFilter === 'all' ||
      (snippet.language || '').trim().toLowerCase() === codeLangFilter;
    if (!langMatch) return false;
    const q = codeSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (snippet.title || '').toLowerCase().includes(q) ||
      (snippet.language || '').toLowerCase().includes(q) ||
      (snippet.code || '').toLowerCase().includes(q)
    );
  });

  const filteredHisabEntries = safeHisabEntries.filter((entry) => {
    const typeMatch = hisabFilter === 'all' || entry.type === hisabFilter;
    if (!typeMatch) return false;
    const q = hisabSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (entry.title || '').toLowerCase().includes(q) ||
      (entry.category || '').toLowerCase().includes(q)
    );
  });

  const filteredNotes = safeNotes.filter((note) => {
    const q = noteSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (note.title || '').toLowerCase().includes(q) ||
      (note.content || '').toLowerCase().includes(q)
    );
  });

  const isScreenMode = displayMode === 'screen';

  const sheetBody = activeSheet ? (
    <div
      className={
        isScreenMode
          ? 'flex-1 min-h-0 flex flex-col w-full max-w-4xl mx-auto px-3 sm:px-6 py-4 overflow-hidden'
          : 'relative z-10 w-full max-w-2xl max-h-[88dvh] flex flex-col cosmic-card cosmic-card-glow rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl'
      }
    >
      <div
        className={
          isScreenMode
            ? 'pb-3.5 border-b border-slate-200/80 dark:border-blue-400/15 flex items-center justify-between gap-3 shrink-0'
            : 'px-5 py-4 border-b border-slate-200/80 dark:border-blue-400/15 flex items-center justify-between gap-3 shrink-0'
        }
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {isScreenMode && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl cosmic-card text-slate-600 dark:text-slate-300 hover:border-cyan-400/50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
            {sheetTitle[activeSheet]}
          </h2>
        </div>

        {!isScreenMode && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <div
        className={
          isScreenMode
            ? 'flex-1 overflow-y-auto pt-4 pb-2 space-y-4'
            : 'flex-1 overflow-y-auto p-5 space-y-4'
        }
      >
        {((activeSheet === 'code-vault' && featureKillSwitch?.codeVault === false) ||
          (activeSheet === 'hisab-notes' && featureKillSwitch?.autoHisab === false)) && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/30 p-3 text-xs text-amber-800 dark:text-amber-200">
            This module is temporarily paused by the administrator. Existing encrypted items remain read-only.
          </div>
        )}

        {actionError && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3 text-xs text-rose-700 dark:text-rose-300">
            {actionError}
          </div>
        )}

        {/* CODE VAULT */}
        {activeSheet === 'code-vault' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {safeCodeSnippets.length} snippets · Synced to Firestore
              </p>
              <button
                type="button"
                onClick={() => {
                  if (showAddCode) {
                    setShowAddCode(false);
                    setEditingSnippetId(null);
                  } else {
                    setEditingSnippetId(null);
                    setCodeTitle('');
                    setCodeLang('typescript');
                    setCodeBody('');
                    setShowAddCode(true);
                  }
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold shadow-sm hover:opacity-95 flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showAddCode ? 'Close Form' : 'New Snippet'}</span>
              </button>
            </div>

            {showAddCode && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (busyActionKey || !codeTitle.trim() || !codeBody.trim()) return;
                  setBusyActionKey('add-code');
                  setActionError('');
                  try {
                    await onAddCode({
                      title: codeTitle.trim(),
                      language: codeLang,
                      code: codeBody,
                    });
                    if (editingSnippetId && replaceOriginalOnEdit) {
                      await onDeleteCode(editingSnippetId);
                    }
                    setEditingSnippetId(null);
                    setReplaceOriginalOnEdit(true);
                    setCodeTitle('');
                    setCodeBody('');
                    setShowAddCode(false);
                  } catch (err) {
                    setActionError(err instanceof Error ? err.message : 'Failed to save snippet.');
                  } finally {
                    setBusyActionKey(null);
                  }
                }}
                className="rounded-2xl cosmic-card cosmic-card-glow p-4 space-y-3"
              >
                {editingSnippetId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-blue-500/10 border border-blue-400/25 px-3 py-2 text-xs text-blue-700 dark:text-cyan-300">
                    <span className="font-medium">
                      Editing snippet (saves updated copy to Cloud Code Vault)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSnippetId(null);
                        setCodeTitle('');
                        setCodeBody('');
                        setShowAddCode(false);
                      }}
                      className="text-[11px] font-semibold underline cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={codeTitle}
                    onChange={(e) => setCodeTitle(e.target.value)}
                    placeholder="Snippet title"
                    className="sm:col-span-2 rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                  <select
                    value={codeLang}
                    onChange={(e) => setCodeLang(e.target.value)}
                    className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    <option value="typescript">TypeScript</option>
                    <option value="javascript">JavaScript</option>
                    <option value="python">Python</option>
                    <option value="kotlin">Kotlin</option>
                    <option value="sql">SQL</option>
                  </select>
                </div>
                <textarea
                  rows={4}
                  value={codeBody}
                  onChange={(e) => setCodeBody(e.target.value)}
                  placeholder="Paste code snippet..."
                  className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 px-3 py-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                {editingSnippetId && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={replaceOriginalOnEdit}
                      onChange={(e) => setReplaceOriginalOnEdit(e.target.checked)}
                      className="h-4 w-4 rounded accent-cyan-500 cursor-pointer"
                    />
                    <span>Replace original snippet after saving</span>
                  </label>
                )}
                <button
                  type="submit"
                  disabled={busyActionKey === 'add-code'}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold hover:opacity-95 cursor-pointer disabled:opacity-60"
                >
                  {busyActionKey === 'add-code'
                    ? 'Saving…'
                    : editingSnippetId
                      ? replaceOriginalOnEdit
                        ? 'Save Updated Snippet'
                        : 'Save as New Snippet'
                      : 'Save to Cloud Code Vault'}
                </button>
              </form>
            )}

            {safeCodeSnippets.length > 0 && (
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={codeSearchQuery}
                    onChange={(e) => setCodeSearchQuery(e.target.value)}
                    placeholder="Search snippets by title, language, or code..."
                    className="w-full min-h-[40px] pl-10 pr-3 rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                {availableLanguages.length > 1 && (
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl cosmic-card overflow-x-auto max-w-full">
                    {(['all', ...availableLanguages] as string[]).map((lang) => {
                      const active = codeLangFilter === lang;
                      return (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setCodeLangFilter(lang)}
                          className={`min-h-[34px] px-3 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            active
                              ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {lang === 'all' ? 'All Languages' : lang}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {safeCodeSnippets.length === 0 ? (
              <div className="rounded-2xl cosmic-card p-8 text-center">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Your Code Vault is empty. Save snippets via chat or click New Snippet.
                </p>
              </div>
            ) : filteredCodeSnippets.length === 0 ? (
              <div className="rounded-2xl cosmic-card p-8 text-center">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  No snippets match your search or language filter.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCodeSnippets.map((snippet) => (
                  <div
                    key={snippet.id}
                    className="rounded-2xl cosmic-card overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-slate-200/80 dark:border-blue-400/10 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {snippet.title}
                        </p>
                        <p className="text-xs font-mono text-blue-600 dark:text-cyan-300">
                          {snippet.language}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSnippetId(snippet.id);
                            setReplaceOriginalOnEdit(true);
                            setCodeTitle(snippet.title);
                            setCodeLang(snippet.language || 'typescript');
                            setCodeBody(snippet.code);
                            setShowAddCode(true);
                          }}
                          aria-label="Edit snippet"
                          title="Edit / Load into editor"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-cyan-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy(snippet.id, snippet.code)}
                          aria-label="Copy code"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer"
                        >
                          {copiedId === snippet.id ? (
                            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyActionKey === `del-code-${snippet.id}`}
                          onClick={async () => {
                            if (busyActionKey) return;
                            setBusyActionKey(`del-code-${snippet.id}`);
                            setActionError('');
                            try {
                              await onDeleteCode(snippet.id);
                              if (editingSnippetId === snippet.id) {
                                setEditingSnippetId(null);
                              }
                            } catch (err) {
                              setActionError(
                                err instanceof Error ? err.message : 'Failed to delete snippet.'
                              );
                            } finally {
                              setBusyActionKey(null);
                            }
                          }}
                          aria-label="Delete snippet"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <pre className="p-4 text-xs font-mono bg-slate-900/[0.03] dark:bg-[#050816]/60 text-slate-800 dark:text-slate-200 overflow-x-auto leading-relaxed">
                      <code>{snippet.code}</code>
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </>
        )}


        {/* AUTO-HISAB & PERSONAL NOTES */}
        {activeSheet === 'hisab-notes' && (
          <>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl cosmic-card">
              <button
                type="button"
                onClick={() => setHisabTab('hisab')}
                className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  hisabTab === 'hisab'
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Auto-Hisab (₹)
              </button>
              <button
                type="button"
                onClick={() => setHisabTab('notes')}
                className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  hisabTab === 'notes'
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Personal Notes ({safeNotes.length})
              </button>
            </div>

            {hisabTab === 'hisab' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-2xl cosmic-card p-3.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Income</p>
                    <p className="mt-1 font-mono tabular-nums text-base sm:text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatINR(totalIncome)}
                    </p>
                  </div>
                  <div className="rounded-2xl cosmic-card p-3.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Spent</p>
                    <p className="mt-1 font-mono tabular-nums text-base sm:text-lg font-semibold text-rose-600 dark:text-rose-400">
                      {formatINR(totalSpent)}
                    </p>
                  </div>
                  <div className="rounded-2xl cosmic-card cosmic-card-glow p-3.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Net</p>
                    <p className="mt-1 font-mono tabular-nums text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {formatINR(netBalance)}
                    </p>
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const amt = Number(hisabAmount);
                    if (busyActionKey || !hisabTitle.trim() || !amt || amt <= 0) return;
                    setBusyActionKey('add-hisab');
                    setActionError('');
                    try {
                      await onAddHisab({
                        title: hisabTitle.trim(),
                        amount: amt,
                        type: hisabType,
                        category: hisabType === 'income' ? 'Income' : 'Daily Spend',
                      });
                      setHisabTitle('');
                      setHisabAmount('');
                    } catch (err) {
                      setActionError(
                        err instanceof Error
                          ? err.message
                          : 'Failed to save Auto-Hisab entry to Firestore.'
                      );
                    } finally {
                      setBusyActionKey(null);
                    }
                  }}
                  className="rounded-2xl cosmic-card p-3.5 flex flex-col sm:flex-row gap-2.5"
                >
                  <input
                    type="text"
                    value={hisabTitle}
                    onChange={(e) => setHisabTitle(e.target.value)}
                    placeholder="Description (e.g. Auto & Chai)"
                    className="flex-1 rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      value={hisabAmount}
                      onChange={(e) => setHisabAmount(e.target.value)}
                      placeholder="₹ Amount"
                      className="w-28 rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 px-3 py-2.5 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                    />
                    <select
                      value={hisabType}
                      onChange={(e) =>
                        setHisabType(e.target.value as 'expense' | 'income')
                      }
                      className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 px-2.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                    >
                      <option value="expense">Expense</option>
                      <option value="income">Income</option>
                    </select>
                    <button
                      type="submit"
                      disabled={busyActionKey === 'add-hisab'}
                      className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold hover:opacity-95 cursor-pointer shrink-0 disabled:opacity-60"
                    >
                      {busyActionKey === 'add-hisab' ? '…' : 'Add'}
                    </button>
                  </div>
                </form>

                {safeHisabEntries.length > 0 && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={hisabSearchQuery}
                        onChange={(e) => setHisabSearchQuery(e.target.value)}
                        placeholder="Search ledger entries..."
                        className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                    <div className="inline-flex items-center gap-1 p-1 rounded-xl cosmic-card">
                      {(['all', 'income', 'expense'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setHisabFilter(f)}
                          className={`min-h-[34px] px-3 py-1 rounded-lg text-[11px] font-medium capitalize transition-colors whitespace-nowrap cursor-pointer ${
                            hisabFilter === f
                              ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {safeHisabEntries.length === 0 ? (
                  <div className="rounded-2xl cosmic-card p-8 text-center">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      No ledger entries yet. Log expenses manually or via voice/chat.
                    </p>
                  </div>
                ) : filteredHisabEntries.length === 0 ? (
                  <div className="rounded-2xl cosmic-card p-8 text-center">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      No Auto-Hisab entries match your filter.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200/80 dark:divide-blue-400/10 rounded-2xl cosmic-card">
                    {filteredHisabEntries.map((entry) => (
                      <div
                        key={entry.id}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {entry.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {entry.category} ·{' '}
                            {new Date(entry.createdAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                            })}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`font-mono tabular-nums text-sm font-semibold ${
                              entry.type === 'income'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {entry.type === 'income' ? '+' : '-'}
                            {formatINR(entry.amount)}
                          </span>
                          <button
                            type="button"
                            disabled={busyActionKey === `del-hisab-${entry.id}`}
                            onClick={async () => {
                              if (busyActionKey) return;
                              setBusyActionKey(`del-hisab-${entry.id}`);
                              setActionError('');
                              try {
                                await onDeleteHisab(entry.id);
                              } catch (err) {
                                setActionError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Failed to delete Auto-Hisab entry.'
                                );
                              } finally {
                                setBusyActionKey(null);
                              }
                            }}
                            aria-label="Delete entry"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (busyActionKey || (!noteTitle.trim() && !noteContent.trim())) return;
                    setBusyActionKey('add-note');
                    setActionError('');
                    try {
                      await onAddNote({
                        title: noteTitle.trim() || 'Quick Note',
                        content: noteContent.trim() || noteTitle.trim(),
                      });
                      setNoteTitle('');
                      setNoteContent('');
                    } catch (err) {
                      setActionError(
                        err instanceof Error
                          ? err.message
                          : 'Failed to save note to Firestore.'
                      );
                    } finally {
                      setBusyActionKey(null);
                    }
                  }}
                  className="rounded-2xl cosmic-card p-3.5 space-y-2.5"
                >
                  <input
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note title..."
                    className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                  <textarea
                    rows={2}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Write your note..."
                    className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500 resize-none"
                  />
                  <button
                    type="submit"
                    disabled={busyActionKey === 'add-note'}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold hover:opacity-95 cursor-pointer disabled:opacity-60"
                  >
                    {busyActionKey === 'add-note' ? 'Saving…' : 'Save Note'}
                  </button>
                </form>

                {safeNotes.length > 0 && (
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={noteSearchQuery}
                      onChange={(e) => setNoteSearchQuery(e.target.value)}
                      placeholder="Search personal notes..."
                      className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                )}

                {safeNotes.length === 0 ? (
                  <div className="rounded-2xl cosmic-card p-8 text-center">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      No personal notes yet.
                    </p>
                  </div>
                ) : filteredNotes.length === 0 ? (
                  <div className="rounded-2xl cosmic-card p-8 text-center">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      No notes match your search.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredNotes.map((note) => (
                      <div
                        key={note.id}
                        className="rounded-2xl cosmic-card p-4 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {note.title}
                          </p>
                          <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 leading-relaxed whitespace-pre-wrap">
                            {note.content}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyActionKey === `del-note-${note.id}`}
                          onClick={async () => {
                            if (busyActionKey) return;
                            setBusyActionKey(`del-note-${note.id}`);
                            setActionError('');
                            try {
                              await onDeleteNote(note.id);
                            } catch (err) {
                              setActionError(
                                err instanceof Error
                                  ? err.message
                                  : 'Failed to delete note from Firestore.'
                              );
                            } finally {
                              setBusyActionKey(null);
                            }
                          }}
                          aria-label="Delete note"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* AGENT STATUS & SETTINGS */}
        {activeSheet === 'agent-settings' && (
          <div className="space-y-5">
            {/* Appearance Theme (Light / Cosmic Dark) */}
            <div
              ref={themeSectionRef}
              className={`rounded-2xl cosmic-card p-4 space-y-3 transition-all ${
                focusSection === 'theme' ? 'cosmic-card-glow ring-2 ring-cyan-400/35' : ''
              }`}
            >
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Screen Appearance
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Switch between Clean Daylight and Cosmic Dark mode.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15">
                <button
                  type="button"
                  onClick={() => onSetTheme('light')}
                  className={`min-h-[40px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    theme === 'light'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetTheme('dark')}
                  className={`min-h-[40px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    theme === 'dark'
                      ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Cosmic Dark</span>
                </button>
              </div>
            </div>

            {/* Live Cloud Diagnostics */}
            <div className="rounded-2xl cosmic-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Firebase, Firestore &amp; Backend Health
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Every chat, note, Auto-Hisab entry, code snippet, and voice alarm syncs automatically to Firebase &amp; Firestore.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isCheckingHealth}
                  onClick={() => void runHealthDiagnostics()}
                  className="min-h-[36px] px-3 py-1 rounded-lg cosmic-card text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isCheckingHealth ? 'animate-spin' : ''}`} />
                  <span>Check</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15 px-3 py-2">
                  <p className="text-slate-500 dark:text-slate-400">Firebase Auth</p>
                  <p className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                    {auth.currentUser ? 'Signed In (Verified)' : 'Signed Out'}
                  </p>
                </div>
                <div className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15 px-3 py-2">
                  <p className="text-slate-500 dark:text-slate-400">Cloud Firestore</p>
                  <p
                    className={`font-semibold mt-0.5 truncate ${
                      firestoreHealth.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {firestoreHealth.ok
                      ? `Connected (${firestoreHealth.latencyMs ?? 1}ms)`
                      : firestoreHealth.error || 'Checking…'}
                  </p>
                </div>
                <div className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15 px-3 py-2">
                  <p className="text-slate-500 dark:text-slate-400">Gemini AI Backend</p>
                  <p
                    className={`font-semibold mt-0.5 truncate ${
                      backendHealth?.ok && backendHealth?.geminiReady
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {backendHealth
                      ? backendHealth.ok
                        ? backendHealth.geminiReady
                          ? `Online (${backendHealth.activeSlotMasked})`
                          : 'Online · Key Needed'
                        : backendHealth.error || 'Offline'
                      : 'Checking…'}
                  </p>
                </div>
              </div>
            </div>

            {/* Voice Language */}
            <div
              ref={voiceSectionRef}
              className={`rounded-2xl cosmic-card p-4 space-y-3 transition-all ${
                focusSection === 'voice' ? 'cosmic-card-glow ring-2 ring-cyan-400/35' : ''
              }`}
            >
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Voice &amp; Command Language
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Configures speech recognition locale and AI reply language.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15">
                {(
                  [
                    { id: 'hinglish', label: 'Hinglish' },
                    { id: 'hi-IN', label: 'हिन्दी' },
                    { id: 'en-IN', label: 'English (IN)' },
                  ] as const
                ).map((lang) => (
                  <button
                    key={lang.id}
                    type="button"
                    disabled={busyActionKey === 'settings-lang'}
                    onClick={() =>
                      void runGuardedSettingsUpdate(
                        {
                          ...settings,
                          voiceLanguage: lang.id,
                        },
                        'settings-lang'
                      )
                    }
                    className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                      settings.voiceLanguage === lang.id
                        ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Multi-Voice Natural Gemini TTS Registry */}
            <div className="rounded-2xl cosmic-card p-4 space-y-4">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Natural AI Voice ({NATURAL_VOICE_REGISTRY.length} Voices)
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Choose an expressive voice for Live Voice Mode &amp; spoken replies. Synced to your cloud profile.
                </p>
              </div>

              <div className="space-y-4">
                {VOICE_CATEGORIES.map((category) => {
                  const voicesInCategory = NATURAL_VOICE_REGISTRY.filter(
                    (v) => v.category === category
                  );
                  return (
                    <div key={category} className="space-y-2">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {category}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {voicesInCategory.map((voice) => {
                          const isSelected =
                            (settings.preferredVoice || DEFAULT_VOICE_ID) === voice.id;
                          const isPreviewing = previewingVoiceId === voice.id;
                          const isLoadingPreview = loadingPreviewVoiceId === voice.id;

                          return (
                            <div
                              key={voice.id}
                              className={`rounded-xl border p-3 flex items-start justify-between gap-2 transition-colors ${
                                isSelected
                                  ? 'bg-blue-500/10 border-cyan-400/50 shadow-[0_0_16px_rgba(34,211,238,0.14)]'
                                  : 'bg-white dark:bg-[#070b18] border-slate-200 dark:border-blue-400/15'
                              }`}
                            >
                              <button
                                type="button"
                                disabled={busyActionKey === 'settings-voice'}
                                onClick={() =>
                                  void runGuardedSettingsUpdate(
                                    {
                                      ...settings,
                                      preferredVoice: voice.id,
                                    },
                                    'settings-voice'
                                  )
                                }
                                className="min-w-0 flex-1 text-left cursor-pointer disabled:opacity-60"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {voice.name}
                                  </span>
                                  {isSelected && (
                                    <Check className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {voice.gender} · {voice.accent}
                                </p>
                                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-snug">
                                  {voice.description}
                                </p>
                              </button>

                              <button
                                type="button"
                                onClick={() => void handlePreviewVoice(voice)}
                                aria-label={isPreviewing ? `Stop ${voice.name} preview` : `Preview ${voice.name}`}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg cosmic-card text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                {isLoadingPreview ? (
                                  <Loader2 className="w-3 h-3 animate-spin text-cyan-500" />
                                ) : isPreviewing ? (
                                  <>
                                    <Square className="w-3 h-3 fill-current text-rose-500" />
                                    <span>Stop</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="w-3 h-3 text-cyan-500" />
                                    <span>Test</span>
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  ) : null;

  if (isScreenMode) {
    return sheetBody;
  }

  return (
    <AnimatePresence>
      {activeSheet && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 dark:bg-black/75 backdrop-blur-sm"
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
            {sheetBody}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
