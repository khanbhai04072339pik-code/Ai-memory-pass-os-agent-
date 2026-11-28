import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  Ban,
  Bot,
  CheckCircle2,
  ClipboardList,
  Coins,
  Copy,
  Crown,
  Download,
  Gauge,
  Image as ImageIcon,
  IndianRupee,
  KeyRound,
  LayoutDashboard,
  Loader2,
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
import { fetchWithFirebaseAuth } from '../lib/apiClient';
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
  adminUpdateUserPlan,
  appendAdminAuditLog,
  createOrUpdatePromoCode,
  deleteAdminRole,
  deletePromoCode,
  deleteScamReport,
  getEncryptedKeyVaultBackup,
  getTodayIstDateKey,
  saveAiBehaviorSettings,
  saveAppMasterSwitches,
  saveBroadcastAlert,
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
  subscribeWalletTransactionsForAdmin,
  togglePromoCodeActive,
  uploadAdminCustomQr,
  uploadAdminPopupBannerImage,
  upsertAdminRole,
} from '../lib/firestoreService';
import {
  downloadPaymentsCsv,
  downloadTokenLeaderboardCsv,
  downloadUsersCsv,
} from '../lib/csvExport';
import { buildUpiPaymentUri } from '../lib/androidBridge';
import type { ThemeMode } from '../lib/theme';
import { AdminAiCopilot, type CopilotProposedAction } from './admin/AdminAiCopilot';
import { GeminiKeyVaultPage, type KeyVaultActionResult } from './admin/GeminiKeyVaultPage';
import {
  AdminRolesPage,
  AiBehaviorPage,
  FeatureKillSwitchPage,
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
  | 'broadcast'
  | 'popup'
  | 'audit';

type NavSectionName =
  | 'Core'
  | 'Monetization'
  | 'AI & Gemini Keys'
  | 'Apps & Features'
  | 'Users & Security'
  | 'Messaging & Logs';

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
  { id: 'overview', section: 'Core', label: 'Overview & Exports', shortLabel: 'Home', icon: LayoutDashboard, roles: ['super_admin', 'finance_admin', 'support_admin'] },
  { id: 'payments', section: 'Monetization', label: 'UPI, QR & UTR Queue', shortLabel: 'UTR', icon: ReceiptIndianRupee, roles: ['super_admin', 'finance_admin'] },
  { id: 'pricing', section: 'Monetization', label: 'Pricing & Plans', shortLabel: 'Pricing', icon: IndianRupee, roles: ['super_admin', 'finance_admin'] },
  { id: 'quotas', section: 'Monetization', label: 'Message Rate Limits', shortLabel: 'Quotas', icon: Gauge, roles: ['super_admin', 'support_admin'] },
  { id: 'promos', section: 'Monetization', label: 'Promo Codes', shortLabel: 'Promos', icon: Tag, roles: ['super_admin', 'finance_admin', 'support_admin'] },
  { id: 'keys', section: 'AI & Gemini Keys', label: 'Gemini API Keys', shortLabel: 'API Keys', icon: KeyRound, roles: ['super_admin'], founderOnly: true },
  { id: 'tokens', section: 'AI & Gemini Keys', label: 'Token Leaderboard', shortLabel: 'Tokens', icon: Coins, roles: ['super_admin', 'finance_admin', 'support_admin'] },
  { id: 'wallet', section: 'AI & Gemini Keys', label: 'User Wallet Credits', shortLabel: 'Wallet', icon: Wallet, roles: ['super_admin', 'finance_admin'] },
  { id: 'ai_tone', section: 'AI & Gemini Keys', label: 'AI Behavior & Tone', shortLabel: 'AI Tone', icon: Bot, roles: ['super_admin', 'support_admin'] },
  { id: 'killswitch', section: 'Apps & Features', label: 'Feature Kill-Switch', shortLabel: 'Switches', icon: Sliders, roles: ['super_admin', 'support_admin'] },
  { id: 'apps', section: 'Apps & Features', label: '58-App Hub Control', shortLabel: '58 Apps', icon: Smartphone, roles: ['super_admin', 'support_admin'] },
  { id: 'users', section: 'Users & Security', label: 'Users Management', shortLabel: 'Users', icon: Users, roles: ['super_admin', 'support_admin'] },
  { id: 'roles', section: 'Users & Security', label: 'Admin Roles', shortLabel: 'Roles', icon: UserCog, roles: ['super_admin'], founderOnly: true },
  { id: 'sessions', section: 'Users & Security', label: 'Live Sessions', shortLabel: 'Sessions', icon: Activity, roles: ['super_admin', 'support_admin'] },
  { id: 'scams', section: 'Users & Security', label: 'Scam & Fraud Shield', shortLabel: 'Scams', icon: ShieldAlert, roles: ['super_admin', 'support_admin'] },
  { id: 'broadcast', section: 'Messaging & Logs', label: 'Broadcast Banner', shortLabel: 'Banner', icon: Megaphone, roles: ['super_admin', 'support_admin'] },
  { id: 'popup', section: 'Messaging & Logs', label: 'Startup Pop-up Modal', shortLabel: 'Pop-up', icon: Sparkles, roles: ['super_admin', 'support_admin'] },
  { id: 'audit', section: 'Messaging & Logs', label: 'Audit Logs', shortLabel: 'Logs', icon: ClipboardList, roles: ['super_admin', 'finance_admin', 'support_admin'] },
];

