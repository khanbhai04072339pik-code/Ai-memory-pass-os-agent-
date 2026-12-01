import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  Ban,
  BarChart3,
  Bot,
  CheckCircle2,
  ClipboardList,
  Coins,
  Copy,
  Crown,
  Download,
  Eye,
  Gauge,
  HeartPulse,
  Image as ImageIcon,
  IndianRupee,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Power,
  QrCode,
  ReceiptIndianRupee,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { APP_CATEGORIES, UNIVERSAL_APP_REGISTRY } from '../lib/appRegistry';
import {
  PERMANENT_PAID_MONTHLY_QUOTAS,
  PERMANENT_PLAN_PRICES_INR,
} from '../lib/plans';
import {
  getResolvedBackendBaseUrl,
  safeFetchJsonWithFirebaseAuth,
} from '../lib/apiClient';
import {
  DEFAULT_AI_BEHAVIOR_SETTINGS,
  DEFAULT_APP_MASTER_SWITCHES,
  DEFAULT_BROADCAST_ALERT,
  DEFAULT_FEATURE_KILL_SWITCH,
  DEFAULT_GLOBAL_KILL_SWITCH,
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_POPUP_BANNER,
  DEFAULT_PRICING_SETTINGS,
  DEFAULT_QUOTA_SETTINGS,
  SUPER_ADMIN_EMAIL,
} from '../lib/adminConfig';
import {
  adminAdjustUserWallet,
  adminApprovePaymentRequest,
  adminRejectPaymentRequest,
  adminSetUserSuspended,
  adminTerminateUserSession,
  adminUpdateUserPlan,
  appendAdminAuditLog,
  createOrUpdatePromoCode,
  deleteAdminRole,
  deletePromoCode,
  deleteScamReport,
  getCurrentIstMonthKey,
  getEncryptedClientKeyVaultBackup,
  getEncryptedKeyVaultBackup,
  getTodayIstDateKey,
  saveAiBehaviorSettings,
  saveAppMasterSwitches,
  saveBroadcastAlert,
  saveEncryptedClientKeyVaultBackup,
  saveEncryptedKeyVaultBackup,
  saveFeatureKillSwitch,
  saveGlobalKillSwitch,
  savePaymentSettings,
  savePopupBanner,
  savePricingSettings,
  saveQuotaSettings,
  subscribeAdminAuditLogsForAdmin,
  subscribeAdminRolesForAdmin,
  subscribeAiBehaviorSettings,
  subscribeAllPaymentRequestsForAdmin,
  subscribeAllPromoCodesForAdmin,
  subscribeAllScamReportsForAdmin,
  subscribeAllSessionsForAdmin,
  subscribeAllUsersForAdmin,
  subscribeAppMasterSwitches,
  subscribeBroadcastAlert,
  subscribeFeatureKillSwitch,
  subscribeGlobalKillSwitch,
  subscribePaymentSettings,
  subscribePopupBanner,
  subscribePricingSettings,
  subscribeQuotaSettings,
  subscribeUserSubscriptionHistory,
  subscribeWalletTransactionsForAdmin,
  togglePromoCodeActive,
  uploadAdminCustomQr,
  uploadAdminPopupBannerImage,
  upsertAdminRole,
} from '../lib/firestoreService';
import {
  decryptClientVaultRecords,
  encryptClientVaultRecords,
  loadLocalKeyVaultCache,
  mergePendingRecordsIntoSummaries,
  saveLocalKeyVaultCache,
  type ClientVaultKeyRecord,
} from '../lib/keyVaultFallback';
import {
  downloadPaymentsCsv,
  downloadTokenLeaderboardCsv,
  downloadUsersCsv,
} from '../lib/csvExport';
import { buildUpiPaymentUri } from '../lib/androidBridge';
import type { ThemeMode } from '../lib/theme';
import { AdminAiCopilot, type CopilotProposedAction } from './admin/AdminAiCopilot';
import { AnnouncementsPage } from './admin/AnnouncementsPage';
import {
  GeminiKeyVaultPage,
  type KeyVaultActionPayload,
  type KeyVaultActionResult,
} from './admin/GeminiKeyVaultPage';
import { ReportsAnalyticsPage } from './admin/ReportsAnalyticsPage';
import { SystemHealthPage } from './admin/SystemHealthPage';
import {
  AdminRolesPage,
  AiBehaviorPage,
  FeatureKillSwitchPage,
  type FeatureKillSwitchBooleanKey,
  LiveSessionsPage,
  ScamShieldAdminPage,
  TokenLeaderboardPage,
  WalletCreditsPage,
} from './admin/EnterprisePages';
import type {
  AdminAuditLogEntry,
  AdminRoleEntry,
  AdminRoleType,
  AiBehaviorSettingsConfig,
  AiTonePreset,
  AppCategory,
  AuditLogCategory,
  BroadcastAlertConfig,
  FeatureKillSwitchConfig,
  GlobalKillSwitchConfig,
  KeyVaultPersistenceInfo,
  PaymentSettingsConfig,
  PaymentVerificationRequest,
  PlanTier,
  PopupBannerConfig,
  PricingSettingsConfig,
  PromoCodeEntry,
  QuotaLimitScope,
  QuotaSettingsConfig,
  ScamReportEntry,
  ServerKeySlotSummary,
  SubscriptionHistoryEntry,
  SystemHealthReport,
  UserProfile,
  UserSessionEntry,
  WalletTransactionEntry,
} from '../types';

interface AdminCommandCenterProps {
  adminUid: string;
  adminEmail: string;
  adminRole?: AdminRoleType;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSetTheme: (mode: ThemeMode) => void;
  onSignOut: () => Promise<void>;
}

type AdminPageId =
  | 'overview'
  | 'reports'
  | 'payments'
  | 'pricing'
  | 'quotas'
  | 'promos'
  | 'keys'
  | 'tokens'
  | 'wallet'
  | 'ai_tone'
  | 'killswitch'
  | 'apps'
  | 'users'
  | 'roles'
  | 'sessions'
  | 'scams'
  | 'announcements'
  | 'audit'
  | 'health';

type NavSectionName =
  | 'Core & Overview'
  | 'Monetization & Subscriptions'
  | 'AI & Gemini Management'
  | 'Apps & Agent Management'
  | 'Users & Security'
  | 'Messaging & Communication'
  | 'System & Audit';

interface NavItemDef {
  id: AdminPageId;
  section: NavSectionName;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: AdminRoleType[];
  founderOnly?: boolean;
}

const ADMIN_NAV_ITEMS: NavItemDef[] = [
  // A. Core & Overview
  { id: 'overview', section: 'Core & Overview', label: 'Overview & Exports', shortLabel: 'Home', icon: LayoutDashboard, roles: ['super_admin', 'admin', 'finance_admin', 'support_admin', 'readonly_admin'] },
  { id: 'reports', section: 'Core & Overview', label: 'Reports & Analytics', shortLabel: 'Reports', icon: BarChart3, roles: ['super_admin', 'admin', 'finance_admin', 'support_admin', 'readonly_admin'] },
  // B. Monetization & Subscriptions
  { id: 'pricing', section: 'Monetization & Subscriptions', label: 'Pricing & Plans', shortLabel: 'Pricing', icon: IndianRupee, roles: ['super_admin', 'admin', 'finance_admin', 'readonly_admin'] },
  { id: 'payments', section: 'Monetization & Subscriptions', label: 'UPI, QR & UTR Queue', shortLabel: 'UTR', icon: ReceiptIndianRupee, roles: ['super_admin', 'admin', 'finance_admin'] },
  { id: 'quotas', section: 'Monetization & Subscriptions', label: 'Message Rate Limits', shortLabel: 'Quotas', icon: Gauge, roles: ['super_admin', 'admin', 'support_admin'] },
  { id: 'promos', section: 'Monetization & Subscriptions', label: 'Promo Codes', shortLabel: 'Promos', icon: Tag, roles: ['super_admin', 'admin', 'finance_admin'] },
  { id: 'wallet', section: 'Monetization & Subscriptions', label: 'Quota & Credits Management', shortLabel: 'Credits', icon: Wallet, roles: ['super_admin', 'admin', 'finance_admin'] },
  // C. AI & Gemini Management
  { id: 'keys', section: 'AI & Gemini Management', label: 'Gemini API Keys', shortLabel: 'API Keys', icon: KeyRound, roles: ['super_admin'], founderOnly: true },
  { id: 'tokens', section: 'AI & Gemini Management', label: 'AI Usage & Cost Analytics', shortLabel: 'AI Usage', icon: Coins, roles: ['super_admin', 'admin', 'finance_admin', 'support_admin', 'readonly_admin'] },
  { id: 'ai_tone', section: 'AI & Gemini Management', label: 'AI Behavior & Tone', shortLabel: 'AI Tone', icon: Bot, roles: ['super_admin', 'admin', 'support_admin'] },
  // D. Apps & Agent Management
  { id: 'killswitch', section: 'Apps & Agent Management', label: 'Feature Kill-Switch', shortLabel: 'Switches', icon: Sliders, roles: ['super_admin', 'admin', 'support_admin'] },
  { id: 'apps', section: 'Apps & Agent Management', label: '58-App Hub Control', shortLabel: '58 Apps', icon: Smartphone, roles: ['super_admin', 'admin', 'support_admin'] },
  // E. Users & Security
  { id: 'users', section: 'Users & Security', label: 'Users Management', shortLabel: 'Users', icon: Users, roles: ['super_admin', 'admin', 'support_admin', 'readonly_admin'] },
  { id: 'roles', section: 'Users & Security', label: 'Admin Roles', shortLabel: 'Roles', icon: UserCog, roles: ['super_admin'], founderOnly: true },
  { id: 'sessions', section: 'Users & Security', label: 'Live Sessions', shortLabel: 'Sessions', icon: Activity, roles: ['super_admin', 'admin', 'support_admin', 'readonly_admin'] },
  { id: 'scams', section: 'Users & Security', label: 'Scam & Fraud Shield', shortLabel: 'Security', icon: ShieldAlert, roles: ['super_admin', 'admin', 'support_admin', 'readonly_admin'] },
  // F. Messaging & Communication
  { id: 'announcements', section: 'Messaging & Communication', label: 'Announcements & Notifications', shortLabel: 'Notices', icon: Megaphone, roles: ['super_admin', 'admin', 'support_admin'] },
  // G. System & Audit
  { id: 'audit', section: 'System & Audit', label: 'Audit Logs', shortLabel: 'Logs', icon: ClipboardList, roles: ['super_admin', 'admin', 'finance_admin', 'support_admin', 'readonly_admin'] },
  { id: 'health', section: 'System & Audit', label: 'System Health', shortLabel: 'Health', icon: HeartPulse, roles: ['super_admin', 'admin', 'finance_admin', 'support_admin', 'readonly_admin'] },
];

const NAV_SECTIONS: NavSectionName[] = [
  'Core & Overview',
  'Monetization & Subscriptions',
  'AI & Gemini Management',
  'Apps & Agent Management',
  'Users & Security',
  'Messaging & Communication',
  'System & Audit',
];

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

function formatDateTime(ms: number): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function defaultFutureDate(): string {
  const dt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return dt.toISOString().slice(0, 10);
}

