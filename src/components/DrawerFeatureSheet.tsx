import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  Copy,
  Check,
  Plus,
  Trash2,
  Send,
  Video,
  Image as ImageIcon,
  Mic,
  ShieldCheck,
  Upload,
  ExternalLink,
  Smartphone,
  Loader2,
  Sun,
  Moon,
  Volume2,
  Square,
  RefreshCw,
  Database,
} from 'lucide-react';
import {
  getBridgeCapabilities,
  openAndroidAccessibilitySettings,
  openAndroidAppDetailsSettings,
  openAndroidBatterySettings,
  openAndroidCallScreeningSettings,
  requestNativeAudioPermission,
  runSafeBridgeSelfTest,
} from '../lib/androidBridge';
import { apiUrl, fetchWithFirebaseAuth } from '../lib/apiClient';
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
  type MediaItem,
  type NoteEntry,
} from '../types';
import { UNIVERSAL_APP_REGISTRY } from '../lib/appRegistry';

interface DrawerFeatureSheetProps {
  activeSheet: Exclude<
    ActiveDrawerSheet,
    'upgrade' | 'app-control' | 'call-shield' | 'alarms'
  >;
  focusSection?: 'voice' | 'android' | 'theme' | null;
  initialMediaQuery?: string;
  featureKillSwitch?: FeatureKillSwitchConfig;
  onClose: () => void;
  onOpenAppControl: () => void;
  theme: ThemeMode;
  onSetTheme: (mode: ThemeMode) => void;
  codeSnippets: CodeSnippet[];
  onAddCode: (item: { title: string; language: string; code: string }) => Promise<void>;
  onDeleteCode: (id: string) => Promise<void>;
  mediaItems: MediaItem[];
  onUploadMedia: (
    file: File,
    title: string,
    summary: string,
    onProgress: (pct: number) => void
  ) => Promise<void>;
  onDeleteMedia: (item: MediaItem) => Promise<void>;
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
  onTriggerCommandFromSheet: (command: string) => void;
}

const formatINR = (amount: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);