const NAV_SECTIONS: NavSectionName[] = [
  'Core',
  'Monetization',
  'AI & Gemini Keys',
  'Apps & Features',
  'Users & Security',
  'Messaging & Logs',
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
  const isPrimarySuperAdmin =
    adminEmail.trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();

  const visibleNavItems = useMemo(
    () =>
      ADMIN_NAV_ITEMS.filter(
        (item) =>
          item.roles.includes(adminRole) &&
          (!item.founderOnly || isPrimarySuperAdmin)
      ),
    [adminRole, isPrimarySuperAdmin]
  );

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
  const [freeLimitInput, setFreeLimitInput] = useState(String(DEFAULT_QUOTA_SETTINGS.freeLimit));
  const [proLimitInput, setProLimitInput] = useState(String(DEFAULT_QUOTA_SETTINGS.proLimit));
  const [ultraLimitInput, setUltraLimitInput] = useState(String(DEFAULT_QUOTA_SETTINGS.ultraLimit));
  const [isSavingQuota, setIsSavingQuota] = useState(false);

  // Payments & Users filter state
  const [utrFilter, setUtrFilter] = useState<'pending' | 'all'>('pending');
  const [utrSearch, setUtrSearch] = useState('');
  const [userPlanFilter, setUserPlanFilter] = useState<'all' | 'free' | 'pro' | 'ultra' | 'suspended'>('all');
  const [userSearch, setUserSearch] = useState('');
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<UserProfile | null>(null);
  const [suspendReasonInput, setSuspendReasonInput] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption: string } | null>(null);

  // 58-App Hub state
  const [appSearch, setAppSearch] = useState('');
  const [appCategoryFilter, setAppCategoryFilter] = useState<'All' | AppCategory>('All');
  const [isSavingApps, setIsSavingApps] = useState(false);

  // Broadcast Alert state
  const [alertActive, setAlertActive] = useState(false);
  const [alertTitle, setAlertTitle] = useState('');
  const [alertMessage, setAlertMessage] = useState('');
  const [alertSeverity, setAlertSeverity] = useState<'info' | 'warning' | 'promo'>('info');
  const [isSavingAlert, setIsSavingAlert] = useState(false);

  // Custom Popup Banner Creator state
  const [popupTitle, setPopupTitle] = useState('');
  const [popupMessage, setPopupMessage] = useState('');
  const [popupImageUrl, setPopupImageUrl] = useState('');
  const [popupImageStoragePath, setPopupImageStoragePath] = useState('');
  const [popupCtaLabel, setPopupCtaLabel] = useState('');
  const [popupCtaUrl, setPopupCtaUrl] = useState('');
  const [popupUploadPct, setPopupUploadPct] = useState<number | null>(null);
  const [isSavingPopup, setIsSavingPopup] = useState(false);
  const popupFileInputRef = useRef<HTMLInputElement>(null);

  // AI Tone Override state
  const [tonePresetInput, setTonePresetInput] = useState<AiTonePreset>('balanced');
  const [responseLengthInput, setResponseLengthInput] = useState<'concise' | 'balanced' | 'detailed'>('balanced');
  const [enforceLangInput, setEnforceLangInput] = useState<'auto' | 'en-IN' | 'hi-IN' | 'hinglish'>('auto');
  const [systemPromptInput, setSystemPromptInput] = useState('');
  const [isSavingAiBehavior, setIsSavingAiBehavior] = useState(false);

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
  const [isSavingPromo, setIsSavingPromo] = useState(false);

  // Audit Log filters
  const [auditCategoryFilter, setAuditCategoryFilter] = useState<'all' | AuditLogCategory>('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [copilotOpen, setCopilotOpen] = useState(false);

  const qrFileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setAdminSuccess(msg);
    window.setTimeout(() => {
      setAdminSuccess((prev) => (prev === msg ? '' : prev));
    }, 3200);
  };

  const fetchKeyRotatorStatus = useCallback(async () => {
    if (!isPrimarySuperAdmin) return;
    try {
      const [res, cloudBackup] = await Promise.all([
        fetchWithFirebaseAuth(
          `/api/admin/key-rotator?adminEmail=${encodeURIComponent(adminEmail)}`
        ),
        getEncryptedKeyVaultBackup(),
      ]);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        if (typeof errBody?.error === 'string' && errBody.error) {
          setAdminError(`Key Vault check: ${errBody.error}`);
        }
        return;
      }
      const data = await res.json();
      const serverSlots: ServerKeySlotSummary[] = Array.isArray(data.slots)
        ? (data.slots as ServerKeySlotSummary[])
        : [];
      const serverAdminCount = serverSlots.filter((s) => s.source === 'admin').length;
      const serverPersistence = (data.persistence || null) as KeyVaultPersistenceInfo | null;
      const serverBackup = data.encryptedBackup as
        | { encryptedPayload?: string; slotCount?: number; activeSlotId?: string }
        | undefined;

      // Auto-restore admin keys from encrypted Firestore cloud backup after server restart / container wipe
      if (cloudBackup && cloudBackup.slotCount > 0 && serverAdminCount < cloudBackup.slotCount) {
        try {
          const restoreRes = await fetchWithFirebaseAuth('/api/admin/key-rotator', {
            method: 'POST',
            body: JSON.stringify({
              adminEmail,
              action: 'restore_backup',
              encryptedPayload: cloudBackup.encryptedPayload,
            }),
          });
          if (restoreRes.ok) {
            const restored = await restoreRes.json();
            if (Array.isArray(restored.slots)) {
              setKeySlots(restored.slots as ServerKeySlotSummary[]);
            }
            if ('activeSlotId' in restored) {
              setActiveKeySlotId(restored.activeSlotId || null);
            }
            setKeyVaultPersistence({
              ...(restored.persistence || serverPersistence || {
                envSlotsCount: 0,
                adminSlotsCount: cloudBackup.slotCount,
                healthyCount: 0,
                hasCustomVaultSecret: true,
                diskVaultExists: true,
              }),
              cloudBackupSynced: true,
              lastBackupAt: cloudBackup.updatedAt,
            });
            if (Number(restored.restoredCount || 0) > 0) {
              showToast(
                `Auto-restored ${restored.restoredCount} Gemini key(s) from encrypted cloud backup.`
              );
            }
            return;
          }
        } catch {
          // Fall back to server slots below if restore temporarily fails
        }
      }

      setKeySlots(serverSlots);
      if ('activeSlotId' in data) {
        setActiveKeySlotId(data.activeSlotId || null);
      }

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
          lastBackupAt: cloudBackup?.updatedAt,
        });
      }
    } catch {
      // Non-fatal
    }
  }, [adminEmail, isPrimarySuperAdmin]);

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
      setFreeLimitInput(String(cfg.freeLimit));
      setProLimitInput(String(cfg.proLimit));
      setUltraLimitInput(String(cfg.ultraLimit));
    });

    const unsubApps = subscribeAppMasterSwitches((cfg) => {
      setMasterApps(cfg.apps);
    });

    const unsubAlert = subscribeBroadcastAlert((alert) => {
      setBroadcastAlert(alert);
      setAlertActive(alert.active);
      setAlertTitle(alert.title);
      setAlertMessage(alert.message);
      setAlertSeverity(alert.severity);
    });

    const unsubKillSwitch = subscribeFeatureKillSwitch(setFeatureKillSwitch);
    const unsubGlobalKillSwitch = subscribeGlobalKillSwitch(setGlobalKillSwitch);

    const unsubAiBehavior = subscribeAiBehaviorSettings((cfg) => {
      setAiBehavior(cfg);
      setTonePresetInput(cfg.tonePreset);
      setResponseLengthInput(cfg.responseLength);
      setEnforceLangInput(cfg.enforceLanguage);
      setSystemPromptInput(cfg.systemPromptOverride || '');
    });

    const unsubPopup = subscribePopupBanner((banner) => {
      setPopupBanner(banner);
      setPopupTitle(banner.title || '');
      setPopupMessage(banner.message || '');
      setPopupImageUrl(banner.imageUrl || '');
      setPopupImageStoragePath(banner.imageStoragePath || '');
      setPopupCtaLabel(banner.ctaLabel || '');
      setPopupCtaUrl(banner.ctaUrl || '');
    });

    const unsubUsers = subscribeAllUsersForAdmin((list) => {
      setUsers(list);
      loadedUsers = true;
      markReady();
    });

    const unsubReqs = subscribeAllPaymentRequestsForAdmin((list) => {
      setRequests(list);
      loadedReqs = true;
      markReady();
    });

    const unsubPromos = subscribeAllPromoCodesForAdmin(setPromos);
    const unsubAudit = subscribeAdminAuditLogsForAdmin(setAuditLogs);
    const unsubSessions = subscribeAllSessionsForAdmin(setSessions);
    const unsubScams = subscribeAllScamReportsForAdmin(setScamReports);
    const unsubWalletTxs = subscribeWalletTransactionsForAdmin(setWalletTxs);
    const unsubRoles = isPrimarySuperAdmin
      ? subscribeAdminRolesForAdmin(setAdminRoles)
      : () => undefined;

    void fetchKeyRotatorStatus();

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
  }, [isPrimarySuperAdmin, fetchKeyRotatorStatus]);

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

    void fetchWithFirebaseAuth('/api/admin/reconcile-runtime', {
      method: 'POST',
      body: JSON.stringify({
        adminEmail,
        ...(isPrimarySuperAdmin ? { globalKillSwitch } : {}),
        featureKillSwitch,
        quotaConfig: quotaSettings,
        aiBehavior,
      }),
    }).catch(() => undefined);
  }, [
    adminEmail,
    isPrimarySuperAdmin,
    globalKillSwitch,
    featureKillSwitch,
    quotaSettings,
    aiBehavior,
  ]);

  useEffect(() => {
    const cleanVpa = upiVpa.trim() || DEFAULT_PAYMENT_SETTINGS.upiVpa;
    const cleanName = merchantName.trim() || DEFAULT_PAYMENT_SETTINGS.merchantName;
    const sampleAmount = Math.max(1, Number(pricingSettings.proPriceInr) || 299);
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
    const totalUsers = users.length;
    const freeUsers = users.filter((u) => u.activePlan === 'free').length;
    const proUsers = users.filter((u) => u.activePlan === 'pro').length;
    const ultraUsers = users.filter((u) => u.activePlan === 'ultra').length;
    const suspendedUsers = users.filter((u) => Boolean(u.isSuspended)).length;
    const verifiedRevenueInr = requests
      .filter((r) => r.status === 'approved')
      .reduce((sum, r) => sum + Number(r.amountInr || 0), 0);
    const pendingCount = requests.filter((r) => r.status === 'pending').length;
    const enabledAppsCount = UNIVERSAL_APP_REGISTRY.filter(
      (a) => masterApps[a.name] !== false
    ).length;

    return {
      totalUsers,
      freeUsers,
      proUsers,
      ultraUsers,
      suspendedUsers,
      verifiedRevenueInr,
      pendingCount,
      enabledAppsCount,
    };
  }, [users, requests, masterApps]);

  const userMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of users) map.set(u.uid, u);
    return map;
  }, [users]);

  const latestRequestByUser = useMemo(() => {
    const map = new Map<string, PaymentVerificationRequest>();
    for (const r of requests) {
      if (!map.has(r.uid)) map.set(r.uid, r);
    }
    return map;
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = utrSearch.trim().toLowerCase();
    const base =
      utrFilter === 'pending'
        ? requests.filter((r) => r.status === 'pending')
        : requests;
    if (!q) return base;
    return base.filter(
      (r) =>
        r.userEmail.toLowerCase().includes(q) ||
        r.userName.toLowerCase().includes(q) ||
        r.utrNumber.toLowerCase().includes(q) ||
        r.transactionRef.toLowerCase().includes(q) ||
        (r.promoCode || '').toLowerCase().includes(q)
    );
  }, [requests, utrFilter, utrSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    let base = users;
    if (userPlanFilter === 'suspended') {
      base = users.filter((u) => Boolean(u.isSuspended));
    } else if (userPlanFilter !== 'all') {
      base = users.filter((u) => u.activePlan === userPlanFilter);
    }
    if (!q) return base;
    return base.filter((u) => {
      const latestReq = latestRequestByUser.get(u.uid);
      return (
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        (latestReq?.utrNumber || '').toLowerCase().includes(q)
      );
    });
  }, [users, userPlanFilter, userSearch, latestRequestByUser]);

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
    () => [...users].sort((a, b) => (b.totalTokensUsed ?? 0) - (a.totalTokensUsed ?? 0)),
    [users]
  );

  const tokenSummary = useMemo(() => {
    const totalTokens = users.reduce((s, u) => s + Number(u.totalTokensUsed || 0), 0);
    const totalCostInr = users.reduce((s, u) => s + Number(u.estimatedTokenCostInr || 0), 0);
    return { totalTokens, totalCostInr };
  }, [users]);

  const adminCopilotSnapshot = useMemo(() => {
    const todayDate = getTodayIstDateKey();
    const withToday = users.map((u) => {
      const todayTokens =
        u.dailyTokenDate === todayDate ? Number(u.dailyTokensUsed ?? 0) : 0;
      return {
        uid: u.uid,
        email: u.email || '',
        phone: u.phone || '',
        name: u.name,
        activePlan: u.activePlan,
        isSuspended: Boolean(u.isSuspended),
        todayTokens,
        totalTokens: Number(u.totalTokensUsed ?? 0),
        estimatedCostInr: Number(u.estimatedTokenCostInr ?? 0),
        walletMessageCredits: Number(u.walletMessageCredits ?? 0),
        walletTokenBonus: Number(u.walletTokenBonus ?? 0),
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
        active: popupBanner.active,
        title: popupBanner.title,
        message: popupBanner.message,
      },
      promos: promos.slice(0, 20).map((p) => ({
        code: p.code,
        discountPercent: p.discountPercent,
        applicablePlans: p.applicablePlans,
        validUntil: p.validUntil,
        active: p.active,
      })),
      pendingUtrs: requests
        .filter((r) => r.status === 'pending')
        .slice(0, 25)
        .map((r) => ({
          id: r.id,
          uid: r.uid,
          userEmail: r.userEmail,
          userName: r.userName,
          requestedPlan: r.requestedPlan,
          amountInr: r.amountInr,
          utrNumber: r.utrNumber,
          promoCode: r.promoCode || '',
          createdAt: r.createdAt,
        })),
      disabledMasterApps: Object.entries(masterApps)
        .filter(([, enabled]) => enabled === false)
        .map(([name]) => name),
      usersSummary: withToday.slice(0, 50),
      ...(isPrimarySuperAdmin
        ? {
            keySlotsSummary: keySlots.map((s) => ({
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
    users,
    analytics,
    tokenSummary,
    pricingSettings,
    quotaSettings,
    featureKillSwitch,
    aiBehavior,
    broadcastAlert,
    popupBanner,
    promos,
    requests,
    masterApps,
    isPrimarySuperAdmin,
    keySlots,
  ]);

  const sessionMetrics = useMemo(() => {
    const now = Date.now();
    const onlineCutoff = 5 * 60 * 1000;
    const onlineCount = sessions.filter((s) => now - s.lastActiveAt < onlineCutoff).length;
    const androidCount = sessions.filter((s) => s.deviceType === 'Android APK').length;
    const mobileWebCount = sessions.filter((s) => s.deviceType === 'Mobile Web').length;
    const desktopCount = sessions.filter((s) => s.deviceType === 'Desktop Web').length;
    return { onlineCount, androidCount, mobileWebCount, desktopCount };
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        (s.email || '').toLowerCase().includes(q) ||
        s.userName.toLowerCase().includes(q) ||
        s.deviceType.toLowerCase().includes(q) ||
        s.ipAddress.toLowerCase().includes(q) ||
        s.currentAction.toLowerCase().includes(q)
    );
  }, [sessions, sessionSearch]);

  const scamMetrics = useMemo(() => {
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    const caught24h = scamReports.filter((r) => r.createdAt >= cutoff24h).length;
    const highRiskCount = scamReports.filter((r) => r.riskLevel === 'scam').length;
    const patternCounts = new Map<string, number>();
    for (const r of scamReports) {
      for (const ind of r.fraudIndicators) {
        const key = ind.trim();
        if (!key) continue;
        patternCounts.set(key, (patternCounts.get(key) ?? 0) + 1);
      }
    }
    const topPatterns = [...patternCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { caught24h, highRiskCount, topPatterns };
  }, [scamReports]);

  const filteredScamReports = useMemo(() => {
    if (scamFilter === 'all') return scamReports;
    return scamReports.filter((r) => r.riskLevel === scamFilter);
  }, [scamReports, scamFilter]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    let base = auditLogs;
    if (auditCategoryFilter !== 'all') {
      base = base.filter((l) => l.category === auditCategoryFilter);
    }
    if (!q) return base;
    return base.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        (l.targetId || '').toLowerCase().includes(q)
    );
  }, [auditLogs, auditCategoryFilter, auditSearch]);

  // Action Handlers
  const handleSavePaymentConfig = async (e: React.FormEvent) => {
    e.preventDefault();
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
    }
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    const proVal = Math.round(Number(proPriceInput));
    const ultraVal = Math.round(Number(ultraPriceInput));
    if (!Number.isFinite(proVal) || proVal < 1 || !Number.isFinite(ultraVal) || ultraVal < 1) {
      setAdminError('Plan prices must be positive INR amounts.');
      return;
    }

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
        action: 'Updated Plan Pricing',
        details: `Pro set to ₹${proVal}, Ultra Pro set to ₹${ultraVal}`,
        actorEmail: adminEmail,
      });
      showToast(`Live pricing synced: Pro ₹${proVal} · Ultra Pro ₹${ultraVal}`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to save pricing.');
    } finally {
      setIsSavingPricing(false);
    }
  };

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    const freeLim = Math.max(1, Math.round(Number(freeLimitInput) || 10));
    const proLim = Math.max(1, Math.round(Number(proLimitInput) || 50));
    const ultraLim = Math.max(1, Math.round(Number(ultraLimitInput) || 250));

    setIsSavingQuota(true);
    try {
      await saveQuotaSettings(adminEmail, {
        enforced: quotaEnforced,
        limitScope: quotaScope,
        freeLimit: freeLim,
        proLimit: proLim,
        ultraLimit: ultraLim,
      });

      const res = await fetchWithFirebaseAuth('/api/admin/quota-config', {
        method: 'POST',
        body: JSON.stringify({
          adminEmail,
          quotaConfig: {
            enforced: quotaEnforced,
            limitScope: quotaScope,
            freeLimit: freeLim,
            proLimit: proLim,
            ultraLimit: ultraLim,
            updatedAt: Date.now(),
          },
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to sync quota policy to backend.');
      }

      await appendAdminAuditLog({
        category: 'quota',
        action: 'Updated Message Quota Policy',
        details: `Enforced: ${quotaEnforced}, Scope: ${quotaScope}, Free: ${freeLim}, Pro: ${proLim}, Ultra: ${ultraLim}`,
        actorEmail: adminEmail,
      });
      showToast('Usage quota & rate limits applied to backend + live users.');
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
    setAdminError('');
    setBusyRowId(req.id);
    try {
      await adminApprovePaymentRequest(req, plan);
      await appendAdminAuditLog({
        category: 'payment',
        action: `Approved UTR -> ${plan.toUpperCase()}`,
        details: `User ${req.userEmail || req.uid} | UTR ${req.utrNumber} | ₹${req.amountInr}`,
        targetId: req.uid,
        actorEmail: adminEmail,
      });
      showToast(`Approved ${req.userEmail || req.userName} to ${plan.toUpperCase()}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to approve UTR.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleRejectUtr = async (req: PaymentVerificationRequest) => {
    setAdminError('');
    setBusyRowId(req.id);
    try {
      await adminRejectPaymentRequest(req, true);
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

  const handleUserPlanChange = async (user: UserProfile, nextPlan: PlanTier) => {
    setAdminError('');
    setBusyRowId(user.uid);
    try {
      await adminUpdateUserPlan(user.uid, nextPlan);
      await appendAdminAuditLog({
        category: 'user',
        action: `Plan Override -> ${nextPlan.toUpperCase()}`,
        details: `${user.email || user.phone || user.uid} moved from ${user.activePlan} to ${nextPlan}`,
        targetId: user.uid,
        actorEmail: adminEmail,
      });
      showToast(`${user.email || user.name} updated to ${nextPlan.toUpperCase()}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to update user plan.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleConfirmSuspend = async () => {
    if (!suspendTarget) return;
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
    const prevMap = masterApps;
    const nextMap = {
      ...masterApps,
      [appName]: masterApps[appName] === false ? true : false,
    };
    setMasterApps(nextMap);
    setIsSavingApps(true);
    try {
      await saveAppMasterSwitches(adminEmail, nextMap);
      await appendAdminAuditLog({
        category: 'apps',
        action: `Master Switch: ${appName} ${nextMap[appName] ? 'ON' : 'OFF'}`,
        details: `Global availability for ${appName} set to ${nextMap[appName] ? 'Enabled' : 'Disabled'}`,
        targetId: appName,
        actorEmail: adminEmail,
      });
    } catch (err) {
      setMasterApps(prevMap);
      setAdminError(err instanceof Error ? err.message : 'Failed to save app switch.');
    } finally {
      setIsSavingApps(false);
    }
  };

  const handleBatchMasterApps = async (targetState: boolean) => {
    const prevMap = masterApps;
    const nextMap = { ...masterApps };
    for (const app of filteredApps) {
      nextMap[app.name] = targetState;
    }
    setMasterApps(nextMap);
    setIsSavingApps(true);
    try {
      await saveAppMasterSwitches(adminEmail, nextMap);
      await appendAdminAuditLog({
        category: 'apps',
        action: `Batch Master Switch (${targetState ? 'ON' : 'OFF'})`,
        details: `Updated ${filteredApps.length} apps in ${appCategoryFilter} to ${targetState ? 'Enabled' : 'Disabled'}`,
        actorEmail: adminEmail,
      });
      showToast(`Turned ${targetState ? 'ON' : 'OFF'} ${filteredApps.length} apps globally.`);
    } catch (err) {
      setMasterApps(prevMap);
      setAdminError(err instanceof Error ? err.message : 'Batch toggle failed.');
    } finally {
      setIsSavingApps(false);
    }
  };

  const handlePublishAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    if (alertActive && !alertMessage.trim()) {
      setAdminError('Enter a broadcast message before activating the banner.');
      return;
    }
    setIsSavingAlert(true);
    try {
      await saveBroadcastAlert(adminEmail, {
        active: true,
        title: alertTitle.trim() || 'Notice from Admin',
        message: alertMessage.trim(),
        severity: alertSeverity,
      });
      await appendAdminAuditLog({
        category: 'broadcast',
        action: 'Published Broadcast Banner',
        details: `[${alertSeverity.toUpperCase()}] ${alertTitle.trim() || 'Notice'}: ${alertMessage.trim()}`,
        actorEmail: adminEmail,
      });
      showToast('Broadcast notification pushed live to all users.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to publish broadcast.');
    } finally {
      setIsSavingAlert(false);
    }
  };

  const handleClearAlert = async () => {
    setIsSavingAlert(true);
    setAdminError('');
    try {
      await saveBroadcastAlert(adminEmail, {
        active: false,
        title: '',
        message: '',
        severity: 'info',
      });
      setAlertActive(false);
      setAlertTitle('');
      setAlertMessage('');
      await appendAdminAuditLog({
        category: 'broadcast',
        action: 'Cleared Broadcast Banner',
        details: 'Removed global broadcast alert banner for all users',
        actorEmail: adminEmail,
      });
      showToast('Broadcast banner cleared.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to clear broadcast.');
    } finally {
      setIsSavingAlert(false);
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    const pct = Math.round(Number(promoDiscountInput));
    if (!Number.isFinite(pct) || pct < 1 || pct > 95) {
      setAdminError('Discount percentage must be between 1% and 95%.');
      return;
    }
    setIsSavingPromo(true);
    try {
      const code = await createOrUpdatePromoCode(adminEmail, {
        code: promoCodeInput,
        discountPercent: pct,
        applicablePlans: promoPlanScope,
        validUntil: promoValidUntil || defaultFutureDate(),
        active: true,
      });
      await appendAdminAuditLog({
        category: 'promo',
        action: `Created Promo ${code}`,
        details: `${pct}% off on ${promoPlanScope.toUpperCase()} plans until ${promoValidUntil}`,
        targetId: code,
        actorEmail: adminEmail,
      });
      setPromoCodeInput('');
      showToast(`Promo code ${code} (${pct}% OFF) created.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to save promo code.');
    } finally {
      setIsSavingPromo(false);
    }
  };

  const handleToggleKillSwitch = async (
    key: keyof Omit<FeatureKillSwitchConfig, 'updatedBy' | 'updatedAt'>
  ) => {
    const prevSwitch = featureKillSwitch;
    const nextState: Omit<FeatureKillSwitchConfig, 'updatedBy' | 'updatedAt'> = {
      liveVoiceMode: featureKillSwitch.liveVoiceMode,
      appAutomation58: featureKillSwitch.appAutomation58,
      callSecretary: featureKillSwitch.callSecretary,
      voiceAlarms: featureKillSwitch.voiceAlarms,
      codeVault: featureKillSwitch.codeVault,
      mediaVault: featureKillSwitch.mediaVault,
      autoHisab: featureKillSwitch.autoHisab,
      [key]: !featureKillSwitch[key],
    };
    setFeatureKillSwitch((prev) => ({ ...prev, ...nextState }));
    setAdminError('');
    try {
      await saveFeatureKillSwitch(adminEmail, nextState);
      const res = await fetchWithFirebaseAuth('/api/admin/feature-kill-switch', {
        method: 'POST',
        body: JSON.stringify({
          adminEmail,
          featureKillSwitch: {
            ...nextState,
            updatedAt: Date.now(),
          },
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to sync feature kill-switch to backend.');
      }
      await appendAdminAuditLog({
        category: 'features',
        action: `Feature Switch: ${key} -> ${nextState[key] ? 'ON' : 'OFF'}`,
        details: `Global feature kill-switch for ${key} set to ${nextState[key] ? 'Enabled' : 'Paused'}`,
        targetId: key,
        actorEmail: adminEmail,
      });
      showToast(`${key} ${nextState[key] ? 'enabled' : 'paused'} globally.`);
    } catch (err) {
      setFeatureKillSwitch(prevSwitch);
      setAdminError(err instanceof Error ? err.message : 'Failed to toggle feature kill-switch.');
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
    setAdminError('');
    setIsSavingGlobalKillSwitch(true);
    try {
      await saveGlobalKillSwitch(adminEmail, next);
      const res = await fetchWithFirebaseAuth('/api/admin/global-kill-switch', {
        method: 'POST',
        body: JSON.stringify({ adminEmail, ...next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sync global kill-switch to backend.');
      }
      if (data.globalKillSwitch) {
        setGlobalKillSwitch(data.globalKillSwitch as GlobalKillSwitchConfig);
      } else {
        setGlobalKillSwitch({
          ...next,
          updatedBy: adminEmail,
          updatedAt: Date.now(),
        });
      }
      await appendAdminAuditLog({
        category: 'security',
        action: next.appShutdown
          ? 'EMERGENCY APP SHUTDOWN ACTIVATED'
          : 'APP RESTORED ONLINE',
        details: `${next.shutdownTitle}: ${next.shutdownMessage}`,
        actorEmail: adminEmail,
      });
      showToast(
        next.appShutdown
          ? 'Emergency shutdown activated — regular users & APIs locked.'
          : 'App restored online for all users.'
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to update global app kill-switch.');
    } finally {
      setIsSavingGlobalKillSwitch(false);
    }
  };

  const handleSaveAiBehavior = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    setIsSavingAiBehavior(true);
    try {
      const nextPayload = {
        tonePreset: tonePresetInput,
        responseLength: responseLengthInput,
        enforceLanguage: enforceLangInput,
        systemPromptOverride: systemPromptInput.trim(),
      };
      await saveAiBehaviorSettings(adminEmail, nextPayload);
      const res = await fetchWithFirebaseAuth('/api/admin/ai-behavior', {
        method: 'POST',
        body: JSON.stringify({
          adminEmail,
          behaviorConfig: { ...nextPayload, updatedAt: Date.now() },
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to sync AI behavior to backend.');
      }
      await appendAdminAuditLog({
        category: 'tone',
        action: `Updated AI Tone -> ${tonePresetInput}`,
        details: `Length: ${responseLengthInput}, Lang: ${enforceLangInput}${systemPromptInput.trim() ? `, Custom Prompt (${systemPromptInput.trim().length} chars)` : ''}`,
        actorEmail: adminEmail,
      });
      showToast('Global AI behavior & tone override synced to chat backend.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to save AI behavior settings.');
    } finally {
      setIsSavingAiBehavior(false);
    }
  };

  const handleAdjustWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    const targetUser = users.find((u) => u.uid === walletTargetUid);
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
    setAdminError('');
    try {
      await deleteAdminRole(role.email);
      await appendAdminAuditLog({
        category: 'roles',
        action: `Revoked Admin Role`,
        details: `Removed ${role.role} privileges from ${role.email}`,
        targetId: role.email,
        actorEmail: adminEmail,
      });
      showToast(`Revoked admin role for ${role.email}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to revoke admin role.');
    }
  };

  const handleDeleteScamReport = async (reportId: string) => {
    setAdminError('');
    try {
      await deleteScamReport(reportId);
      await appendAdminAuditLog({
        category: 'security',
        action: 'Deleted Scam Log Entry',
        details: `Removed scam incident record ${reportId}`,
        targetId: reportId,
        actorEmail: adminEmail,
      });
      showToast('Scam report deleted.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to delete scam report.');
    }
  };

  const handleKeyRotatorAction = async (payload: {
    action: 'add' | 'activate' | 'toggle' | 'remove' | 'test' | 'reset';
    label?: string;
    apiKey?: string;
    slotId?: string;
    activateImmediately?: boolean;
  }): Promise<KeyVaultActionResult> => {
    if (!isPrimarySuperAdmin) {
      return { ok: false, error: 'Restricted to Primary Founder Super Admin.' };
    }
    setAdminError('');
    setIsBusyKeyRotator(true);
    try {
      const res = await fetchWithFirebaseAuth('/api/admin/key-rotator', {
        method: 'POST',
        body: JSON.stringify({ adminEmail, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Key rotator update failed.');
      }
      if (Array.isArray(data.slots)) {
        setKeySlots(data.slots as ServerKeySlotSummary[]);
      }
      if ('activeSlotId' in data) {
        setActiveKeySlotId(data.activeSlotId || null);
      }

      let cloudSynced = Boolean(keyVaultPersistence?.cloudBackupSynced);
      if (payload.action !== 'test' && data.encryptedBackup?.encryptedPayload) {
        try {
          await saveEncryptedKeyVaultBackup(adminEmail, {
            encryptedPayload: data.encryptedBackup.encryptedPayload,
            slotCount: Number(data.encryptedBackup.slotCount || 0),
            activeSlotId: data.encryptedBackup.activeSlotId,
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
        });
      }

      if (payload.action !== 'test') {
        await appendAdminAuditLog({
          category: 'keys',
          action: `Gemini Key Vault: ${payload.action.toUpperCase()}`,
          details: `Slot action ${payload.action}${payload.label ? ` (${payload.label})` : payload.slotId ? ` (${payload.slotId})` : ''}${cloudSynced ? ' · Cloud Backed Up' : ''}`,
          targetId: payload.slotId,
          actorEmail: adminEmail,
        });
        showToast(data.note || `Gemini API Key Vault updated (${payload.action}).`);
      }
      return {
        ok: true,
        note: typeof data.note === 'string' ? data.note : undefined,
        testResult: data.testResult,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Key rotator failed.';
      setAdminError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsBusyKeyRotator(false);
    }
  };

  const handleUploadPopupImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setAdminError('Select a valid image file for the popup banner.');
      return;
    }
    setAdminError('');
    setPopupUploadPct(0);
    try {
      const uploaded = await uploadAdminPopupBannerImage(adminUid, file, setPopupUploadPct);
      setPopupImageUrl(uploaded.downloadUrl);
      setPopupImageStoragePath(uploaded.storagePath);
      showToast('Popup banner image uploaded to Firebase Storage.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Banner image upload failed.');
    } finally {
      setPopupUploadPct(null);
    }
  };

  const handleSavePopupBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    if (!popupTitle.trim() || !popupMessage.trim()) {
      setAdminError('Popup headline and message body are required.');
      return;
    }
    setIsSavingPopup(true);
    try {
      await savePopupBanner(adminEmail, {
        active: true,
        title: popupTitle.trim(),
        message: popupMessage.trim(),
        imageUrl: popupImageUrl.trim(),
        imageStoragePath: popupImageStoragePath,
        ctaLabel: popupCtaLabel.trim(),
        ctaUrl: popupCtaUrl.trim(),
      });
      await appendAdminAuditLog({
        category: 'popup',
        action: 'Published Announcement Popup Modal',
        details: `${popupTitle.trim()}${popupCtaLabel.trim() ? ` [CTA: ${popupCtaLabel.trim()}]` : ''}`,
        actorEmail: adminEmail,
      });
      showToast('Custom announcement pop-up published live to users.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to save popup banner.');
    } finally {
      setIsSavingPopup(false);
    }
  };

  const handleClearPopupBanner = async () => {
    setIsSavingPopup(true);
    setAdminError('');
    try {
      await savePopupBanner(adminEmail, {
        active: false,
        title: '',
        message: '',
        imageUrl: '',
        imageStoragePath: '',
        ctaLabel: '',
        ctaUrl: '',
      });
      await appendAdminAuditLog({
        category: 'popup',
        action: 'Deactivated Announcement Popup',
        details: 'Turned off global startup announcement modal',
        actorEmail: adminEmail,
      });
      showToast('Announcement pop-up deactivated.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to deactivate popup.');
    } finally {
      setIsSavingPopup(false);
    }
  };

  const handleExportCsv = async (kind: 'users' | 'payments' | 'tokens') => {
    if (kind === 'users') {
      downloadUsersCsv(users);
      showToast(`Exported ${users.length} users to CSV.`);
    } else if (kind === 'payments') {
      downloadPaymentsCsv(requests);
      showToast(`Exported ${requests.length} payment/UTR records to CSV.`);
    } else {
      downloadTokenLeaderboardCsv(tokenLeaderboardUsers);
      showToast('Exported token leaderboard CSV.');
    }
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
  };

  const findUserByQuery = (query: string): UserProfile | undefined => {
    const q = query.trim().toLowerCase();
    if (!q) return undefined;
    return (
      users.find(
        (u) =>
          u.uid.toLowerCase() === q ||
          (u.email || '').toLowerCase() === q ||
          (u.phone || '').toLowerCase() === q
      ) ||
      users.find(
        (u) =>
          (u.email || '').toLowerCase().includes(q) ||
          (u.phone || '').toLowerCase().includes(q) ||
          u.name.toLowerCase().includes(q)
      )
    );
  };

  const executeCopilotAction = async (action: CopilotProposedAction): Promise<string> => {
    const p = action.params || {};

    switch (action.tool) {
      case 'navigate_admin_tab': {
        const tabId = String(p.tabId || 'overview') as AdminPageId;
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
        const nextPro =
          p.proPriceInr !== undefined
            ? Math.max(1, Math.round(Number(p.proPriceInr)))
            : pricingSettings.proPriceInr;
        const nextUltra =
          p.ultraPriceInr !== undefined
            ? Math.max(1, Math.round(Number(p.ultraPriceInr)))
            : pricingSettings.ultraPriceInr;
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
          action: 'Copilot Updated Plan Pricing',
          details: `Pro ₹${nextPro} · Ultra ₹${nextUltra}`,
          actorEmail: adminEmail,
        });
        showToast(`Pricing updated: Pro ₹${nextPro} · Ultra ₹${nextUltra}`);
        return `Updated Pro to ₹${nextPro} and Ultra Pro to ₹${nextUltra}.`;
      }

      case 'set_quota_policy': {
        const nextCfg = {
          enforced:
            typeof p.enforced === 'boolean' ? p.enforced : quotaSettings.enforced,
          limitScope:
            p.limitScope === 'hourly' || p.limitScope === 'session' || p.limitScope === 'daily'
              ? (p.limitScope as QuotaLimitScope)
              : quotaSettings.limitScope,
          freeLimit:
            p.freeLimit !== undefined
              ? Math.max(1, Math.round(Number(p.freeLimit)))
              : quotaSettings.freeLimit,
          proLimit:
            p.proLimit !== undefined
              ? Math.max(1, Math.round(Number(p.proLimit)))
              : quotaSettings.proLimit,
          ultraLimit:
            p.ultraLimit !== undefined
              ? Math.max(1, Math.round(Number(p.ultraLimit)))
              : quotaSettings.ultraLimit,
        };
        await saveQuotaSettings(adminEmail, nextCfg);
        const res = await fetchWithFirebaseAuth('/api/admin/quota-config', {
          method: 'POST',
          body: JSON.stringify({
            adminEmail,
            quotaConfig: { ...nextCfg, updatedAt: Date.now() },
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.error || 'Failed to sync quota policy to backend.');
        }
        await appendAdminAuditLog({
          category: 'quota',
          action: 'Copilot Updated Quota Policy',
          details: `Enforced=${nextCfg.enforced}, Scope=${nextCfg.limitScope}, Free=${nextCfg.freeLimit}, Pro=${nextCfg.proLimit}, Ultra=${nextCfg.ultraLimit}`,
          actorEmail: adminEmail,
        });
        showToast('Quota policy synced via AI Copilot.');
        return `Quotas updated: Free=${nextCfg.freeLimit}, Pro=${nextCfg.proLimit}, Ultra=${nextCfg.ultraLimit} (${nextCfg.limitScope}).`;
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
        await adminUpdateUserPlan(target.uid, plan);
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
          targetUsers = users.filter((u) => u.activePlan === 'free' && !u.isSuspended);
        } else if (scope === 'pro_users') {
          targetUsers = users.filter((u) => u.activePlan === 'pro' && !u.isSuspended);
        } else if (scope === 'ultra_users') {
          targetUsers = users.filter((u) => u.activePlan === 'ultra' && !u.isSuspended);
        } else {
          targetUsers = users.filter((u) => !u.isSuspended);
        }

        if (targetUsers.length === 0) {
          throw new Error('No eligible users found for this token offer scope.');
        }

        let succeeded = 0;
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
          } catch {
            // Continue crediting remaining accounts cleanly
          }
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
          details: `Credited +${tokenBonus.toLocaleString('en-IN')} tokens${messageCredits ? ` & +${messageCredits} msgs` : ''} to ${succeeded}/${targetUsers.length} users — ${reason}`,
          actorEmail: adminEmail,
        });
        showToast(
          `Offer launched: +${tokenBonus.toLocaleString('en-IN')} tokens credited to ${succeeded} user(s).`
        );
        return `Credited +${tokenBonus.toLocaleString('en-IN')} tokens${messageCredits ? ` and +${messageCredits} messages` : ''} to ${succeeded} of ${targetUsers.length} user(s).`;
      }

      case 'manage_promo_code': {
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
        await savePopupBanner(adminEmail, {
          active,
          title: active ? String(p.title || 'Announcement') : '',
          message: active ? String(p.message || '') : '',
          imageUrl: active ? popupImageUrl : '',
          imageStoragePath: active ? popupImageStoragePath : '',
          ctaLabel: active ? String(p.ctaLabel || '') : '',
          ctaUrl: active ? String(p.ctaUrl || '') : '',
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
        const key = String(p.featureKey || '') as keyof Omit<
          FeatureKillSwitchConfig,
          'updatedBy' | 'updatedAt'
        >;
        if (!(key in DEFAULT_FEATURE_KILL_SWITCH)) {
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
        };
        setFeatureKillSwitch((prev) => ({ ...prev, ...nextState }));
        try {
          await saveFeatureKillSwitch(adminEmail, nextState);
          const ksRes = await fetchWithFirebaseAuth('/api/admin/feature-kill-switch', {
            method: 'POST',
            body: JSON.stringify({
              adminEmail,
              featureKillSwitch: { ...nextState, updatedAt: Date.now() },
            }),
          });
          if (!ksRes.ok) {
            const errBody = await ksRes.json().catch(() => ({}));
            throw new Error(errBody.error || 'Failed to sync feature switch to backend.');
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
        const nextMap = { ...masterApps };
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
        const res = await fetchWithFirebaseAuth('/api/admin/ai-behavior', {
          method: 'POST',
          body: JSON.stringify({
            adminEmail,
            behaviorConfig: { ...nextPayload, updatedAt: Date.now() },
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.error || 'Failed to sync AI behavior to backend.');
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
        const slot = keySlots.find(
          (s) =>
            s.id.toLowerCase() === targetRaw ||
            s.label.toLowerCase() === targetRaw ||
            s.label.toLowerCase().includes(targetRaw)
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

  const currentNavDef = visibleNavItems.find((n) => n.id === activePage) || visibleNavItems[0];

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
                      {keySlots.filter((s) => s.enabled && s.status === 'healthy').length}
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
                {adminRole === 'super_admin'
                  ? 'Super Admin Console'
                  : adminRole === 'finance_admin'
                    ? 'Finance Admin Desk'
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
              {adminRole.replace('_', ' ')}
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
                {currentNavDef.label}
              </h1>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate hidden sm:block">
                Zeeshan Super-Admin Command Center · {currentNavDef.section}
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
                    {analytics.suspendedUsers} suspended
                  </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Free Plan (₹0)</span>
                    <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      TIER 0
                    </span>
                  </div>
                  <p className="mt-3 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    {isLoadingData ? '—' : analytics.freeUsers.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Limit: {quotaSettings.enforced ? `${quotaSettings.freeLimit}/${quotaSettings.limitScope}` : 'Unlimited'}
                  </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Pro ({formatInr(pricingSettings.proPriceInr)})</span>
                    <span className="font-mono text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      PRO
                    </span>
                  </div>
                  <p className="mt-3 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-300">
                    {isLoadingData ? '—' : analytics.proUsers.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Limit: {quotaSettings.enforced ? `${quotaSettings.proLimit}/${quotaSettings.limitScope}` : 'Unlimited'}
                  </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Ultra ({formatInr(pricingSettings.ultraPriceInr)})</span>
                    <Crown className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <p className="mt-3 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-amber-600 dark:text-amber-400">
                    {isLoadingData ? '—' : analytics.ultraUsers.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Limit: {quotaSettings.enforced ? `${quotaSettings.ultraLimit}/${quotaSettings.limitScope}` : 'Unlimited'}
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
                    {analytics.pendingCount} pending UTRs
                  </p>
                </div>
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
                      {keySlots.length} Key Slots
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 truncate">
                      Active: {keySlots.find((s) => s.isActive)?.label || 'Configure keys'}
                    </p>
                  </button>
                )}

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

                <button
                  type="button"
                  onClick={() => setActivePage('tokens')}
                  className="text-left rounded-2xl bg-white dark:bg-[#131A26] hover:border-amber-500 dark:hover:border-amber-400 border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      AI Token Consumption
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
                      Live Sessions &amp; Scams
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
                    <span>Users CSV ({users.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportCsv('payments')}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Payments CSV ({requests.length})</span>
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
                        : 'https://ais-pre-hzejlesa4udnonx7uki6a3-218813942852.asia-east1.run.app'
                    }
                    className="flex-1 lg:w-[420px] min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl =
                        typeof window !== 'undefined'
                          ? window.location.origin
                          : 'https://ais-pre-hzejlesa4udnonx7uki6a3-218813942852.asia-east1.run.app';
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
                    onClick={handleTogglePaymentsInstant}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 ${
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
                      value={upiVpa}
                      onChange={(e) => setUpiVpa(e.target.value)}
                      placeholder="9580065311@ptyes"
                      className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </label>

                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Merchant Display Name
                    <input
                      type="text"
                      value={merchantName}
                      onChange={(e) => setMerchantName(e.target.value)}
                      placeholder="Zeeshan"
                      className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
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
                        disabled={qrUploadPct !== null}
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
                    disabled={isSavingPayment}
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
                      All Submissions ({requests.length})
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
                                  UTR: {req.utrNumber}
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
                                    disabled={isBusy}
                                    onClick={() => handleApproveUtr(req, 'pro')}
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {isBusy ? '…' : 'Pro'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleApproveUtr(req, 'ultra')}
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {isBusy ? '…' : 'Ultra'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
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

          {/* PAGE 3: DYNAMIC PRICING & PLANS CONTROL */}
          {activePage === 'pricing' && (
            <div className="max-w-3xl rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-6 sm:p-7 shadow-xs dark:shadow-none space-y-6">
              <div className="border-b border-slate-200 dark:border-slate-700/80 pb-4">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Pricing &amp; Plans Control
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Change Pro &amp; Ultra Pro prices and taglines in real time. Every user&apos;s pricing modal and UPI checkout updates immediately.
                </p>
              </div>

              <form onSubmit={handleSavePricing} className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        Pro Plan
                      </span>
                      <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-300">
                        Live: {formatInr(pricingSettings.proPriceInr)}
                      </span>
                    </div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Monthly Price (₹ INR)
                      <input
                        type="number"
                        min={1}
                        max={100000}
                        value={proPriceInput}
                        onChange={(e) => setProPriceInput(e.target.value)}
                        className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </label>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Plan Subtitle
                      <input
                        type="text"
                        maxLength={160}
                        value={proSubtitleInput}
                        onChange={(e) => setProSubtitleInput(e.target.value)}
                        className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </label>
                  </div>

                  <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1018] border border-amber-300 dark:border-amber-500/40 p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Crown className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <span>Ultra Pro Plan</span>
                      </span>
                      <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">
                        Live: {formatInr(pricingSettings.ultraPriceInr)}
                      </span>
                    </div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Monthly Price (₹ INR)
                      <input
                        type="number"
                        min={1}
                        max={100000}
                        value={ultraPriceInput}
                        onChange={(e) => setUltraPriceInput(e.target.value)}
                        className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </label>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Plan Subtitle
                      <input
                        type="text"
                        maxLength={160}
                        value={ultraSubtitleInput}
                        onChange={(e) => setUltraSubtitleInput(e.target.value)}
                        className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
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
                    disabled={isSavingPricing}
                    className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isSavingPricing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>Publish Live Pricing</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* PAGE 4: MESSAGE RATE LIMITS & QUOTAS */}
          {activePage === 'quotas' && (
            <div className="max-w-3xl rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-6 sm:p-7 shadow-xs dark:shadow-none space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-700/80 pb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Usage Quota &amp; Message Rate Limits
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Set strict per-tier message limits enforced directly in the backend (HTTP 429 + polite upgrade prompt).
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setQuotaEnforced((v) => !v)}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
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
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-2">
                    Rate-Limit Window Scope
                  </span>
                  <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700">
                    {(['daily', 'hourly', 'session'] as const).map((scope) => (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => setQuotaScope(scope)}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                          quotaScope === scope
                            ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {scope === 'session' ? 'Per Chat Session' : `${scope} Limit`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Free Plan Messages
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={freeLimitInput}
                      onChange={(e) => setFreeLimitInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[5, 10, 20, 50].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setFreeLimitInput(String(preset))}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                      Pro Plan Messages
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={proLimitInput}
                      onChange={(e) => setProLimitInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[10, 20, 50, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setProLimitInput(String(preset))}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      Ultra Pro Messages
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={ultraLimitInput}
                      onChange={(e) => setUltraLimitInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-base text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[50, 100, 250, 500].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setUltraLimitInput(String(preset))}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                    Synced with backend `/api/agent/stream`
                  </p>
                  <button
                    type="submit"
                    disabled={isSavingQuota}
                    className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isSavingQuota ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>Save Quota Rules</span>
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
                    Promo Code Generator ({promos.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Create instant percentage discount codes applied directly inside user UPI checkout.
                  </p>
                </div>

                <form
                  onSubmit={handleCreatePromo}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                >
                  <label className="sm:col-span-4 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Promo Code
                    <input
                      type="text"
                      value={promoCodeInput}
                      onChange={(e) =>
                        setPromoCodeInput(
                          e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '')
                        )
                      }
                      placeholder="ZEESHAN20"
                      className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </label>

                  <label className="sm:col-span-2 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Off (%)
                    <input
                      type="number"
                      min={1}
                      max={95}
                      value={promoDiscountInput}
                      onChange={(e) => setPromoDiscountInput(e.target.value)}
                      className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </label>

                  <label className="sm:col-span-3 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Plan Scope
                    <select
                      value={promoPlanScope}
                      onChange={(e) =>
                        setPromoPlanScope(e.target.value as 'all' | 'pro' | 'ultra')
                      }
                      className="mt-1.5 w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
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
                      value={promoValidUntil}
                      onChange={(e) => setPromoValidUntil(e.target.value)}
                      className="mt-1.5 w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </label>

                  <div className="sm:col-span-12">
                    <button
                      type="submit"
                      disabled={isSavingPromo}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      <span>Create / Update Promo Code</span>
                    </button>
                  </div>
                </form>
              </div>

              {promos.length === 0 ? (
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
                        <th className="py-3 px-4">Expires</th>
                        <th className="py-3 px-4 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                      {promos.map((p) => (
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
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {p.validUntil}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  await togglePromoCodeActive(p.code, !p.active);
                                  await appendAdminAuditLog({
                                    category: 'promo',
                                    action: `${p.active ? 'Paused' : 'Activated'} Promo ${p.code}`,
                                    details: `Promo ${p.code} active state changed to ${!p.active}`,
                                    targetId: p.code,
                                    actorEmail: adminEmail,
                                  });
                                }}
                                className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                                  p.active
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {p.active ? 'Active' : 'Paused'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await deletePromoCode(p.code);
                                  await appendAdminAuditLog({
                                    category: 'promo',
                                    action: `Deleted Promo ${p.code}`,
                                    details: `Removed promo code ${p.code}`,
                                    targetId: p.code,
                                    actorEmail: adminEmail,
                                  });
                                }}
                                aria-label={`Delete ${p.code}`}
                                className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* PAGE 6: DEDICATED GEMINI API KEY VAULT */}
          {activePage === 'keys' && (
            <GeminiKeyVaultPage
              slots={keySlots}
              activeSlotId={activeKeySlotId}
              isBusy={isBusyKeyRotator}
              persistence={keyVaultPersistence}
              onAction={handleKeyRotatorAction}
            />
          )}

          {/* PAGE 7: TOKEN USAGE LEADERBOARD */}
          {activePage === 'tokens' && (
            <TokenLeaderboardPage
              users={tokenLeaderboardUsers}
              totalTokens={tokenSummary.totalTokens}
              totalCostInr={tokenSummary.totalCostInr}
              onExportCsv={() => void handleExportCsv('tokens')}
              onSelectForWallet={(uid) => {
                setWalletTargetUid(uid);
                setActivePage('wallet');
              }}
            />
          )}

          {/* PAGE 8: USER WALLET CREDITS & LEDGER */}
          {activePage === 'wallet' && (
            <WalletCreditsPage
              users={users}
              walletTxs={walletTxs}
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
              isSaving={isSavingAiBehavior}
              onSubmit={handleSaveAiBehavior}
            />
          )}

          {/* PAGE 10: REMOTE APP FEATURE KILL-SWITCH */}
          {activePage === 'killswitch' && (
            <FeatureKillSwitchPage
              killSwitch={featureKillSwitch}
              onToggle={(k) => void handleToggleKillSwitch(k)}
              globalKillSwitch={globalKillSwitch}
              isPrimarySuperAdmin={isPrimarySuperAdmin}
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
                    <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                      58-App Hub Global Master Switch ({analytics.enabledAppsCount}/
                      {UNIVERSAL_APP_REGISTRY.length} ON)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                      3-Layer API-Free OS Architecture (Android Accessibility + Deep Links/Intents + Clipboard). Zero external app API keys needed—only your Gemini Key in Key Vault powers AI.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isSavingApps}
                      onClick={() => void handleBatchMasterApps(true)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer"
                    >
                      Enable Shown
                    </button>
                    <button
                      type="button"
                      disabled={isSavingApps}
                      onClick={() => void handleBatchMasterApps(false)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white cursor-pointer"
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
                  const enabled = masterApps[entry.name] !== false;
                  return (
                    <div
                      key={entry.name}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {entry.name}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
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
                        aria-label={`Global toggle for ${entry.name}`}
                        onClick={() => void handleToggleSingleMasterApp(entry.name)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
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
                      { id: 'all', label: `All (${users.length})` },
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
                        <th className="py-3 px-4">Active Tier</th>
                        <th className="py-3 px-4">Latest UTR</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Plan &amp; Suspension</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                      {filteredUsers.map((u) => {
                        const latestReq = latestRequestByUser.get(u.uid);
                        const isBusy = busyRowId === u.uid;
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

                            <td className="py-3.5 px-4 whitespace-nowrap font-semibold">
                              <span
                                className={
                                  u.activePlan === 'ultra'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : u.activePlan === 'pro'
                                      ? 'text-amber-600 dark:text-amber-300'
                                      : 'text-slate-600 dark:text-slate-300'
                                }
                              >
                                {u.activePlan === 'ultra'
                                  ? `Ultra (${formatInr(pricingSettings.ultraPriceInr)})`
                                  : u.activePlan === 'pro'
                                    ? `Pro (${formatInr(pricingSettings.proPriceInr)})`
                                    : 'Free (₹0)'}
                              </span>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-200">
                              {latestReq ? latestReq.utrNumber : '—'}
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
                                  Active
                                </span>
                              )}
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {(['free', 'pro', 'ultra'] as const).map((tier) => (
                                  <button
                                    key={tier}
                                    type="button"
                                    disabled={isBusy || u.activePlan === tier}
                                    onClick={() => void handleUserPlanChange(u, tier)}
                                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase cursor-pointer disabled:cursor-default ${
                                      u.activePlan === tier
                                        ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                                        : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600'
                                    }`}
                                  >
                                    {tier}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setSuspendTarget(u);
                                    setSuspendReasonInput(
                                      u.suspendedReason || 'Policy violation / payment dispute'
                                    );
                                  }}
                                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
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
              roles={adminRoles}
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
            />
          )}

          {/* PAGE 15: SCAM & FRAUD SHIELD LOGS */}
          {activePage === 'scams' && (
            <ScamShieldAdminPage
              reports={filteredScamReports}
              metrics={scamMetrics}
              filter={scamFilter}
              setFilter={setScamFilter}
              onDeleteReport={(id) => void handleDeleteScamReport(id)}
            />
          )}

          {/* PAGE 16: BROADCAST BANNER */}
          {activePage === 'broadcast' && (
            <div className="max-w-2xl rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-700/80 pb-4">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                    Broadcast Notification Banner
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Push a live announcement bar across the top of every active user&apos;s chat screen.
                  </p>
                </div>
                <span
                  className={`font-mono text-xs font-bold ${
                    broadcastAlert.active
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {broadcastAlert.active ? 'LIVE' : 'IDLE'}
                </span>
              </div>

              <form onSubmit={handlePublishAlert} className="space-y-4">
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
                    Banner Tone
                  </span>
                  <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700">
                    {(['info', 'warning', 'promo'] as const).map((sev) => (
                      <button
                        key={sev}
                        type="button"
                        onClick={() => setAlertSeverity(sev)}
                        className={`min-h-[38px] rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                          alertSeverity === sev
                            ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {sev}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Banner Title
                  <input
                    type="text"
                    maxLength={120}
                    value={alertTitle}
                    onChange={(e) => setAlertTitle(e.target.value)}
                    placeholder="Diwali Offer / Scheduled Maintenance"
                    className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </label>

                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Broadcast Message
                  <textarea
                    rows={4}
                    maxLength={500}
                    value={alertMessage}
                    onChange={(e) => setAlertMessage(e.target.value)}
                    placeholder="Use code ZEESHAN20 for 20% off Ultra Pro plans today!"
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </label>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="submit"
                    disabled={isSavingAlert}
                    className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isSavingAlert ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Megaphone className="w-4 h-4" />
                        <span>Publish Live Banner</span>
                      </>
                    )}
                  </button>
                  {broadcastAlert.active && (
                    <button
                      type="button"
                      disabled={isSavingAlert}
                      onClick={() => void handleClearAlert()}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                    >
                      Clear Banner
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}

          {/* PAGE 17: CUSTOM STARTUP POP-UP MODAL CREATOR */}
          {activePage === 'popup' && (
            <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-700/80 pb-4">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                    <span>Custom Announcement Pop-up Modal Creator</span>
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Design a rich startup announcement card with an image banner, headline, and CTA link shown to regular users on app open.
                  </p>
                </div>
                <span
                  className={`font-mono text-xs font-bold ${
                    popupBanner.active
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {popupBanner.active ? 'POPUP LIVE' : 'INACTIVE'}
                </span>
              </div>

              <form
                onSubmit={handleSavePopupBanner}
                className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
              >
                <div className="lg:col-span-7 space-y-4">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Popup Headline
                    <input
                      type="text"
                      maxLength={140}
                      value={popupTitle}
                      onChange={(e) => setPopupTitle(e.target.value)}
                      placeholder="Mega Festival Upgrade Offer — 30% OFF!"
                      className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </label>

                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Announcement Body Copy
                    <textarea
                      rows={3}
                      maxLength={600}
                      value={popupMessage}
                      onChange={(e) => setPopupMessage(e.target.value)}
                      placeholder="Unlock AI Memory Pass Ultra Pro with Gemini 4 Hydrogen XHigh and full 58-app autonomous voice orchestration."
                      className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      CTA Button Label (Optional)
                      <input
                        type="text"
                        maxLength={60}
                        value={popupCtaLabel}
                        onChange={(e) => setPopupCtaLabel(e.target.value)}
                        placeholder="Claim Offer Now"
                        className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </label>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      CTA URL (https://…)
                      <input
                        type="url"
                        maxLength={500}
                        value={popupCtaUrl}
                        onChange={(e) => setPopupCtaUrl(e.target.value)}
                        placeholder="https://example.com/offer"
                        className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={isSavingPopup}
                      className="min-h-[42px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isSavingPopup ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <Save className="w-4 h-4" />
                          <span>Publish Pop-up Banner</span>
                        </>
                      )}
                    </button>
                    {popupBanner.active && (
                      <button
                        type="button"
                        disabled={isSavingPopup}
                        onClick={() => void handleClearPopupBanner()}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                      >
                        Turn Off Pop-up
                      </button>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Banner Artwork
                    </span>
                    <input
                      ref={popupFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadPopupImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={popupUploadPct !== null}
                      onClick={() => popupFileInputRef.current?.click()}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>
                        {popupUploadPct !== null ? `Uploading ${popupUploadPct}%` : 'Upload Image'}
                      </span>
                    </button>
                  </div>
                  <input
                    type="url"
                    value={popupImageUrl}
                    onChange={(e) => setPopupImageUrl(e.target.value)}
                    placeholder="Or paste https:// image URL…"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 font-mono text-[11px] text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                  {popupImageUrl ? (
                    <img
                      src={popupImageUrl}
                      referrerPolicy="no-referrer"
                      alt="Popup banner preview"
                      className="w-full h-36 object-cover rounded-lg border border-slate-200 dark:border-slate-700"
                    />
                  ) : (
                    <div className="w-full h-28 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-[11px] text-slate-500 dark:text-slate-400">
                      No banner artwork uploaded (optional)
                    </div>
                  )}
                </div>
              </form>
            </div>
          )}

          {/* PAGE 18: ADMIN AUDIT LOGS */}
          {activePage === 'audit' && (
            <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
              <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                      Super Admin Audit Logs ({filteredAuditLogs.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                      Chronological security ledger across all pricing, quota, UTR, wallet, Gemini key, role, and export actions.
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
                      'keys',
                      'popup',
                      'security',
                      'export',
                      'apps',
                      'broadcast',
                      'promo',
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
                        <th className="py-3 px-4">Details</th>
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
                            {log.details}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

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

      <AdminAiCopilot
        isOpen={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        adminEmail={adminEmail}
        isFounder={isPrimarySuperAdmin}
        snapshot={adminCopilotSnapshot}
        onExecuteAction={executeCopilotAction}
      />
    </div>
  );
};