export const AdminCommandCenter: React.FC<AdminCommandCenterProps> = ({
  adminUid,
  adminEmail,
  adminRole = 'super_admin',
  theme,
  onToggleTheme,
  onSetTheme,
  onSignOut,
}) => {
  const VALID_ADMIN_ROLES: AdminRoleType[] = [
    'super_admin',
    'admin',
    'finance_admin',
    'support_admin',
    'readonly_admin',
  ];
  const effectiveAdminRole: AdminRoleType = VALID_ADMIN_ROLES.includes(adminRole)
    ? adminRole
    : 'readonly_admin';

  const isPrimarySuperAdmin =
    (adminEmail || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
  const isReadOnlyAdmin = effectiveAdminRole === 'readonly_admin' && !isPrimarySuperAdmin;
  const canManageFinance =
    !isReadOnlyAdmin &&
    (isPrimarySuperAdmin ||
      effectiveAdminRole === 'super_admin' ||
      effectiveAdminRole === 'admin' ||
      effectiveAdminRole === 'finance_admin');
  const canDeleteScamReports =
    !isReadOnlyAdmin &&
    (isPrimarySuperAdmin || effectiveAdminRole === 'super_admin');
  const canTerminateSessions =
    !isReadOnlyAdmin &&
    (isPrimarySuperAdmin ||
      effectiveAdminRole === 'super_admin' ||
      effectiveAdminRole === 'admin' ||
      effectiveAdminRole === 'support_admin');

  const visibleNavItems = useMemo(() => {
    const filtered = ADMIN_NAV_ITEMS.filter(
      (item) =>
        item.roles.includes(effectiveAdminRole) &&
        (!item.founderOnly || isPrimarySuperAdmin)
    );
    return filtered.length > 0 ? filtered : [ADMIN_NAV_ITEMS[0]];
  }, [effectiveAdminRole, isPrimarySuperAdmin]);

  const [activePage, setActivePage] = useState<AdminPageId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [requests, setRequests] = useState<PaymentVerificationRequest[]>([]);
  const [promos, setPromos] = useState<PromoCodeEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);

  const [paymentSettings, setPaymentSettings] = useState<PaymentSettingsConfig>(
    DEFAULT_PAYMENT_SETTINGS
  );
  const [pricingSettings, setPricingSettings] = useState<PricingSettingsConfig>(
    DEFAULT_PRICING_SETTINGS
  );
  const [quotaSettings, setQuotaSettings] = useState<QuotaSettingsConfig>(
    DEFAULT_QUOTA_SETTINGS
  );
  const [masterApps, setMasterApps] = useState<Record<string, boolean>>(
    DEFAULT_APP_MASTER_SWITCHES.apps
  );
  const [broadcastAlert, setBroadcastAlert] = useState<BroadcastAlertConfig>(
    DEFAULT_BROADCAST_ALERT
  );
  const [featureKillSwitch, setFeatureKillSwitch] = useState<FeatureKillSwitchConfig>(
    DEFAULT_FEATURE_KILL_SWITCH
  );
  const [globalKillSwitch, setGlobalKillSwitch] = useState<GlobalKillSwitchConfig>(
    DEFAULT_GLOBAL_KILL_SWITCH
  );
  const [isSavingGlobalKillSwitch, setIsSavingGlobalKillSwitch] = useState(false);
  const [aiBehavior, setAiBehavior] = useState<AiBehaviorSettingsConfig>(
    DEFAULT_AI_BEHAVIOR_SETTINGS
  );
  const [popupBanner, setPopupBanner] = useState<PopupBannerConfig>(DEFAULT_POPUP_BANNER);
  const [sessions, setSessions] = useState<UserSessionEntry[]>([]);
  const [scamReports, setScamReports] = useState<ScamReportEntry[]>([]);
  const [walletTxs, setWalletTxs] = useState<WalletTransactionEntry[]>([]);
  const [adminRoles, setAdminRoles] = useState<AdminRoleEntry[]>([]);
  const [keySlots, setKeySlots] = useState<ServerKeySlotSummary[]>([]);
  const [activeKeySlotId, setActiveKeySlotId] = useState<string | null>(null);
  const [keyVaultPersistence, setKeyVaultPersistence] = useState<KeyVaultPersistenceInfo | null>(null);

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [adminError, setAdminError] = useState('');
  const [adminSuccess, setAdminSuccess] = useState('');
  const lastReconciledSigRef = useRef<string>('');
  const keyVaultInFlightRef = useRef<boolean>(false);
  const isTogglingPaymentsRef = useRef<boolean>(false);
  const isSavingFeatureSwitchRef = useRef<boolean>(false);
  const isSavingAppsRef = useRef<boolean>(false);
  const deletingRoleRef = useRef<string | null>(null);
  const deletingScamRef = useRef<string | null>(null);

  // Normalized safe arrays so downstream .filter() / .map() / .reduce() never throw on unexpected undefined/null payloads
  const safeUsers = useMemo(() => (Array.isArray(users) ? users : []), [users]);
  const safeRequests = useMemo(() => (Array.isArray(requests) ? requests : []), [requests]);
  const safePromos = useMemo(() => (Array.isArray(promos) ? promos : []), [promos]);
  const safeAuditLogs = useMemo(() => (Array.isArray(auditLogs) ? auditLogs : []), [auditLogs]);
  const safeSessions = useMemo(() => (Array.isArray(sessions) ? sessions : []), [sessions]);
  const safeScamReports = useMemo(
    () => (Array.isArray(scamReports) ? scamReports : []),
    [scamReports]
  );
  const safeWalletTxs = useMemo(() => (Array.isArray(walletTxs) ? walletTxs : []), [walletTxs]);
  const safeAdminRoles = useMemo(
    () => (Array.isArray(adminRoles) ? adminRoles : []),
    [adminRoles]
  );
  const safeKeySlots = useMemo(() => (Array.isArray(keySlots) ? keySlots : []), [keySlots]);
  const safeMasterApps = useMemo<Record<string, boolean>>(
    () =>
      masterApps && typeof masterApps === 'object'
        ? masterApps
        : DEFAULT_APP_MASTER_SWITCHES.apps,
    [masterApps]
  );

  // Payment / UPI / QR form state
  const [upiVpa, setUpiVpa] = useState(DEFAULT_PAYMENT_SETTINGS.upiVpa);
  const [merchantName, setMerchantName] = useState(DEFAULT_PAYMENT_SETTINGS.merchantName);
  const [paymentsEnabled, setPaymentsEnabled] = useState(true);
  const [qrMode, setQrMode] = useState<'dynamic' | 'custom'>('dynamic');
  const [customQrUrl, setCustomQrUrl] = useState('');
  const [customQrStoragePath, setCustomQrStoragePath] = useState('');
  const [dynamicPreviewQr, setDynamicPreviewQr] = useState('');
  const [qrUploadPct, setQrUploadPct] = useState<number | null>(null);
  const [isSavingPayment, setIsSavingPayment] = useState(false);

  // Pricing form state
  const [proPriceInput, setProPriceInput] = useState(String(DEFAULT_PRICING_SETTINGS.proPriceInr));
  const [ultraPriceInput, setUltraPriceInput] = useState(
    String(DEFAULT_PRICING_SETTINGS.ultraPriceInr)
  );
  const [proSubtitleInput, setProSubtitleInput] = useState(
    DEFAULT_PRICING_SETTINGS.proSubtitle || ''
  );
  const [ultraSubtitleInput, setUltraSubtitleInput] = useState(
    DEFAULT_PRICING_SETTINGS.ultraSubtitle || ''
  );
  const [isSavingPricing, setIsSavingPricing] = useState(false);

  // Quota form state
  const [quotaEnforced, setQuotaEnforced] = useState(DEFAULT_QUOTA_SETTINGS.enforced);
  const [quotaScope, setQuotaScope] = useState<QuotaLimitScope>(
    DEFAULT_QUOTA_SETTINGS.limitScope
  );
  const [freeDailyLimitInput, setFreeDailyLimitInput] = useState(
    String(DEFAULT_QUOTA_SETTINGS.freeDailyLimit ?? DEFAULT_QUOTA_SETTINGS.freeLimit)
  );
  const [freeMonthlyLimitInput, setFreeMonthlyLimitInput] = useState(
    String(DEFAULT_QUOTA_SETTINGS.freeMonthlyLimit ?? 100)
  );
  const [proMonthlyLimitInput, setProMonthlyLimitInput] = useState(
    String(DEFAULT_QUOTA_SETTINGS.proMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.pro)
  );
  const [ultraMonthlyLimitInput, setUltraMonthlyLimitInput] = useState(
    String(DEFAULT_QUOTA_SETTINGS.ultraMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.ultra)
  );
  const [isSavingQuota, setIsSavingQuota] = useState(false);

  // Payments & Users filter state
  const [utrFilter, setUtrFilter] = useState<'pending' | 'all'>('pending');
  const [utrSearch, setUtrSearch] = useState('');
  const [userPlanFilter, setUserPlanFilter] = useState<'all' | 'free' | 'pro' | 'ultra' | 'suspended'>('all');
  const [userSearch, setUserSearch] = useState('');
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<UserProfile | null>(null);
  const [suspendReasonInput, setSuspendReasonInput] = useState('');
  const [historyTargetUser, setHistoryTargetUser] = useState<UserProfile | null>(null);
  const [historyEntries, setHistoryEntries] = useState<SubscriptionHistoryEntry[]>([]);
  const [pendingPlanAction, setPendingPlanAction] = useState<{
    user: UserProfile;
    nextPlan: PlanTier;
    mode: 'change' | 'renew';
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption: string } | null>(null);

  // 58-App Hub state
  const [appSearch, setAppSearch] = useState('');
  const [appCategoryFilter, setAppCategoryFilter] = useState<'All' | AppCategory>('All');
  const [isSavingApps, setIsSavingApps] = useState(false);

  // AI Tone Override & Voice Feedback state
  const [tonePresetInput, setTonePresetInput] = useState<AiTonePreset>('balanced');
  const [responseLengthInput, setResponseLengthInput] = useState<'concise' | 'balanced' | 'detailed'>('balanced');
  const [enforceLangInput, setEnforceLangInput] = useState<'auto' | 'en-IN' | 'hi-IN' | 'hinglish'>('auto');
  const [systemPromptInput, setSystemPromptInput] = useState('');
  const [hindiVoiceInput, setHindiVoiceInput] = useState(true);
  const [statusAnnouncementsInput, setStatusAnnouncementsInput] = useState(true);
  const [customErrorMsgInput, setCustomErrorMsgInput] = useState('');
  const [isSavingAiBehavior, setIsSavingAiBehavior] = useState(false);

  // System Health & Telemetry state
  const [healthReport, setHealthReport] = useState<SystemHealthReport | null>(null);
  const [isLoadingHealth, setIsLoadingHealth] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  // Session termination busy UID
  const [terminatingUid, setTerminatingUid] = useState<string | null>(null);

  // Direct Wallet Credit/Debit state
  const [walletTargetUid, setWalletTargetUid] = useState('');
  const [walletTxType, setWalletTxType] = useState<'credit' | 'debit'>('credit');
  const [walletMsgDelta, setWalletMsgDelta] = useState('25');
  const [walletTokenDelta, setWalletTokenDelta] = useState('50000');
  const [walletReason, setWalletReason] = useState('Loyalty bonus credits');
  const [isSavingWallet, setIsSavingWallet] = useState(false);

  // Multi-Admin Role Delegation state
  const [roleEmailInput, setRoleEmailInput] = useState('');
  const [roleTypeInput, setRoleTypeInput] = useState<AdminRoleType>('support_admin');
  const [roleLabelInput, setRoleLabelInput] = useState('');
  const [isSavingRole, setIsSavingRole] = useState(false);

  // Server Key Rotator state
  const [isBusyKeyRotator, setIsBusyKeyRotator] = useState(false);

  // Session & Scam search filters
  const [sessionSearch, setSessionSearch] = useState('');
  const [scamFilter, setScamFilter] = useState<'all' | 'scam' | 'suspicious'>('all');

  // Promo Code form state
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoDiscountInput, setPromoDiscountInput] = useState('20');
  const [promoPlanScope, setPromoPlanScope] = useState<'all' | 'pro' | 'ultra'>('all');
  const [promoValidUntil, setPromoValidUntil] = useState(defaultFutureDate);
  const [promoMaxRedemptionsInput, setPromoMaxRedemptionsInput] = useState('');
  const [isSavingPromo, setIsSavingPromo] = useState(false);

  // Audit Log filters
  const [auditCategoryFilter, setAuditCategoryFilter] = useState<'all' | AuditLogCategory>('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [copilotOpen, setCopilotOpen] = useState(false);

  const qrFileInputRef = useRef<HTMLInputElement>(null);

  const fetchSystemHealth = useCallback(
    async (probeGemini = false) => {
      setIsLoadingHealth(true);
      setHealthError(null);
      try {
        const parsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
          `/api/admin/system-health?adminEmail=${encodeURIComponent(adminEmail)}${
            probeGemini ? '&probeGemini=true' : ''
          }`,
          {},
          '/api/admin/system-health'
        );
        if (!parsed.ok || !parsed.data) {
          throw new Error(parsed.errorMessage || 'Failed to load system health report.');
        }
        const raw = parsed.data;
        if (!Array.isArray(raw.services) && typeof raw.overallStatus !== 'string') {
          throw new Error('Incomplete system health payload received from server.');
        }

        const kvRaw =
          raw.keyVaultSummary && typeof raw.keyVaultSummary === 'object'
            ? (raw.keyVaultSummary as Record<string, unknown>)
            : null;
        const telRaw =
          raw.telemetry && typeof raw.telemetry === 'object'
            ? (raw.telemetry as Record<string, unknown>)
            : null;

        const normalizedOverallStatus: SystemHealthReport['overallStatus'] =
          raw.overallStatus === 'operational' ||
          raw.overallStatus === 'degraded' ||
          raw.overallStatus === 'disconnected' ||
          raw.overallStatus === 'not_configured' ||
          raw.overallStatus === 'unknown'
            ? raw.overallStatus
            : 'degraded';

        const normalized: SystemHealthReport = {
          ok: typeof raw.ok === 'boolean' ? raw.ok : undefined,
          overallStatus: normalizedOverallStatus,
          serverUptimeSec:
            typeof raw.serverUptimeSec === 'number' ? raw.serverUptimeSec : undefined,
          memoryRssMb:
            typeof raw.memoryRssMb === 'number' ? raw.memoryRssMb : undefined,
          checkedAt: Number(raw.checkedAt ?? Date.now()),
          services: Array.isArray(raw.services) ? raw.services : [],
          keyVaultSummary: {
            totalSlots: Number(kvRaw?.totalSlots ?? 0),
            healthy: Number(kvRaw?.healthy ?? 0),
            cooldown: Number(kvRaw?.cooldown ?? 0),
            exhausted: Number(kvRaw?.exhausted ?? 0),
            totalRequests: Number(kvRaw?.totalRequests ?? 0),
            totalErrors: Number(kvRaw?.totalErrors ?? 0),
            slots: Array.isArray(kvRaw?.slots) ? kvRaw.slots : [],
          },
          recentErrors: Array.isArray(raw.recentErrors) ? raw.recentErrors : [],
          telemetry: {
            totalGeminiRequests:
              typeof telRaw?.totalGeminiRequests === 'number'
                ? telRaw.totalGeminiRequests
                : undefined,
            totalGeminiErrors:
              typeof telRaw?.totalGeminiErrors === 'number'
                ? telRaw.totalGeminiErrors
                : undefined,
            healthyKeySlots:
              typeof telRaw?.healthyKeySlots === 'number'
                ? telRaw.healthyKeySlots
                : undefined,
            totalKeySlots:
              typeof telRaw?.totalKeySlots === 'number'
                ? telRaw.totalKeySlots
                : undefined,
            trackedUsersCount:
              typeof telRaw?.trackedUsersCount === 'number'
                ? telRaw.trackedUsersCount
                : undefined,
            failedAdminAuthCount: Number(telRaw?.failedAdminAuthCount ?? 0),
            quotaBlockedCount: Number(telRaw?.quotaBlockedCount ?? 0),
            rejectedPaymentCount:
              typeof telRaw?.rejectedPaymentCount === 'number'
                ? telRaw.rejectedPaymentCount
                : undefined,
            suspiciousAttemptsCount: Number(telRaw?.suspiciousAttemptsCount ?? 0),
            recentEvents: Array.isArray(telRaw?.recentEvents) ? telRaw.recentEvents : [],
          },
        };
        setHealthReport(normalized);
      } catch (err) {
        setHealthError(err instanceof Error ? err.message : 'Unable to probe system health.');
      } finally {
        setIsLoadingHealth(false);
      }
    },
    [adminEmail]
  );

  const safeHealthServices = useMemo(
    () => (Array.isArray(healthReport?.services) ? healthReport.services : []),
    [healthReport]
  );
  const safeHistoryEntries = useMemo(
    () => (Array.isArray(historyEntries) ? historyEntries : []),
    [historyEntries]
  );

  const showToast = (msg: string) => {
    setAdminSuccess(msg);
    window.setTimeout(() => {
      setAdminSuccess((prev) => (prev === msg ? '' : prev));
    }, 3200);
  };

  const getVaultCryptoSeed = useCallback(
    () => `${adminUid}:${(adminEmail || '').trim().toLowerCase()}`,
    [adminUid, adminEmail]
  );

  const fetchKeyRotatorStatus = useCallback(async () => {
    if (!isPrimarySuperAdmin || keyVaultInFlightRef.current) return;
    keyVaultInFlightRef.current = true;
    const localCache = loadLocalKeyVaultCache(adminEmail);
    const seed = getVaultCryptoSeed();

    try {
      const [serverSettled, cloudSettled, clientVaultSettled] = await Promise.allSettled([
        safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
          `/api/admin/key-rotator?adminEmail=${encodeURIComponent(adminEmail)}`,
          {},
          '/api/admin/key-rotator'
        ),
        getEncryptedKeyVaultBackup('geminiKeys'),
        getEncryptedClientKeyVaultBackup(),
      ]);

      const parsed =
        serverSettled.status === 'fulfilled'
          ? serverSettled.value
          : {
              ok: false,
              status: 0,
              isEmpty: true,
              isHtml: false,
              isNetworkError: true,
              isNetworkFallbackCandidate: true,
              data: null,
              errorMessage: 'Key Vault backend server is temporarily unreachable.',
            };
      const cloudBackup = cloudSettled.status === 'fulfilled' ? cloudSettled.value : null;
      const clientCloudBackup =
        clientVaultSettled.status === 'fulfilled' ? clientVaultSettled.value : null;

      // Decrypt any pending offline records stored in Firestore clientVault or localStorage cache
      const pendingFromCloud = clientCloudBackup?.encryptedPayload
        ? await decryptClientVaultRecords(seed, clientCloudBackup.encryptedPayload)
        : [];
      const pendingFromLocal = localCache?.pendingEncryptedKeys
        ? await decryptClientVaultRecords(seed, localCache.pendingEncryptedKeys)
        : [];
      const pendingMap = new Map<string, ClientVaultKeyRecord>();
      for (const rec of [...pendingFromLocal, ...pendingFromCloud]) {
        pendingMap.set(rec.apiKey, rec);
      }
      const pendingRecords = Array.from(pendingMap.values());

      if (!parsed.ok || !parsed.data) {
        const cachedSlots = localCache?.slots || [];
        const recoveredSlots = mergePendingRecordsIntoSummaries(cachedSlots, pendingRecords);
        if (recoveredSlots.length > 0) {
          setKeySlots(recoveredSlots);
          setActiveKeySlotId(localCache?.activeSlotId || recoveredSlots[0]?.id || null);
          setKeyVaultPersistence({
            envSlotsCount: recoveredSlots.filter((s) => s.source === 'env').length,
            adminSlotsCount: recoveredSlots.filter((s) => s.source === 'admin').length,
            healthyCount: recoveredSlots.filter((s) => s.enabled && s.status === 'healthy').length,
            hasCustomVaultSecret: true,
            diskVaultExists: false,
            cloudBackupSynced: Boolean(cloudBackup || clientCloudBackup),
            lastBackupAt: cloudBackup?.updatedAt || clientCloudBackup?.updatedAt || localCache?.updatedAt,
            offlineMode: true,
            pendingOfflineCount: pendingRecords.length,
          });
        }
        if (parsed.errorMessage) {
          setAdminError(
            recoveredSlots.length > 0
              ? `${parsed.errorMessage} Showing ${recoveredSlots.length} cached/encrypted backup key(s).`
              : `Key Vault check: ${parsed.errorMessage}`
          );
        }
        return;
      }

      let data = parsed.data;
      let serverSlots: ServerKeySlotSummary[] = Array.isArray(data.slots)
        ? (data.slots as ServerKeySlotSummary[])
        : [];
      let serverAdminCount = serverSlots.filter((s) => s?.source === 'admin').length;

      // Auto-restore admin keys from encrypted Firestore server backup if server restarted cleanly
      if (cloudBackup && cloudBackup.slotCount > 0 && serverAdminCount < cloudBackup.slotCount) {
        const restoredParsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
          '/api/admin/key-rotator',
          {
            method: 'POST',
            body: JSON.stringify({
              adminEmail,
              action: 'restore_backup',
              encryptedPayload: cloudBackup.encryptedPayload,
            }),
          },
          '/api/admin/key-rotator'
        );
        if (restoredParsed.ok && restoredParsed.data) {
          data = restoredParsed.data;
          serverSlots = Array.isArray(data.slots) ? (data.slots as ServerKeySlotSummary[]) : serverSlots;
          serverAdminCount = serverSlots.filter((s) => s?.source === 'admin').length;
          if (Number(data.restoredCount || 0) > 0) {
            showToast(
              `Auto-restored ${data.restoredCount} Gemini key(s) from encrypted cloud backup.`
            );
          }
        }
      }

      // Flush any offline-queued client keys into the backend vault seamlessly via bulk_add (append-only)
      let remainingPending: ClientVaultKeyRecord[] = pendingRecords;
      if (pendingRecords.length > 0) {
        const syncParsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
          '/api/admin/key-rotator',
          {
            method: 'POST',
            body: JSON.stringify({
              adminEmail,
              action: 'bulk_add',
              keys: pendingRecords.map((r) => ({ apiKey: r.apiKey, label: r.label })),
            }),
          },
          '/api/admin/key-rotator'
        );
        if (syncParsed.ok && syncParsed.data) {
          data = syncParsed.data;
          serverSlots = Array.isArray(data.slots) ? (data.slots as ServerKeySlotSummary[]) : serverSlots;
          remainingPending = [];
          try {
            const emptyBundle = await encryptClientVaultRecords(seed, []);
            await saveEncryptedClientKeyVaultBackup(adminEmail, {
              encryptedPayload: emptyBundle,
              slotCount: 0,
            });
          } catch {
            // Non-fatal
          }
          showToast(`Synced ${pendingRecords.length} queued offline key(s) to backend Key Vault.`);
        }
      }

      const finalActiveId =
        typeof data.activeSlotId === 'string' ? data.activeSlotId : null;
      const finalSlots = mergePendingRecordsIntoSummaries(serverSlots, remainingPending);
      setKeySlots(finalSlots);
      setActiveKeySlotId(finalActiveId);

      // Persist masked summary locally (zero plaintext)
      let pendingEncryptedKeys = '';
      if (remainingPending.length > 0) {
        try {
          pendingEncryptedKeys = await encryptClientVaultRecords(seed, remainingPending);
        } catch {
          pendingEncryptedKeys = '';
        }
      }
      saveLocalKeyVaultCache(adminEmail, {
        slots: finalSlots,
        activeSlotId: finalActiveId,
        pendingEncryptedKeys,
        pendingCount: remainingPending.length,
        updatedAt: Date.now(),
      });

      const serverPersistence = (data.persistence || null) as KeyVaultPersistenceInfo | null;
      const serverBackup = data.encryptedBackup as
        | { encryptedPayload?: string; slotCount?: number; activeSlotId?: string }
        | undefined;

      let synced = Boolean(
        cloudBackup &&
          serverBackup &&
          cloudBackup.slotCount >= Number(serverBackup.slotCount || 0)
      );

      // Push encrypted server snapshot up to Firestore if server holds newer slots
      if (
        serverBackup?.encryptedPayload &&
        typeof serverBackup.slotCount === 'number' &&
        (serverBackup.slotCount > (cloudBackup?.slotCount ?? -1) ||
          (serverBackup.slotCount > 0 &&
            cloudBackup?.activeSlotId !== (serverBackup.activeSlotId || '')))
      ) {
        try {
          await saveEncryptedKeyVaultBackup(adminEmail, {
            encryptedPayload: serverBackup.encryptedPayload,
            slotCount: serverBackup.slotCount,
            activeSlotId: serverBackup.activeSlotId,
          });
          synced = true;
        } catch {
          synced = false;
        }
      }

      if (serverPersistence) {
        setKeyVaultPersistence({
          ...serverPersistence,
          cloudBackupSynced: synced,
          lastBackupAt: synced ? Date.now() : cloudBackup?.updatedAt,
          offlineMode: remainingPending.length > 0,
          pendingOfflineCount: remainingPending.length,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to refresh Key Vault.';
      setAdminError(msg);
    } finally {
      keyVaultInFlightRef.current = false;
    }
  }, [adminEmail, isPrimarySuperAdmin, getVaultCryptoSeed]);

  useEffect(() => {
    if (!visibleNavItems.some((n) => n.id === activePage) && visibleNavItems[0]) {
      setActivePage(visibleNavItems[0].id);
    }
  }, [activePage, visibleNavItems]);

  useEffect(() => {
    let loadedUsers = false;
    let loadedReqs = false;
    const markReady = () => {
      if (loadedUsers && loadedReqs) setIsLoadingData(false);
    };
    const loadingGuard = window.setTimeout(() => {
      setIsLoadingData(false);
    }, 4500);

    const unsubPay = subscribePaymentSettings((cfg) => {
      setPaymentSettings(cfg);
      setUpiVpa(cfg.upiVpa);
      setMerchantName(cfg.merchantName);
      setPaymentsEnabled(cfg.paymentsEnabled);
      setQrMode(cfg.qrMode);
      setCustomQrUrl(cfg.customQrUrl || '');
      setCustomQrStoragePath(cfg.customQrStoragePath || '');
    });

    const unsubPricing = subscribePricingSettings((cfg) => {
      setPricingSettings(cfg);
      setProPriceInput(String(cfg.proPriceInr));
      setUltraPriceInput(String(cfg.ultraPriceInr));
      setProSubtitleInput(cfg.proSubtitle || '');
      setUltraSubtitleInput(cfg.ultraSubtitle || '');
    });

    const unsubQuota = subscribeQuotaSettings((cfg) => {
      setQuotaSettings(cfg);
      setQuotaEnforced(cfg.enforced);
      setQuotaScope(cfg.limitScope);
      setFreeDailyLimitInput(String(cfg.freeDailyLimit ?? cfg.freeLimit ?? 10));
      setFreeMonthlyLimitInput(String(cfg.freeMonthlyLimit ?? 100));
      setProMonthlyLimitInput(
        String(cfg.proMonthlyLimit ?? cfg.proLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.pro)
      );
      setUltraMonthlyLimitInput(
        String(cfg.ultraMonthlyLimit ?? cfg.ultraLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.ultra)
      );
    });

    const unsubApps = subscribeAppMasterSwitches((cfg) => {
      setMasterApps(
        cfg?.apps && typeof cfg.apps === 'object'
          ? cfg.apps
          : DEFAULT_APP_MASTER_SWITCHES.apps
      );
    });

    const unsubAlert = subscribeBroadcastAlert((alert) => {
      setBroadcastAlert(alert || DEFAULT_BROADCAST_ALERT);
    });

    const unsubKillSwitch = subscribeFeatureKillSwitch((cfg) => {
      setFeatureKillSwitch(cfg || DEFAULT_FEATURE_KILL_SWITCH);
    });
    const unsubGlobalKillSwitch = subscribeGlobalKillSwitch((cfg) => {
      setGlobalKillSwitch(cfg || DEFAULT_GLOBAL_KILL_SWITCH);
    });

    const unsubAiBehavior = subscribeAiBehaviorSettings((cfg) => {
      const safeCfg = cfg || DEFAULT_AI_BEHAVIOR_SETTINGS;
      setAiBehavior(safeCfg);
      setTonePresetInput(safeCfg.tonePreset);
      setResponseLengthInput(safeCfg.responseLength);
      setEnforceLangInput(safeCfg.enforceLanguage);
      setSystemPromptInput(safeCfg.systemPromptOverride || '');
      setHindiVoiceInput(safeCfg.hindiVoiceEnabled !== false);
      setStatusAnnouncementsInput(safeCfg.statusAnnouncementsEnabled !== false);
      setCustomErrorMsgInput(safeCfg.customErrorMessage || '');
    });

    const unsubPopup = subscribePopupBanner((banner) => {
      setPopupBanner(banner || DEFAULT_POPUP_BANNER);
    });

    const reportListenerError = (label: string) => (msg: string) => {
      setAdminError((prev) =>
        prev ? prev : `${label} data load error: ${msg}`
      );
    };

    const unsubUsers = subscribeAllUsersForAdmin(
      (list) => {
        setUsers(Array.isArray(list) ? list : []);
        loadedUsers = true;
        markReady();
      },
      (msg) => {
        setUsers([]);
        loadedUsers = true;
        markReady();
        reportListenerError('Users')(msg);
      }
    );

    const unsubReqs = subscribeAllPaymentRequestsForAdmin(
      (list) => {
        setRequests(Array.isArray(list) ? list : []);
        loadedReqs = true;
        markReady();
      },
      (msg) => {
        setRequests([]);
        loadedReqs = true;
        markReady();
        reportListenerError('Transactions')(msg);
      }
    );

    const unsubPromos = subscribeAllPromoCodesForAdmin(
      (list) => setPromos(Array.isArray(list) ? list : []),
      reportListenerError('Promo codes')
    );
    const unsubAudit = subscribeAdminAuditLogsForAdmin(
      (list) => setAuditLogs(Array.isArray(list) ? list : []),
      reportListenerError('Audit logs')
    );
    const unsubSessions = subscribeAllSessionsForAdmin(
      (list) => setSessions(Array.isArray(list) ? list : []),
      reportListenerError('Live sessions')
    );
    const unsubScams = subscribeAllScamReportsForAdmin(
      (list) => setScamReports(Array.isArray(list) ? list : []),
      reportListenerError('Security logs')
    );
    const unsubWalletTxs = subscribeWalletTransactionsForAdmin(
      (list) => setWalletTxs(Array.isArray(list) ? list : []),
      reportListenerError('Wallet transactions')
    );
    let unsubRoles: () => void = () => {};
    if (isPrimarySuperAdmin) {
      unsubRoles = subscribeAdminRolesForAdmin(
        (list) => setAdminRoles(Array.isArray(list) ? list : []),
        reportListenerError('Admin roles')
      );
    } else {
      setAdminRoles([]);
    }

    void fetchKeyRotatorStatus();
    void fetchSystemHealth(false);

    return () => {
      window.clearTimeout(loadingGuard);
      unsubPay();
      unsubPricing();
      unsubQuota();
      unsubApps();
      unsubAlert();
      unsubKillSwitch();
      unsubGlobalKillSwitch();
      unsubAiBehavior();
      unsubPopup();
      unsubUsers();
      unsubReqs();
      unsubPromos();
      unsubAudit();
      unsubSessions();
      unsubScams();
      unsubWalletTxs();
      unsubRoles();
    };
  }, [isPrimarySuperAdmin, fetchKeyRotatorStatus, fetchSystemHealth]);

  useEffect(() => {
    if (
      activePage === 'health' ||
      activePage === 'reports' ||
      activePage === 'tokens' ||
      activePage === 'scams'
    ) {
      void fetchSystemHealth(false);
    }
    if (activePage === 'keys' && isPrimarySuperAdmin) {
      void fetchKeyRotatorStatus();
    }
  }, [activePage, isPrimarySuperAdmin, fetchKeyRotatorStatus, fetchSystemHealth]);

  // Reconcile persisted Firestore admin runtime switches/quotas/behavior into server memory after container restarts
  useEffect(() => {
    const sig = [
      globalKillSwitch.updatedAt || 0,
      featureKillSwitch.updatedAt || 0,
      quotaSettings.updatedAt || 0,
      aiBehavior.updatedAt || 0,
    ].join(':');
    if (sig === '0:0:0:0' || sig === lastReconciledSigRef.current) return;
    lastReconciledSigRef.current = sig;

    void safeFetchJsonWithFirebaseAuth(
      '/api/admin/reconcile-runtime',
      {
        method: 'POST',
        body: JSON.stringify({
          adminEmail,
          ...(isPrimarySuperAdmin ? { globalKillSwitch } : {}),
          featureKillSwitch,
          quotaConfig: quotaSettings,
          aiBehavior,
        }),
      },
      '/api/admin/reconcile-runtime'
    );
  }, [
    adminEmail,
    isPrimarySuperAdmin,
    globalKillSwitch,
    featureKillSwitch,
    quotaSettings,
    aiBehavior,
  ]);

  useEffect(() => {
    if (!historyTargetUser) {
      setHistoryEntries([]);
      return;
    }
    const unsubHist = subscribeUserSubscriptionHistory(
      historyTargetUser.uid,
      (list) => setHistoryEntries(Array.isArray(list) ? list : [])
    );
    return () => unsubHist();
  }, [historyTargetUser]);

  useEffect(() => {
    const cleanVpa = upiVpa.trim() || DEFAULT_PAYMENT_SETTINGS.upiVpa;
    const cleanName = merchantName.trim() || DEFAULT_PAYMENT_SETTINGS.merchantName;
    const sampleAmount = PERMANENT_PLAN_PRICES_INR.pro;
    const previewUri = buildUpiPaymentUri({
      vpa: cleanVpa,
      merchantName: cleanName,
      amountInr: sampleAmount,
      transactionNote: 'AI Memory Pass Plan',
    });

    let active = true;
    QRCode.toDataURL(previewUri, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#07090D', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDynamicPreviewQr(url);
      })
      .catch(() => {
        if (active) setDynamicPreviewQr('');
      });

    return () => {
      active = false;
    };
  }, [upiVpa, merchantName, pricingSettings.proPriceInr]);

  const analytics = useMemo(() => {
    const now = Date.now();
    const todayKey = getTodayIstDateKey();
    const monthKey = getCurrentIstMonthKey();

    const totalUsers = safeUsers.length;
    const freeUsers = safeUsers.filter((u) => (u?.activePlan || 'free') === 'free').length;
    const proUsers = safeUsers.filter((u) => u?.activePlan === 'pro').length;
    const ultraUsers = safeUsers.filter((u) => u?.activePlan === 'ultra').length;
    const suspendedUsers = safeUsers.filter((u) => Boolean(u?.isSuspended)).length;
    const activePaidUsers = safeUsers.filter(
      (u) =>
        Boolean(u) &&
        u.activePlan !== 'free' &&
        (!u.subscriptionExpiresAt || u.subscriptionExpiresAt > now) &&
        u.subscriptionStatus !== 'expired'
    ).length;
    const expiredPaidUsers = safeUsers.filter(
      (u) =>
        Boolean(u) &&
        ((u.activePlan !== 'free' &&
          Boolean(u.subscriptionExpiresAt && u.subscriptionExpiresAt <= now)) ||
          u.subscriptionStatus === 'expired')
    ).length;
    const dailyMessagesToday = safeUsers.reduce(
      (sum, u) =>
        sum + (u?.dailyUsageDate === todayKey ? Number(u?.dailyMessagesUsed || 0) : 0),
      0
    );
    const monthlyMessagesThisMonth = safeUsers.reduce((sum, u) => {
      if (!u) return sum;
      if (u.activePlan === 'free') {
        return sum + (u.monthlyUsageKey === monthKey ? Number(u.monthlyMessagesUsed || 0) : 0);
      }
      return sum + Number(u.monthlyMessagesUsed || 0);
    }, 0);

    const verifiedRevenueInr = safeRequests
      .filter((r) => r?.status === 'approved')
      .reduce((sum, r) => sum + Number(r?.amountInr || 0), 0);
    const approvedCount = safeRequests.filter((r) => r?.status === 'approved').length;
    const pendingCount = safeRequests.filter((r) => r?.status === 'pending').length;
    const rejectedCount = safeRequests.filter((r) => r?.status === 'rejected').length;
    const enabledAppsCount = UNIVERSAL_APP_REGISTRY.filter(
      (a) => safeMasterApps[a.name] !== false
    ).length;

    return {
      totalUsers,
      freeUsers,
      proUsers,
      ultraUsers,
      suspendedUsers,
      activePaidUsers,
      expiredPaidUsers,
      dailyMessagesToday,
      monthlyMessagesThisMonth,
      verifiedRevenueInr,
      approvedCount,
      pendingCount,
      rejectedCount,
      enabledAppsCount,
    };
  }, [safeUsers, safeRequests, safeMasterApps]);

  const userMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of safeUsers) {
      if (u?.uid) map.set(u.uid, u);
    }
    return map;
  }, [safeUsers]);

  const latestRequestByUser = useMemo(() => {
    const map = new Map<string, PaymentVerificationRequest>();
    for (const r of safeRequests) {
      if (r?.uid && !map.has(r.uid)) map.set(r.uid, r);
    }
    return map;
  }, [safeRequests]);

  const filteredRequests = useMemo(() => {
    const q = utrSearch.trim().toLowerCase();
    const base =
      utrFilter === 'pending'
        ? safeRequests.filter((r) => r?.status === 'pending')
        : safeRequests;
    if (!q) return base;
    return base.filter(
      (r) =>
        (r?.userEmail || '').toLowerCase().includes(q) ||
        (r?.userName || '').toLowerCase().includes(q) ||
        (r?.utrNumber || '').toLowerCase().includes(q) ||
        (r?.transactionRef || '').toLowerCase().includes(q) ||
        (r?.promoCode || '').toLowerCase().includes(q)
    );
  }, [safeRequests, utrFilter, utrSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    let base = safeUsers;
    if (userPlanFilter === 'suspended') {
      base = safeUsers.filter((u) => Boolean(u?.isSuspended));
    } else if (userPlanFilter !== 'all') {
      base = safeUsers.filter((u) => (u?.activePlan || 'free') === userPlanFilter);
    }
    if (!q) return base;
    return base.filter((u) => {
      if (!u) return false;
      const latestReq = latestRequestByUser.get(u.uid);
      return (
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        (u.name || '').toLowerCase().includes(q) ||
        (latestReq?.utrNumber || '').toLowerCase().includes(q)
      );
    });
  }, [safeUsers, userPlanFilter, userSearch, latestRequestByUser]);

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return UNIVERSAL_APP_REGISTRY.filter((entry) => {
      const catOk = appCategoryFilter === 'All' || entry.category === appCategoryFilter;
      if (!catOk) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.packageName.toLowerCase().includes(q)
      );
    });
  }, [appSearch, appCategoryFilter]);

  const tokenLeaderboardUsers = useMemo(
    () => [...safeUsers].sort((a, b) => (b?.totalTokensUsed ?? 0) - (a?.totalTokensUsed ?? 0)),
    [safeUsers]
  );

  const tokenSummary = useMemo(() => {
    const totalTokens = safeUsers.reduce((s, u) => s + Number(u?.totalTokensUsed || 0), 0);
    const totalCostInr = safeUsers.reduce((s, u) => s + Number(u?.estimatedTokenCostInr || 0), 0);
    return { totalTokens, totalCostInr };
  }, [safeUsers]);

  const adminCopilotSnapshot = useMemo(() => {
    const todayDate = getTodayIstDateKey();
    const withToday = safeUsers.map((u) => {
      const todayTokens =
        u?.dailyTokenDate === todayDate ? Number(u?.dailyTokensUsed ?? 0) : 0;
      return {
        uid: u?.uid || '',
        email: u?.email || '',
        phone: u?.phone || '',
        name: u?.name || 'User',
        activePlan: u?.activePlan || 'free',
        isSuspended: Boolean(u?.isSuspended),
        todayTokens,
        totalTokens: Number(u?.totalTokensUsed ?? 0),
        estimatedCostInr: Number(u?.estimatedTokenCostInr ?? 0),
        walletMessageCredits: Number(u?.walletMessageCredits ?? 0),
        walletTokenBonus: Number(u?.walletTokenBonus ?? 0),
      };
    });

    const totalTodayTokens = withToday.reduce((sum, u) => sum + u.todayTokens, 0);
    const activeToday = withToday
      .filter((u) => u.todayTokens > 0)
      .sort((a, b) => b.todayTokens - a.todayTokens);
    const zeroToday = withToday.filter((u) => u.todayTokens === 0);

    return {
      todayIstDate: todayDate,
      analytics,
      tokenStats: {
        todayDate,
        totalAllTimeTokens: tokenSummary.totalTokens,
        totalTodayTokens,
        totalCostInr: Number(tokenSummary.totalCostInr.toFixed(2)),
        activeTodayUsersCount: activeToday.length,
        todayZeroUsersCount: zeroToday.length,
        todayTopUser: activeToday[0] || null,
        todayLowestActiveUser:
          activeToday.length > 0 ? activeToday[activeToday.length - 1] : null,
        todayZeroUsersSample: zeroToday
          .slice(0, 12)
          .map((u) => u.email || u.phone || u.name),
        perUserTodayLeaderboard: activeToday.slice(0, 35),
        topUsersAllTime: [...withToday]
          .sort((a, b) => b.totalTokens - a.totalTokens)
          .slice(0, 10),
      },
      pricingSettings,
      quotaSettings,
      featureKillSwitch,
      aiBehavior,
      broadcastAlert,
      popupBanner: {
        active: Boolean(popupBanner?.active),
        title: popupBanner?.title || '',
        message: popupBanner?.message || '',
      },
      promos: safePromos.slice(0, 20).map((p) => ({
        code: p.code,
        discountPercent: p.discountPercent,
        applicablePlans: p.applicablePlans,
        validUntil: p.validUntil,
        active: p.active,
      })),
      pendingUtrs: safeRequests
        .filter((r) => r?.status === 'pending')
        .slice(0, 25)
        .map((r) => ({
          id: r.id,
          uid: r.uid,
          userEmail: r.userEmail || '',
          userName: r.userName || '',
          requestedPlan: r.requestedPlan,
          amountInr: r.amountInr,
          utrNumber: r.utrNumber || '',
          promoCode: r.promoCode || '',
          createdAt: r.createdAt,
        })),
      disabledMasterApps: Object.entries(safeMasterApps)
        .filter(([, enabled]) => enabled === false)
        .map(([name]) => name),
      usersSummary: withToday.slice(0, 50),
      ...(isPrimarySuperAdmin
        ? {
            keySlotsSummary: safeKeySlots.map((s) => ({
              id: s.id,
              label: s.label,
              enabled: s.enabled,
              isActive: s.isActive,
              status: s.status,
              requestCount: s.requestCount,
              errorCount: s.errorCount,
            })),
          }
        : {}),
    };
  }, [
    safeUsers,
    analytics,
    tokenSummary,
    pricingSettings,
    quotaSettings,
    featureKillSwitch,
    aiBehavior,
    broadcastAlert,
    popupBanner,
    safePromos,
    safeRequests,
    safeMasterApps,
    isPrimarySuperAdmin,
    safeKeySlots,
  ]);

  const sessionMetrics = useMemo(() => {
    const now = Date.now();
    const onlineCutoff = 5 * 60 * 1000;
    const onlineCount = safeSessions.filter(
      (s) => Number(s?.lastActiveAt || 0) > 0 && now - Number(s.lastActiveAt) < onlineCutoff
    ).length;
    const androidCount = safeSessions.filter((s) => s?.deviceType === 'Android APK').length;
    const mobileWebCount = safeSessions.filter((s) => s?.deviceType === 'Mobile Web').length;
    const desktopCount = safeSessions.filter((s) => s?.deviceType === 'Desktop Web').length;
    return { onlineCount, androidCount, mobileWebCount, desktopCount };
  }, [safeSessions]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return safeSessions;
    return safeSessions.filter(
      (s) =>
        (s?.email || '').toLowerCase().includes(q) ||
        (s?.userName || '').toLowerCase().includes(q) ||
        (s?.deviceType || '').toLowerCase().includes(q) ||
        (s?.ipAddress || '').toLowerCase().includes(q) ||
        (s?.currentAction || '').toLowerCase().includes(q)
    );
  }, [safeSessions, sessionSearch]);

  const scamMetrics = useMemo(() => {
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    const caught24h = safeScamReports.filter((r) => Number(r?.createdAt || 0) >= cutoff24h).length;
    const highRiskCount = safeScamReports.filter((r) => r?.riskLevel === 'scam').length;
    const patternCounts = new Map<string, number>();
    for (const r of safeScamReports) {
      const indicators = Array.isArray(r?.fraudIndicators) ? r.fraudIndicators : [];
      for (const ind of indicators) {
        const key = typeof ind === 'string' ? ind.trim() : '';
        if (!key) continue;
        patternCounts.set(key, (patternCounts.get(key) ?? 0) + 1);
      }
    }
    const topPatterns = [...patternCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { caught24h, highRiskCount, topPatterns };
  }, [safeScamReports]);

  const filteredScamReports = useMemo(() => {
    if (scamFilter === 'all') return safeScamReports;
    return safeScamReports.filter((r) => r?.riskLevel === scamFilter);
  }, [safeScamReports, scamFilter]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    let base = safeAuditLogs;
    if (auditCategoryFilter !== 'all') {
      base = base.filter((l) => l?.category === auditCategoryFilter);
    }
    if (!q) return base;
    return base.filter(
      (l) =>
        (l?.action || '').toLowerCase().includes(q) ||
        (l?.details || '').toLowerCase().includes(q) ||
        (l?.targetId || '').toLowerCase().includes(q) ||
        (l?.actorEmail || '').toLowerCase().includes(q)
    );
  }, [safeAuditLogs, auditCategoryFilter, auditSearch]);

  // Action Handlers
  const handleSavePaymentConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to edit payment settings.');
      return;
    }
    setAdminError('');
    const cleanVpa = upiVpa.trim();
    const cleanName = merchantName.trim();
    if (!cleanVpa.includes('@') || cleanVpa.length < 4) {
      setAdminError('Enter a valid UPI VPA ID (e.g. 9580065311@ptyes).');
      return;
    }
    if (!cleanName) {
      setAdminError('Merchant name cannot be empty.');
      return;
    }
    if (qrMode === 'custom' && !customQrUrl) {
      setAdminError('Upload a custom QR image first or switch to Dynamic QR.');
      return;
    }

    setIsSavingPayment(true);
    try {
      await savePaymentSettings(adminEmail, {
        upiVpa: cleanVpa,
        merchantName: cleanName,
        proPriceInr: pricingSettings.proPriceInr,
        ultraPriceInr: pricingSettings.ultraPriceInr,
        paymentsEnabled,
        qrMode,
        customQrUrl,
        customQrStoragePath,
      });
      await appendAdminAuditLog({
        category: 'payment',
        action: 'Updated UPI & QR Settings',
        details: `UPI: ${cleanVpa}, Merchant: ${cleanName}, Mode: ${qrMode}, Enabled: ${paymentsEnabled}`,
        actorEmail: adminEmail,
      });
      showToast('UPI VPA & QR settings updated live across all checkouts.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to save payment settings.');
    } finally {
      setIsSavingPayment(false);
    }
  };

  const handleUploadCustomQr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to upload checkout QR codes.');
      e.target.value = '';
      return;
    }
    if (!file.type.startsWith('image/')) {
      setAdminError('Select a valid image file (PNG, JPG, WebP).');
      return;
    }
    setAdminError('');
    setQrUploadPct(0);
    try {
      const uploaded = await uploadAdminCustomQr(adminUid, file, setQrUploadPct);
      setCustomQrUrl(uploaded.downloadUrl);
      setCustomQrStoragePath(uploaded.storagePath);
      setQrMode('custom');

      await savePaymentSettings(adminEmail, {
        upiVpa: upiVpa.trim() || paymentSettings.upiVpa,
        merchantName: merchantName.trim() || paymentSettings.merchantName,
        proPriceInr: pricingSettings.proPriceInr,
        ultraPriceInr: pricingSettings.ultraPriceInr,
        paymentsEnabled,
        qrMode: 'custom',
        customQrUrl: uploaded.downloadUrl,
        customQrStoragePath: uploaded.storagePath,
      });
      await appendAdminAuditLog({
        category: 'payment',
        action: 'Uploaded Custom Checkout QR',
        details: `Activated custom QR image (${file.name})`,
        actorEmail: adminEmail,
      });
      showToast('Custom QR image uploaded and activated.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'QR upload failed.');
    } finally {
      setQrUploadPct(null);
    }
  };

  const handleTogglePaymentsInstant = async () => {
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to toggle payments.');
      return;
    }
    if (isTogglingPaymentsRef.current) return;
    isTogglingPaymentsRef.current = true;
    const nextState = !paymentsEnabled;
    setPaymentsEnabled(nextState);
    setAdminError('');
    try {
      await savePaymentSettings(adminEmail, {
        upiVpa: upiVpa.trim() || paymentSettings.upiVpa,
        merchantName: merchantName.trim() || paymentSettings.merchantName,
        proPriceInr: pricingSettings.proPriceInr,
        ultraPriceInr: pricingSettings.ultraPriceInr,
        paymentsEnabled: nextState,
        qrMode,
        customQrUrl,
        customQrStoragePath,
      });
      await appendAdminAuditLog({
        category: 'payment',
        action: nextState ? 'Enabled User Payments' : 'Paused User Payments',
        details: `Global checkout payment toggle set to ${nextState ? 'ON' : 'OFF'}`,
        actorEmail: adminEmail,
      });
      showToast(nextState ? 'User payments enabled.' : 'User payments paused.');
    } catch (err) {
      setPaymentsEnabled(!nextState);
      setAdminError(err instanceof Error ? err.message : 'Failed to toggle payments.');
    } finally {
      isTogglingPaymentsRef.current = false;
    }
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to modify subscription plan details.');
      return;
    }
    setAdminError('');
    // Permanent product plan pricing locked at ₹399 (Pro) and ₹599 (Ultra Pro)
    const proVal = PERMANENT_PLAN_PRICES_INR.pro;
    const ultraVal = PERMANENT_PLAN_PRICES_INR.ultra;
    setProPriceInput(String(proVal));
    setUltraPriceInput(String(ultraVal));

    setIsSavingPricing(true);
    try {
      await savePricingSettings(adminEmail, {
        proPriceInr: proVal,
        ultraPriceInr: ultraVal,
        proSubtitle: proSubtitleInput.trim(),
        ultraSubtitle: ultraSubtitleInput.trim(),
      });
      await savePaymentSettings(adminEmail, {
        upiVpa: paymentSettings.upiVpa,
        merchantName: paymentSettings.merchantName,
        proPriceInr: proVal,
        ultraPriceInr: ultraVal,
        paymentsEnabled: paymentSettings.paymentsEnabled,
        qrMode: paymentSettings.qrMode,
        customQrUrl: paymentSettings.customQrUrl,
        customQrStoragePath: paymentSettings.customQrStoragePath,
      });
      await appendAdminAuditLog({
        category: 'pricing',
        action: 'Updated Plan Subtitles',
        details: `Verified permanent prices Pro ₹${proVal} · Ultra Pro ₹${ultraVal} and updated plan descriptions`,
        actorEmail: adminEmail,
      });
      showToast(`Plan metadata synced (Permanent prices: Pro ₹${proVal} · Ultra Pro ₹${ultraVal}).`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to save pricing.');
    } finally {
      setIsSavingPricing(false);
    }
  };

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlyAdmin) {
      setAdminError('Read-Only Admin accounts cannot modify quota policies.');
      return;
    }
    setAdminError('');
    const freeDailyLim = Math.max(1, Math.round(Number(freeDailyLimitInput) || 10));
    const freeMonthlyLim = Math.max(
      freeDailyLim,
      Math.round(Number(freeMonthlyLimitInput) || 100)
    );
    const proMonthlyLim = Math.max(
      1,
      Math.round(Number(proMonthlyLimitInput) || PERMANENT_PAID_MONTHLY_QUOTAS.pro)
    );
    const ultraMonthlyLim = Math.max(
      1,
      Math.round(Number(ultraMonthlyLimitInput) || PERMANENT_PAID_MONTHLY_QUOTAS.ultra)
    );

    setIsSavingQuota(true);
    try {
      const nextQuotaPayload = {
        enforced: quotaEnforced,
        limitScope: quotaScope,
        freeLimit: freeDailyLim,
        proLimit: proMonthlyLim,
        ultraLimit: ultraMonthlyLim,
        freeDailyLimit: freeDailyLim,
        freeMonthlyLimit: freeMonthlyLim,
        proMonthlyLimit: proMonthlyLim,
        ultraMonthlyLimit: ultraMonthlyLim,
      };
      await saveQuotaSettings(adminEmail, nextQuotaPayload);

      const parsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
        '/api/admin/quota-config',
        {
          method: 'POST',
          body: JSON.stringify({
            adminEmail,
            quotaConfig: {
              ...nextQuotaPayload,
              updatedAt: Date.now(),
            },
          }),
        },
        '/api/admin/quota-config'
      );
      if (!parsed.ok && !parsed.isNetworkError) {
        throw new Error(parsed.errorMessage || 'Failed to sync quota policy to backend.');
      }

      try {
        await appendAdminAuditLog({
          category: 'quota',
          action: 'Updated Message Quota Policy',
          details: `Enforced: ${quotaEnforced}, Free: ${freeDailyLim}/day & ${freeMonthlyLim}/mo, Pro: ${proMonthlyLim}/mo, Ultra: ${ultraMonthlyLim}/mo`,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
      if (!parsed.ok && parsed.isNetworkError) {
        showToast('Quotas saved to Firestore. Backend runtime will reconcile automatically when reachable.');
      } else {
        showToast('Daily & monthly subscription quotas applied to backend + live users.');
      }
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to save quota rules.');
    } finally {
      setIsSavingQuota(false);
    }
  };

  const handleApproveUtr = async (
    req: PaymentVerificationRequest,
    plan: Exclude<PlanTier, 'free'>
  ) => {
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to approve UTR payments.');
      return;
    }
    setAdminError('');
    setBusyRowId(req.id);
    try {
      await adminApprovePaymentRequest(
        req,
        plan,
        `Verified & approved by ${adminEmail}`,
        adminEmail
      );
      await appendAdminAuditLog({
        category: 'payment',
        action: `Approved UTR -> ${plan.toUpperCase()}`,
        details: `User ${req.userEmail || req.uid} | UTR ${req.utrNumber} | ₹${req.amountInr}`,
        targetId: req.uid,
        actorEmail: adminEmail,
      });
      showToast(`Approved ${req.userEmail || req.userName} to ${plan.toUpperCase()} (30-day cycle).`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to approve UTR.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleRejectUtr = async (req: PaymentVerificationRequest) => {
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to reject UTR payments.');
      return;
    }
    setAdminError('');
    setBusyRowId(req.id);
    try {
      await adminRejectPaymentRequest(
        req,
        true,
        `Rejected by ${adminEmail}`,
        adminEmail
      );
      await appendAdminAuditLog({
        category: 'payment',
        action: 'Rejected UTR & Set Free',
        details: `User ${req.userEmail || req.uid} | UTR ${req.utrNumber} | ₹${req.amountInr}`,
        targetId: req.uid,
        actorEmail: adminEmail,
      });
      showToast(`Rejected UTR ${req.utrNumber}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to reject UTR.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleUserPlanChange = async (
    user: UserProfile,
    nextPlan: PlanTier,
    mode: 'change' | 'renew' = 'change'
  ) => {
    if (isReadOnlyAdmin) {
      setAdminError('Read-Only Admin accounts cannot change user subscription plans.');
      return;
    }
    setAdminError('');
    setBusyRowId(user.uid);
    try {
      await adminUpdateUserPlan(user.uid, nextPlan, {
        adminEmail,
        mode,
        note:
          mode === 'renew'
            ? `Admin renewed ${nextPlan.toUpperCase()} (+30 days)`
            : `Admin switched plan from ${user.activePlan.toUpperCase()} to ${nextPlan.toUpperCase()}`,
      });
      await appendAdminAuditLog({
        category: 'user',
        action:
          mode === 'renew'
            ? `Renewed ${nextPlan.toUpperCase()} (+30d)`
            : `Plan Override -> ${nextPlan.toUpperCase()}`,
        details: `${user.email || user.phone || user.uid} (${user.activePlan} -> ${nextPlan}, mode=${mode})`,
        targetId: user.uid,
        actorEmail: adminEmail,
      });
      showToast(
        mode === 'renew'
          ? `Renewed ${user.email || user.name} (${nextPlan.toUpperCase()}) +30 days.`
          : `${user.email || user.name} updated to ${nextPlan.toUpperCase()}.`
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to update user plan.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleConfirmSuspend = async () => {
    if (!suspendTarget || isReadOnlyAdmin) return;
    setAdminError('');
    setBusyRowId(suspendTarget.uid);
    const nextSuspended = !suspendTarget.isSuspended;
    const reason = nextSuspended
      ? suspendReasonInput.trim() || 'Account suspended by Super Admin.'
      : '';
    try {
      await adminSetUserSuspended(suspendTarget.uid, nextSuspended, reason);
      await appendAdminAuditLog({
        category: 'user',
        action: nextSuspended ? 'Suspended User Account' : 'Reactivated User Account',
        details: `${suspendTarget.email || suspendTarget.phone || suspendTarget.uid}${reason ? ` — ${reason}` : ''}`,
        targetId: suspendTarget.uid,
        actorEmail: adminEmail,
      });
      showToast(
        nextSuspended
          ? `Suspended ${suspendTarget.email || suspendTarget.name}.`
          : `Reactivated ${suspendTarget.email || suspendTarget.name}.`
      );
      setSuspendTarget(null);
      setSuspendReasonInput('');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to update suspension status.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleToggleSingleMasterApp = async (appName: string) => {
    if (isReadOnlyAdmin) {
      setAdminError('Read-Only Admin accounts cannot toggle master app switches.');
      return;
    }
    if (isSavingAppsRef.current) return;
    isSavingAppsRef.current = true;
    const prevMap = safeMasterApps;
    const nextMap = {
      ...safeMasterApps,
      [appName]: safeMasterApps[appName] === false ? true : false,
    };
    setMasterApps(nextMap);
    setIsSavingApps(true);
    try {
      await saveAppMasterSwitches(adminEmail, nextMap);
      try {
        await appendAdminAuditLog({
          category: 'apps',
          action: `Master Switch: ${appName} ${nextMap[appName] ? 'ON' : 'OFF'}`,
          details: `Global availability for ${appName} set to ${nextMap[appName] ? 'Enabled' : 'Disabled'}`,
          targetId: appName,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
    } catch (err) {
      setMasterApps(prevMap);
      setAdminError(err instanceof Error ? err.message : 'Failed to save app switch.');
    } finally {
      isSavingAppsRef.current = false;
      setIsSavingApps(false);
    }
  };

  const handleBatchMasterApps = async (targetState: boolean) => {
    if (isReadOnlyAdmin) {
      setAdminError('Read-Only Admin accounts cannot batch-update master app switches.');
      return;
    }
    if (isSavingAppsRef.current) return;
    isSavingAppsRef.current = true;
    const prevMap = safeMasterApps;
    const nextMap = { ...safeMasterApps };
    for (const app of filteredApps) {
      nextMap[app.name] = targetState;
    }
    setMasterApps(nextMap);
    setIsSavingApps(true);
    try {
      await saveAppMasterSwitches(adminEmail, nextMap);
      try {
        await appendAdminAuditLog({
          category: 'apps',
          action: `Batch Master Switch (${targetState ? 'ON' : 'OFF'})`,
          details: `Updated ${filteredApps.length} apps in ${appCategoryFilter} to ${targetState ? 'Enabled' : 'Disabled'}`,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
      showToast(`Turned ${targetState ? 'ON' : 'OFF'} ${filteredApps.length} apps globally.`);
    } catch (err) {
      setMasterApps(prevMap);
      setAdminError(err instanceof Error ? err.message : 'Batch toggle failed.');
    } finally {
      isSavingAppsRef.current = false;
      setIsSavingApps(false);
    }
  };

  const handleSaveBroadcastUnified = async (
    next: Omit<BroadcastAlertConfig, 'updatedAt' | 'updatedBy'>
  ) => {
    if (isReadOnlyAdmin) {
      setAdminError('Read-Only Admin accounts cannot modify broadcast announcements.');
      return;
    }
    setAdminError('');
    try {
      await saveBroadcastAlert(adminEmail, next);
      await appendAdminAuditLog({
        category: 'broadcast',
        action: next.active ? 'Published Broadcast Banner' : 'Cleared Broadcast Banner',
        details: next.active
          ? `[${next.severity.toUpperCase()} · ${(next.audience || 'all').toUpperCase()}] ${next.title}: ${next.message}`
          : 'Removed global broadcast alert banner',
        actorEmail: adminEmail,
      });
      showToast(
        next.active
          ? 'Broadcast notification pushed live to targeted users.'
          : 'Broadcast banner cleared.'
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to save broadcast banner.');
      throw err;
    }
  };

  const handleSavePopupUnified = async (
    next: Omit<PopupBannerConfig, 'updatedAt' | 'updatedBy'>
  ) => {
    if (isReadOnlyAdmin) {
      setAdminError('Read-Only Admin accounts cannot modify startup announcement modals.');
      return;
    }
    setAdminError('');
    try {
      await savePopupBanner(adminEmail, next);
      await appendAdminAuditLog({
        category: 'popup',
        action: next.active
          ? 'Published Announcement Popup Modal'
          : 'Deactivated Announcement Popup',
        details: next.active
          ? `[${(next.audience || 'all').toUpperCase()}] ${next.title}${next.ctaLabel ? ` [CTA: ${next.ctaLabel}]` : ''}`
          : 'Turned off global startup announcement modal',
        actorEmail: adminEmail,
      });
      showToast(
        next.active
          ? 'Startup announcement pop-up published live to users.'
          : 'Startup announcement pop-up deactivated.'
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to save popup modal.');
      throw err;
    }
  };

  const handleUploadUnifiedPopupImage = async (file: File) => {
    if (isReadOnlyAdmin) {
      throw new Error('Read-Only Admin accounts cannot upload announcement assets.');
    }
    if (!file.type.startsWith('image/')) {
      throw new Error('Select a valid image file for the popup banner.');
    }
    const uploaded = await uploadAdminPopupBannerImage(adminUid, file);
    showToast('Popup banner image uploaded to Firebase Storage.');
    return uploaded;
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to create or edit promo codes.');
      return;
    }
    setAdminError('');
    const pct = Math.round(Number(promoDiscountInput));
    if (!Number.isFinite(pct) || pct < 1 || pct > 95) {
      setAdminError('Discount percentage must be between 1% and 95%.');
      return;
    }
    const maxRedemptionsNum = promoMaxRedemptionsInput.trim()
      ? Math.round(Number(promoMaxRedemptionsInput))
      : undefined;
    if (
      maxRedemptionsNum !== undefined &&
      (!Number.isFinite(maxRedemptionsNum) || maxRedemptionsNum < 1)
    ) {
      setAdminError('Max redemptions must be at least 1 or left blank for unlimited.');
      return;
    }
    setIsSavingPromo(true);
    try {
      const code = await createOrUpdatePromoCode(adminEmail, {
        code: promoCodeInput,
        discountPercent: pct,
        applicablePlans: promoPlanScope,
        validUntil: promoValidUntil || defaultFutureDate(),
        ...(maxRedemptionsNum !== undefined ? { maxRedemptions: maxRedemptionsNum } : {}),
        active: true,
      });
      await appendAdminAuditLog({
        category: 'promo',
        action: `Created Promo ${code}`,
        details: `${pct}% off on ${promoPlanScope.toUpperCase()} plans until ${promoValidUntil}${
          maxRedemptionsNum ? ` (max ${maxRedemptionsNum} uses)` : ''
        }`,
        targetId: code,
        actorEmail: adminEmail,
      });
      setPromoCodeInput('');
      setPromoMaxRedemptionsInput('');
      showToast(`Promo code ${code} (${pct}% OFF) created.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to save promo code.');
    } finally {
      setIsSavingPromo(false);
    }
  };

  const handleTogglePromoActive = async (promo: PromoCodeEntry) => {
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to pause or activate promo codes.');
      return;
    }
    setAdminError('');
    setBusyRowId(promo.code);
    try {
      await togglePromoCodeActive(promo.code, !promo.active);
      await appendAdminAuditLog({
        category: 'promo',
        action: `${promo.active ? 'Paused' : 'Activated'} Promo ${promo.code}`,
        details: `Promo ${promo.code} active state changed to ${!promo.active}`,
        targetId: promo.code,
        actorEmail: adminEmail,
      });
      showToast(`Promo ${promo.code} ${promo.active ? 'paused' : 'activated'}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to update promo code status.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDeletePromo = async (promo: PromoCodeEntry) => {
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to delete promo codes.');
      return;
    }
    setAdminError('');
    setBusyRowId(promo.code);
    try {
      await deletePromoCode(promo.code);
      await appendAdminAuditLog({
        category: 'promo',
        action: `Deleted Promo ${promo.code}`,
        details: `Removed promo code ${promo.code}`,
        targetId: promo.code,
        actorEmail: adminEmail,
      });
      showToast(`Deleted promo code ${promo.code}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to delete promo code.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleToggleKillSwitch = async (
    key: FeatureKillSwitchBooleanKey,
    reason?: string
  ) => {
    if (isReadOnlyAdmin) {
      setAdminError('Read-Only Admin accounts cannot toggle feature kill-switches.');
      return;
    }
    if (isSavingFeatureSwitchRef.current) return;
    isSavingFeatureSwitchRef.current = true;
    const prevSwitch = featureKillSwitch;
    const cleanReason = (reason || '').trim();
    const nextState: Omit<FeatureKillSwitchConfig, 'updatedBy' | 'updatedAt'> = {
      liveVoiceMode: featureKillSwitch.liveVoiceMode,
      appAutomation58: featureKillSwitch.appAutomation58,
      callSecretary: featureKillSwitch.callSecretary,
      voiceAlarms: featureKillSwitch.voiceAlarms,
      codeVault: featureKillSwitch.codeVault,
      mediaVault: featureKillSwitch.mediaVault,
      autoHisab: featureKillSwitch.autoHisab,
      [key]: !featureKillSwitch[key],
      ...(cleanReason ? { lastActionReason: cleanReason } : {}),
    };
    setFeatureKillSwitch((prev) => ({
      ...prev,
      ...nextState,
      updatedBy: adminEmail,
      updatedAt: Date.now(),
    }));
    setAdminError('');
    try {
      await saveFeatureKillSwitch(adminEmail, nextState);
      const parsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
        '/api/admin/feature-kill-switch',
        {
          method: 'POST',
          body: JSON.stringify({
            adminEmail,
            featureKillSwitch: {
              ...nextState,
              updatedAt: Date.now(),
            },
          }),
        },
        '/api/admin/feature-kill-switch'
      );
      if (!parsed.ok && !parsed.isNetworkError) {
        throw new Error(parsed.errorMessage || 'Failed to sync feature kill-switch to backend.');
      }
      try {
        await appendAdminAuditLog({
          category: 'features',
          action: `Feature Switch: ${key} -> ${nextState[key] ? 'ON' : 'OFF'}`,
          details: `Global feature kill-switch for ${key} set to ${nextState[key] ? 'Enabled' : 'Paused'}${
            cleanReason ? ` — Reason: ${cleanReason}` : ''
          }`,
          targetId: key,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
      if (!parsed.ok && parsed.isNetworkError) {
        showToast(`${key} saved to Firestore. Backend will sync automatically once reconnected.`);
      } else {
        showToast(`${key} ${nextState[key] ? 'enabled' : 'paused'} globally.`);
      }
    } catch (err) {
      setFeatureKillSwitch(prevSwitch);
      setAdminError(err instanceof Error ? err.message : 'Failed to toggle feature kill-switch.');
    } finally {
      isSavingFeatureSwitchRef.current = false;
    }
  };

  const handleSaveGlobalKillSwitch = async (next: {
    appShutdown: boolean;
    shutdownTitle: string;
    shutdownMessage: string;
  }) => {
    if (!isPrimarySuperAdmin) {
      setAdminError('Only the Primary Founder Super Admin can control full-app shutdown.');
      return;
    }
    if (isSavingGlobalKillSwitch) return;
    setAdminError('');
    setIsSavingGlobalKillSwitch(true);
    try {
      await saveGlobalKillSwitch(adminEmail, next);
      const parsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
        '/api/admin/global-kill-switch',
        {
          method: 'POST',
          body: JSON.stringify({ adminEmail, ...next }),
        },
        '/api/admin/global-kill-switch'
      );
      if (!parsed.ok && !parsed.isNetworkError) {
        throw new Error(parsed.errorMessage || 'Failed to sync global kill-switch to backend.');
      }
      const data = parsed.data || {};
      if (data.globalKillSwitch) {
        setGlobalKillSwitch(data.globalKillSwitch as GlobalKillSwitchConfig);
      } else {
        setGlobalKillSwitch({
          ...next,
          updatedBy: adminEmail,
          updatedAt: Date.now(),
        });
      }
      try {
        await appendAdminAuditLog({
          category: 'security',
          action: next.appShutdown
            ? 'EMERGENCY APP SHUTDOWN ACTIVATED'
            : 'APP RESTORED ONLINE',
          details: `${next.shutdownTitle}: ${next.shutdownMessage}`,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
      if (!parsed.ok && parsed.isNetworkError) {
        showToast('Kill-switch saved in Firestore. Backend runtime will reconcile once reconnected.');
      } else {
        showToast(
          next.appShutdown
            ? 'Emergency shutdown activated — regular users & APIs locked.'
            : 'App restored online for all users.'
        );
      }
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to update global app kill-switch.');
    } finally {
      setIsSavingGlobalKillSwitch(false);
    }
  };

  const handleSaveAiBehavior = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlyAdmin) {
      setAdminError('Read-Only Admin accounts cannot modify AI behavior settings.');
      return;
    }
    if (isSavingAiBehavior) return;
    setAdminError('');
    setIsSavingAiBehavior(true);
    try {
      const nextPayload = {
        tonePreset: tonePresetInput,
        responseLength: responseLengthInput,
        enforceLanguage: enforceLangInput,
        systemPromptOverride: systemPromptInput.trim(),
        hindiVoiceEnabled: hindiVoiceInput,
        statusAnnouncementsEnabled: statusAnnouncementsInput,
        customErrorMessage: customErrorMsgInput.trim(),
      };
      await saveAiBehaviorSettings(adminEmail, nextPayload);
      const parsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
        '/api/admin/ai-behavior',
        {
          method: 'POST',
          body: JSON.stringify({
            adminEmail,
            behaviorConfig: { ...nextPayload, updatedAt: Date.now() },
          }),
        },
        '/api/admin/ai-behavior'
      );
      if (!parsed.ok && !parsed.isNetworkError) {
        throw new Error(parsed.errorMessage || 'Failed to sync AI behavior to backend.');
      }
      try {
        await appendAdminAuditLog({
          category: 'tone',
          action: `Updated AI Tone -> ${tonePresetInput}`,
          details: `Length: ${responseLengthInput}, Lang: ${enforceLangInput}, HindiVoice: ${hindiVoiceInput}, Announcements: ${statusAnnouncementsInput}${
            systemPromptInput.trim() ? `, Custom Prompt (${systemPromptInput.trim().length} chars)` : ''
          }`,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
      if (!parsed.ok && parsed.isNetworkError) {
        showToast('AI behavior saved to Firestore. Backend will sync automatically once reconnected.');
      } else {
        showToast('Global AI behavior, voice status & fallback rules synced to backend.');
      }
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to save AI behavior settings.');
    } finally {
      setIsSavingAiBehavior(false);
    }
  };

  const handleTerminateSession = async (session: UserSessionEntry) => {
    if (!canTerminateSessions) {
      setAdminError('Your role does not allow terminating live user sessions.');
      return;
    }
    setAdminError('');
    setTerminatingUid(session.uid);
    try {
      await adminTerminateUserSession(session.uid, adminEmail);
      await appendAdminAuditLog({
        category: 'sessions',
        action: 'Terminated User Session',
        details: `${session.email || session.userName} (${session.deviceType}, IP ${session.ipAddress})`,
        targetId: session.uid,
        actorEmail: adminEmail,
      });
      showToast(`Terminated session for ${session.email || session.userName}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to terminate user session.');
    } finally {
      setTerminatingUid(null);
    }
  };

  const handleAdjustWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFinance) {
      setAdminError('Your admin role does not have permission to adjust user wallet credits.');
      return;
    }
    setAdminError('');
    const targetUser = safeUsers.find((u) => u?.uid === walletTargetUid);
    if (!targetUser) {
      setAdminError('Select a registered user first.');
      return;
    }
    const msgDelta = Math.max(0, Math.round(Number(walletMsgDelta) || 0));
    const tokenDelta = Math.max(0, Math.round(Number(walletTokenDelta) || 0));
    if (msgDelta === 0 && tokenDelta === 0) {
      setAdminError('Enter bonus messages or token bonus credits greater than 0.');
      return;
    }

    setIsSavingWallet(true);
    try {
      await adminAdjustUserWallet({
        targetUid: targetUser.uid,
        targetEmail: targetUser.email || targetUser.phone || targetUser.name,
        type: walletTxType,
        messageCreditsDelta: msgDelta,
        tokenBonusDelta: tokenDelta,
        reason: walletReason.trim() || `Admin ${walletTxType}`,
        actorEmail: adminEmail,
        currentCredits: targetUser.walletMessageCredits ?? 0,
        currentConsumed: targetUser.walletMessagesConsumed ?? 0,
        currentTokenBonus: targetUser.walletTokenBonus ?? 0,
      });
      await appendAdminAuditLog({
        category: 'wallet',
        action: `Wallet ${walletTxType.toUpperCase()} (${targetUser.email || targetUser.name})`,
        details: `${walletTxType === 'credit' ? '+' : '-'}${msgDelta} msgs, ${walletTxType === 'credit' ? '+' : '-'}${tokenDelta} tokens — ${walletReason.trim() || 'Manual adjustment'}`,
        targetId: targetUser.uid,
        actorEmail: adminEmail,
      });
      showToast(
        `${walletTxType === 'credit' ? 'Credited' : 'Debited'} ${targetUser.email || targetUser.name}.`
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to adjust user wallet.');
    } finally {
      setIsSavingWallet(false);
    }
  };

  const handleSaveAdminRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPrimarySuperAdmin) return;
    setAdminError('');
    const cleanEmail = roleEmailInput.trim().toLowerCase();
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanEmail)) {
      setAdminError('Enter a valid administrator email address.');
      return;
    }
    if (cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase()) {
      setAdminError('Primary owner already holds irrevocable Super Admin privileges.');
      return;
    }
    setIsSavingRole(true);
    try {
      const savedEmail = await upsertAdminRole(adminEmail, {
        email: cleanEmail,
        role: roleTypeInput,
        label: roleLabelInput.trim() || 'Delegated Admin',
        active: true,
      });
      await appendAdminAuditLog({
        category: 'roles',
        action: `Delegated ${roleTypeInput.toUpperCase()}`,
        details: `Granted ${roleTypeInput} access to ${savedEmail}`,
        targetId: savedEmail,
        actorEmail: adminEmail,
      });
      setRoleEmailInput('');
      setRoleLabelInput('');
      showToast(`Assigned ${roleTypeInput} role to ${savedEmail}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to delegate admin role.');
    } finally {
      setIsSavingRole(false);
    }
  };

  const handleDeleteAdminRole = async (role: AdminRoleEntry) => {
    if (!isPrimarySuperAdmin) return;
    if (deletingRoleRef.current === role.email) return;
    deletingRoleRef.current = role.email;
    setAdminError('');
    try {
      await deleteAdminRole(role.email);
      try {
        await appendAdminAuditLog({
          category: 'roles',
          action: `Revoked Admin Role`,
          details: `Removed ${role.role} privileges from ${role.email}`,
          targetId: role.email,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
      showToast(`Revoked admin role for ${role.email}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to revoke admin role.');
    } finally {
      deletingRoleRef.current = null;
    }
  };

  const handleDeleteScamReport = async (reportId: string) => {
    if (!canDeleteScamReports) {
      setAdminError('Deleting scam incident logs requires Super Admin privileges.');
      return;
    }
    if (deletingScamRef.current === reportId) return;
    deletingScamRef.current = reportId;
    setAdminError('');
    try {
      await deleteScamReport(reportId);
      try {
        await appendAdminAuditLog({
          category: 'security',
          action: 'Deleted Scam Log Entry',
          details: `Removed scam incident record ${reportId}`,
          targetId: reportId,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
      showToast('Scam report deleted.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to delete scam report.');
    } finally {
      deletingScamRef.current = null;
    }
  };

  const handleKeyRotatorAction = async (
    payload: KeyVaultActionPayload
  ): Promise<KeyVaultActionResult> => {
    if (!isPrimarySuperAdmin) {
      return { ok: false, error: 'Restricted to Primary Founder Super Admin.' };
    }
    if (isBusyKeyRotator) {
      return { ok: false, error: 'Another Key Vault operation is in progress. Please wait a moment.' };
    }

    const seed = getVaultCryptoSeed();
    setAdminError('');
    setIsBusyKeyRotator(true);
    try {
      const parsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
        '/api/admin/key-rotator',
        {
          method: 'POST',
          body: JSON.stringify({ adminEmail, ...payload }),
        },
        '/api/admin/key-rotator'
      );

      // Network / temporary backend offline recovery for key additions: never lose keys!
      if (
        !parsed.ok &&
        (parsed.isNetworkError || parsed.isHtml || parsed.status === 0 || parsed.status >= 500) &&
        (payload.action === 'add' || payload.action === 'bulk_add')
      ) {
        const incomingList: Array<{ apiKey: string; label: string }> =
          payload.action === 'bulk_add'
            ? (payload.keys || []).map((k, idx) => ({
                apiKey: k.apiKey.trim(),
                label: (k.label || '').trim() || `Vault Key #${safeKeySlots.length + idx + 1}`,
              }))
            : payload.apiKey
              ? [
                  {
                    apiKey: payload.apiKey.trim(),
                    label: (payload.label || '').trim() || `Gemini Key #${safeKeySlots.length + 1}`,
                  },
                ]
              : [];

        if (incomingList.length > 0) {
          const existingClientBackup = await getEncryptedClientKeyVaultBackup();
          const localCache = loadLocalKeyVaultCache(adminEmail);
          const existingFromCloud = existingClientBackup?.encryptedPayload
            ? await decryptClientVaultRecords(seed, existingClientBackup.encryptedPayload)
            : [];
          const existingFromLocal = localCache?.pendingEncryptedKeys
            ? await decryptClientVaultRecords(seed, localCache.pendingEncryptedKeys)
            : [];
          const mergedMap = new Map<string, ClientVaultKeyRecord>();
          for (const rec of [...existingFromLocal, ...existingFromCloud]) {
            mergedMap.set(rec.apiKey, rec);
          }

          let addedOffline = 0;
          const now = Date.now();
          for (let i = 0; i < incomingList.length; i += 1) {
            const item = incomingList[i];
            if (!mergedMap.has(item.apiKey)) {
              addedOffline += 1;
            }
            mergedMap.set(item.apiKey, {
              id: `slot_offline_${now.toString(36)}_${i}`,
              label: item.label,
              apiKey: item.apiKey,
              enabled: true,
              createdAt: now,
            });
          }

          const allPending = Array.from(mergedMap.values());
          const encryptedClientBundle = await encryptClientVaultRecords(seed, allPending);
          await saveEncryptedClientKeyVaultBackup(adminEmail, {
            encryptedPayload: encryptedClientBundle,
            slotCount: allPending.length,
            activeSlotId: activeKeySlotId || allPending[0]?.id,
          });

          const mergedSummary = mergePendingRecordsIntoSummaries(safeKeySlots, allPending);
          const nextActive = activeKeySlotId || mergedSummary[0]?.id || null;
          setKeySlots(mergedSummary);
          setActiveKeySlotId(nextActive);
          saveLocalKeyVaultCache(adminEmail, {
            slots: mergedSummary,
            activeSlotId: nextActive,
            pendingEncryptedKeys: encryptedClientBundle,
            pendingCount: allPending.length,
            updatedAt: now,
          });
          setKeyVaultPersistence((prev) => ({
            envSlotsCount: prev?.envSlotsCount ?? mergedSummary.filter((s) => s.source === 'env').length,
            adminSlotsCount: mergedSummary.filter((s) => s.source === 'admin').length,
            healthyCount: mergedSummary.filter((s) => s.enabled && s.status === 'healthy').length,
            hasCustomVaultSecret: prev?.hasCustomVaultSecret ?? true,
            diskVaultExists: prev?.diskVaultExists ?? false,
            cloudBackupSynced: true,
            lastBackupAt: now,
            offlineMode: true,
            pendingOfflineCount: allPending.length,
          }));

          const offlineNote = `Backend offline (${parsed.errorMessage}). Securely encrypted & saved ${incomingList.length} key(s) in Firestore (adminVault/clientVault) + local fallback — will auto-sync on reconnect.`;
          showToast(offlineNote);
          return {
            ok: true,
            offlineFallback: true,
            addedCount: addedOffline,
            updatedCount: incomingList.length - addedOffline,
            note: offlineNote,
          };
        }
      }

      if (!parsed.ok || !parsed.data) {
        throw new Error(
          parsed.errorMessage || `Key Vault request failed (HTTP ${parsed.status}).`
        );
      }

      const data = parsed.data;
      const nextSlots = Array.isArray(data.slots)
        ? (data.slots as ServerKeySlotSummary[])
        : safeKeySlots;
      setKeySlots(nextSlots);

      const nextActiveId =
        'activeSlotId' in data
          ? typeof data.activeSlotId === 'string'
            ? data.activeSlotId
            : null
          : activeKeySlotId;
      setActiveKeySlotId(nextActiveId);

      // Keep localStorage masked cache in sync (carry forward any pending encrypted bundle if present)
      const prevCache = loadLocalKeyVaultCache(adminEmail);
      saveLocalKeyVaultCache(adminEmail, {
        slots: nextSlots,
        activeSlotId: nextActiveId,
        pendingEncryptedKeys: prevCache?.pendingEncryptedKeys || '',
        pendingCount: prevCache?.pendingCount || 0,
        updatedAt: Date.now(),
      });

      const encryptedBackup =
        data.encryptedBackup && typeof data.encryptedBackup === 'object'
          ? (data.encryptedBackup as {
              encryptedPayload?: string;
              slotCount?: number;
              activeSlotId?: string;
            })
          : null;

      let cloudSynced = Boolean(keyVaultPersistence?.cloudBackupSynced);
      if (payload.action !== 'test' && encryptedBackup?.encryptedPayload) {
        try {
          await saveEncryptedKeyVaultBackup(adminEmail, {
            encryptedPayload: encryptedBackup.encryptedPayload,
            slotCount: Number(encryptedBackup.slotCount || 0),
            activeSlotId: encryptedBackup.activeSlotId,
          });
          cloudSynced = true;
        } catch {
          cloudSynced = false;
        }
      }

      if (data.persistence) {
        setKeyVaultPersistence({
          ...(data.persistence as KeyVaultPersistenceInfo),
          cloudBackupSynced: cloudSynced,
          lastBackupAt: cloudSynced ? Date.now() : keyVaultPersistence?.lastBackupAt,
          offlineMode: false,
          pendingOfflineCount: 0,
        });
      }

      if (payload.action !== 'test') {
        try {
          await appendAdminAuditLog({
            category: 'keys',
            action: `Gemini Key Vault: ${payload.action.toUpperCase()}`,
            details: `Slot action ${payload.action}${
              payload.action === 'bulk_add'
                ? ` (${Number(data.addedCount || 0)} added, ${Number(data.updatedCount || 0)} updated)`
                : payload.label
                  ? ` (${payload.label})`
                  : payload.slotId
                    ? ` (${payload.slotId})`
                    : ''
            }${cloudSynced ? ' · Cloud Backed Up' : ''}`,
            targetId: payload.slotId,
            actorEmail: adminEmail,
          });
        } catch {
          // Non-fatal
        }
        showToast(
          typeof data.note === 'string' && data.note
            ? data.note
            : `Gemini API Key Vault updated (${payload.action}).`
        );
      }
      return {
        ok: true,
        note: typeof data.note === 'string' ? data.note : undefined,
        addedCount: typeof data.addedCount === 'number' ? data.addedCount : undefined,
        updatedCount: typeof data.updatedCount === 'number' ? data.updatedCount : undefined,
        rejectedCount: typeof data.rejectedCount === 'number' ? data.rejectedCount : undefined,
        testResult: data.testResult as KeyVaultActionResult['testResult'],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Key rotator failed.';
      setAdminError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsBusyKeyRotator(false);
    }
  };

  const handleExportCsv = async (kind: 'users' | 'payments' | 'tokens') => {
    if (kind === 'users') {
      downloadUsersCsv(safeUsers);
      showToast(`Exported ${safeUsers.length} users to CSV.`);
    } else if (kind === 'payments') {
      downloadPaymentsCsv(safeRequests);
      showToast(`Exported ${safeRequests.length} payment/UTR records to CSV.`);
    } else {
      downloadTokenLeaderboardCsv(tokenLeaderboardUsers);
      showToast('Exported token leaderboard CSV.');
    }
    if (!isReadOnlyAdmin) {
      try {
        await appendAdminAuditLog({
          category: 'export',
          action: `Exported ${kind.toUpperCase()} CSV`,
          details: `Downloaded UTF-8 Excel-ready CSV report for ${kind}`,
          actorEmail: adminEmail,
        });
      } catch {
        // Non-fatal
      }
    }
  };

  const findUserByQuery = (query: string): UserProfile | undefined => {
    const q = query.trim().toLowerCase();
    if (!q) return undefined;
    return (
      safeUsers.find(
        (u) =>
          (u?.uid || '').toLowerCase() === q ||
          (u?.email || '').toLowerCase() === q ||
          (u?.phone || '').toLowerCase() === q
      ) ||
      safeUsers.find(
        (u) =>
          (u?.email || '').toLowerCase().includes(q) ||
          (u?.phone || '').toLowerCase().includes(q) ||
          (u?.name || '').toLowerCase().includes(q)
      )
    );
  };

  const executeCopilotAction = async (action: CopilotProposedAction): Promise<string> => {
    const p = action.params || {};
    const READ_ONLY_SAFE_TOOLS = new Set(['navigate_admin_tab', 'export_admin_csv']);
    if (isReadOnlyAdmin && !READ_ONLY_SAFE_TOOLS.has(action.tool)) {
      throw new Error('Blocked: Read-Only Admin accounts cannot apply mutations.');
    }

    switch (action.tool) {
      case 'navigate_admin_tab': {
        const rawTab = String(p.tabId || 'overview');
        const mappedTab =
          rawTab === 'broadcast' || rawTab === 'popup' ? 'announcements' : rawTab;
        const tabId = mappedTab as AdminPageId;
        const allowed = visibleNavItems.find((n) => n.id === tabId);
        if (!allowed) {
          throw new Error(`Access to "${tabId}" is restricted for your role.`);
        }
        setActivePage(tabId);
        return `Switched to "${allowed.label}" tab.`;
      }

      case 'export_admin_csv': {
        const kind =
          p.kind === 'payments' || p.kind === 'tokens' ? p.kind : 'users';
        await handleExportCsv(kind);
        return `Exported ${kind.toUpperCase()} CSV report.`;
      }

      case 'set_plan_pricing': {
        if (!canManageFinance) {
          throw new Error('Restricted: Only Super Admin or Finance Admin can modify plan details.');
        }
        const nextPro = PERMANENT_PLAN_PRICES_INR.pro;
        const nextUltra = PERMANENT_PLAN_PRICES_INR.ultra;
        const nextProSub =
          typeof p.proSubtitle === 'string'
            ? p.proSubtitle.trim()
            : pricingSettings.proSubtitle || '';
        const nextUltraSub =
          typeof p.ultraSubtitle === 'string'
            ? p.ultraSubtitle.trim()
            : pricingSettings.ultraSubtitle || '';

        await savePricingSettings(adminEmail, {
          proPriceInr: nextPro,
          ultraPriceInr: nextUltra,
          proSubtitle: nextProSub,
          ultraSubtitle: nextUltraSub,
        });
        await savePaymentSettings(adminEmail, {
          upiVpa: paymentSettings.upiVpa,
          merchantName: paymentSettings.merchantName,
          proPriceInr: nextPro,
          ultraPriceInr: nextUltra,
          paymentsEnabled: paymentSettings.paymentsEnabled,
          qrMode: paymentSettings.qrMode,
          customQrUrl: paymentSettings.customQrUrl,
          customQrStoragePath: paymentSettings.customQrStoragePath,
        });
        await appendAdminAuditLog({
          category: 'pricing',
          action: 'Copilot Updated Plan Details',
          details: `Verified permanent prices Pro ₹${nextPro} · Ultra ₹${nextUltra}`,
          actorEmail: adminEmail,
        });
        showToast(`Permanent pricing synced: Pro ₹${nextPro} · Ultra Pro ₹${nextUltra}`);
        return `Product prices are permanently locked at Pro ₹${nextPro} and Ultra Pro ₹${nextUltra}. Updated plan descriptions.`;
      }

      case 'set_quota_policy': {
        const freeDaily =
          p.freeDailyLimit !== undefined
            ? Math.max(1, Math.round(Number(p.freeDailyLimit)))
            : p.freeLimit !== undefined
              ? Math.max(1, Math.round(Number(p.freeLimit)))
              : quotaSettings.freeDailyLimit ?? quotaSettings.freeLimit;
        const freeMonthly =
          p.freeMonthlyLimit !== undefined
            ? Math.max(freeDaily, Math.round(Number(p.freeMonthlyLimit)))
            : Math.max(freeDaily, quotaSettings.freeMonthlyLimit ?? 100);
        const proMonthly =
          p.proMonthlyLimit !== undefined
            ? Math.max(1, Math.round(Number(p.proMonthlyLimit)))
            : p.proLimit !== undefined
              ? Math.max(1, Math.round(Number(p.proLimit)))
              : quotaSettings.proMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.pro;
        const ultraMonthly =
          p.ultraMonthlyLimit !== undefined
            ? Math.max(1, Math.round(Number(p.ultraMonthlyLimit)))
            : p.ultraLimit !== undefined
              ? Math.max(1, Math.round(Number(p.ultraLimit)))
              : quotaSettings.ultraMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.ultra;

        const nextCfg = {
          enforced:
            typeof p.enforced === 'boolean' ? p.enforced : quotaSettings.enforced,
          limitScope:
            p.limitScope === 'monthly' ||
            p.limitScope === 'hourly' ||
            p.limitScope === 'session' ||
            p.limitScope === 'daily'
              ? (p.limitScope as QuotaLimitScope)
              : quotaSettings.limitScope,
          freeLimit: freeDaily,
          proLimit: proMonthly,
          ultraLimit: ultraMonthly,
          freeDailyLimit: freeDaily,
          freeMonthlyLimit: freeMonthly,
          proMonthlyLimit: proMonthly,
          ultraMonthlyLimit: ultraMonthly,
        };
        await saveQuotaSettings(adminEmail, nextCfg);
        const parsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
          '/api/admin/quota-config',
          {
            method: 'POST',
            body: JSON.stringify({
              adminEmail,
              quotaConfig: { ...nextCfg, updatedAt: Date.now() },
            }),
          },
          '/api/admin/quota-config'
        );
        if (!parsed.ok && !parsed.isNetworkError) {
          throw new Error(parsed.errorMessage || 'Failed to sync quota policy to backend.');
        }
        await appendAdminAuditLog({
          category: 'quota',
          action: 'Copilot Updated Quota Policy',
          details: `Enforced=${nextCfg.enforced}, Free=${freeDaily}/day & ${freeMonthly}/mo, Pro=${proMonthly}/mo, Ultra=${ultraMonthly}/mo`,
          actorEmail: adminEmail,
        });
        showToast('Quota policy synced via AI Copilot.');
        return `Quotas updated: Free=${freeDaily}/day & ${freeMonthly}/mo, Pro=${proMonthly}/mo, Ultra=${ultraMonthly}/mo.`;
      }

      case 'manage_user_suspension': {
        const target = findUserByQuery(String(p.targetQuery || ''));
        if (!target) {
          throw new Error(`No user matched "${String(p.targetQuery || '')}".`);
        }
        const suspend = Boolean(p.suspend);
        const reason = suspend
          ? String(p.reason || 'Account suspended by Super Admin.')
          : '';
        await adminSetUserSuspended(target.uid, suspend, reason);
        await appendAdminAuditLog({
          category: 'user',
          action: suspend ? 'Copilot Suspended User' : 'Copilot Reactivated User',
          details: `${target.email || target.phone || target.uid}${reason ? ` — ${reason}` : ''}`,
          targetId: target.uid,
          actorEmail: adminEmail,
        });
        showToast(
          `${suspend ? 'Suspended' : 'Reactivated'} ${target.email || target.name}.`
        );
        return `${suspend ? 'Suspended' : 'Reactivated'} ${target.email || target.name}.`;
      }

      case 'change_user_plan': {
        const target = findUserByQuery(String(p.targetQuery || ''));
        if (!target) {
          throw new Error(`No user matched "${String(p.targetQuery || '')}".`);
        }
        const plan =
          p.plan === 'pro' || p.plan === 'ultra' ? p.plan : 'free';
        await adminUpdateUserPlan(target.uid, plan, {
          adminEmail,
          mode: 'change',
          note: `Updated via Admin Copilot to ${plan.toUpperCase()}`,
        });
        await appendAdminAuditLog({
          category: 'user',
          action: `Copilot Plan -> ${plan.toUpperCase()}`,
          details: `${target.email || target.name} moved to ${plan}`,
          targetId: target.uid,
          actorEmail: adminEmail,
        });
        showToast(`${target.email || target.name} moved to ${plan.toUpperCase()}.`);
        return `Updated ${target.email || target.name} to ${plan.toUpperCase()} tier.`;
      }

      case 'grant_wallet_or_token_offer': {
        if (!canManageFinance) {
          throw new Error('Restricted: Only Super Admin or Finance Admin can grant wallet credits.');
        }
        const scope = String(p.scope || 'all_users');
        const tokenBonus = Math.max(0, Math.round(Number(p.tokenBonus || 0)));
        const messageCredits = Math.max(0, Math.round(Number(p.messageCredits || 0)));
        const reason =
          String(p.reason || '').trim() ||
          `Admin Token Offer (+${tokenBonus.toLocaleString('en-IN')} tokens)`;

        if (tokenBonus === 0 && messageCredits === 0) {
          throw new Error('Token bonus or message credit amount must be > 0.');
        }

        let targetUsers: UserProfile[] = [];
        if (scope === 'single_user') {
          const single = findUserByQuery(String(p.targetQuery || ''));
          if (!single) {
            throw new Error(`No user matched "${String(p.targetQuery || '')}".`);
          }
          targetUsers = [single];
        } else if (scope === 'free_users') {
          targetUsers = safeUsers.filter((u) => (u?.activePlan || 'free') === 'free' && !u?.isSuspended);
        } else if (scope === 'pro_users') {
          targetUsers = safeUsers.filter((u) => u?.activePlan === 'pro' && !u?.isSuspended);
        } else if (scope === 'ultra_users') {
          targetUsers = safeUsers.filter((u) => u?.activePlan === 'ultra' && !u?.isSuspended);
        } else {
          targetUsers = safeUsers.filter((u) => Boolean(u) && !u.isSuspended);
        }

        if (targetUsers.length === 0) {
          throw new Error('No eligible users found for this token offer scope.');
        }

        let succeeded = 0;
        let failed = 0;
        let firstError = '';
        for (const u of targetUsers) {
          try {
            await adminAdjustUserWallet({
              targetUid: u.uid,
              targetEmail: u.email || u.phone || u.name,
              type: 'credit',
              messageCreditsDelta: messageCredits,
              tokenBonusDelta: tokenBonus,
              reason,
              actorEmail: adminEmail,
              currentCredits: u.walletMessageCredits ?? 0,
              currentConsumed: u.walletMessagesConsumed ?? 0,
              currentTokenBonus: u.walletTokenBonus ?? 0,
            });
            succeeded += 1;
          } catch (err) {
            failed += 1;
            if (!firstError) {
              firstError = err instanceof Error ? err.message : 'Wallet update failed';
            }
          }
        }

        if (succeeded === 0) {
          throw new Error(
            firstError || `Failed to credit all ${targetUsers.length} eligible user(s).`
          );
        }

        const broadcastTitle = String(p.broadcastTitle || '').trim();
        const broadcastMsg = String(p.broadcastMessage || '').trim();
        if (broadcastTitle || broadcastMsg) {
          await saveBroadcastAlert(adminEmail, {
            active: true,
            title: broadcastTitle || 'Special Token Offer Live!',
            message:
              broadcastMsg ||
              `+${tokenBonus.toLocaleString('en-IN')} bonus tokens credited to your account.`,
            severity: 'promo',
          });
        }

        await appendAdminAuditLog({
          category: 'wallet',
          action: `Copilot Token Offer (${scope})`,
          details: `Credited +${tokenBonus.toLocaleString('en-IN')} tokens${messageCredits ? ` & +${messageCredits} msgs` : ''} to ${succeeded}/${targetUsers.length} users${failed > 0 ? ` (${failed} failed)` : ''} — ${reason}`,
          actorEmail: adminEmail,
        });
        showToast(
          `Offer launched: +${tokenBonus.toLocaleString('en-IN')} tokens credited to ${succeeded} user(s).`
        );
        return `Credited +${tokenBonus.toLocaleString('en-IN')} tokens${messageCredits ? ` and +${messageCredits} messages` : ''} to ${succeeded} of ${targetUsers.length} user(s)${failed > 0 ? ` (${failed} failed)` : ''}.`;
      }

      case 'manage_promo_code': {
        if (!canManageFinance) {
          throw new Error('Restricted: Only Super Admin or Finance Admin can manage promo codes.');
        }
        const mode = String(p.mode || 'create_or_update');
        const code = String(p.code || '')
          .toUpperCase()
          .replace(/[^A-Z0-9_-]/g, '');
        if (!code) throw new Error('Valid promo code string is required.');

        if (mode === 'delete') {
          await deletePromoCode(code);
          await appendAdminAuditLog({
            category: 'promo',
            action: `Copilot Deleted Promo ${code}`,
            details: `Removed promo code ${code}`,
            targetId: code,
            actorEmail: adminEmail,
          });
          showToast(`Deleted promo ${code}.`);
          return `Promo code ${code} deleted.`;
        }
        if (mode === 'pause' || mode === 'resume') {
          const active = mode === 'resume';
          await togglePromoCodeActive(code, active);
          await appendAdminAuditLog({
            category: 'promo',
            action: `Copilot ${active ? 'Resumed' : 'Paused'} Promo ${code}`,
            details: `Promo ${code} active=${active}`,
            targetId: code,
            actorEmail: adminEmail,
          });
          showToast(`Promo ${code} ${active ? 'resumed' : 'paused'}.`);
          return `Promo ${code} ${active ? 'activated' : 'paused'}.`;
        }

        const pct = Math.min(95, Math.max(1, Math.round(Number(p.discountPercent || 20))));
        const scope =
          p.applicablePlans === 'pro' || p.applicablePlans === 'ultra'
            ? p.applicablePlans
            : 'all';
        const validUntil = String(p.validUntil || '').trim() || defaultFutureDate();
        await createOrUpdatePromoCode(adminEmail, {
          code,
          discountPercent: pct,
          applicablePlans: scope,
          validUntil,
          active: true,
        });
        await appendAdminAuditLog({
          category: 'promo',
          action: `Copilot Created Promo ${code}`,
          details: `${pct}% OFF (${scope}) until ${validUntil}`,
          targetId: code,
          actorEmail: adminEmail,
        });
        showToast(`Promo ${code} (${pct}% OFF) active.`);
        return `Promo ${code} (${pct}% OFF, ${scope}, valid until ${validUntil}) is live.`;
      }

      case 'set_broadcast_banner': {
        const active = Boolean(p.active);
        const title = active ? String(p.title || 'Admin Announcement') : '';
        const message = active ? String(p.message || '') : '';
        const severity =
          p.severity === 'warning' || p.severity === 'promo' ? p.severity : 'info';
        if (active && !message.trim()) {
          throw new Error('Broadcast message text is required.');
        }
        await saveBroadcastAlert(adminEmail, { active, title, message, severity });
        await appendAdminAuditLog({
          category: 'broadcast',
          action: active ? 'Copilot Published Broadcast' : 'Copilot Cleared Broadcast',
          details: active ? `[${severity.toUpperCase()}] ${title}: ${message}` : 'Banner cleared',
          actorEmail: adminEmail,
        });
        showToast(active ? 'Broadcast banner live.' : 'Broadcast banner cleared.');
        return active
          ? `Broadcast banner "${title}" published live.`
          : 'Broadcast banner cleared.';
      }

      case 'set_popup_banner': {
        const active = Boolean(p.active);
        const rawCtaUrl = active ? String(p.ctaUrl || '').trim() : '';
        if (rawCtaUrl && !/^https?:\/\//i.test(rawCtaUrl)) {
          throw new Error('CTA URL must start with https:// or http://.');
        }
        await savePopupBanner(adminEmail, {
          active,
          title: active ? String(p.title || 'Announcement') : '',
          message: active ? String(p.message || '') : '',
          imageUrl: active ? popupBanner.imageUrl || '' : '',
          imageStoragePath: active ? popupBanner.imageStoragePath || '' : '',
          ctaLabel: active ? String(p.ctaLabel || '') : '',
          ctaUrl: rawCtaUrl,
        });
        await appendAdminAuditLog({
          category: 'popup',
          action: active ? 'Copilot Published Pop-up' : 'Copilot Disabled Pop-up',
          details: active ? String(p.title || '') : 'Turned off startup modal',
          actorEmail: adminEmail,
        });
        showToast(active ? 'Startup pop-up live.' : 'Startup pop-up disabled.');
        return active ? 'Startup announcement pop-up published.' : 'Startup pop-up turned off.';
      }

      case 'set_feature_kill_switch': {
        const key = String(p.featureKey || '') as FeatureKillSwitchBooleanKey;
        if (!(key in DEFAULT_FEATURE_KILL_SWITCH) || key === ('lastActionReason' as string)) {
          throw new Error(`Unknown feature switch "${key}".`);
        }
        const enabled = Boolean(p.enabled);
        const prevSwitch = featureKillSwitch;
        const nextState: Omit<FeatureKillSwitchConfig, 'updatedBy' | 'updatedAt'> = {
          liveVoiceMode: featureKillSwitch.liveVoiceMode,
          appAutomation58: featureKillSwitch.appAutomation58,
          callSecretary: featureKillSwitch.callSecretary,
          voiceAlarms: featureKillSwitch.voiceAlarms,
          codeVault: featureKillSwitch.codeVault,
          mediaVault: featureKillSwitch.mediaVault,
          autoHisab: featureKillSwitch.autoHisab,
          [key]: enabled,
          lastActionReason: 'Updated via Admin AI Copilot',
        };
        setFeatureKillSwitch((prev) => ({ ...prev, ...nextState }));
        try {
          await saveFeatureKillSwitch(adminEmail, nextState);
          const ksParsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
            '/api/admin/feature-kill-switch',
            {
              method: 'POST',
              body: JSON.stringify({
                adminEmail,
                featureKillSwitch: { ...nextState, updatedAt: Date.now() },
              }),
            },
            '/api/admin/feature-kill-switch'
          );
          if (!ksParsed.ok && !ksParsed.isNetworkError) {
            throw new Error(ksParsed.errorMessage || 'Failed to sync feature switch to backend.');
          }
        } catch (err) {
          setFeatureKillSwitch(prevSwitch);
          throw err;
        }
        await appendAdminAuditLog({
          category: 'features',
          action: `Copilot Switch: ${key} -> ${enabled ? 'ON' : 'OFF'}`,
          details: `Feature ${key} set to ${enabled ? 'Enabled' : 'Paused'}`,
          targetId: key,
          actorEmail: adminEmail,
        });
        showToast(`${key} ${enabled ? 'enabled' : 'paused'} globally.`);
        return `Global feature "${key}" is now ${enabled ? 'ON' : 'PAUSED'}.`;
      }

      case 'set_master_app_switch': {
        const enabled = Boolean(p.enabled);
        const isAll = p.batchScope === 'all' || String(p.appName || '').toUpperCase() === 'ALL';
        const nextMap = { ...safeMasterApps };
        if (isAll) {
          for (const entry of UNIVERSAL_APP_REGISTRY) {
            nextMap[entry.name] = enabled;
          }
          setMasterApps(nextMap);
          await saveAppMasterSwitches(adminEmail, nextMap);
          await appendAdminAuditLog({
            category: 'apps',
            action: `Copilot Batch Apps (${enabled ? 'ON' : 'OFF'})`,
            details: `Set all 58 apps globally to ${enabled ? 'ON' : 'OFF'}`,
            actorEmail: adminEmail,
          });
          showToast(`All 58 apps turned ${enabled ? 'ON' : 'OFF'} globally.`);
          return `Set all ${UNIVERSAL_APP_REGISTRY.length} apps globally to ${enabled ? 'ON' : 'OFF'}.`;
        }

        const q = String(p.appName || '').trim().toLowerCase();
        const match = UNIVERSAL_APP_REGISTRY.find(
          (a) => a.name.toLowerCase() === q || a.name.toLowerCase().includes(q)
        );
        if (!match) {
          throw new Error(`App "${String(p.appName || '')}" not found in 58-App registry.`);
        }
        nextMap[match.name] = enabled;
        setMasterApps(nextMap);
        await saveAppMasterSwitches(adminEmail, nextMap);
        await appendAdminAuditLog({
          category: 'apps',
          action: `Copilot Master Switch: ${match.name} ${enabled ? 'ON' : 'OFF'}`,
          details: `Global switch for ${match.name} set to ${enabled ? 'Enabled' : 'Disabled'}`,
          targetId: match.name,
          actorEmail: adminEmail,
        });
        showToast(`${match.name} globally ${enabled ? 'ON' : 'OFF'}.`);
        return `Global master switch for ${match.name} set to ${enabled ? 'ON' : 'OFF'}.`;
      }

      case 'set_ai_behavior': {
        const nextPayload = {
          tonePreset:
            typeof p.tonePreset === 'string'
              ? (p.tonePreset as AiTonePreset)
              : aiBehavior.tonePreset,
          responseLength:
            p.responseLength === 'concise' ||
            p.responseLength === 'detailed' ||
            p.responseLength === 'balanced'
              ? p.responseLength
              : aiBehavior.responseLength,
          enforceLanguage:
            p.enforceLanguage === 'en-IN' ||
            p.enforceLanguage === 'hi-IN' ||
            p.enforceLanguage === 'hinglish' ||
            p.enforceLanguage === 'auto'
              ? p.enforceLanguage
              : aiBehavior.enforceLanguage,
          systemPromptOverride:
            typeof p.systemPromptOverride === 'string'
              ? p.systemPromptOverride.trim()
              : aiBehavior.systemPromptOverride || '',
        };
        await saveAiBehaviorSettings(adminEmail, nextPayload);
        const parsed = await safeFetchJsonWithFirebaseAuth<Record<string, unknown>>(
          '/api/admin/ai-behavior',
          {
            method: 'POST',
            body: JSON.stringify({
              adminEmail,
              behaviorConfig: { ...nextPayload, updatedAt: Date.now() },
            }),
          },
          '/api/admin/ai-behavior'
        );
        if (!parsed.ok && !parsed.isNetworkError) {
          throw new Error(parsed.errorMessage || 'Failed to sync AI behavior to backend.');
        }
        await appendAdminAuditLog({
          category: 'tone',
          action: `Copilot AI Tone -> ${nextPayload.tonePreset}`,
          details: `Length: ${nextPayload.responseLength}, Lang: ${nextPayload.enforceLanguage}`,
          actorEmail: adminEmail,
        });
        showToast('AI Behavior synced via Copilot.');
        return `Updated AI tone to "${nextPayload.tonePreset}" (${nextPayload.responseLength}, ${nextPayload.enforceLanguage}).`;
      }

      case 'trigger_key_vault_action': {
        if (!isPrimarySuperAdmin) {
          throw new Error('Restricted: Only Primary Founder Super Admin can access Gemini Key Vault.');
        }
        const kvAction = String(p.action || 'open_vault');
        if (kvAction === 'open_vault') {
          setActivePage('keys');
          return 'Opened Gemini API Key Vault tab.';
        }
        if (kvAction === 'reset_health') {
          await handleKeyRotatorAction({ action: 'reset' });
          return 'Reset cooldown/error health counters across all Gemini API key slots.';
        }
        const targetRaw = String(p.slotIdOrLabel || '').trim().toLowerCase();
        const slot = safeKeySlots.find(
          (s) =>
            (s?.id || '').toLowerCase() === targetRaw ||
            (s?.label || '').toLowerCase() === targetRaw ||
            (s?.label || '').toLowerCase().includes(targetRaw)
        );
        if (!slot) {
          throw new Error(`No Gemini key slot matched "${String(p.slotIdOrLabel || '')}".`);
        }
        if (kvAction === 'activate_slot') {
          await handleKeyRotatorAction({ action: 'activate', slotId: slot.id });
          return `Activated Gemini key slot "${slot.label}".`;
        }
        if (kvAction === 'toggle_slot') {
          await handleKeyRotatorAction({ action: 'toggle', slotId: slot.id });
          return `Toggled enable/disable state for "${slot.label}".`;
        }
        throw new Error(`Unsupported key vault action "${kvAction}".`);
      }

      default:
        throw new Error(`Unknown admin tool "${action.tool}".`);
    }
  };

  const currentNavDef =
    visibleNavItems.find((n) => n.id === activePage) ||
    visibleNavItems[0] ||
    ADMIN_NAV_ITEMS[0];

  const renderSidebarNav = (onSelectClose?: () => void) => (
    <div className="space-y-5">
      {NAV_SECTIONS.map((section) => {
        const sectionItems = visibleNavItems.filter((item) => item.section === section);
        if (sectionItems.length === 0) return null;
        return (
          <div key={section} className="space-y-1">
            <p className="px-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 tracking-wide">
              {section}
            </p>
            {sectionItems.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActivePage(item.id);
                    onSelectClose?.();
                  }}
                  className={`w-full min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950 font-semibold shadow-xs'
                      : 'text-slate-700 hover:text-slate-950 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'payments' && analytics.pendingCount > 0 && (
                    <span
                      className={`font-mono tabular-nums text-[11px] font-bold ${
                        isActive ? 'text-white dark:text-slate-950' : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {analytics.pendingCount}
                    </span>
                  )}
                  {item.id === 'scams' && scamMetrics.caught24h > 0 && (
                    <span
                      className={`font-mono tabular-nums text-[11px] font-bold ${
                        isActive ? 'text-white dark:text-slate-950' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {scamMetrics.caught24h}
                    </span>
                  )}
                  {item.id === 'keys' && (
                    <span
                      className={`font-mono tabular-nums text-[11px] ${
                        isActive ? 'text-white/90 dark:text-slate-950/90' : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {safeKeySlots.filter((s) => s?.enabled && s?.status === 'healthy').length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-dvh w-full bg-slate-50 dark:bg-[#090D14] text-slate-900 dark:text-slate-50 flex transition-colors">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col justify-between border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] sticky top-0 h-dvh">
        <div className="p-4 space-y-5 overflow-y-auto">
          <div className="flex items-center gap-3 px-1">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-400/15 border border-amber-300 dark:border-amber-400/40 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                AI Memory Pass
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                {effectiveAdminRole === 'super_admin'
                  ? 'Super Admin Console'
                  : effectiveAdminRole === 'admin'
                    ? 'Admin Operations Console'
                    : effectiveAdminRole === 'finance_admin'
                      ? 'Finance Admin Desk'
                      : effectiveAdminRole === 'readonly_admin'
                        ? 'Read-Only Observer'
                        : 'Support Admin Desk'}
              </p>
            </div>
          </div>

          <nav aria-label="Admin sections">{renderSidebarNav()}</nav>
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 bg-white dark:bg-[#0F1520]">
          {/* Theme Mode Toggle */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onSetTheme('light')}
              className={`min-h-[34px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-amber-500" />
              <span>White</span>
            </button>
            <button
              type="button"
              onClick={() => onSetTheme('dark')}
              className={`min-h-[34px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                theme === 'dark'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-amber-400" />
              <span>Dark</span>
            </button>
          </div>

          <div className="px-1">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 capitalize">
              {effectiveAdminRole.replace(/_/g, ' ')}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
              {adminEmail}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>Secure Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Full Navigation Drawer */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="md:hidden fixed inset-0 z-50 bg-slate-950/60 flex"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-72 max-w-[85vw] h-full bg-white dark:bg-[#0F1520] border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between p-4 overflow-y-auto"
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    All Admin Pages
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderSidebarNav(() => setMobileNavOpen(false))}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col min-h-dvh">
        {/* Crisp Top Header Bar */}
        <header className="sticky top-0 z-20 h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open all admin pages menu"
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {currentNavDef?.label || 'Overview & Exports'}
              </h1>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate hidden sm:block">
                Zeeshan Super-Admin Command Center · {currentNavDef?.section || 'Core & Overview'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Super-Admin AI Command Copilot Trigger */}
            <button
              type="button"
              onClick={() => setCopilotOpen(true)}
              aria-label="Open Admin AI Command Copilot"
              className="min-h-[40px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
            >
              <Sparkles className="w-4 h-4" />
              <span className="hidden sm:inline">AI Copilot</span>
            </button>

            {/* Quick Theme Switcher in Header (Visible on both Mobile & Desktop) */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to White Theme' : 'Switch to Dark Theme'}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400" />
                  <span className="hidden sm:inline">White Mode</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-slate-700" />
                  <span className="hidden sm:inline">Dark Mode</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-900 dark:border-slate-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        {/* Mobile Horizontal Page Tabs Bar for Instant Switching */}
        <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
          {visibleNavItems.map((item) => {
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </div>

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-8 py-6 space-y-6">
          {adminError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 px-4 py-3 text-xs sm:text-sm text-rose-900 dark:text-rose-200 flex items-center justify-between gap-3">
              <span>{adminError}</span>
              <button
                type="button"
                onClick={() => setAdminError('')}
                aria-label="Dismiss error"
                className="text-rose-700 dark:text-rose-300 hover:opacity-80 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {adminSuccess && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 px-4 py-3 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{adminSuccess}</span>
              </div>
              <button
                type="button"
                onClick={() => setAdminSuccess('')}
                aria-label="Dismiss confirmation"
                className="text-emerald-700 dark:text-emerald-300 hover:opacity-80 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {isReadOnlyAdmin && (
            <div className="rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-800 px-4 py-3 text-xs text-sky-900 dark:text-sky-200 flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>
                <strong>Read-Only Admin Access:</strong> You can inspect live analytics, reports, audit logs, users, sessions, and system health. All database &amp; settings mutations are disabled for your role.
              </span>
            </div>
          )}

          {/* PAGE 1: OVERVIEW & CSV EXPORTS */}
          {activePage === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Total Users</span>
                    <Users className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  </div>
                  <p className="mt-3 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    {isLoadingData ? '—' : analytics.totalUsers.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {sessionMetrics.onlineCount} active · {analytics.suspendedUsers} suspended
                  </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Free Plan (₹0)</span>
                    <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      ALWAYS FREE
                    </span>
                  </div>
                  <p className="mt-3 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    {isLoadingData ? '—' : analytics.freeUsers.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {quotaSettings.enforced
                      ? `${quotaSettings.freeDailyLimit ?? quotaSettings.freeLimit}/day · ${quotaSettings.freeMonthlyLimit ?? 100}/mo`
                      : 'Unlimited'}
                  </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Pro (₹{PERMANENT_PLAN_PRICES_INR.pro})</span>
                    <span className="font-mono text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      PRO
                    </span>
                  </div>
                  <p className="mt-3 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-300">
                    {isLoadingData ? '—' : analytics.proUsers.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {quotaSettings.enforced
                      ? `${quotaSettings.proMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.pro} msgs / month`
                      : 'Unlimited'}
                  </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Ultra (₹{PERMANENT_PLAN_PRICES_INR.ultra})</span>
                    <Crown className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <p className="mt-3 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-amber-600 dark:text-amber-400">
                    {isLoadingData ? '—' : analytics.ultraUsers.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {quotaSettings.enforced
                      ? `${quotaSettings.ultraMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.ultra} msgs / month`
                      : 'Unlimited'}
                  </p>
                </div>

                <div className="col-span-2 sm:col-span-1 rounded-2xl bg-white dark:bg-[#131A26] border border-emerald-300 dark:border-emerald-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    <span>Verified Revenue</span>
                    <IndianRupee className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="mt-3 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400">
                    {isLoadingData ? '—' : formatInr(analytics.verifiedRevenueInr)}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {analytics.approvedCount} ok · {analytics.pendingCount} pend · {analytics.rejectedCount} fail
                  </p>
                </div>
              </div>

              {/* Real AI Messages, Gemini Runtime & System Health Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>AI Messages (Today / Month)</span>
                    <BarChart3 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  </div>
                  <p className="mt-2.5 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
                    {analytics.dailyMessagesToday.toLocaleString('en-IN')} today ·{' '}
                    {analytics.monthlyMessagesThisMonth.toLocaleString('en-IN')} mo
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Sum of persisted per-UID usage counters
                  </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Gemini API Usage &amp; Errors</span>
                    <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <p className="mt-2.5 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
                    {healthReport?.keyVaultSummary
                      ? `${Number(healthReport.keyVaultSummary.totalRequests ?? 0).toLocaleString('en-IN')} reqs · ${Number(healthReport.keyVaultSummary.totalErrors ?? 0)} err`
                      : `${tokenSummary.totalTokens.toLocaleString('en-IN')} tokens`}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Tokens: {tokenSummary.totalTokens.toLocaleString('en-IN')} (₹
                    {tokenSummary.totalCostInr.toFixed(2)})
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActivePage('health')}
                  className="text-left rounded-2xl bg-white dark:bg-[#131A26] hover:border-amber-500 dark:hover:border-amber-400 border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Live System Health</span>
                    <HeartPulse className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="mt-2.5 font-mono text-xl font-bold uppercase text-slate-900 dark:text-white">
                    {healthReport ? healthReport.overallStatus || 'degraded' : isLoadingHealth ? 'Probing…' : 'Check Health'}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {healthReport
                      ? `${safeHealthServices.filter((c) => c?.status === 'operational').length}/${safeHealthServices.length} services operational`
                      : 'Open live Firestore, Auth & Gemini probes'}
                  </p>
                </button>
              </div>

              {/* Quick Navigation Shortcut Grid Across Dedicated Feature Pages */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {visibleNavItems.some((n) => n.id === 'keys') && (
                  <button
                    type="button"
                    onClick={() => setActivePage('keys')}
                    className="text-left rounded-2xl bg-white dark:bg-[#131A26] hover:border-amber-500 dark:hover:border-amber-400 border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Gemini API Key Vault
                      </span>
                      <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    </div>
                    <p className="mt-2 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
                      {safeKeySlots.length} Key Slots
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 truncate">
                      Active: {safeKeySlots.find((s) => s?.isActive)?.label || 'Configure keys'}
                    </p>
                  </button>
                )}

                {visibleNavItems.some((n) => n.id === 'payments') && (
                  <button
                    type="button"
                    onClick={() => setActivePage('payments')}
                    className="text-left rounded-2xl bg-white dark:bg-[#131A26] hover:border-amber-500 dark:hover:border-amber-400 border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        UTR Verification Queue
                      </span>
                      <ReceiptIndianRupee className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    </div>
                    <p className="mt-2 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
                      {analytics.pendingCount} Pending UTRs
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 truncate">
                      UPI: {paymentSettings.upiVpa}
                    </p>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActivePage('tokens')}
                  className="text-left rounded-2xl bg-white dark:bg-[#131A26] hover:border-amber-500 dark:hover:border-amber-400 border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      AI Usage &amp; Cost Analytics
                    </span>
                    <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <p className="mt-2 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
                    {tokenSummary.totalTokens.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Est. AI Spend: ₹{tokenSummary.totalCostInr.toFixed(2)}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActivePage('sessions')}
                  className="text-left rounded-2xl bg-white dark:bg-[#131A26] hover:border-amber-500 dark:hover:border-amber-400 border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Live Sessions &amp; Security
                    </span>
                    <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="mt-2 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
                    {sessionMetrics.onlineCount} Online · {scamMetrics.caught24h} Scams
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Real-time device &amp; fraud monitor
                  </p>
                </button>
              </div>

              {/* CSV Export Center */}
              <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Export Financial &amp; User Data (CSV / Excel)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Download UTF-8 Excel-compatible reports for users, verified UTR payments, and AI token consumption.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleExportCsv('users')}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Users CSV ({safeUsers.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportCsv('payments')}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Payments CSV ({safeRequests.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportCsv('tokens')}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    <span>Tokens CSV</span>
                  </button>
                </div>
              </div>

              {/* Universal Mobile & Vivo Share Link */}
              <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Mobile &amp; Vivo Universal App Link (PWA Ready)
                    </h2>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Share this link with any Vivo (Funtouch OS / OriginOS), Android, or iPhone user. Opens full-screen as an installable mobile app.
                  </p>
                </div>
                <div className="flex items-center gap-2 w-full lg:w-auto">
                  <input
                    type="text"
                    readOnly
                    value={
                      typeof window !== 'undefined'
                        ? window.location.origin
                        : getResolvedBackendBaseUrl()
                    }
                    className="flex-1 lg:w-[420px] min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl =
                        typeof window !== 'undefined'
                          ? window.location.origin
                          : getResolvedBackendBaseUrl();
                      void navigator.clipboard
                        .writeText(shareUrl)
                        .then(() => {
                          setCopiedShareLink(true);
                          window.setTimeout(() => setCopiedShareLink(false), 2000);
                        });
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {copiedShareLink ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PAGE 1B: REPORTS & ANALYTICS */}
          {activePage === 'reports' && (
            <ReportsAnalyticsPage
              users={safeUsers}
              payments={safeRequests}
              sessions={safeSessions}
              healthReport={healthReport}
              todayIstKey={getTodayIstDateKey()}
              currentMonthKey={getCurrentIstMonthKey()}
              onExportUsersCsv={() => void handleExportCsv('users')}
              onExportPaymentsCsv={() => void handleExportCsv('payments')}
              onExportTokensCsv={() => void handleExportCsv('tokens')}
            />
          )}

          {/* PAGE 2: UPI, QR & UTR QUEUE */}
          {activePage === 'payments' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none space-y-5">
                <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-700/80">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      UPI VPA &amp; QR Control
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                      Live checkout configuration for all users.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canManageFinance}
                    onClick={handleTogglePaymentsInstant}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50 ${
                      paymentsEnabled
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-rose-600 hover:bg-rose-700 text-white'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{paymentsEnabled ? 'ON' : 'Paused'}</span>
                  </button>
                </div>

                <form onSubmit={handleSavePaymentConfig} className="space-y-4">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Active UPI VPA ID
                    <input
                      type="text"
                      disabled={!canManageFinance}
                      value={upiVpa}
                      onChange={(e) => setUpiVpa(e.target.value)}
                      placeholder="9580065311@ptyes"
                      className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                  </label>

                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Merchant Display Name
                    <input
                      type="text"
                      disabled={!canManageFinance}
                      value={merchantName}
                      onChange={(e) => setMerchantName(e.target.value)}
                      placeholder="Zeeshan"
                      className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                  </label>

                  <div className="pt-2 space-y-3 border-t border-slate-200 dark:border-slate-700/80">
                    <span className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Checkout QR Source
                    </span>
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => setQrMode('dynamic')}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          qrMode === 'dynamic'
                            ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        Dynamic UPI QR
                      </button>
                      <button
                        type="button"
                        onClick={() => setQrMode('custom')}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          qrMode === 'custom'
                            ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        Custom Image QR
                      </button>
                    </div>

                    <div className="flex flex-col items-center rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 text-center">
                      <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                        {qrMode === 'custom' && customQrUrl ? (
                          <img
                            src={customQrUrl}
                            referrerPolicy="no-referrer"
                            alt="Custom Merchant QR"
                            className="w-36 h-36 object-contain"
                          />
                        ) : dynamicPreviewQr ? (
                          <img
                            src={dynamicPreviewQr}
                            alt={`Dynamic QR for ${upiVpa}`}
                            className="w-36 h-36 object-contain"
                          />
                        ) : (
                          <div className="w-36 h-36 flex items-center justify-center">
                            <QrCode className="w-8 h-8 text-slate-400" />
                          </div>
                        )}
                      </div>
                      <p className="mt-2.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 break-all">
                        {qrMode === 'custom' && customQrUrl
                          ? 'Active: Custom uploaded QR'
                          : `Auto QR for ${upiVpa || paymentSettings.upiVpa}`}
                      </p>

                      <input
                        ref={qrFileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleUploadCustomQr}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => qrFileInputRef.current?.click()}
                        disabled={qrUploadPct !== null || !canManageFinance}
                        className="mt-3 w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {qrUploadPct !== null ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
                            <span>Uploading ({qrUploadPct}%)…</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            <span>Upload Custom QR Image</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSavingPayment || !canManageFinance}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isSavingPayment ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>Save Payment Settings</span>
                      </>
                    )}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
                <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                        UTR &amp; Payment Verification Queue
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        Verify user UTR references, promo discounts, and screenshots in one click.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleExportCsv('payments')}
                        className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>CSV</span>
                      </button>
                      <div className="relative flex-1 sm:w-56">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={utrSearch}
                          onChange={(e) => setUtrSearch(e.target.value)}
                          placeholder="Search email, UTR, promo…"
                          className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 w-fit">
                    <button
                      type="button"
                      onClick={() => setUtrFilter('pending')}
                      className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        utrFilter === 'pending'
                          ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Pending ({analytics.pendingCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setUtrFilter('all')}
                      className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        utrFilter === 'all'
                          ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      All Submissions ({safeRequests.length})
                    </button>
                  </div>
                </div>

                {filteredRequests.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
                    {utrFilter === 'pending'
                      ? 'No pending UTR requests right now.'
                      : 'No UTR submissions match your search.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                          <th className="py-3 px-4">User &amp; Live Plan</th>
                          <th className="py-3 px-4">UTR &amp; Amount</th>
                          <th className="py-3 px-4">Proof</th>
                          <th className="py-3 px-4">Submitted</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                        {filteredRequests.map((req) => {
                          const liveUser = userMap.get(req.uid);
                          const livePlan = liveUser?.activePlan ?? req.currentPlan;
                          const isBusy = busyRowId === req.id;

                          return (
                            <tr key={req.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-middle">
                              <td className="py-3.5 px-4 min-w-[190px]">
                                <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[220px]">
                                  {req.userEmail || req.userName}
                                </p>
                                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                                  {req.userName} ·{' '}
                                  <span className="uppercase font-semibold text-amber-700 dark:text-amber-400">
                                    {livePlan}
                                  </span>
                                </p>
                              </td>

                              <td className="py-3.5 px-4 min-w-[210px]">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    {req.requestedPlan === 'ultra' ? 'Ultra Pro' : 'Pro'}
                                  </span>
                                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                                    {formatInr(req.amountInr)}
                                  </span>
                                  {req.promoCode && (
                                    <span className="font-mono text-[11px] text-amber-700 dark:text-amber-300">
                                      · {req.promoCode} (-{req.discountPercent}%)
                                    </span>
                                  )}
                                  <span
                                    className={`font-semibold capitalize ${
                                      req.status === 'approved'
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : req.status === 'rejected'
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : 'text-amber-700 dark:text-amber-300'
                                    }`}
                                  >
                                    · {req.status}
                                  </span>
                                </div>
                                <p className="mt-1 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                                  {req.utrNumber === 'UPI_INTENT_PENDING'
                                    ? 'Direct UPI (Pending Approval)'
                                    : req.utrNumber === 'SCREENSHOT_ATTACHED'
                                      ? 'Direct UPI (Screenshot Attached)'
                                      : `UTR: ${req.utrNumber}`}
                                </p>
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap">
                                {req.screenshotUrl ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxImage({
                                        url: req.screenshotUrl!,
                                        caption: `${req.userEmail} · UTR ${req.utrNumber} · ${formatInr(req.amountInr)}`,
                                      })
                                    }
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <ImageIcon className="w-3.5 h-3.5" />
                                    <span>View Proof</span>
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    No image
                                  </span>
                                )}
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                                {formatDateTime(req.createdAt)}
                              </td>

                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy || !canManageFinance}
                                    onClick={() => handleApproveUtr(req, 'pro')}
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {isBusy ? '…' : 'Pro'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy || !canManageFinance}
                                    onClick={() => handleApproveUtr(req, 'ultra')}
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {isBusy ? '…' : 'Ultra'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy || !canManageFinance}
                                    onClick={() => handleRejectUtr(req)}
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    Reject
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PAGE 3: PERMANENT SUBSCRIPTION PLANS & USAGE ANALYTICS */}
          {activePage === 'pricing' && (
            <div className="space-y-6 max-w-4xl">
              {/* Live Subscription Lifecycle Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-4 shadow-xs dark:shadow-none">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Active Paid Subs
                  </p>
                  <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                    {analytics.activePaidUsers}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Pro ({analytics.proUsers}) · Ultra ({analytics.ultraUsers})
                  </p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-4 shadow-xs dark:shadow-none">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Expired / Renewal Due
                  </p>
                  <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-rose-700 dark:text-rose-400">
                    {analytics.expiredPaidUsers}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Auto-downgrades on cycle end
                  </p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-4 shadow-xs dark:shadow-none">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Daily Messages Today
                  </p>
                  <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
                    {analytics.dailyMessagesToday.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    IST date {getTodayIstDateKey()}
                  </p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-4 shadow-xs dark:shadow-none">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Monthly Cycle Msgs
                  </p>
                  <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-amber-700 dark:text-amber-300">
                    {analytics.monthlyMessagesThisMonth.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Across active plans
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-6 sm:p-7 shadow-xs dark:shadow-none space-y-6">
                <div className="border-b border-slate-200 dark:border-slate-700/80 pb-4">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Permanent Subscription Plans
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Product plan prices &amp; paid quotas are permanently locked (Free ₹0, Pro ₹399 · 100 msgs, Ultra Pro ₹599 · 250 msgs).
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-white">Free Plan · ₹0 Forever</span>
                    <span className="text-slate-600 dark:text-slate-300 ml-2">
                      ({quotaSettings.freeDailyLimit ?? quotaSettings.freeLimit}/day · {quotaSettings.freeMonthlyLimit ?? 100}/mo · {analytics.freeUsers} users)
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    NO EXPIRY · PERMANENTLY FREE
                  </span>
                </div>

                <form onSubmit={handleSavePricing} className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          Pro Plan ({PERMANENT_PAID_MONTHLY_QUOTAS.pro} msgs/mo)
                        </span>
                        <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-300">
                          Locked: {formatInr(PERMANENT_PLAN_PRICES_INR.pro)}
                        </span>
                      </div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        Permanent Monthly Price (₹ INR)
                        <input
                          type="number"
                          readOnly
                          value={PERMANENT_PLAN_PRICES_INR.pro}
                          className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-600 dark:text-slate-300 cursor-not-allowed"
                        />
                      </label>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        Plan Subtitle
                        <input
                          type="text"
                          disabled={isReadOnlyAdmin}
                          maxLength={160}
                          value={proSubtitleInput}
                          onChange={(e) => setProSubtitleInput(e.target.value)}
                          className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                        />
                      </label>
                    </div>

                    <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1018] border border-amber-300 dark:border-amber-500/40 p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Crown className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <span>Ultra Pro ({PERMANENT_PAID_MONTHLY_QUOTAS.ultra} msgs/mo)</span>
                        </span>
                        <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">
                          Locked: {formatInr(PERMANENT_PLAN_PRICES_INR.ultra)}
                        </span>
                      </div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        Permanent Monthly Price (₹ INR)
                        <input
                          type="number"
                          readOnly
                          value={PERMANENT_PLAN_PRICES_INR.ultra}
                          className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-600 dark:text-slate-300 cursor-not-allowed"
                        />
                      </label>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        Plan Subtitle
                        <input
                          type="text"
                          disabled={isReadOnlyAdmin}
                          maxLength={160}
                          value={ultraSubtitleInput}
                          onChange={(e) => setUltraSubtitleInput(e.target.value)}
                          className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                      Last updated: {formatDateTime(pricingSettings.updatedAt)}
                    </p>
                    <button
                      type="submit"
                      disabled={isSavingPricing || isReadOnlyAdmin}
                      className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isSavingPricing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <Save className="w-4 h-4" />
                          <span>{isReadOnlyAdmin ? 'Read-Only Mode' : 'Save Plan Details'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* PAGE 4: MESSAGE RATE LIMITS & QUOTAS */}
          {activePage === 'quotas' && (
            <div className="max-w-3xl rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-6 sm:p-7 shadow-xs dark:shadow-none space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-700/80 pb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Subscription Quotas &amp; Free Daily/Monthly Limits
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Free Plan enforces BOTH daily and monthly quotas. Pro &amp; Ultra Pro enforce monthly billing-cycle quotas securely per UID on the backend.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isReadOnlyAdmin}
                  onClick={() => setQuotaEnforced((v) => !v)}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                    quotaEnforced
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{quotaEnforced ? 'Enforcement ON' : 'Enforcement OFF'}</span>
                </button>
              </div>

              <form onSubmit={handleSaveQuota} className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Free Plan Daily Quota (Messages / Day)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      disabled={isReadOnlyAdmin}
                      value={freeDailyLimitInput}
                      onChange={(e) => setFreeDailyLimitInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[5, 10, 15, 25].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={isReadOnlyAdmin}
                          onClick={() => setFreeDailyLimitInput(String(preset))}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                        >
                          {preset}/day
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Free Plan Monthly Quota (Messages / Month)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      disabled={isReadOnlyAdmin}
                      value={freeMonthlyLimitInput}
                      onChange={(e) => setFreeMonthlyLimitInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[30, 50, 100, 150].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={isReadOnlyAdmin}
                          onClick={() => setFreeMonthlyLimitInput(String(preset))}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                        >
                          {preset}/mo
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                      Pro Plan Monthly Quota (₹399 / mo)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      disabled={isReadOnlyAdmin}
                      value={proMonthlyLimitInput}
                      onChange={(e) => setProMonthlyLimitInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Standard product spec: 100 AI messages per billing month.
                    </p>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      Ultra Pro Monthly Quota (₹599 / mo)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      disabled={isReadOnlyAdmin}
                      value={ultraMonthlyLimitInput}
                      onChange={(e) => setUltraMonthlyLimitInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Standard product spec: 250 AI messages per billing month.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                    Synced with backend UID store &amp; Firestore
                  </p>
                  <button
                    type="submit"
                    disabled={isSavingQuota || isReadOnlyAdmin}
                    className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isSavingQuota ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>{isReadOnlyAdmin ? 'Read-Only Mode' : 'Save Quota Rules'}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* PAGE 5: PROMO CODES */}
          {activePage === 'promos' && (
            <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
              <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                    Promo Code Generator ({safePromos.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Create instant percentage discount codes applied directly inside user UPI checkout.
                  </p>
                </div>

                <form
                  onSubmit={handleCreatePromo}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                >
                  <label className="sm:col-span-3 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Promo Code
                    <input
                      type="text"
                      disabled={isReadOnlyAdmin}
                      value={promoCodeInput}
                      onChange={(e) =>
                        setPromoCodeInput(
                          e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '')
                        )
                      }
                      placeholder="ZEESHAN20"
                      className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                  </label>

                  <label className="sm:col-span-2 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Off (%)
                    <input
                      type="number"
                      min={1}
                      max={95}
                      disabled={isReadOnlyAdmin}
                      value={promoDiscountInput}
                      onChange={(e) => setPromoDiscountInput(e.target.value)}
                      className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                  </label>

                  <label className="sm:col-span-2 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Plan Scope
                    <select
                      disabled={isReadOnlyAdmin}
                      value={promoPlanScope}
                      onChange={(e) =>
                        setPromoPlanScope(e.target.value as 'all' | 'pro' | 'ultra')
                      }
                      className="mt-1.5 w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    >
                      <option value="all">All Paid Plans</option>
                      <option value="pro">Pro Only</option>
                      <option value="ultra">Ultra Only</option>
                    </select>
                  </label>

                  <label className="sm:col-span-3 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Valid Until
                    <input
                      type="date"
                      disabled={isReadOnlyAdmin}
                      value={promoValidUntil}
                      onChange={(e) => setPromoValidUntil(e.target.value)}
                      className="mt-1.5 w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                  </label>

                  <label className="sm:col-span-2 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Max Uses
                    <input
                      type="number"
                      min={1}
                      disabled={isReadOnlyAdmin}
                      value={promoMaxRedemptionsInput}
                      onChange={(e) => setPromoMaxRedemptionsInput(e.target.value)}
                      placeholder="Unlimited"
                      className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
                    />
                  </label>

                  <div className="sm:col-span-12">
                    <button
                      type="submit"
                      disabled={isSavingPromo || isReadOnlyAdmin}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      <span>Create / Update Promo Code</span>
                    </button>
                  </div>
                </form>
              </div>

              {safePromos.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-600 dark:text-slate-300">
                  No promo codes created yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                        <th className="py-3 px-4">Code</th>
                        <th className="py-3 px-4">Discount</th>
                        <th className="py-3 px-4">Plans</th>
                        <th className="py-3 px-4">Redemptions</th>
                        <th className="py-3 px-4">Expires</th>
                        <th className="py-3 px-4 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                      {safePromos.map((p) => {
                        const promoCodeUpper = (p?.code || '').toUpperCase();
                        const usedCount = safeRequests.filter(
                          (r) =>
                            (r?.promoCode || '').toUpperCase() === promoCodeUpper &&
                            r?.status !== 'rejected'
                        ).length;
                        return (
                          <tr key={p.code} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-middle">
                            <td className="py-3 px-4 font-mono font-bold text-amber-700 dark:text-amber-300">
                              {p.code}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                              {p.discountPercent}% OFF
                            </td>
                            <td className="py-3 px-4 uppercase text-[11px] text-slate-700 dark:text-slate-200">
                              {p.applicablePlans}
                            </td>
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                              {usedCount}
                              {p.maxRedemptions ? ` / ${p.maxRedemptions}` : ' / ∞'}
                            </td>
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              {p.validUntil}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isReadOnlyAdmin || !canManageFinance || busyRowId === p.code}
                                  onClick={() => void handleTogglePromoActive(p)}
                                  className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                                    p.active
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {busyRowId === p.code ? '…' : p.active ? 'Active' : 'Paused'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isReadOnlyAdmin || !canManageFinance || busyRowId === p.code}
                                  onClick={() => void handleDeletePromo(p)}
                                  aria-label={`Delete ${p.code}`}
                                  className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* PAGE 6: DEDICATED GEMINI API KEY VAULT */}
          {activePage === 'keys' && (
            <GeminiKeyVaultPage
              slots={safeKeySlots}
              activeSlotId={activeKeySlotId}
              isBusy={isBusyKeyRotator}
              persistence={keyVaultPersistence}
              onRefresh={fetchKeyRotatorStatus}
              onAction={handleKeyRotatorAction}
            />
          )}

          {/* PAGE 7: AI USAGE & COST ANALYTICS */}
          {activePage === 'tokens' && (
            <TokenLeaderboardPage
              users={tokenLeaderboardUsers}
              totalTokens={tokenSummary.totalTokens}
              totalCostInr={tokenSummary.totalCostInr}
              healthReport={healthReport}
              onExportCsv={() => void handleExportCsv('tokens')}
              onSelectForWallet={(uid) => {
                setWalletTargetUid(uid);
                setActivePage('wallet');
              }}
            />
          )}

          {/* PAGE 8: QUOTA & CREDITS MANAGEMENT (WALLET) */}
          {activePage === 'wallet' && (
            <WalletCreditsPage
              users={safeUsers}
              walletTxs={safeWalletTxs}
              targetUid={walletTargetUid}
              setTargetUid={setWalletTargetUid}
              txType={walletTxType}
              setTxType={setWalletTxType}
              msgDelta={walletMsgDelta}
              setMsgDelta={setWalletMsgDelta}
              tokenDelta={walletTokenDelta}
              setTokenDelta={setWalletTokenDelta}
              reason={walletReason}
              setReason={setWalletReason}
              isSaving={isSavingWallet}
              isReadOnly={isReadOnlyAdmin || !canManageFinance}
              onSubmit={handleAdjustWallet}
            />
          )}

          {/* PAGE 9: AI BEHAVIOR & TONE OVERRIDE */}
          {activePage === 'ai_tone' && (
            <AiBehaviorPage
              aiBehavior={aiBehavior}
              tonePreset={tonePresetInput}
              setTonePreset={setTonePresetInput}
              responseLength={responseLengthInput}
              setResponseLength={setResponseLengthInput}
              enforceLanguage={enforceLangInput}
              setEnforceLanguage={setEnforceLangInput}
              systemPrompt={systemPromptInput}
              setSystemPrompt={setSystemPromptInput}
              hindiVoiceEnabled={hindiVoiceInput}
              setHindiVoiceEnabled={setHindiVoiceInput}
              statusAnnouncementsEnabled={statusAnnouncementsInput}
              setStatusAnnouncementsEnabled={setStatusAnnouncementsInput}
              customErrorMessage={customErrorMsgInput}
              setCustomErrorMessage={setCustomErrorMsgInput}
              isSaving={isSavingAiBehavior}
              isReadOnly={isReadOnlyAdmin}
              onSubmit={handleSaveAiBehavior}
            />
          )}

          {/* PAGE 10: REMOTE APP FEATURE KILL-SWITCH */}
          {activePage === 'killswitch' && (
            <FeatureKillSwitchPage
              killSwitch={featureKillSwitch}
              onToggle={(k, reason) => void handleToggleKillSwitch(k, reason)}
              globalKillSwitch={globalKillSwitch}
              isPrimarySuperAdmin={isPrimarySuperAdmin}
              isReadOnly={isReadOnlyAdmin}
              isSavingGlobalKillSwitch={isSavingGlobalKillSwitch}
              onSaveGlobalKillSwitch={handleSaveGlobalKillSwitch}
            />
          )}

          {/* PAGE 11: 58-APP HUB CONTROL */}
          {activePage === 'apps' && (
            <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
              <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                        58-App Hub Global Master Switch ({analytics.enabledAppsCount}/
                        {UNIVERSAL_APP_REGISTRY.length} ON)
                      </h2>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                        Bridge-Configured — Device Verification Needed
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      3-Layer API-Free OS Architecture (Android Accessibility + Deep Links/Intents + Clipboard). Live search, tap &amp; scroll require the installed Android APK with Accessibility enabled; web browsers open fallback deep links cleanly.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isSavingApps || isReadOnlyAdmin}
                      onClick={() => void handleBatchMasterApps(true)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      Enable Shown
                    </button>
                    <button
                      type="button"
                      disabled={isSavingApps || isReadOnlyAdmin}
                      onClick={() => void handleBatchMasterApps(false)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      Disable Shown
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={appSearch}
                    onChange={(e) => setAppSearch(e.target.value)}
                    placeholder="Filter 58 apps (Zomato, Blinkit, Uber, PhonePe, Lovable…)"
                    className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setAppCategoryFilter('All')}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      appCategoryFilter === 'All'
                        ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    All ({UNIVERSAL_APP_REGISTRY.length})
                  </button>
                  {APP_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setAppCategoryFilter(cat)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        appCategoryFilter === cat
                          ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-700/80">
                {filteredApps.map((entry) => {
                  const enabled = safeMasterApps[entry.name] !== false;
                  return (
                    <div
                      key={entry.name}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {entry.name}
                          </p>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            Deep-Link
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-700 dark:text-sky-300">
                            Accessibility
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                            Clipboard
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 truncate">
                          {entry.category} ·{' '}
                          <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                            {entry.nativeScheme}
                          </span>{' '}
                          · <span className="font-mono text-[11px]">{entry.packageName}</span> · Zero API Keys
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        disabled={isReadOnlyAdmin}
                        aria-label={`Global toggle for ${entry.name}`}
                        onClick={() => void handleToggleSingleMasterApp(entry.name)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                          enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                            enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* PAGE 12: USERS MANAGEMENT */}
          {activePage === 'users' && (
            <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
              <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                      User Management, Plan Override &amp; Access Lock
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                      Search accounts, switch Free / Pro / Ultra instantly, or suspend abusive users.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleExportCsv('users')}
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Download className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Export CSV</span>
                    </button>
                    <div className="relative flex-1 sm:w-60">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search email, phone, name…"
                        className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 w-fit">
                  {(
                    [
                      { id: 'all', label: `All (${safeUsers.length})` },
                      { id: 'free', label: `Free (${analytics.freeUsers})` },
                      { id: 'pro', label: `Pro (${analytics.proUsers})` },
                      { id: 'ultra', label: `Ultra (${analytics.ultraUsers})` },
                      { id: 'suspended', label: `Suspended (${analytics.suspendedUsers})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setUserPlanFilter(tab.id)}
                      className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        userPlanFilter === tab.id
                          ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredUsers.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
                  No user accounts match this filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                        <th className="py-3 px-4">User Email / Phone</th>
                        <th className="py-3 px-4">Plan &amp; Expiry</th>
                        <th className="py-3 px-4">Daily / Monthly Usage</th>
                        <th className="py-3 px-4">Latest UTR</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Plan, Renewal &amp; History</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                      {filteredUsers.map((u) => {
                        const latestReq = latestRequestByUser.get(u.uid);
                        const isBusy = busyRowId === u.uid;
                        const todayKey = getTodayIstDateKey();
                        const monthKey = getCurrentIstMonthKey();
                        const dailyUsed =
                          u.dailyUsageDate === todayKey ? Number(u.dailyMessagesUsed || 0) : 0;
                        const monthlyUsed =
                          u.activePlan === 'free'
                            ? u.monthlyUsageKey === monthKey
                              ? Number(u.monthlyMessagesUsed || 0)
                              : 0
                            : Number(u.monthlyMessagesUsed || 0);
                        const freeDailyCap = quotaSettings.freeDailyLimit ?? quotaSettings.freeLimit ?? 10;
                        const tierMonthlyCap =
                          u.activePlan === 'ultra'
                            ? quotaSettings.ultraMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.ultra
                            : u.activePlan === 'pro'
                              ? quotaSettings.proMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.pro
                              : quotaSettings.freeMonthlyLimit ?? 100;
                        const isExpiredPaid =
                          u.activePlan !== 'free' &&
                          Boolean(u.subscriptionExpiresAt && u.subscriptionExpiresAt <= Date.now());
                        const expiryText =
                          u.activePlan === 'free'
                            ? 'No Expiry'
                            : u.subscriptionExpiresAt
                              ? formatDateTime(u.subscriptionExpiresAt)
                              : '—';

                        return (
                          <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-middle">
                            <td className="py-3.5 px-4 min-w-[200px]">
                              <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[240px]">
                                {u.email || u.phone || u.uid}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[240px]">
                                {u.name} · {u.authProvider}
                              </p>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span
                                className={`font-semibold ${
                                  u.activePlan === 'ultra'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : u.activePlan === 'pro'
                                      ? 'text-amber-600 dark:text-amber-300'
                                      : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {u.activePlan === 'ultra'
                                  ? `Ultra (₹${PERMANENT_PLAN_PRICES_INR.ultra})`
                                  : u.activePlan === 'pro'
                                    ? `Pro (₹${PERMANENT_PLAN_PRICES_INR.pro})`
                                    : 'Free (₹0)'}
                              </span>
                              <p
                                className={`mt-0.5 font-mono text-[11px] ${
                                  isExpiredPaid
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {isExpiredPaid ? 'Expired · ' : ''}
                                {expiryText}
                              </p>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-200">
                              <div>
                                Day: {dailyUsed}
                                {u.activePlan === 'free' ? `/${freeDailyCap}` : ''}
                              </div>
                              <div>
                                Mo: {monthlyUsed}/{tierMonthlyCap}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-200">
                              {latestReq ? `${latestReq.utrNumber} (${latestReq.status})` : '—'}
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap">
                              {u.isSuspended ? (
                                <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-semibold">
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  Suspended
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                                  <UserCheck className="w-3.5 h-3.5" />
                                  {u.subscriptionStatus === 'expired' ? 'Expired->Free' : 'Active'}
                                </span>
                              )}
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {(['free', 'pro', 'ultra'] as const).map((tier) => (
                                  <button
                                    key={tier}
                                    type="button"
                                    disabled={isBusy || u.activePlan === tier || isReadOnlyAdmin}
                                    onClick={() =>
                                      setPendingPlanAction({ user: u, nextPlan: tier, mode: 'change' })
                                    }
                                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase cursor-pointer disabled:cursor-default disabled:opacity-60 ${
                                      u.activePlan === tier
                                        ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                                        : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600'
                                    }`}
                                  >
                                    {tier}
                                  </button>
                                ))}
                                {u.activePlan !== 'free' && (
                                  <button
                                    type="button"
                                    disabled={isBusy || isReadOnlyAdmin}
                                    onClick={() =>
                                      setPendingPlanAction({
                                        user: u,
                                        nextPlan: u.activePlan,
                                        mode: 'renew',
                                      })
                                    }
                                    className="min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                                  >
                                    +30d
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setHistoryTargetUser(u)}
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>Inspect</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || isReadOnlyAdmin}
                                  onClick={() => {
                                    setSuspendTarget(u);
                                    setSuspendReasonInput(
                                      u.suspendedReason || 'Policy violation / payment dispute'
                                    );
                                  }}
                                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                    u.isSuspended
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700'
                                  }`}
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>{u.isSuspended ? 'Unban' : 'Ban'}</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* PAGE 13: MULTI-ADMIN ROLES */}
          {activePage === 'roles' && (
            <AdminRolesPage
              isPrimarySuperAdmin={isPrimarySuperAdmin}
              primaryEmail={SUPER_ADMIN_EMAIL}
              roles={safeAdminRoles}
              emailInput={roleEmailInput}
              setEmailInput={setRoleEmailInput}
              roleInput={roleTypeInput}
              setRoleInput={setRoleTypeInput}
              labelInput={roleLabelInput}
              setLabelInput={setRoleLabelInput}
              isSaving={isSavingRole}
              onSaveRole={handleSaveAdminRole}
              onDeleteRole={(r) => void handleDeleteAdminRole(r)}
            />
          )}

          {/* PAGE 14: LIVE SESSIONS & DEVICE INSPECTOR */}
          {activePage === 'sessions' && (
            <LiveSessionsPage
              sessions={filteredSessions}
              metrics={sessionMetrics}
              search={sessionSearch}
              setSearch={setSessionSearch}
              isReadOnly={isReadOnlyAdmin}
              canTerminate={canTerminateSessions}
              terminatingUid={terminatingUid}
              onTerminateSession={handleTerminateSession}
            />
          )}

          {/* PAGE 15: SCAM & FRAUD SHIELD LOGS */}
          {activePage === 'scams' && (
            <ScamShieldAdminPage
              reports={filteredScamReports}
              metrics={scamMetrics}
              payments={safeRequests}
              healthReport={healthReport}
              filter={scamFilter}
              setFilter={setScamFilter}
              isReadOnly={isReadOnlyAdmin || !canDeleteScamReports}
              onDeleteReport={(id) => void handleDeleteScamReport(id)}
            />
          )}

          {/* PAGE 16: UNIFIED ANNOUNCEMENTS & NOTIFICATIONS */}
          {activePage === 'announcements' && (
            <AnnouncementsPage
              broadcastAlert={broadcastAlert}
              popupBanner={popupBanner}
              adminEmail={adminEmail}
              isReadOnly={isReadOnlyAdmin}
              onSaveBroadcast={handleSaveBroadcastUnified}
              onSavePopup={handleSavePopupUnified}
              onUploadPopupImage={handleUploadUnifiedPopupImage}
            />
          )}

          {/* PAGE 17: ADMIN AUDIT LOGS */}
          {activePage === 'audit' && (
            <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
              <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                      Super Admin Audit Logs ({filteredAuditLogs.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                      Immutable chronological ledger across pricing, quota, UTR, wallet, Gemini key, role, session, and export actions.
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64 shrink-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Search action or details…"
                      className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 w-fit">
                  {(
                    [
                      'all',
                      'payment',
                      'pricing',
                      'quota',
                      'user',
                      'wallet',
                      'features',
                      'tone',
                      'roles',
                      'sessions',
                      'keys',
                      'popup',
                      'security',
                      'export',
                      'apps',
                      'broadcast',
                      'promo',
                      'health',
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setAuditCategoryFilter(cat)}
                      className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize cursor-pointer ${
                        auditCategoryFilter === cat
                          ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {filteredAuditLogs.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
                  No admin audit logs recorded yet. Perform any admin update to log an entry here.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                        <th className="py-3 px-4">Timestamp</th>
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-4">Action</th>
                        <th className="py-3 px-4">Actor &amp; Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                      {filteredAuditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-top">
                          <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                            {formatDateTime(log.createdAt)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap uppercase font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            {log.category}
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {log.action}
                          </td>
                          <td className="py-3 px-4 text-slate-700 dark:text-slate-200 min-w-[260px]">
                            <p>{log.details}</p>
                            {log.actorEmail && (
                              <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                Actor: {log.actorEmail}
                              </p>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* PAGE 18: LIVE SYSTEM HEALTH & DIAGNOSTICS */}
          {activePage === 'health' && (
            <SystemHealthPage
              report={healthReport}
              loading={isLoadingHealth}
              error={healthError}
              onRefresh={fetchSystemHealth}
            />
          )}
        </main>
      </div>

      {/* Confirm Subscription Plan / Renewal Change Modal */}
      {pendingPlanAction && (
        <div
          onClick={() => setPendingPlanAction(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {pendingPlanAction.mode === 'renew'
                    ? `Confirm +30 Day Renewal (${pendingPlanAction.nextPlan.toUpperCase()})`
                    : `Confirm Plan Change -> ${pendingPlanAction.nextPlan.toUpperCase()}`}
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Target: <strong>{pendingPlanAction.user.email || pendingPlanAction.user.phone || pendingPlanAction.user.name}</strong>. This updates Firestore &amp; backend subscription quota and writes an audit log entry.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingPlanAction(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingPlanAction(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyRowId === pendingPlanAction.user.uid}
                onClick={() => {
                  const act = pendingPlanAction;
                  setPendingPlanAction(null);
                  void handleUserPlanChange(act.user, act.nextPlan, act.mode);
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Confirm &amp; Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Suspend / Reactivate Confirmation Modal */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {suspendTarget.isSuspended ? 'Reactivate User Account' : 'Suspend User Account'}
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {suspendTarget.email || suspendTarget.phone || suspendTarget.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!suspendTarget.isSuspended && (
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Suspension Reason (shown to user)
                <input
                  type="text"
                  maxLength={300}
                  value={suspendReasonInput}
                  onChange={(e) => setSuspendReasonInput(e.target.value)}
                  className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-rose-500"
                />
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyRowId === suspendTarget.uid}
                onClick={() => void handleConfirmSuspend()}
                className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  suspendTarget.isSuspended
                    ? 'bg-emerald-600 text-white'
                    : 'bg-rose-600 text-white'
                }`}
              >
                {suspendTarget.isSuspended ? 'Restore Access' : 'Confirm Suspend'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Proof Screenshot Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
              <p className="text-xs font-mono text-slate-800 dark:text-slate-100 truncate">
                {lightboxImage.caption}
              </p>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close screenshot preview"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 dark:bg-[#090D14] flex items-center justify-center max-h-[75dvh]">
              <img
                src={lightboxImage.url}
                referrerPolicy="no-referrer"
                alt="User payment screenshot proof"
                className="max-h-[68dvh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* User Profile, Quota & Subscription Inspector Modal */}
      {historyTargetUser && (
        <div
          onClick={() => setHistoryTargetUser(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  User Profile &amp; Subscription Inspector
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  {historyTargetUser.email || historyTargetUser.phone || historyTargetUser.name} ·{' '}
                  <span className="font-mono text-[11px]">UID: {historyTargetUser.uid}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTargetUser(null)}
                aria-label="Close user inspector"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 max-h-[72dvh] overflow-y-auto space-y-5">
              {/* Account Telemetry Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Active Plan</span>
                  <p className="mt-1 font-semibold uppercase text-amber-700 dark:text-amber-300">
                    {historyTargetUser.activePlan} ({historyTargetUser.subscriptionStatus || 'active'})
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Billing Cycle</span>
                  <p className="mt-1 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                    {historyTargetUser.activePlan === 'free'
                      ? 'Permanent Free'
                      : historyTargetUser.subscriptionExpiresAt
                        ? `Exp ${formatDateTime(historyTargetUser.subscriptionExpiresAt)}`
                        : '—'}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Msg Usage</span>
                  <p className="mt-1 font-mono text-slate-800 dark:text-slate-200">
                    Day:{' '}
                    {historyTargetUser.dailyUsageDate === getTodayIstDateKey()
                      ? Number(historyTargetUser.dailyMessagesUsed || 0)
                      : 0}{' '}
                    · Mo: {Number(historyTargetUser.monthlyMessagesUsed || 0)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Bonus Wallet</span>
                  <p className="mt-1 font-mono text-slate-800 dark:text-slate-200">
                    +
                    {Math.max(
                      0,
                      (historyTargetUser.walletMessageCredits ?? 0) -
                        (historyTargetUser.walletMessagesConsumed ?? 0)
                    )}{' '}
                    msgs
                  </p>
                </div>
              </div>

              {/* Quick Inspector Actions */}
              {!isReadOnlyAdmin && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(['free', 'pro', 'ultra'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      disabled={historyTargetUser.activePlan === tier}
                      onClick={() => {
                        const target = historyTargetUser;
                        setHistoryTargetUser(null);
                        setPendingPlanAction({ user: target, nextPlan: tier, mode: 'change' });
                      }}
                      className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold uppercase bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 cursor-pointer disabled:opacity-45"
                    >
                      Set {tier}
                    </button>
                  ))}
                  {historyTargetUser.activePlan !== 'free' && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = historyTargetUser;
                        setHistoryTargetUser(null);
                        setPendingPlanAction({
                          user: target,
                          nextPlan: target.activePlan,
                          mode: 'renew',
                        });
                      }}
                      className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                    >
                      Renew +30 Days
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const target = historyTargetUser;
                      setHistoryTargetUser(null);
                      setSuspendTarget(target);
                      setSuspendReasonInput(target.suspendedReason || 'Policy violation / payment dispute');
                    }}
                    className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 cursor-pointer"
                  >
                    {historyTargetUser.isSuspended ? 'Unban Account' : 'Suspend Account'}
                  </button>
                </div>
              )}

              <div className="border-t border-slate-200 dark:border-slate-700/80 pt-4 space-y-2">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Subscription Lifecycle History
                </h4>
                {safeHistoryEntries.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    No subscription lifecycle events recorded yet for this account.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/80">
                    {safeHistoryEntries.map((ev) => (
                      <div key={ev.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white capitalize">
                            {(ev.action || 'updated').replace(/_/g, ' ')} · {(ev.plan || 'free').toUpperCase()}
                            {Number(ev.amountInr || 0) > 0 ? ` (₹${ev.amountInr})` : ''}
                          </p>
                          {ev.note && (
                            <p className="mt-0.5 text-slate-600 dark:text-slate-300">{ev.note}</p>
                          )}
                          {(ev.utrNumber || ev.actorEmail) && (
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {ev.utrNumber ? `UTR: ${ev.utrNumber}` : ''}
                              {ev.utrNumber && ev.actorEmail ? ' · ' : ''}
                              {ev.actorEmail ? `By: ${ev.actorEmail}` : ''}
                            </p>
                          )}
                        </div>
                        <div className="text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          <div>{formatDateTime(ev.createdAt)}</div>
                          {ev.expiresAt && ev.expiresAt > 0 && (
                            <div>Exp: {formatDateTime(ev.expiresAt)}</div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {safeRequests.filter((r) => r?.uid === historyTargetUser.uid).length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Submitted UTR Requests
                  </h4>
                  {safeRequests
                    .filter((r) => r?.uid === historyTargetUser.uid)
                    .map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <span className="font-semibold uppercase">{req.requestedPlan || 'pro'}</span> · ₹{Number(req.amountInr || 0)} ·{' '}
                          <span className="font-mono">{req.utrNumber || '—'}</span>
                        </div>
                        <span className="uppercase font-semibold text-[11px] text-amber-700 dark:text-amber-300">
                          {req.status || 'pending'}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <AdminAiCopilot
        isOpen={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        adminEmail={adminEmail}
        isFounder={isPrimarySuperAdmin}
        isReadOnly={isReadOnlyAdmin}
        snapshot={adminCopilotSnapshot}
        onExecuteAction={executeCopilotAction}
      />
    </div>
  );
};