export const DrawerFeatureSheet: React.FC<DrawerFeatureSheetProps> = ({
  activeSheet,
  focusSection = null,
  initialMediaQuery = '',
  featureKillSwitch,
  onClose,
  onOpenAppControl,
  theme,
  onSetTheme,
  codeSnippets,
  onAddCode,
  onDeleteCode,
  mediaItems,
  onUploadMedia,
  onDeleteMedia,
  hisabEntries,
  onAddHisab,
  onDeleteHisab,
  notes,
  onAddNote,
  onDeleteNote,
  settings,
  onUpdateSettings,
  onTriggerCommandFromSheet,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [hisabTab, setHisabTab] = useState<'hisab' | 'notes'>('hisab');
  const [actionError, setActionError] = useState('');
  const [mediaFilterQuery, setMediaFilterQuery] = useState(initialMediaQuery);

  // Code Vault form
  const [codeTitle, setCodeTitle] = useState('');
  const [codeLang, setCodeLang] = useState('typescript');
  const [codeBody, setCodeBody] = useState('');
  const [showAddCode, setShowAddCode] = useState(false);

  // Android phone bridge safe test state
  const [isTestingBridge, setIsTestingBridge] = useState(false);
  const [bridgeTestResult, setBridgeTestResult] = useState<{
    ok: boolean;
    channel: string;
    note: string;
  } | null>(null);

  // Media Vault Storage upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaSummary, setMediaSummary] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [showAddMedia, setShowAddMedia] = useState(false);

  // Hisab form
  const [hisabTitle, setHisabTitle] = useState('');
  const [hisabAmount, setHisabAmount] = useState('');
  const [hisabType, setHisabType] = useState<'expense' | 'income'>('expense');

  // Notes form
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');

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
  const androidSectionRef = useRef<HTMLDivElement>(null);
  const themeSectionRef = useRef<HTMLDivElement>(null);

  const runHealthDiagnostics = async () => {
    setIsCheckingHealth(true);
    try {
      const [fsRes, apiRes] = await Promise.all([
        verifyFirestoreConnection(),
        fetch(apiUrl('/api/health'))
          .then(async (r) => {
            const d = await r.json();
            return {
              ok: Boolean(r.ok && d.ok),
              geminiReady: Boolean(d.geminiEnvConfigured || Number(d.healthyKeySlots || 0) > 0),
              activeSlotMasked: String(d.activeSlotMasked || 'Not configured'),
              firebaseAdminReady: Boolean(d.firebaseAdminReady),
              error: r.ok ? null : String(d.error || `HTTP ${r.status}`),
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

  const bridgeCaps = getBridgeCapabilities();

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
    if (activeSheet === 'media-vault') {
      setMediaFilterQuery(initialMediaQuery || '');
    }
  }, [activeSheet, initialMediaQuery]);

  useEffect(() => {
    setActionError('');
    if (activeSheet !== 'agent-settings') {
      stopVoicePreview();
    } else {
      void runHealthDiagnostics();
      if (focusSection) {
        const targetRef =
          focusSection === 'voice'
            ? voiceSectionRef
            : focusSection === 'android'
              ? androidSectionRef
              : themeSectionRef;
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
      const data = await res.json();
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Voice preview failed.');
      }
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
      'upgrade' | 'app-control' | 'call-shield' | 'alarms' | null
    >,
    string
  > = {
    'code-vault': 'Code Vault',
    'media-vault': 'Media Vault',
    'hisab-notes': 'Auto-Hisab & Personal Notes',
    'agent-settings': 'Agent Status & Settings',
  };

  const totalSpent = hisabEntries
    .filter((e) => e.type === 'expense')
    .reduce((acc, e) => acc + e.amount, 0);
  const totalIncome = hisabEntries
    .filter((e) => e.type === 'income')
    .reduce((acc, e) => acc + e.amount, 0);
  const netBalance = totalIncome - totalSpent;

  const activeAppsCount = UNIVERSAL_APP_REGISTRY.filter(
    (item) => settings.enabledApps[item.name] !== false
  ).length;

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
            className="fixed inset-0 bg-black/50 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            className="relative z-10 w-full max-w-2xl max-h-[88dvh] flex flex-col bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F4F5F7]">
                {sheetTitle[activeSheet]}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {((activeSheet === 'code-vault' && featureKillSwitch?.codeVault === false) ||
                (activeSheet === 'media-vault' && featureKillSwitch?.mediaVault === false) ||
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
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-600 dark:text-[#9CA3AF]">
                      {codeSnippets.length} snippets · Synced to Firestore
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAddCode((v) => !v)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#1A1E25] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-900 dark:text-[#F4F5F7] hover:bg-slate-200 dark:hover:bg-[#222731] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{showAddCode ? 'Close Form' : 'New Snippet'}</span>
                    </button>
                  </div>

                  {showAddCode && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!codeTitle.trim() || !codeBody.trim()) return;
                        setActionError('');
                        try {
                          await onAddCode({
                            title: codeTitle.trim(),
                            language: codeLang,
                            code: codeBody,
                          });
                          setCodeTitle('');
                          setCodeBody('');
                          setShowAddCode(false);
                        } catch (err) {
                          setActionError(err instanceof Error ? err.message : 'Failed to save snippet.');
                        }
                      }}
                      className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/10 p-4 space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={codeTitle}
                          onChange={(e) => setCodeTitle(e.target.value)}
                          placeholder="Snippet title"
                          className="sm:col-span-2 rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60"
                        />
                        <select
                          value={codeLang}
                          onChange={(e) => setCodeLang(e.target.value)}
                          className="rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm text-slate-900 dark:text-[#F4F5F7] focus:outline-none"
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
                        className="w-full rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-xs font-mono text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60"
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white cursor-pointer"
                      >
                        Save to Cloud Code Vault
                      </button>
                    </form>
                  )}

                  {codeSnippets.length === 0 ? (
                    <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-8 text-center">
                      <p className="text-sm text-slate-600 dark:text-[#9CA3AF]">
                        Your Code Vault is empty. Save snippets via chat or click New Snippet.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {codeSnippets.map((snippet) => (
                        <div
                          key={snippet.id}
                          className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] overflow-hidden"
                        >
                          <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.06] flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7] truncate">
                                {snippet.title}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-[#9CA3AF]">
                                {snippet.language}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleCopy(snippet.id, snippet.code)}
                                aria-label="Copy code"
                                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer"
                              >
                                {copiedId === snippet.id ? (
                                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Copy className="w-4 h-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteCode(snippet.id)}
                                aria-label="Delete snippet"
                                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 dark:text-[#9CA3AF] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          <pre className="p-4 text-xs font-mono text-slate-800 dark:text-[#D1D5DB] overflow-x-auto leading-relaxed">
                            <code>{snippet.code}</code>
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* MEDIA VAULT */}
              {activeSheet === 'media-vault' && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-600 dark:text-[#9CA3AF]">
                      {mediaItems.length} files · Firebase Storage
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAddMedia((v) => !v)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#1A1E25] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-900 dark:text-[#F4F5F7] hover:bg-slate-200 dark:hover:bg-[#222731] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{showAddMedia ? 'Close Upload' : 'Upload File'}</span>
                    </button>
                  </div>

                  {showAddMedia && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!selectedFile) {
                          setActionError('Choose an image, video, or audio file to upload.');
                          return;
                        }
                        setActionError('');
                        setUploadProgress(0);
                        try {
                          await onUploadMedia(
                            selectedFile,
                            mediaTitle.trim() || selectedFile.name,
                            mediaSummary.trim(),
                            (pct) => setUploadProgress(pct)
                          );
                          setSelectedFile(null);
                          setMediaTitle('');
                          setMediaSummary('');
                          setUploadProgress(null);
                          setShowAddMedia(false);
                        } catch (err) {
                          setUploadProgress(null);
                          setActionError(
                            err instanceof Error ? err.message : 'Firebase Storage upload failed.'
                          );
                        }
                      }}
                      className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/10 p-4 space-y-3"
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,video/*,audio/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          setSelectedFile(file);
                          if (file && !mediaTitle) setMediaTitle(file.name);
                        }}
                        className="block w-full text-xs text-slate-600 dark:text-[#9CA3AF] file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-medium file:bg-slate-200 dark:file:bg-[#1F242D] file:text-slate-900 dark:file:text-[#F4F5F7] hover:file:bg-slate-300 dark:hover:file:bg-[#2A303B] cursor-pointer"
                      />
                      <input
                        type="text"
                        value={mediaTitle}
                        onChange={(e) => setMediaTitle(e.target.value)}
                        placeholder="Title for this media asset"
                        className="w-full rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60"
                      />
                      <input
                        type="text"
                        value={mediaSummary}
                        onChange={(e) => setMediaSummary(e.target.value)}
                        placeholder="Caption / YouTube description notes..."
                        className="w-full rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60"
                      />
                      {uploadProgress !== null && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs text-slate-600 dark:text-[#9CA3AF]">
                            <span>Uploading to Firebase Storage…</span>
                            <span className="font-mono tabular-nums">{uploadProgress}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-amber-500 dark:bg-amber-400 transition-all"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={uploadProgress !== null}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white cursor-pointer disabled:opacity-60 flex items-center gap-2"
                      >
                        {uploadProgress !== null && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Upload to Media Vault</span>
                      </button>
                    </form>
                  )}

                  {mediaItems.length > 0 && (
                    <input
                      type="text"
                      value={mediaFilterQuery}
                      onChange={(e) => setMediaFilterQuery(e.target.value)}
                      placeholder="Filter saved photos & media (title, description)..."
                      className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0D10] border border-slate-200 dark:border-white/10 px-3 py-2 text-xs text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500"
                    />
                  )}

                  {mediaItems.length === 0 ? (
                    <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-8 text-center">
                      <p className="text-sm text-slate-600 dark:text-[#9CA3AF]">
                        No media files uploaded yet. Upload videos, images, or audio to Firebase Storage.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {mediaItems
                        .filter((item) => {
                          const q = mediaFilterQuery.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            item.title.toLowerCase().includes(q) ||
                            item.summary.toLowerCase().includes(q) ||
                            item.mediaType.toLowerCase().includes(q)
                          );
                        })
                        .map((item) => (
                        <div
                          key={item.id}
                          className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#1A1E25] border border-slate-200 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                              {item.mediaType === 'video' ? (
                                <Video className="w-4 h-4 text-amber-600 dark:text-amber-300" />
                              ) : item.mediaType === 'image' ? (
                                <ImageIcon className="w-4 h-4 text-amber-600 dark:text-amber-300" />
                              ) : (
                                <Mic className="w-4 h-4 text-amber-600 dark:text-amber-300" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7] truncate">
                                {item.title}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-[#9CA3AF] mt-0.5">
                                {item.mediaType}
                                {item.sizeBytes
                                  ? ` · ${(item.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                                  : ''}
                              </p>
                              <p className="text-xs text-slate-700 dark:text-[#D1D5DB] mt-1.5 leading-relaxed">
                                {item.summary}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <a
                              href={item.downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="Open stored media"
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white dark:bg-[#1A1E25] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-[#D1D5DB] hover:text-slate-900 dark:hover:text-white"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onTriggerCommandFromSheet(
                                  `Upload "${item.title}" to YouTube with description: ${item.summary}`
                                );
                              }}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#1A1E25] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-900 dark:text-[#F4F5F7] hover:bg-slate-100 dark:hover:bg-[#242A35] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Post via Agent</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteMedia(item)}
                              aria-label="Delete media item"
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-[#9CA3AF] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* AUTO-HISAB & PERSONAL NOTES */}
              {activeSheet === 'hisab-notes' && (
                <>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#161A20] border border-slate-200 dark:border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => setHisabTab('hisab')}
                      className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        hisabTab === 'hisab'
                          ? 'bg-white dark:bg-[#F4F5F7] text-slate-900 dark:text-[#0B0D10] shadow-xs'
                          : 'text-slate-600 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Auto-Hisab (₹)
                    </button>
                    <button
                      type="button"
                      onClick={() => setHisabTab('notes')}
                      className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        hisabTab === 'notes'
                          ? 'bg-white dark:bg-[#F4F5F7] text-slate-900 dark:text-[#0B0D10] shadow-xs'
                          : 'text-slate-600 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Personal Notes ({notes.length})
                    </button>
                  </div>

                  {hisabTab === 'hisab' ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-3.5">
                          <p className="text-xs text-slate-500 dark:text-[#9CA3AF]">Income</p>
                          <p className="mt-1 font-mono tabular-nums text-base sm:text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                            {formatINR(totalIncome)}
                          </p>
                        </div>
                        <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-3.5">
                          <p className="text-xs text-slate-500 dark:text-[#9CA3AF]">Spent</p>
                          <p className="mt-1 font-mono tabular-nums text-base sm:text-lg font-semibold text-rose-600 dark:text-rose-400">
                            {formatINR(totalSpent)}
                          </p>
                        </div>
                        <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-3.5">
                          <p className="text-xs text-slate-500 dark:text-[#9CA3AF]">Net</p>
                          <p className="mt-1 font-mono tabular-nums text-base sm:text-lg font-semibold text-slate-900 dark:text-[#F4F5F7]">
                            {formatINR(netBalance)}
                          </p>
                        </div>
                      </div>

                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const amt = Number(hisabAmount);
                          if (!hisabTitle.trim() || !amt || amt <= 0) return;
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
                          }
                        }}
                        className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-3.5 flex flex-col sm:flex-row gap-2.5"
                      >
                        <input
                          type="text"
                          value={hisabTitle}
                          onChange={(e) => setHisabTitle(e.target.value)}
                          placeholder="Description (e.g. Auto & Chai)"
                          className="flex-1 rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60"
                        />
                        <div className="flex gap-2">
                          <input
                            type="number"
                            inputMode="numeric"
                            value={hisabAmount}
                            onChange={(e) => setHisabAmount(e.target.value)}
                            placeholder="₹ Amount"
                            className="w-28 rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm font-mono text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60"
                          />
                          <select
                            value={hisabType}
                            onChange={(e) =>
                              setHisabType(e.target.value as 'expense' | 'income')
                            }
                            className="rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-2.5 py-2.5 text-xs text-slate-900 dark:text-[#F4F5F7] focus:outline-none"
                          >
                            <option value="expense">Expense</option>
                            <option value="income">Income</option>
                          </select>
                          <button
                            type="submit"
                            className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white cursor-pointer shrink-0"
                          >
                            Add
                          </button>
                        </div>
                      </form>

                      {hisabEntries.length === 0 ? (
                        <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-8 text-center">
                          <p className="text-sm text-slate-600 dark:text-[#9CA3AF]">
                            No ledger entries yet. Log expenses manually or via voice/chat.
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-white/[0.06] rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08]">
                          {hisabEntries.map((entry) => (
                            <div
                              key={entry.id}
                              className="px-4 py-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7] truncate">
                                  {entry.title}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-[#9CA3AF]">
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
                                      : 'text-slate-900 dark:text-[#F4F5F7]'
                                  }`}
                                >
                                  {entry.type === 'income' ? '+' : '-'}
                                  {formatINR(entry.amount)}
                                </span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setActionError('');
                                    try {
                                      await onDeleteHisab(entry.id);
                                    } catch (err) {
                                      setActionError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to delete Auto-Hisab entry.'
                                      );
                                    }
                                  }}
                                  aria-label="Delete entry"
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-[#6B7280] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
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
                          if (!noteTitle.trim() && !noteContent.trim()) return;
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
                          }
                        }}
                        className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-2.5"
                      >
                        <input
                          type="text"
                          value={noteTitle}
                          onChange={(e) => setNoteTitle(e.target.value)}
                          placeholder="Note title..."
                          className="w-full rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60"
                        />
                        <textarea
                          rows={2}
                          value={noteContent}
                          onChange={(e) => setNoteContent(e.target.value)}
                          placeholder="Write your note..."
                          className="w-full rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3 py-2.5 text-sm text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60 resize-none"
                        />
                        <button
                          type="submit"
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white cursor-pointer"
                        >
                          Save Note
                        </button>
                      </form>

                      {notes.length === 0 ? (
                        <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-8 text-center">
                          <p className="text-sm text-slate-600 dark:text-[#9CA3AF]">
                            No personal notes yet.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {notes.map((note) => (
                            <div
                              key={note.id}
                              className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-4 flex items-start justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                                  {note.title}
                                </p>
                                <p className="text-xs text-slate-700 dark:text-[#D1D5DB] mt-1 leading-relaxed">
                                  {note.content}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  setActionError('');
                                  try {
                                    await onDeleteNote(note.id);
                                  } catch (err) {
                                    setActionError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to delete note from Firestore.'
                                    );
                                  }
                                }}
                                aria-label="Delete note"
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-[#6B7280] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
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
                  {/* Appearance Theme (White / Dark) */}
                  <div
                    ref={themeSectionRef}
                    className={`rounded-2xl bg-slate-50 dark:bg-[#13161B] border p-4 space-y-3 transition-all ${
                      focusSection === 'theme'
                        ? 'border-amber-400 ring-2 ring-amber-400/25'
                        : 'border-slate-200 dark:border-white/[0.08]'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                        Screen Appearance
                      </p>
                      <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5">
                        Switch between normal White screen and Dark mode.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => onSetTheme('light')}
                        className={`min-h-[40px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          theme === 'light'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Sun className="w-3.5 h-3.5" />
                        <span>White (Light)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetTheme('dark')}
                        className={`min-h-[40px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          theme === 'dark'
                            ? 'bg-[#222731] text-white shadow-xs'
                            : 'text-slate-600 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Moon className="w-3.5 h-3.5" />
                        <span>Dark</span>
                      </button>
                    </div>
                  </div>

                  {/* Infinite Memory Vault Encryption & Live Cloud Diagnostics */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                        <div>
                          <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                            Firebase, Firestore &amp; Backend Health
                          </p>
                          <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5 leading-relaxed">
                            Every chat, note, Auto-Hisab entry, code snippet, voice alarm, call log, and shared or generated photo auto-saves to Firebase &amp; Firestore.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isCheckingHealth}
                        onClick={() => void runHealthDiagnostics()}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/10 text-[11px] font-medium text-slate-700 dark:text-[#D1D5DB] hover:text-slate-900 dark:hover:text-white flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${isCheckingHealth ? 'animate-spin' : ''}`} />
                        <span>Check</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                      <div className="rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.06] px-3 py-2">
                        <p className="text-slate-500 dark:text-[#9CA3AF]">Firebase Auth</p>
                        <p className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                          {auth.currentUser ? 'Signed In (Verified)' : 'Signed Out'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.06] px-3 py-2">
                        <p className="text-slate-500 dark:text-[#9CA3AF]">Cloud Firestore</p>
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
                      <div className="rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.06] px-3 py-2">
                        <p className="text-slate-500 dark:text-[#9CA3AF]">Gemini AI Backend</p>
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

                  {/* Native Android APK, OEM Permissions & Safe Phone Test Flow */}
                  <div
                    ref={androidSectionRef}
                    className={`rounded-2xl bg-slate-50 dark:bg-[#13161B] border p-4 space-y-4 transition-all ${
                      focusSection === 'android'
                        ? 'border-amber-400 ring-2 ring-amber-400/25'
                        : 'border-slate-200 dark:border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <Smartphone className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                            Android Phone Readiness ({bridgeCaps.platform})
                          </p>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              bridgeCaps.isNativeApk
                                ? bridgeCaps.accessibilityEnabled
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            {bridgeCaps.isNativeApk
                              ? bridgeCaps.accessibilityEnabled
                                ? 'APK Bridge + Accessibility ON'
                                : 'APK Ready · Enable Accessibility'
                              : 'Web / PWA Deep-Link Mode'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-1 leading-relaxed">
                          3-Layer API-Free OS Bridge: 0 third-party app API keys needed. Native APK unlocks hands-free Accessibility typing &amp; clicking; browsers &amp; iOS launch via Universal Deep Links + Clipboard.
                        </p>
                      </div>
                    </div>

                    {/* Permission Shortcuts (Native APK) + Vivo / Samsung / Xiaomi OEM Guide */}
                    <div className="rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.06] p-3 space-y-2.5">
                      <p className="text-xs font-semibold text-slate-800 dark:text-[#F4F5F7]">
                        Phone Permissions &amp; OEM Setup (Vivo / Samsung / Xiaomi)
                      </p>

                      {bridgeCaps.hasNativeWebViewBridge ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => openAndroidAccessibilitySettings()}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold cursor-pointer"
                          >
                            Accessibility Service
                          </button>
                          <button
                            type="button"
                            onClick={() => openAndroidCallScreeningSettings()}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-800 dark:text-[#F4F5F7] text-xs font-medium cursor-pointer"
                          >
                            Call Screening Role
                          </button>
                          <button
                            type="button"
                            onClick={() => openAndroidBatterySettings()}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-800 dark:text-[#F4F5F7] text-xs font-medium cursor-pointer"
                          >
                            Battery Unrestricted
                          </button>
                          <button
                            type="button"
                            onClick={() => openAndroidAppDetailsSettings()}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-800 dark:text-[#F4F5F7] text-xs font-medium cursor-pointer"
                          >
                            App Info &amp; AutoStart
                          </button>
                          <button
                            type="button"
                            onClick={() => requestNativeAudioPermission()}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-800 dark:text-[#F4F5F7] text-xs font-medium cursor-pointer"
                          >
                            Microphone Permission
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-600 dark:text-[#9CA3AF] leading-relaxed">
                          Permission shortcuts activate automatically inside the installed Android APK.
                        </p>
                      )}

                      <ul className="text-[11px] text-slate-600 dark:text-[#9CA3AF] space-y-1 list-disc pl-4 leading-relaxed">
                        <li>
                          <strong>Vivo / iQOO (FuntouchOS / OriginOS):</strong> Enable <em>AI Memory Pass</em> in <strong>Accessibility</strong>, turn ON <strong>Autostart</strong> + set Battery to <strong>Unrestricted / High Background Power</strong>, and allow <em>Restricted Settings</em> (App Info ⋮ menu) if Android 13+ blocks Accessibility sideload toggle.
                        </li>
                        <li>
                          <strong>Samsung / Pixel / Xiaomi:</strong> Turn ON <strong>Accessibility → Installed Apps → AI Memory Pass</strong>, set Battery to <strong>Unrestricted</strong>, and assign <strong>Caller ID &amp; Spam app</strong> for Call Secretary.
                        </li>
                      </ul>
                    </div>

                    {/* Safe Test Flow (Pre-Payment Stop Guard Active) */}
                    <div className="rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.06] p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-800 dark:text-[#F4F5F7]">
                          Safe OS Bridge Test (Stops Before Payment)
                        </p>
                        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-[#9CA3AF] leading-relaxed">
                        Tests opening the target app with clipboard prefill only (auto-submit OFF + Pre-Payment Stop Guard enforced so nothing is ordered or paid).
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {(['Zomato', 'Ola', 'WhatsApp'] as const).map((appTarget) => (
                          <button
                            key={appTarget}
                            type="button"
                            disabled={isTestingBridge}
                            onClick={async () => {
                              setIsTestingBridge(true);
                              setBridgeTestResult(null);
                              try {
                                const res = await runSafeBridgeSelfTest(appTarget);
                                setBridgeTestResult({
                                  ok: res.ok,
                                  channel: res.channel,
                                  note: res.note,
                                });
                              } finally {
                                setIsTestingBridge(false);
                              }
                            }}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-slate-800 dark:text-[#F4F5F7] text-xs font-medium cursor-pointer disabled:opacity-50"
                          >
                            Test {appTarget}
                          </button>
                        ))}
                      </div>
                      {bridgeTestResult && (
                        <p
                          className={`text-[11px] leading-relaxed rounded-lg px-2.5 py-2 ${
                            bridgeTestResult.ok
                              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                              : 'bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-300'
                          }`}
                        >
                          [{bridgeTestResult.channel}] {bridgeTestResult.note}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Voice Language */}
                  <div
                    ref={voiceSectionRef}
                    className={`rounded-2xl bg-slate-50 dark:bg-[#13161B] border p-4 space-y-3 transition-all ${
                      focusSection === 'voice'
                        ? 'border-amber-400 ring-2 ring-amber-400/25'
                        : 'border-slate-200 dark:border-white/[0.08]'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                        Voice &amp; Command Language
                      </p>
                      <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5">
                        Configures speech recognition locale and Gemini reply language.
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.06]">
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
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              voiceLanguage: lang.id,
                            })
                          }
                          className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            settings.voiceLanguage === lang.id
                              ? 'bg-white dark:bg-[#F4F5F7] text-slate-900 dark:text-[#0B0D10] shadow-xs'
                              : 'text-slate-600 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {lang.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Multi-Voice Natural Gemini TTS Registry (12 Voices synced to Firestore) */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-4 space-y-4">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                        Natural AI Voice ({NATURAL_VOICE_REGISTRY.length} Voices)
                      </p>
                      <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5">
                        Choose an expressive Gemini voice for Live Voice Mode &amp; spoken replies. Synced to your cloud profile.
                      </p>
                    </div>

                    <div className="space-y-4">
                      {VOICE_CATEGORIES.map((category) => {
                        const voicesInCategory = NATURAL_VOICE_REGISTRY.filter(
                          (v) => v.category === category
                        );
                        return (
                          <div key={category} className="space-y-2">
                            <p className="text-xs font-semibold text-slate-500 dark:text-[#9CA3AF]">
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
                                        ? 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-400 dark:border-amber-400/50'
                                        : 'bg-white dark:bg-[#0B0D10] border-slate-200 dark:border-white/[0.08]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onUpdateSettings({
                                          ...settings,
                                          preferredVoice: voice.id,
                                        })
                                      }
                                      className="min-w-0 flex-1 text-left cursor-pointer"
                                    >
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-semibold text-slate-900 dark:text-[#F4F5F7] truncate">
                                          {voice.name}
                                        </span>
                                        {isSelected && (
                                          <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                        )}
                                      </div>
                                      <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-0.5">
                                        {voice.gender} · {voice.accent}
                                      </p>
                                      <p className="text-[11px] text-slate-600 dark:text-[#D1D5DB] mt-1 leading-snug">
                                        {voice.description}
                                      </p>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => void handlePreviewVoice(voice)}
                                      aria-label={isPreviewing ? `Stop ${voice.name} preview` : `Preview ${voice.name}`}
                                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#161A20] border border-slate-200 dark:border-white/10 text-[11px] font-medium text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-200 dark:hover:bg-[#1E232B] flex items-center gap-1 cursor-pointer shrink-0"
                                    >
                                      {isLoadingPreview ? (
                                        <Loader2 className="w-3 h-3 animate-spin text-amber-600 dark:text-amber-400" />
                                      ) : isPreviewing ? (
                                        <>
                                          <Square className="w-3 h-3 fill-current text-rose-600 dark:text-rose-400" />
                                          <span>Stop</span>
                                        </>
                                      ) : (
                                        <>
                                          <Volume2 className="w-3 h-3" />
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

                  {/* Security Shield Toggle */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-4 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                          Human-in-the-Loop Security Shield
                        </p>
                        <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5">
                          Require &ldquo;Shall I proceed?&rdquo; confirmation before firing Android Intents.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.securityShieldAlwaysOn}
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          securityShieldAlwaysOn: !settings.securityShieldAlwaysOn,
                        })
                      }
                      className={`w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                        settings.securityShieldAlwaysOn
                          ? 'bg-emerald-500'
                          : 'bg-slate-300 dark:bg-[#282E3A]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          settings.securityShieldAlwaysOn
                            ? 'translate-x-5'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Universal 58-App Control Hub Shortcut */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                        Universal App Control Center
                      </p>
                      <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5">
                        {activeAppsCount} of {UNIVERSAL_APP_REGISTRY.length} daily apps active (Food, Grocery, Cabs, Shopping, UPI &amp; AI).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAppControl();
                      }}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      Manage Apps
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
