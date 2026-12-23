import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, onIdTokenChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
import { AlertTriangle, Ban, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { AuthWelcomeScreen } from './components/AuthWelcomeScreen';
import { TopBar } from './components/TopBar';
import { SideDrawer } from './components/SideDrawer';
import { ChatCanvas } from './components/ChatCanvas';
import { PricingModal } from './components/PricingModal';
import { DrawerFeatureSheet } from './components/DrawerFeatureSheet';
import {
  RingingAlarmOverlay,
  VoiceAlarmsModal,
} from './components/VoiceAlarmsModal';
import { LiveVoiceOverlay } from './components/LiveVoiceOverlay';
import { AdminCommandCenter } from './components/AdminCommandCenter';
import { AnnouncementPopupModal } from './components/AnnouncementPopupModal';
import { BroadcastAlertBanner } from './components/BroadcastAlertBanner';
import { OfflineIndicator } from './components/PWAInstallButton';
import { BottomNav, type BottomNavTab } from './components/BottomNav';
import { SearchChatsView } from './components/SearchChatsView';
import { ProfileView } from './components/ProfileView';
import { ActivityHistoryView } from './components/ActivityHistoryView';
import { RobotMascot } from './components/RobotMascot';
import {
  clearPendingApkNonce,
  performGoogleSignIn,
} from './lib/apkAuthBridge';
import {
  DEFAULT_BROADCAST_ALERT,
  DEFAULT_FEATURE_KILL_SWITCH,
  DEFAULT_GLOBAL_KILL_SWITCH,
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_POPUP_BANNER,
  DEFAULT_PRICING_SETTINGS,
  DEFAULT_QUOTA_SETTINGS,
  SUPER_ADMIN_EMAIL,
  isSuperAdminUser,
} from './lib/adminConfig';
import { DEFAULT_VOICE_ID } from './lib/voiceRegistry';
import { apiUrl, fetchWithFirebaseAuth, safeParseJsonResponse } from './lib/apiClient';
import { auth } from './lib/firebase';
import {
  getBridgeCapabilities,
  hideFloatingHud,
  requestNativeAudioPermission,
  showFloatingHud,
  subscribeNativeAgentEvents,
  syncNativeAgentSession,
} from './lib/androidBridge';
import {
  detectDirectInAppOrStepCommand,
  type InAppNavigationIntent,
} from './lib/inAppRouter';
import { speakNarration } from './lib/narrationEngine';
import {
  scheduleNativeAndroidAlarm,
  triggerProactiveVoiceAlarm,
} from './lib/alarmEngine';
import { useThemeMode } from './lib/theme';
import {
  addActivityHistoryEntry,
  addChatMessage,
  addCodeSnippet,
  addHisabEntry,
  addNoteEntry,
  addVoiceAlarm,
  buildFallbackUserProfile,
  consumeWalletMessageCredit,
  createChatSession,
  deleteActivityHistoryEntry,
  deleteChatSession,
  deleteCodeSnippet,
  deleteHisabEntry,
  deleteNoteEntry,
  deleteVoiceAlarm,
  ensureUserProfile,
  fetchServerSubscriptionStatus,
  getCurrentIstMonthKey,
  getScopedUsageCount,
  getTodayIstDateKey,
  incrementScopedUsageCount,
  logActivityHistorySilently,
  markAlarmTriggered,
  recordUserTokenUsage,
  renameChatSession,
  resolveUserAdminRole,
  subscribeActivityHistory,
  subscribeAlarms,
  subscribeBroadcastAlert,
  subscribeChats,
  subscribeCodeSnippets,
  subscribeFeatureKillSwitch,
  subscribeGlobalKillSwitch,
  subscribeHisab,
  subscribeMessages,
  subscribeNotes,
  subscribeOwnSessionStatus,
  subscribePaymentSettings,
  subscribePopupBanner,
  subscribePricingSettings,
  subscribeQuotaSettings,
  subscribeUserProfile,
  subscribeUserSubscriptionHistory,
  toggleVoiceAlarm,
  updateActivityHistoryEntry,
  updateAgentSettingsInCloud,
  updateUserPlanInCloud,
  uploadGeneratedChatImage,
  upsertUserSessionHeartbeat,
} from './lib/firestoreService';
import { PERMANENT_PAID_MONTHLY_QUOTAS } from './lib/plans';
import type {
  ActiveDrawerSheet,
  ActivityHistoryCategory,
  ActivityHistoryEntry,
  ActivityPaymentMethod,
  AdminRoleType,
  AgentSettings,
  BroadcastAlertConfig,
  ChatImageAttachment,
  ChatMessage,
  ChatSession,
  CodeSnippet,
  ComposerMode,
  FeatureKillSwitchConfig,
  GeneratedChatImage,
  GlobalKillSwitchConfig,
  HisabEntry,
  MemorySaveRecord,
  NoteEntry,
  PaymentSettingsConfig,
  PlanTier,
  PopupBannerConfig,
  PricingSettingsConfig,
  ProcessingStep,
  QuotaExceededError,
  QuotaSettingsConfig,
  StreamingReplyState,
  SubscriptionHistoryEntry,
  SubscriptionUsageSnapshot,
  TokenUsageMetrics,
  UserProfile,
  VoiceAlarm,
} from './types';

interface ScopeInFlightState {
  isThinking: boolean;
  processingSteps: ProcessingStep[];
  streamingReply: StreamingReplyState | null;
  abortController?: AbortController;
}

export default function App() {
  const { theme, setTheme, toggleTheme } = useThemeMode();
  const [authReady, setAuthReady] = useState(false);
  const [adminSession, setAdminSession] = useState<{
    uid: string;
    email: string;
    role: AdminRoleType;
  } | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [profileRetryCount, setProfileRetryCount] = useState(0);
  const [isRetryingProfileSync, setIsRetryingProfileSync] = useState(false);
  const [chatPersistWarning, setChatPersistWarning] = useState<string | null>(null);
  const [proxyAuthRequired, setProxyAuthRequired] = useState(false);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettingsConfig>(
    DEFAULT_PAYMENT_SETTINGS
  );
  const [pricingSettings, setPricingSettings] = useState<PricingSettingsConfig>(
    DEFAULT_PRICING_SETTINGS
  );
  const [quotaSettings, setQuotaSettings] = useState<QuotaSettingsConfig>(
    DEFAULT_QUOTA_SETTINGS
  );
  const [featureKillSwitch, setFeatureKillSwitch] = useState<FeatureKillSwitchConfig>(
    DEFAULT_FEATURE_KILL_SWITCH
  );
  const [globalKillSwitch, setGlobalKillSwitch] = useState<GlobalKillSwitchConfig>(
    DEFAULT_GLOBAL_KILL_SWITCH
  );
  const [broadcastAlert, setBroadcastAlert] = useState<BroadcastAlertConfig>(
    DEFAULT_BROADCAST_ALERT
  );
  const [popupBanner, setPopupBanner] = useState<PopupBannerConfig>(DEFAULT_POPUP_BANNER);
  const [quotaError, setQuotaError] = useState<QuotaExceededError | null>(null);
  const [subscriptionSnapshot, setSubscriptionSnapshot] =
    useState<SubscriptionUsageSnapshot | null>(null);
  const [subscriptionHistory, setSubscriptionHistory] = useState<
    SubscriptionHistoryEntry[]
  >([]);

  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hisabEntries, setHisabEntries] = useState<HisabEntry[]>([]);
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [codeSnippets, setCodeSnippets] = useState<CodeSnippet[]>([]);
  const [alarms, setAlarms] = useState<VoiceAlarm[]>([]);
  const [activityHistory, setActivityHistory] = useState<ActivityHistoryEntry[]>([]);
  const [activityHistoryLoading, setActivityHistoryLoading] = useState<boolean>(true);
  const [activityHistoryError, setActivityHistoryError] = useState<string | null>(null);
  const [activityRefreshTick, setActivityRefreshTick] = useState<number>(0);

  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [composerMode, setComposerMode] = useState<ComposerMode>('chat');
  const [isLiveVoiceOpen, setIsLiveVoiceOpen] = useState(false);
  const isLiveVoiceOpenRef = useRef(isLiveVoiceOpen);
  isLiveVoiceOpenRef.current = isLiveVoiceOpen;
  const [continuousVoiceHud, setContinuousVoiceHud] = useState(false);
  const [activeNavTab, setActiveNavTab] = useState<BottomNavTab | 'search'>('chat');
  const [activeSheet, setActiveSheet] = useState<ActiveDrawerSheet>(null);
  const [sheetFocusSection, setSheetFocusSection] = useState<'voice' | 'theme' | null>(null);
  const [ephemeralScopeId, setEphemeralScopeId] = useState<string>(
    () => `ephemeral_${Date.now()}`
  );
  const [inFlightByScope, setInFlightByScope] = useState<
    Record<string, ScopeInFlightState>
  >({});
  const [ringingAlarm, setRingingAlarm] = useState<VoiceAlarm | null>(null);
  const firedAlarmMinutesRef = useRef<Set<string>>(new Set());
  const sessionActionRef = useRef<string>('Active on Chat');
  const currentScopeKey = activeChatId || ephemeralScopeId;
  const currentScopeKeyRef = useRef<string>(currentScopeKey);
  currentScopeKeyRef.current = currentScopeKey;
  const activeChatIdRef = useRef<string | null>(activeChatId);
  activeChatIdRef.current = activeChatId;
  const creatingChatScopeRef = useRef<string | null>(null);
  const ephemeralChatsRef = useRef<Map<string, ChatMessage[]>>(new Map());
  const localMsgSeqRef = useRef<number>(0);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  const inFlightByScopeRef = useRef<Record<string, ScopeInFlightState>>(inFlightByScope);
  inFlightByScopeRef.current = inFlightByScope;
  const authTransitionSeqRef = useRef<number>(0);
  const lastAuthUidRef = useRef<string | null>(null);
  const isSwitchingAccountRef = useRef<boolean>(false);

  const activeInFlight = inFlightByScope[currentScopeKey];
  const isThinking = Boolean(activeInFlight?.isThinking);
  const processingSteps = activeInFlight?.processingSteps ?? [];
  const streamingReply = activeInFlight?.streamingReply ?? null;

  const updateScopeInFlight = (
    scopeKey: string,
    updater: (prev: ScopeInFlightState | undefined) => ScopeInFlightState
  ) => {
    setInFlightByScope((prev) => ({
      ...prev,
      [scopeKey]: updater(prev[scopeKey]),
    }));
  };

  const clearScopeInFlight = (scopeKey: string) => {
    setInFlightByScope((prev) => {
      if (!(scopeKey in prev)) return prev;
      const next = { ...prev };
      delete next[scopeKey];
      return next;
    });
  };

  const resetUserWorkspaceState = () => {
    for (const state of Object.values(inFlightByScopeRef.current)) {
      try {
        state.abortController?.abort();
      } catch {
        // Ignore abort cleanup error
      }
    }
    const nextScope = `ephemeral_${Date.now()}`;
    creatingChatScopeRef.current = null;
    activeChatIdRef.current = null;
    currentScopeKeyRef.current = nextScope;
    ephemeralChatsRef.current.clear();
    messagesRef.current = [];
    setChatPersistWarning(null);
    setQuotaError(null);
    setSubscriptionSnapshot(null);
    setSubscriptionHistory([]);
    setChats([]);
    setActiveChatId(null);
    setEphemeralScopeId(nextScope);
    setInFlightByScope({});
    setMessages([]);
    setHisabEntries([]);
    setNotes([]);
    setCodeSnippets([]);
    setAlarms([]);
    setActivityHistory([]);
    setActivityHistoryLoading(false);
    setActivityHistoryError(null);
    setRingingAlarm(null);
  };

  // Helper to ensure post-login sync steps never stall the Dashboard transition on slow mobile networks
  const withAuthStepTimeout = async <T,>(
    promise: Promise<T>,
    timeoutMs: number,
    timeoutMessage: string
  ): Promise<T> => {
    let timerId: number | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timerId = window.setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
        }),
      ]);
    } finally {
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    }
  };

  const resolveFirebaseAuthProvider = (
    fbUser: FirebaseUser
  ): 'google' | 'phone' | 'email' => {
    const providerIds =
      fbUser.providerData?.map((p) => p?.providerId).filter(Boolean) || [];
    if (providerIds.includes('google.com')) return 'google';
    if (providerIds.includes('phone') || fbUser.phoneNumber) return 'phone';
    if (providerIds.includes('password')) return 'email';
    return 'google';
  };

  // Firebase Auth listener with exclusive Super-Admin lock & strict UID-change reset
  useEffect(() => {
    let firstAuthEventSettled = false;
    const authReadyGuard = window.setTimeout(() => {
      if (!firstAuthEventSettled) {
        setAuthReady(true);
      }
    }, 6000);

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      firstAuthEventSettled = true;
      window.clearTimeout(authReadyGuard);
      const seq = ++authTransitionSeqRef.current;

      if (!fbUser) {
        lastAuthUidRef.current = null;
        setAdminSession(null);
        setUserProfile(null);
        setProfileLoadError(null);
        setProfileRetryCount(0);
        resetUserWorkspaceState();
        setAuthReady(true);
        return;
      }

      if (lastAuthUidRef.current !== fbUser.uid) {
        lastAuthUidRef.current = fbUser.uid;
        // Synchronously clear previous user's profile/chats/streams before async loads
        setAdminSession(null);
        setUserProfile(null);
        setProfileLoadError(null);
        setProfileRetryCount(0);
        resetUserWorkspaceState();
      }

      let activeFbUser = fbUser;
      const hasGoogleProvider = activeFbUser.providerData?.some(
        (p) => p?.providerId === 'google.com'
      );
      if (
        hasGoogleProvider &&
        (!activeFbUser.emailVerified || !activeFbUser.email)
      ) {
        try {
          await withAuthStepTimeout(
            activeFbUser.reload(),
            2500,
            'User reload timed out'
          );
          if (authTransitionSeqRef.current !== seq) return;
          if (auth.currentUser && auth.currentUser.uid === fbUser.uid) {
            activeFbUser = auth.currentUser;
          }
        } catch {
          // Non-fatal; continue with available user data
        }
      }

      const resolvedEmail =
        activeFbUser.email ||
        activeFbUser.providerData?.find((p) => Boolean(p?.email))?.email ||
        null;

      const adminRole = await withAuthStepTimeout(
        resolveUserAdminRole(resolvedEmail, activeFbUser.emailVerified),
        2500,
        'Admin role lookup timed out'
      ).catch(() => null);
      if (authTransitionSeqRef.current !== seq || auth.currentUser?.uid !== activeFbUser.uid) {
        return;
      }
      if (adminRole) {
        try {
          await withAuthStepTimeout(
            activeFbUser.getIdToken(true),
            2500,
            'Token refresh timed out'
          );
        } catch {
          // Token refresh failure shouldn't block local mount
        }
        if (authTransitionSeqRef.current !== seq || auth.currentUser?.uid !== activeFbUser.uid) {
          return;
        }
        resetUserWorkspaceState();
        setAdminSession({
          uid: activeFbUser.uid,
          email: resolvedEmail || SUPER_ADMIN_EMAIL,
          role: adminRole,
        });
        setUserProfile(null);
        setAuthReady(true);
        return;
      }

      setAdminSession(null);
      const authProvider = resolveFirebaseAuthProvider(activeFbUser);

      try {
        setProfileLoadError(null);
        const profile = await withAuthStepTimeout(
          ensureUserProfile(activeFbUser, authProvider),
          12000,
          'Cloud Firestore sync timed out; continuing to Dashboard while retrying in background.'
        );
        if (authTransitionSeqRef.current !== seq || auth.currentUser?.uid !== activeFbUser.uid) {
          return;
        }
        setUserProfile(profile);
        setProfileLoadError(null);
        setProfileRetryCount(0);
      } catch (err) {
        if (authTransitionSeqRef.current !== seq || auth.currentUser?.uid !== activeFbUser.uid) {
          return;
        }
        const errMsg =
          err instanceof Error
            ? err.message
            : 'Unable to sync your profile with Cloud Firestore.';
        if (errMsg.toLowerCase().includes('timed out')) {
          console.warn('User profile sync slow; continuing with provisional session:', errMsg);
        } else {
          console.error('Failed to load user profile, continuing with provisional session:', err);
        }
        setUserProfile(buildFallbackUserProfile(activeFbUser, authProvider));
        setProfileLoadError(errMsg);
      } finally {
        if (authTransitionSeqRef.current === seq) {
          setAuthReady(true);
        }
      }
    });

    return () => {
      window.clearTimeout(authReadyGuard);
      unsub();
    };
  }, []);

  // Keep native Android Accessibility Bridge synced with active Firebase ID token, HTTPS backend URL & voice language
  useEffect(() => {
    const lang = userProfile?.voiceLanguage || 'hinglish';
    void syncNativeAgentSession(lang);
    const unsubToken = onIdTokenChanged(auth, (fbUser) => {
      if (
        userProfile?.uid &&
        fbUser?.uid &&
        fbUser.uid !== userProfile.uid
      ) {
        // Cross-tab auth change detected immediately: clear stale profile before writes fire
        lastAuthUidRef.current = fbUser.uid;
        setUserProfile(null);
        resetUserWorkspaceState();
      }
      void syncNativeAgentSession(lang);
    });
    return () => unsubToken();
  }, [userProfile?.uid, userProfile?.voiceLanguage]);

  // Real-time Firestore subscriptions scoped by user.uid
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid || adminSession || auth.currentUser?.uid !== uid) return;

    const unsubProfile = subscribeUserProfile(uid, (nextProfile) => {
      if (auth.currentUser?.uid !== uid) return;
      setUserProfile(nextProfile);
      setProfileLoadError(null);
    });
    const unsubPaymentSettings = subscribePaymentSettings(setPaymentSettings);
    const unsubPricingSettings = subscribePricingSettings(setPricingSettings);
    const unsubQuotaSettings = subscribeQuotaSettings(setQuotaSettings);
    const unsubKillSwitch = subscribeFeatureKillSwitch(setFeatureKillSwitch);
    const unsubBroadcastAlert = subscribeBroadcastAlert(setBroadcastAlert);
    const unsubPopupBanner = subscribePopupBanner(setPopupBanner);
    const unsubOwnSession = subscribeOwnSessionStatus(uid, async (meta) => {
      try {
        const tokenRes = await auth.currentUser?.getIdTokenResult();
        const authTimeMs = tokenRes?.authTime ? Date.parse(tokenRes.authTime) : 0;
        if (meta.terminatedAt > 0 && (!authTimeMs || authTimeMs < meta.terminatedAt)) {
          setAdminSession(null);
          setUserProfile(null);
          resetUserWorkspaceState();
          setProfileLoadError(`Your active session was terminated by ${meta.terminatedBy}. Please sign in again.`);
          await signOut(auth).catch(() => undefined);
        }
      } catch {
        // Ignore
      }
    });
    const unsubSubHistory = subscribeUserSubscriptionHistory(uid, setSubscriptionHistory);
    const unsubChats = subscribeChats(uid, setChats);
    const unsubHisab = subscribeHisab(uid, setHisabEntries);
    const unsubNotes = subscribeNotes(uid, setNotes);
    const unsubCode = subscribeCodeSnippets(uid, setCodeSnippets);
    const unsubAlarms = subscribeAlarms(uid, (items) => {
      setAlarms(items);
      items.forEach((a) => {
        if (a.enabled) scheduleNativeAndroidAlarm(a);
      });
    });

    return () => {
      unsubProfile();
      unsubPaymentSettings();
      unsubPricingSettings();
      unsubQuotaSettings();
      unsubKillSwitch();
      unsubBroadcastAlert();
      unsubPopupBanner();
      unsubOwnSession();
      unsubSubHistory();
      unsubChats();
      unsubHisab();
      unsubNotes();
      unsubCode();
      unsubAlarms();
    };
  }, [userProfile?.uid, adminSession]);

  // Isolated real-time subscription for Activity & Expense History (with retry & timeout safety)
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid || adminSession || auth.currentUser?.uid !== uid) {
      setActivityHistoryLoading(false);
      return;
    }
    setActivityHistoryLoading(true);
    setActivityHistoryError(null);
    return subscribeActivityHistory(
      uid,
      (items) => {
        setActivityHistory(items);
        setActivityHistoryError(null);
      },
      (errMsg) => setActivityHistoryError(errMsg),
      () => setActivityHistoryLoading(false)
    );
  }, [userProfile?.uid, adminSession, activityRefreshTick]);

  const refreshSubscriptionStatus = async () => {
    const snap = await fetchServerSubscriptionStatus();
    if (snap) {
      setSubscriptionSnapshot(snap);
    }
  };

  useEffect(() => {
    if (!userProfile?.uid || adminSession) return;
    let active = true;
    void fetchServerSubscriptionStatus().then((snap) => {
      if (active && snap) {
        setSubscriptionSnapshot(snap);
      }
    });
    return () => {
      active = false;
    };
  }, [
    userProfile?.uid,
    userProfile?.activePlan,
    userProfile?.subscriptionStatus,
    userProfile?.subscriptionExpiresAt,
    userProfile?.billingCycleStart,
    userProfile?.monthlyUsageKey,
    userProfile?.monthlyMessagesUsed,
    userProfile?.dailyMessagesUsed,
    userProfile?.walletMessageCredits,
    userProfile?.walletMessagesConsumed,
    quotaSettings.updatedAt,
    adminSession,
  ]);

  // Pre-login status hydration + real-time Global Kill-Switch subscription for any signed-in session
  useEffect(() => {
    let active = true;
    fetch(apiUrl('/api/app-status'))
      .then((res) => safeParseJsonResponse<{
        globalKillSwitch?: Partial<GlobalKillSwitchConfig>;
        featureKillSwitch?: Partial<FeatureKillSwitchConfig>;
      }>(res, '/api/app-status'))
      .then((parsed) => {
        const data = parsed.ok ? parsed.data : null;
        if (!active || !data) return;
        if (data.globalKillSwitch) {
          setGlobalKillSwitch((prev) => ({ ...prev, ...data.globalKillSwitch }));
        }
        if (data.featureKillSwitch) {
          setFeatureKillSwitch((prev) => ({ ...prev, ...data.featureKillSwitch }));
        }
      })
      .catch(() => undefined);

    const signedUid = userProfile?.uid || adminSession?.uid;
    const unsubGlobal = signedUid
      ? subscribeGlobalKillSwitch(setGlobalKillSwitch)
      : () => undefined;

    return () => {
      active = false;
      unsubGlobal();
    };
  }, [userProfile?.uid, adminSession?.uid]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onRequired = () => setProxyAuthRequired(true);
    const onCleared = () => setProxyAuthRequired(false);
    window.addEventListener('amp-proxy-auth-required', onRequired);
    window.addEventListener('amp-proxy-auth-cleared', onCleared);
    return () => {
      window.removeEventListener('amp-proxy-auth-required', onRequired);
      window.removeEventListener('amp-proxy-auth-cleared', onCleared);
    };
  }, []);

  const lastHeartbeatAtRef = useRef<number>(0);

  // Live User Session & Device Inspector Heartbeat (#3 — throttled to preserve Firebase Free Quota)
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid || adminSession) return;

    const detectDevice = (): {
      deviceType: 'Android APK' | 'Mobile Web' | 'Desktop Web';
      platformLabel: string;
    } => {
      const caps = getBridgeCapabilities();
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      if (caps.isNativeApk) {
        return { deviceType: 'Android APK', platformLabel: 'Android Native WebView' };
      }
      const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
      const browser = /Edg/i.test(ua)
        ? 'Edge'
        : /Chrome/i.test(ua)
          ? 'Chrome'
          : /Safari/i.test(ua)
            ? 'Safari'
            : /Firefox/i.test(ua)
              ? 'Firefox'
              : 'Web Browser';
      return {
        deviceType: isMobile ? 'Mobile Web' : 'Desktop Web',
        platformLabel: `${isMobile ? 'Mobile' : 'Desktop'} · ${browser}`,
      };
    };

    const sendHeartbeat = async (force = false) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const now = Date.now();
      if (!force && now - lastHeartbeatAtRef.current < 25_000) {
        return;
      }
      lastHeartbeatAtRef.current = now;
      try {
        const { deviceType, platformLabel } = detectDevice();
        const currentAction = isLiveVoiceOpen
          ? 'Using Live Voice Orb'
          : activeSheet
            ? `Viewing ${activeSheet}`
            : sessionActionRef.current;

        const res = await fetchWithFirebaseAuth('/api/session/heartbeat', {
          method: 'POST',
          body: JSON.stringify({
            uid,
            email: userProfile.email || '',
            name: userProfile.name,
            activePlan: userProfile.activePlan,
            deviceType,
            currentAction,
          }),
        });
        const hbParsed = await safeParseJsonResponse<{
          code?: string;
          error?: string;
          title?: string;
          ipAddress?: string;
        }>(res, '/api/session/heartbeat');
        const data = hbParsed.data || {};
        if (res.status === 401 && data?.code === 'SESSION_TERMINATED') {
          setAdminSession(null);
          setUserProfile(null);
          resetUserWorkspaceState();
          setProfileLoadError(typeof data.error === 'string' ? data.error : 'Your active session was terminated by an administrator.');
          await signOut(auth).catch(() => undefined);
          return;
        }
        if (res.status === 503 && data?.code === 'APP_SHUTDOWN') {
          setGlobalKillSwitch((prev) => ({
            ...prev,
            appShutdown: true,
            shutdownTitle: typeof data.title === 'string' ? data.title : prev.shutdownTitle,
            shutdownMessage: typeof data.error === 'string' ? data.error : prev.shutdownMessage,
          }));
          return;
        }
        await upsertUserSessionHeartbeat({
          uid,
          email: userProfile.email || '',
          userName: userProfile.name,
          activePlan: userProfile.activePlan,
          deviceType,
          platform: platformLabel,
          ipAddress: typeof data.ipAddress === 'string' ? data.ipAddress : 'Unknown',
          currentAction,
        });
      } catch {
        // Non-fatal heartbeat
      }
    };

    void sendHeartbeat(false);
    const timer = window.setInterval(() => {
      void sendHeartbeat(true);
    }, 240_000);
    return () => window.clearInterval(timer);
  }, [
    userProfile?.uid,
    userProfile?.email,
    userProfile?.name,
    userProfile?.activePlan,
    adminSession,
    isLiveVoiceOpen,
    activeSheet,
  ]);

  // Active saved chat messages subscription (normal chats stay isolated per scope)
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid || adminSession || !activeChatId || auth.currentUser?.uid !== uid) {
      return;
    }

    const expectedChatId = activeChatId;
    const unsub = subscribeMessages(uid, expectedChatId, (cloudMessages) => {
      if (activeChatIdRef.current !== expectedChatId || auth.currentUser?.uid !== uid) return;
      messagesRef.current = cloudMessages;
      setMessages(cloudMessages);
    });
    return () => unsub();
  }, [userProfile?.uid, adminSession, activeChatId]);

  // Proactive Voice & Smart Lock-Screen Alarm scheduler
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid || alarms.length === 0) return;

    const voiceLang = userProfile.voiceLanguage || 'hinglish';

    const checkDueAlarms = () => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(now.getDate()).padStart(2, '0')}`;

      for (const alarm of alarms) {
        if (!alarm.enabled) continue;
        const dedupeKey = `${alarm.id}_${dateKey}_${hhmm}`;
        if (
          alarm.timeHHMM === hhmm &&
          alarm.lastTriggeredDate !== dateKey &&
          !firedAlarmMinutesRef.current.has(dedupeKey)
        ) {
          firedAlarmMinutesRef.current.add(dedupeKey);
          setRingingAlarm(alarm);
          void triggerProactiveVoiceAlarm(alarm, voiceLang);
          void markAlarmTriggered(uid, alarm.id, dateKey, alarm.repeatDaily);
        }
      }
    };

    checkDueAlarms();
    const timer = window.setInterval(checkDueAlarms, 15000);
    return () => window.clearInterval(timer);
  }, [userProfile?.uid, userProfile?.voiceLanguage, alarms]);

  const makeLocalMessageId = () => {
    localMsgSeqRef.current += 1;
    return `local_${Date.now()}_${localMsgSeqRef.current}`;
  };

  const appendChatMessage = async (
    uid: string,
    chatId: string | null,
    msg: Parameters<typeof addChatMessage>[2] & {
      generatedImage?: GeneratedChatImage;
      attachedImage?: ChatImageAttachment;
    },
    targetScopeKey?: string
  ): Promise<string> => {
    const resolvedScope = targetScopeKey || currentScopeKeyRef.current;
    const liveAuthUid = auth.currentUser?.uid;

    // Never dispatch a Firestore write when Firebase Auth UID differs from the target path UID
    if (chatId && chatId !== 'ephemeral' && liveAuthUid === uid) {
      try {
        let persistedContent = msg.content || '';
        if (msg.attachedImage?.dataUrl) {
          const uploadedUrl = await uploadGeneratedChatImage(uid, msg.attachedImage.dataUrl, {
            title: (msg.content || 'Chat Photo').slice(0, 80),
            summary: 'Photo shared in chat',
            saveToMediaVault: false,
          });
          if (uploadedUrl) {
            persistedContent = `![Uploaded image](${uploadedUrl})\n\n${persistedContent}`.trim();
          }
        }
        if (msg.generatedImage?.dataUrl) {
          const imageUrl = await uploadGeneratedChatImage(uid, msg.generatedImage.dataUrl, {
            title: (msg.generatedImage.prompt || 'AI Generated Image').slice(0, 80),
            summary: `AI Image (${msg.generatedImage.aspectRatio})`,
            saveToMediaVault: false,
          });
          if (imageUrl) {
            const safeAlt = msg.generatedImage.prompt.replace(/[\[\]\n]/g, ' ').slice(0, 80);
            persistedContent = `![${safeAlt}](${imageUrl})\n\n${persistedContent}`.trim();
          }
        }
        // Re-check auth UID right before Firestore write in case an auth switch occurred during upload
        if (auth.currentUser?.uid !== uid) {
          return makeLocalMessageId();
        }
        const safeContent = persistedContent.trim() || (msg.attachedImage ? 'Shared an image.' : 'Done.');
        return await addChatMessage(uid, chatId, {
          role: msg.role,
          content: safeContent,
          detectedLanguage: msg.detectedLanguage,
          modelUsed: msg.modelUsed,
          memorySaved: msg.memorySaved,
        });
      } catch (persistErr) {
        console.warn('[Chat] Cloud message write failed; keeping message locally:', persistErr);
        setChatPersistWarning(
          'Could not sync this message to Cloud Firestore. It is preserved in your active chat view.'
        );
      }
    } else if (chatId && chatId !== 'ephemeral' && liveAuthUid !== uid) {
      console.warn('[Chat] Skipped stale cross-account Firestore message write.');
      return makeLocalMessageId();
    }

    const existing =
      ephemeralChatsRef.current.get(resolvedScope) ??
      (currentScopeKeyRef.current === resolvedScope ? messagesRef.current : []);
    const localMsg: ChatMessage = {
      id: makeLocalMessageId(),
      uid,
      timestamp: Date.now(),
      ...msg,
    };
    const next = [...existing, localMsg];
    ephemeralChatsRef.current.set(resolvedScope, next);
    if (currentScopeKeyRef.current === resolvedScope && (!liveAuthUid || liveAuthUid === uid)) {
      messagesRef.current = next;
      setMessages(next);
    }
    return localMsg.id;
  };

  // Listen to real-time Android APK voice alarm events
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid) return;
    const voiceLang = userProfile.voiceLanguage || 'hinglish';

    return subscribeNativeAgentEvents(async (ev) => {
      if (ev.stage === 'voice_alarm_triggered') {
        speakNarration(ev.message, voiceLang, true);
      }
    });
  }, [userProfile?.uid, userProfile?.voiceLanguage]);

  const handleNewChat = () => {
    const nextScope = `ephemeral_${Date.now()}`;
    ephemeralChatsRef.current.set(nextScope, []);
    creatingChatScopeRef.current = null;
    setActiveSheet(null);
    setActiveNavTab('chat');
    setQuotaError(null);
    setActiveChatId(null);
    setEphemeralScopeId(nextScope);
    messagesRef.current = [];
    setMessages([]);
  };

  const handleSelectChat = (chatId: string) => {
    setActiveSheet(null);
    setActiveNavTab('chat');
    if (chatId === activeChatId) return;
    creatingChatScopeRef.current = null;
    setQuotaError(null);
    messagesRef.current = [];
    setMessages([]);
    setActiveChatId(chatId);
  };

  const handleSaveCurrentChat = async (
    customTitle?: string,
    overrideScopeKey?: string
  ): Promise<{ chatId: string; lastMessageId: string } | null> => {
    if (!userProfile || auth.currentUser?.uid !== userProfile.uid) return null;
    const uid = userProfile.uid;
    const scopeToSave = overrideScopeKey || currentScopeKeyRef.current;
    const snapshot =
      overrideScopeKey && overrideScopeKey !== currentScopeKeyRef.current
        ? ephemeralChatsRef.current.get(overrideScopeKey) ?? []
        : messagesRef.current;

    if (snapshot.length === 0) return null;

    if (activeChatId && !overrideScopeKey) {
      const lastMsg = snapshot[snapshot.length - 1];
      return { chatId: activeChatId, lastMessageId: lastMsg?.id || '' };
    }

    const firstUserMsg =
      snapshot.find((m) => m.role === 'user')?.content || 'Saved Chat';
    const rawTitle = (customTitle || firstUserMsg).trim();
    const title =
      rawTitle.length > 44
        ? `${rawTitle.slice(0, 44)}…`
        : rawTitle || 'Saved Chat';

    try {
      const newChatId = await createChatSession(uid, title);
      let lastMessageId = '';
      for (const msg of snapshot) {
        if (auth.currentUser?.uid !== uid) return null;
        let persistedContent = msg.content || '';
        if (msg.attachedImage?.dataUrl) {
          const uploadedUrl = await uploadGeneratedChatImage(uid, msg.attachedImage.dataUrl, {
            title: (msg.content || 'Chat Photo').slice(0, 80),
            summary: 'Photo shared in chat',
            saveToMediaVault: false,
          });
          if (uploadedUrl) {
            persistedContent = `![Uploaded image](${uploadedUrl})\n\n${persistedContent}`.trim();
          }
        }
        if (msg.generatedImage?.dataUrl) {
          const imageUrl = await uploadGeneratedChatImage(uid, msg.generatedImage.dataUrl, {
            title: (msg.generatedImage.prompt || 'AI Generated Image').slice(0, 80),
            summary: `AI Image (${msg.generatedImage.aspectRatio})`,
            saveToMediaVault: false,
          });
          if (imageUrl) {
            const safeAlt = msg.generatedImage.prompt.replace(/[\[\]\n]/g, ' ').slice(0, 80);
            persistedContent = `![${safeAlt}](${imageUrl})\n\n${persistedContent}`.trim();
          }
        }
        if (auth.currentUser?.uid !== uid) return null;
        lastMessageId = await addChatMessage(uid, newChatId, {
          role: msg.role,
          content: persistedContent.trim() || 'Shared content',
          modelUsed: msg.modelUsed,
          memorySaved: msg.memorySaved,
        });
      }
      ephemeralChatsRef.current.delete(scopeToSave);
      if (currentScopeKeyRef.current === scopeToSave) {
        setActiveChatId(newChatId);
      }
      setChatPersistWarning(null);
      return { chatId: newChatId, lastMessageId };
    } catch (err) {
      console.warn('[Chat] Failed to save chat thread to Cloud Firestore:', err);
      setChatPersistWarning(
        'Could not save this chat thread to Cloud Firestore. Messages remain preserved locally.'
      );
      return null;
    }
  };

  const handleRenameChat = async (chatId: string, newTitle: string) => {
    if (!userProfile) return;
    await renameChatSession(userProfile.uid, chatId, newTitle);
  };

  const handleDeleteChat = async (chatId: string) => {
    if (!userProfile) return;
    await deleteChatSession(userProfile.uid, chatId);
    clearScopeInFlight(chatId);
    if (activeChatId === chatId) {
      const nextScope = `ephemeral_${Date.now()}`;
      ephemeralChatsRef.current.set(nextScope, []);
      setActiveChatId(null);
      setEphemeralScopeId(nextScope);
      messagesRef.current = [];
      setMessages([]);
    }
  };

  const handlePlanUpdated = async (
    plan: PlanTier,
    orderId: string,
    paymentId: string,
    status: 'verified' | 'downgraded',
    meta?: { amountInr?: number; paymentMethod?: string }
  ) => {
    if (!userProfile) return;
    // Never activate paid plans purely from client side; only Free downgrade is allowed here
    if (plan !== 'free' || status !== 'downgraded') {
      if (status === 'verified' && plan !== 'free') {
        const rawMethod = (meta?.paymentMethod || 'UPI').toLowerCase();
        const paymentMethod: ActivityPaymentMethod = rawMethod.includes('card')
          ? 'Card'
          : rawMethod.includes('wallet')
            ? 'Wallet'
            : rawMethod.includes('cash')
              ? 'Cash'
              : 'UPI';
        void logActivityHistorySilently(
          userProfile.uid,
          {
            title: `${plan === 'ultra' ? 'Ultra Pro' : 'Pro'} Plan Activated`,
            category: 'payment',
            appName: 'Razorpay',
            destinationOrRoute: orderId ? `Order ${orderId.slice(-8)}` : undefined,
            status: 'completed',
            amountInr:
              typeof meta?.amountInr === 'number' && meta.amountInr > 0
                ? meta.amountInr
                : plan === 'ultra'
                  ? 599
                  : 399,
            paymentMethod,
            notes: paymentId ? `Verified Payment ID: ${paymentId}` : 'Verified via Razorpay',
          },
          { syncToHisab: false }
        );
      }
      await refreshSubscriptionStatus();
      return;
    }
    try {
      const res = await fetchWithFirebaseAuth('/api/subscription/downgrade', {
        method: 'POST',
      });
      const parsed = await safeParseJsonResponse<{ subscription?: SubscriptionUsageSnapshot }>(
        res,
        '/api/subscription/downgrade'
      );
      if (parsed.ok) {
        if (parsed.data?.subscription) {
          setSubscriptionSnapshot(parsed.data.subscription);
        }
        return;
      }
    } catch {
      // Fallback to Firestore Free downgrade if backend temporarily unreachable
    }
    await updateUserPlanInCloud(userProfile.uid, 'free', orderId, paymentId, 'downgraded');
    await refreshSubscriptionStatus();
  };

  const handleSignOut = async () => {
    clearPendingApkNonce();
    setActiveSheet(null);
    setActiveNavTab('chat');
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
    setAdminSession(null);
    setUserProfile(null);
    setProfileLoadError(null);
    setProfileRetryCount(0);
    resetUserWorkspaceState();
    await signOut(auth);
  };

  const handleRetryProfileSync = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser || adminSession || isRetryingProfileSync) return;
    setIsRetryingProfileSync(true);
    const authProvider = resolveFirebaseAuthProvider(fbUser);
    try {
      const profile = await withAuthStepTimeout(
        ensureUserProfile(fbUser, authProvider),
        12000,
        'Cloud Firestore sync timed out. Retrying automatically.'
      );
      if (auth.currentUser?.uid !== fbUser.uid) return;
      setUserProfile(profile);
      setProfileLoadError(null);
      setProfileRetryCount(0);
    } catch (err) {
      if (auth.currentUser?.uid !== fbUser.uid) return;
      setProfileLoadError(
        err instanceof Error ? err.message : 'Unable to reach Cloud Firestore.'
      );
      setProfileRetryCount((prev) => prev + 1);
    } finally {
      setIsRetryingProfileSync(false);
    }
  };

  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid || !profileLoadError || adminSession || auth.currentUser?.uid !== uid) {
      return;
    }
    const onOnline = () => {
      void handleRetryProfileSync();
    };
    window.addEventListener('online', onOnline);
    if (profileRetryCount >= 6) {
      return () => window.removeEventListener('online', onOnline);
    }
    const delayMs = Math.min(20000, 4000 * Math.pow(1.5, profileRetryCount));
    const timer = window.setTimeout(() => {
      void handleRetryProfileSync();
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userProfile?.uid, profileLoadError, profileRetryCount, adminSession]);

  const handleSwitchAccount = async () => {
    if (isSwitchingAccountRef.current) return;
    isSwitchingAccountRef.current = true;
    setActiveSheet(null);
    setActiveNavTab('chat');
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
    const prevUid = userProfile?.uid || auth.currentUser?.uid || null;
    try {
      const result = await performGoogleSignIn();
      if (result.outcome === 'awaiting_browser_callback') {
        await handleSignOut();
        return;
      }
      if (result.credential.user?.uid && result.credential.user.uid !== prevUid) {
        resetUserWorkspaceState();
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : 'auth/unknown';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-interrupted' ||
        code === 'auth/web-storage-unsupported' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code.startsWith('native/')
      ) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[App] Google switch-account failed:', { code, message });
      setAdminSession(null);
      setUserProfile(null);
      setProfileLoadError(null);
      resetUserWorkspaceState();
      await signOut(auth);
    } finally {
      isSwitchingAccountRef.current = false;
    }
  };

  const extractRouteHint = (text: string): string | undefined => {
    const clean = (text || '').trim();
    const arrowMatch = clean.match(
      /([A-Za-z][A-Za-z\s]{1,22}?)\s*(?:->|→|to|se)\s*([A-Za-z][A-Za-z\s]{1,22})/i
    );
    if (arrowMatch) {
      const from = arrowMatch[1].trim();
      const to = arrowMatch[2].trim();
      if (from.length >= 2 && to.length >= 2) {
        return `${from} → ${to}`.slice(0, 160);
      }
    }
    return undefined;
  };

  const persistMemoryRecord = async (uid: string, record: MemorySaveRecord) => {
    if (record.kind === 'hisab') {
      await addHisabEntry(uid, {
        title: record.title,
        amount: record.amount ?? 1,
        type: record.hisabType ?? 'expense',
        category: record.category ?? 'Daily Spend',
      });
      const textHint = `${record.title} ${record.category || ''} ${record.content || ''}`.toLowerCase();
      if (
        /(flight|train|cab|ola|uber|rapido|trip|tour|travel|hotel|makemytrip|irctc|booking|ticket|razorpay|upi)/.test(
          textHint
        )
      ) {
        const inferredCategory: ActivityHistoryCategory = /(flight|air)/.test(textHint)
          ? 'travel_flight'
          : /(train|rail|irctc)/.test(textHint)
            ? 'travel_train'
            : /(cab|ola|uber|rapido|taxi)/.test(textHint)
              ? 'travel_cab'
              : /(hotel|booking|ticket|tour|trip)/.test(textHint)
                ? 'booking'
                : 'payment';
        void logActivityHistorySilently(
          uid,
          {
            title: record.title,
            category: inferredCategory,
            appName: 'Auto-Hisab',
            destinationOrRoute: extractRouteHint(`${record.title} ${record.content}`),
            status: 'completed',
            amountInr: Number(record.amount ?? 0),
            paymentMethod: 'UPI',
            notes: record.content?.slice(0, 300),
          },
          { syncToHisab: false }
        );
      }
    } else if (record.kind === 'note') {
      await addNoteEntry(uid, {
        title: record.title,
        content: record.content,
      });
    } else if (record.kind === 'code') {
      await addCodeSnippet(uid, {
        title: record.title,
        language: record.language ?? 'typescript',
        code: record.content,
      });
    }
  };

  const pushProcessingStep = (
    scopeKey: string,
    label: string,
    finalizePrevious = true
  ) => {
    const clean = label.trim();
    if (!clean) return;
    updateScopeInFlight(scopeKey, (curr) => {
      const prevSteps = curr?.processingSteps ?? [];
      if (prevSteps.length > 0 && prevSteps[prevSteps.length - 1].label === clean) {
        return curr || { isThinking: true, processingSteps: prevSteps, streamingReply: null };
      }
      const nextPrev = finalizePrevious
        ? prevSteps.map((s) => ({ ...s, status: 'done' as const }))
        : prevSteps;
      return {
        isThinking: curr?.isThinking ?? true,
        streamingReply: curr?.streamingReply ?? null,
        abortController: curr?.abortController,
        processingSteps: [
          ...nextPrev,
          {
            id: `step_${Date.now()}_${nextPrev.length}`,
            label: clean,
            status: 'active',
          },
        ],
      };
    });
  };

  const walletCreditsRemaining = useMemo(() => {
    const granted = Number(userProfile?.walletMessageCredits || 0);
    const consumed = Number(userProfile?.walletMessagesConsumed || 0);
    return Math.max(0, granted - consumed);
  }, [userProfile?.walletMessageCredits, userProfile?.walletMessagesConsumed]);

  const handleStopGenerating = (scopeKey?: string) => {
    const resolved = scopeKey || currentScopeKeyRef.current;
    const ctrl = inFlightByScope[resolved]?.abortController;
    if (ctrl) {
      ctrl.abort();
    }
  };

  const handleSendMessage = async (
    text: string,
    options?: {
      mode?: ComposerMode;
      attachedImage?: ChatImageAttachment;
    }
  ) => {
    if (!userProfile || userProfile.isSuspended) return;
    const liveAuthUid = auth.currentUser?.uid;
    if (!liveAuthUid || liveAuthUid !== userProfile.uid) {
      return;
    }
    const uid = userProfile.uid;
    let targetChatId = activeChatId;
    let originScopeKey = targetChatId || ephemeralScopeId;

    if (inFlightByScope[originScopeKey]?.isThinking) return;
    if (!targetChatId && creatingChatScopeRef.current === originScopeKey) return;

    setQuotaError(null);
    setActiveSheet(null);
    setActiveNavTab('chat');
    const historySnapshot = messagesRef.current;
    const currentScopedCount = getScopedUsageCount(
      uid,
      quotaSettings.limitScope,
      originScopeKey
    );

    const todayKey = getTodayIstDateKey();
    const monthKey = getCurrentIstMonthKey();
    const effectivePlan: PlanTier =
      subscriptionSnapshot?.activePlan ??
      (userProfile.activePlan !== 'free' &&
      userProfile.subscriptionExpiresAt &&
      userProfile.subscriptionExpiresAt <= Date.now()
        ? 'free'
        : userProfile.activePlan);

    const freeDailyCap = quotaSettings.freeDailyLimit ?? quotaSettings.freeLimit ?? 10;
    const freeMonthlyCap =
      quotaSettings.freeMonthlyLimit ?? Math.max(freeDailyCap * 10, 100);
    const paidMonthlyCap =
      effectivePlan === 'ultra'
        ? quotaSettings.ultraMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.ultra
        : quotaSettings.proMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.pro;

    const currentDailyUsed =
      subscriptionSnapshot?.dailyUsed ??
      (userProfile.dailyUsageDate === todayKey ? Number(userProfile.dailyMessagesUsed || 0) : 0);
    const currentMonthlyUsed =
      subscriptionSnapshot?.monthlyUsed ??
      (effectivePlan === 'free'
        ? userProfile.monthlyUsageKey === monthKey
          ? Number(userProfile.monthlyMessagesUsed || 0)
          : 0
        : Number(userProfile.monthlyMessagesUsed || 0));

    if (quotaSettings.enforced && walletCreditsRemaining <= 0) {
      if (effectivePlan === 'free') {
        if (currentDailyUsed >= freeDailyCap) {
          setQuotaError({
            code: 'QUOTA_EXCEEDED',
            error: `You've used all ${freeDailyCap} Free daily AI messages (${currentDailyUsed}/${freeDailyCap}). Upgrade to Pro (₹399/mo · 100 msgs) or Ultra Pro (₹599/mo · 250 msgs), or wait for midnight IST reset.`,
            limit: freeDailyCap,
            used: currentDailyUsed,
            remaining: 0,
            dailyUsed: currentDailyUsed,
            dailyLimit: freeDailyCap,
            monthlyUsed: currentMonthlyUsed,
            monthlyLimit: freeMonthlyCap,
            resetAt: subscriptionSnapshot?.dailyResetAt,
            scope: 'daily',
            activePlan: 'free',
          });
          return;
        }
        if (currentMonthlyUsed >= freeMonthlyCap) {
          setQuotaError({
            code: 'QUOTA_EXCEEDED',
            error: `You've reached your monthly Free quota of ${freeMonthlyCap} AI messages. Upgrade to Pro (₹399/mo) or Ultra Pro (₹599/mo) for more capacity.`,
            limit: freeMonthlyCap,
            used: currentMonthlyUsed,
            remaining: 0,
            dailyUsed: currentDailyUsed,
            dailyLimit: freeDailyCap,
            monthlyUsed: currentMonthlyUsed,
            monthlyLimit: freeMonthlyCap,
            resetAt: subscriptionSnapshot?.monthlyResetAt,
            scope: 'monthly',
            activePlan: 'free',
          });
          return;
        }
      } else if (currentMonthlyUsed >= paidMonthlyCap) {
        setQuotaError({
          code: 'QUOTA_EXCEEDED',
          error: `You've used all ${paidMonthlyCap} AI messages in your ${effectivePlan.toUpperCase()} monthly cycle. Renew or upgrade your plan to continue.`,
          limit: paidMonthlyCap,
          used: currentMonthlyUsed,
          remaining: 0,
          monthlyUsed: currentMonthlyUsed,
          monthlyLimit: paidMonthlyCap,
          resetAt: subscriptionSnapshot?.monthlyResetAt,
          scope: 'monthly',
          activePlan: effectivePlan,
        });
        return;
      }
    }

    if (!targetChatId) {
      if (auth.currentUser?.uid !== uid) return;
      const pendingScope = originScopeKey;
      creatingChatScopeRef.current = pendingScope;
      try {
        const rawTitle = (text.trim() || (options?.attachedImage ? 'Image Chat' : 'New Chat'));
        const autoTitle = rawTitle.length > 44 ? `${rawTitle.slice(0, 44)}…` : rawTitle;
        const createdChatId = await createChatSession(uid, autoTitle);
        if (auth.currentUser?.uid !== uid) return;
        targetChatId = createdChatId;
        originScopeKey = createdChatId;
        activeChatIdRef.current = createdChatId;
        setActiveChatId(createdChatId);
        setChatPersistWarning(null);
      } catch (createErr) {
        console.warn('Auto-create Firestore chat failed, falling back to local scope:', createErr);
        setChatPersistWarning(
          'Could not create a cloud chat thread in Firestore. Messages are shown locally—tap Retry Save to persist.'
        );
      } finally {
        if (creatingChatScopeRef.current === pendingScope) {
          creatingChatScopeRef.current = null;
        }
      }
    }

    const applyInAppControlIntent = (intent: InAppNavigationIntent) => {
      if (intent.setTheme) {
        setTheme(intent.setTheme);
      }
      setSheetFocusSection(intent.focusSection ?? null);
      if (intent.sheet) {
        setIsLiveVoiceOpen(false);
        setActiveSheet(intent.sheet);
      }
    };

    const attachedImage = options?.attachedImage;
    const requestMode: ComposerMode =
      options?.mode === 'deep' ? 'deep' : 'chat';

    const directCommand =
      !attachedImage && requestMode === 'chat'
        ? detectDirectInAppOrStepCommand(text)
        : null;

    if (directCommand) {
      try {
        await appendChatMessage(
          uid,
          targetChatId,
          { role: 'user', content: text },
          originScopeKey
        ).catch(() => '');
        applyInAppControlIntent(directCommand.intent);
        await appendChatMessage(
          uid,
          targetChatId,
          { role: 'assistant', content: directCommand.intent.assistantReply },
          originScopeKey
        ).catch(() => '');
      } catch (directErr) {
        await appendChatMessage(
          uid,
          targetChatId,
          {
            role: 'assistant',
            content: `Error: ${directErr instanceof Error ? directErr.message : 'Unable to execute command right now.'}`,
          },
          originScopeKey
        ).catch(() => '');
      }
      return;
    }

    await appendChatMessage(
      uid,
      targetChatId,
      {
        role: 'user',
        content: text,
        attachedImage,
      },
      originScopeKey
    ).catch(() => '');

    const abortController = new AbortController();

    sessionActionRef.current =
      requestMode === 'deep' ? 'Deep Reasoning Query' : 'Sending AI Command';
    updateScopeInFlight(originScopeKey, () => ({
      isThinking: true,
      abortController,
      processingSteps: [
        {
          id: `step_${Date.now()}_0`,
          label:
            requestMode === 'deep'
              ? 'Reasoning deeply…'
              : 'Thinking…',
          status: 'active',
        },
      ],
      streamingReply: {
        chatId: originScopeKey,
        text: '',
        isStreaming: true,
      },
    }));

    let streamedAccumulated = '';
    let streamedGeneratedImage: GeneratedChatImage | undefined;

    try {
      let response: Response | null = null;
      let sseBuffer = '';
      let donePayload: Record<string, unknown> | null = null;
      let incrementedClientQuota = false;

      for (let clientAttempt = 0; clientAttempt < 2; clientAttempt += 1) {
        try {
          if (clientAttempt > 0) {
            pushProcessingStep(
              originScopeKey,
              'Gemini servers busy — retrying automatically…'
            );
            await new Promise((resolve) => window.setTimeout(resolve, 2200));
            if (abortController.signal.aborted) {
              throw new DOMException('Aborted', 'AbortError');
            }
          }

          response = await fetchWithFirebaseAuth('/api/agent/stream', {
            method: 'POST',
            signal: abortController.signal,
            body: JSON.stringify({
              message: text,
              mode: requestMode,
              attachedImage,
              history: historySnapshot.slice(-16).map((m) => ({
                role: m.role,
                content: m.content,
              })),
              voiceLanguage: userProfile.voiceLanguage,
              enabledApps: userProfile.enabledApps || {},
              activePlan: userProfile.activePlan,
              chatId: originScopeKey,
              clientMessageCount: currentScopedCount,
              walletCreditsRemaining,
            }),
          });

          const respContentType = (response.headers.get('content-type') || '').toLowerCase();
          if (!response.ok || !response.body || respContentType.includes('text/html')) {
            const parsedErr = await safeParseJsonResponse<{
              code?: string;
              title?: string;
              error?: string;
              subscription?: SubscriptionUsageSnapshot;
            }>(response, '/api/agent/stream');
            const errPayload = parsedErr.data || {};
            if (response.status === 503 && errPayload.code === 'APP_SHUTDOWN') {
              setGlobalKillSwitch((prev) => ({
                ...prev,
                appShutdown: true,
                shutdownTitle:
                  typeof errPayload.title === 'string'
                    ? errPayload.title
                    : prev.shutdownTitle,
                shutdownMessage:
                  typeof errPayload.error === 'string'
                    ? errPayload.error
                    : prev.shutdownMessage,
              }));
              clearScopeInFlight(originScopeKey);
              return;
            }
            if (response.status === 429 && errPayload.code === 'QUOTA_EXCEEDED') {
              if (errPayload.subscription) {
                setSubscriptionSnapshot(
                  errPayload.subscription as SubscriptionUsageSnapshot
                );
              } else {
                void refreshSubscriptionStatus();
              }
              if (currentScopeKeyRef.current === originScopeKey) {
                setQuotaError(errPayload as QuotaExceededError);
              }
              clearScopeInFlight(originScopeKey);
              return;
            }
            const errMessage =
              errPayload.error ||
              parsedErr.errorMessage ||
              'Gemini Agent request failed.';
            if (
              response.status === 503 &&
              clientAttempt === 0 &&
              !streamedAccumulated &&
              !streamedGeneratedImage
            ) {
              continue;
            }
            throw new Error(errMessage);
          }

          if (!incrementedClientQuota) {
            incrementScopedUsageCount(
              uid,
              quotaSettings.limitScope,
              originScopeKey,
              currentScopedCount
            );
            incrementedClientQuota = true;
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          sseBuffer = '';
          donePayload = null;

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            sseBuffer += decoder.decode(value, { stream: true });

            const events = sseBuffer.split('\n\n');
            sseBuffer = events.pop() ?? '';

            for (const rawEvent of events) {
              const line = rawEvent
                .split('\n')
                .find((l) => l.startsWith('data: '));
              if (!line) continue;

              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(line.slice(6)) as Record<string, unknown>;
              } catch {
                continue;
              }

              if (parsed.type === 'status' && typeof parsed.step === 'string') {
                pushProcessingStep(originScopeKey, parsed.step);
                if (typeof parsed.modelUsed === 'string') {
                  const mUsed = String(parsed.modelUsed);
                  updateScopeInFlight(originScopeKey, (curr) => ({
                    isThinking: curr?.isThinking ?? true,
                    processingSteps: curr?.processingSteps ?? [],
                    abortController: curr?.abortController,
                    streamingReply: curr?.streamingReply
                      ? { ...curr.streamingReply, modelUsed: mUsed }
                      : {
                          chatId: originScopeKey,
                          text: streamedAccumulated,
                          modelUsed: mUsed,
                          generatedImage: streamedGeneratedImage,
                          isStreaming: true,
                        },
                  }));
                }
              } else if (
                parsed.type === 'image' &&
                parsed.image &&
                typeof parsed.image === 'object'
              ) {
                const imgObj = parsed.image as GeneratedChatImage;
                if (
                  typeof imgObj.dataUrl === 'string' &&
                  imgObj.dataUrl.startsWith('data:image/')
                ) {
                  streamedGeneratedImage = imgObj;
                  updateScopeInFlight(originScopeKey, (curr) => ({
                    isThinking: curr?.isThinking ?? true,
                    processingSteps: curr?.processingSteps ?? [],
                    abortController: curr?.abortController,
                    streamingReply: {
                      chatId: originScopeKey,
                      text: streamedAccumulated,
                      modelUsed: imgObj.modelUsed || curr?.streamingReply?.modelUsed,
                      generatedImage: imgObj,
                      isStreaming: true,
                    },
                  }));
                }
              } else if (parsed.type === 'delta' && typeof parsed.text === 'string') {
                streamedAccumulated += parsed.text;
                const deltaModel =
                  typeof parsed.modelUsed === 'string' ? parsed.modelUsed : undefined;
                updateScopeInFlight(originScopeKey, (curr) => ({
                  isThinking: curr?.isThinking ?? true,
                  processingSteps: curr?.processingSteps ?? [],
                  abortController: curr?.abortController,
                  streamingReply: {
                    chatId: originScopeKey,
                    text: streamedAccumulated,
                    modelUsed: deltaModel || curr?.streamingReply?.modelUsed,
                    generatedImage:
                      streamedGeneratedImage || curr?.streamingReply?.generatedImage,
                    isStreaming: true,
                  },
                }));
              } else if (parsed.type === 'done' && parsed.payload) {
                donePayload = parsed.payload as Record<string, unknown>;
              } else if (parsed.type === 'error') {
                throw new Error(
                  typeof parsed.error === 'string'
                    ? parsed.error
                    : 'Gemini Agent stream error.'
                );
              }
            }
          }

          break;
        } catch (attemptErr) {
          const isAbortErr =
            (attemptErr instanceof DOMException && attemptErr.name === 'AbortError') ||
            (attemptErr instanceof Error && attemptErr.name === 'AbortError');
          const msgLower =
            attemptErr instanceof Error ? attemptErr.message.toLowerCase() : '';
          const isTransientClientErr =
            msgLower.includes('503') ||
            msgLower.includes('high-demand') ||
            msgLower.includes('high demand') ||
            msgLower.includes('overloaded') ||
            msgLower.includes('unavailable');

          if (
            !isAbortErr &&
            isTransientClientErr &&
            clientAttempt === 0 &&
            !streamedAccumulated &&
            !streamedGeneratedImage
          ) {
            continue;
          }
          throw attemptErr;
        }
      }

      const data = donePayload ?? { replyText: streamedAccumulated || 'Done.' };
      const doneImage =
        (data.generatedImage as GeneratedChatImage | undefined) || streamedGeneratedImage;

      if (data.subscription && typeof data.subscription === 'object') {
        setSubscriptionSnapshot(data.subscription as SubscriptionUsageSnapshot);
      } else {
        void refreshSubscriptionStatus();
      }

      if (data.usedWalletCredit) {
        void consumeWalletMessageCredit(uid, userProfile).catch(() => undefined);
      }

      const tokenUsage = data.tokenUsage as TokenUsageMetrics | undefined;
      if (tokenUsage && tokenUsage.totalTokens > 0) {
        void recordUserTokenUsage(uid, userProfile, tokenUsage).catch(() => undefined);
      }

      let savedMemory: MemorySaveRecord | undefined;
      if (data.hasMemorySave && data.memorySave && auth.currentUser?.uid === uid) {
        const memCandidate = data.memorySave as MemorySaveRecord;
        const allowedMemory =
          (memCandidate.kind === 'hisab' && featureKillSwitch.autoHisab !== false) ||
          (memCandidate.kind === 'code' && featureKillSwitch.codeVault !== false) ||
          memCandidate.kind === 'note';
        if (allowedMemory) {
          savedMemory = memCandidate;
          try {
            await persistMemoryRecord(uid, savedMemory);
          } catch (memErr) {
            console.warn('[Memory] Failed to persist auto-memory record:', memErr);
          }
        }
      }

      if (
        data.hasAlarm &&
        data.alarm &&
        featureKillSwitch.voiceAlarms !== false &&
        auth.currentUser?.uid === uid
      ) {
        const alarmReq = data.alarm as {
          title: string;
          spokenMessage: string;
          timeHHMM: string;
          repeatDaily: boolean;
        };
        try {
          const alarmId = await addVoiceAlarm(uid, alarmReq);
          scheduleNativeAndroidAlarm({
            id: alarmId,
            uid,
            ...alarmReq,
            enabled: true,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
        } catch (alarmErr) {
          console.warn('[Alarm] Failed to persist voice alarm:', alarmErr);
        }
      }

      if (auth.currentUser?.uid !== uid) {
        clearScopeInFlight(originScopeKey);
        return;
      }

      const finalText = String(data.replyText || streamedAccumulated || 'Done.');
      await appendChatMessage(
        uid,
        targetChatId,
        {
          role: 'assistant',
          content: finalText,
          modelUsed: data.modelUsed ? String(data.modelUsed) : undefined,
          memorySaved: savedMemory,
          generatedImage: doneImage,
        },
        originScopeKey
      );

      if (data.hasChatSave) {
        if (targetChatId) {
          if (typeof data.chatSaveTitle === 'string' && data.chatSaveTitle.trim()) {
            void renameChatSession(
              uid,
              targetChatId,
              data.chatSaveTitle.trim().slice(0, 120)
            ).catch(() => undefined);
          }
        } else {
          await handleSaveCurrentChat(
            typeof data.chatSaveTitle === 'string' ? data.chatSaveTitle : undefined,
            originScopeKey
          );
        }
      }

      clearScopeInFlight(originScopeKey);

      if (data.hasInAppControl && data.inAppControl && typeof data.inAppControl === 'object') {
        const ctrl = data.inAppControl as Record<string, unknown>;
        const mappedIntent: InAppNavigationIntent = {
          sheet: typeof ctrl.sheet === 'string' ? (ctrl.sheet as ActiveDrawerSheet) : undefined,
          focusSection:
            ctrl.focusSection === 'voice' || ctrl.focusSection === 'theme'
              ? ctrl.focusSection
              : undefined,
          setTheme:
            ctrl.setTheme === 'light' || ctrl.setTheme === 'dark' ? ctrl.setTheme : undefined,
          assistantReply: finalText,
        };
        applyInAppControlIntent(mappedIntent);
      }
    } catch (err) {
      const isAbort =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      clearScopeInFlight(originScopeKey);

      if (isAbort) {
        if ((streamedAccumulated.trim() || streamedGeneratedImage) && auth.currentUser?.uid === uid) {
          await appendChatMessage(
            uid,
            targetChatId,
            {
              role: 'assistant',
              content: streamedAccumulated.trim() || 'Generation stopped.',
              generatedImage: streamedGeneratedImage,
            },
            originScopeKey
          ).catch(() => undefined);
        }
        return;
      }

      if (auth.currentUser?.uid === uid) {
        const errMessage =
          err instanceof Error
            ? err.message
            : 'Unable to reach the Gemini agent backend.';
        await appendChatMessage(
          uid,
          targetChatId,
          {
            role: 'assistant',
            content: `Error: ${errMessage}`,
          },
          originScopeKey
        ).catch(() => undefined);
      }
    } finally {
      sessionActionRef.current = 'Active on Chat';
      clearScopeInFlight(originScopeKey);
    }
  };

  const memoryPulse = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayStartMs = startOfToday.getTime();
    let todayHisabExpenseInr = 0;
    let todayHisabIncomeInr = 0;
    let todayHisabCount = 0;
    for (const entry of hisabEntries) {
      if ((entry.createdAt || 0) >= todayStartMs) {
        todayHisabCount += 1;
        if (entry.type === 'income') {
          todayHisabIncomeInr += Number(entry.amount || 0);
        } else {
          todayHisabExpenseInr += Number(entry.amount || 0);
        }
      }
    }

    const enabledAlarms = alarms
      .filter((a) => a.enabled && a.timeHHMM)
      .sort((a, b) => a.timeHHMM.localeCompare(b.timeHHMM));
    const now = new Date();
    const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const nextAlarm =
      enabledAlarms.find((a) => a.timeHHMM >= nowHHMM) || enabledAlarms[0] || null;

    return {
      todayHisabExpenseInr,
      todayHisabIncomeInr,
      todayHisabCount,
      totalHisabEntriesCount: hisabEntries.length,
      savedNotesCount: notes.length,
      activeAlarmsCount: enabledAlarms.length,
      nextAlarmLabel: nextAlarm ? `${nextAlarm.timeHHMM} · ${nextAlarm.title}` : null,
    };
  }, [hisabEntries, alarms, notes]);

  if (!authReady) {
    return (
      <div className="h-dvh w-full cosmic-canvas text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center gap-4">
        <RobotMascot variant="avatar" className="w-12 h-12" />
        <Loader2 className="w-5 h-5 animate-spin text-blue-500 dark:text-cyan-400" />
      </div>
    );
  }

  const signedInEmail =
    adminSession?.email || userProfile?.email || auth.currentUser?.email || '';
  const signedInEmailVerified = Boolean(
    adminSession || auth.currentUser?.emailVerified
  );
  const isFounderSignedIn = isSuperAdminUser(signedInEmail, signedInEmailVerified);

  if (globalKillSwitch.appShutdown && (adminSession || userProfile) && !isFounderSignedIn) {
    return (
      <div className="min-h-dvh w-full cosmic-canvas text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl cosmic-card cosmic-card-glow border border-rose-500/35 p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto">
            <Ban className="w-6 h-6 text-rose-500 dark:text-rose-400" />
          </div>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            {globalKillSwitch.shutdownTitle || 'App Temporarily Paused'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {globalKillSwitch.shutdownMessage ||
              'AI Memory Pass is temporarily paused for maintenance by the Founder. Access will resume shortly.'}
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Account: {signedInEmail || userProfile?.phone || adminSession?.uid || userProfile?.uid}
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.1] border border-slate-200 dark:border-white/10 text-sm font-medium text-slate-900 dark:text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-amber-500" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  if (adminSession) {
    return (
      <AdminCommandCenter
        adminUid={adminSession.uid}
        adminEmail={adminSession.email}
        adminRole={adminSession.role}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSetTheme={setTheme}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!userProfile) {
    if (auth.currentUser) {
      return (
        <div className="h-dvh w-full cosmic-canvas text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center gap-4 px-6 text-center">
          <RobotMascot variant="avatar" className="w-12 h-12" />
          <Loader2 className="w-5 h-5 animate-spin text-blue-500 dark:text-cyan-400" />
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Signing in &amp; syncing your Cloud Memory…
          </p>
        </div>
      );
    }

    return (
      <>
        <OfflineIndicator />
        <AuthWelcomeScreen
          theme={theme}
          onToggleTheme={toggleTheme}
          globalKillSwitch={globalKillSwitch}
        />
      </>
    );
  }

  if (userProfile.isSuspended) {
    return (
      <div className="min-h-dvh w-full cosmic-canvas text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl cosmic-card cosmic-card-glow border border-rose-500/35 p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto">
            <Ban className="w-6 h-6 text-rose-500 dark:text-rose-400" />
          </div>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Account Suspended
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {userProfile.suspendedReason ||
              'Your access to AI Memory Pass has been temporarily suspended by the Super Admin.'}
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Account: {userProfile.email || userProfile.phone || userProfile.uid}
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.1] border border-slate-200 dark:border-white/10 text-sm font-medium text-slate-900 dark:text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-amber-500" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  const currentSettings: AgentSettings = {
    voiceLanguage: userProfile.voiceLanguage,
    preferredVoice: userProfile.preferredVoice || DEFAULT_VOICE_ID,
    securityShieldAlwaysOn: userProfile.securityShieldAlwaysOn,
    callSecretaryEnabled: userProfile.callSecretaryEnabled,
    enabledApps: userProfile.enabledApps || {},
  };

  // Immediate reactive alignment: server-verified Razorpay plans preserve server snapshot; Firestore admin overrides sync live
  const alignedSubscriptionSnapshot: SubscriptionUsageSnapshot | null = subscriptionSnapshot
    ? subscriptionSnapshot.activePlan === userProfile.activePlan ||
      (subscriptionSnapshot.activePlan !== 'free' && userProfile.activePlan === 'free')
      ? subscriptionSnapshot
      : (() => {
          const nextPlan = userProfile.activePlan;
          const freeDaily = quotaSettings.freeDailyLimit ?? quotaSettings.freeLimit ?? 10;
          const freeMonthly = quotaSettings.freeMonthlyLimit ?? Math.max(freeDaily * 10, 100);
          const nextMonthlyLimit =
            nextPlan === 'ultra'
              ? quotaSettings.ultraMonthlyLimit ?? 250
              : nextPlan === 'pro'
                ? quotaSettings.proMonthlyLimit ?? 100
                : freeMonthly;
          const nextMonthlyUsed =
            nextPlan === 'free'
              ? userProfile.monthlyMessagesUsed ?? 0
              : 0;
          const nextDailyLimit = nextPlan === 'free' ? freeDaily : null;
          const nextDailyUsed = userProfile.dailyMessagesUsed ?? 0;
          return {
            ...subscriptionSnapshot,
            activePlan: nextPlan,
            planName:
              nextPlan === 'ultra' ? 'Ultra Pro' : nextPlan === 'pro' ? 'Pro' : 'Free',
            monthlyPriceInr:
              nextPlan === 'ultra' ? 599 : nextPlan === 'pro' ? 399 : 0,
            subscriptionStatus:
              userProfile.subscriptionStatus || (nextPlan === 'free' ? 'free' : 'active'),
            subscriptionExpiresAt: userProfile.subscriptionExpiresAt ?? null,
            dailyLimit: nextDailyLimit,
            dailyUsed: nextDailyUsed,
            dailyRemaining:
              nextDailyLimit !== null ? Math.max(0, nextDailyLimit - nextDailyUsed) : null,
            monthlyLimit: nextMonthlyLimit,
            monthlyUsed: nextMonthlyUsed,
            monthlyRemaining: Math.max(0, nextMonthlyLimit - nextMonthlyUsed),
            walletCreditsRemaining,
          };
        })()
    : null;

  const quotaRemainingLabel = alignedSubscriptionSnapshot
    ? alignedSubscriptionSnapshot.activePlan === 'free'
      ? `${alignedSubscriptionSnapshot.dailyRemaining ?? 0}d · ${alignedSubscriptionSnapshot.monthlyRemaining}m`
      : `${alignedSubscriptionSnapshot.monthlyRemaining} left`
    : userProfile.activePlan === 'free'
      ? `${Math.max(0, (quotaSettings.freeDailyLimit ?? 10) - (userProfile.dailyMessagesUsed ?? 0))}d`
      : `${Math.max(
          0,
          (userProfile.activePlan === 'ultra'
            ? quotaSettings.ultraMonthlyLimit ?? 250
            : quotaSettings.proMonthlyLimit ?? 100) - (userProfile.monthlyMessagesUsed ?? 0)
        )} left`;

  const activityTotalSpendInr = activityHistory.reduce(
    (sum, item) => (item.status !== 'cancelled' ? sum + (item.amountInr || 0) : sum),
    0
  );

  const derivedBottomTab: BottomNavTab =
    activeSheet === 'hisab-notes' ||
    activeSheet === 'code-vault' ||
    (!activeSheet && activeNavTab === 'hisab')
      ? 'hisab'
      : activeSheet === 'alarms' || (!activeSheet && activeNavTab === 'alarms')
        ? 'alarms'
        : activeSheet === 'activity-history' || (!activeSheet && activeNavTab === 'history')
          ? 'history'
          : activeSheet === 'upgrade' ||
              activeSheet === 'agent-settings' ||
              (!activeSheet && activeNavTab === 'profile')
            ? 'profile'
            : 'chat';

  const liveUserProfile: UserProfile = alignedSubscriptionSnapshot
    ? {
        ...userProfile,
        activePlan: alignedSubscriptionSnapshot.activePlan,
        subscriptionStatus: alignedSubscriptionSnapshot.subscriptionStatus,
        subscriptionExpiresAt:
          alignedSubscriptionSnapshot.subscriptionExpiresAt ?? userProfile.subscriptionExpiresAt,
      }
    : userProfile;

  return (
    <div className="h-dvh w-full cosmic-canvas text-slate-900 dark:text-slate-100 flex overflow-hidden transition-colors">
      <SideDrawer
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        user={liveUserProfile}
        chats={chats}
        activeChatId={activeChatId}
        theme={theme}
        featureKillSwitch={featureKillSwitch}
        walletCreditsRemaining={walletCreditsRemaining}
        quotaRemainingLabel={quotaRemainingLabel}
        onSetTheme={setTheme}
        onNewChat={handleNewChat}
        onSelectChat={handleSelectChat}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        canSaveCurrentChat={!activeChatId && messages.length > 0 && !isThinking}
        onSaveCurrentChat={async () => {
          await handleSaveCurrentChat();
        }}
        onOpenSheet={setActiveSheet}
        onOpenSearchChats={() => {
          setActiveSheet(null);
          setActiveNavTab('search');
        }}
        onSwitchAccount={handleSwitchAccount}
        onSignOut={handleSignOut}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <OfflineIndicator />
        <TopBar
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
          onNewChat={handleNewChat}
          composerMode={composerMode}
          onChangeComposerMode={setComposerMode}
          currentPlan={liveUserProfile.activePlan}
          onOpenUpgrade={() => setActiveSheet('upgrade')}
          onOpenSearchChats={() => {
            setActiveSheet(null);
            setActiveNavTab('search');
          }}
        />

        <BroadcastAlertBanner
          alert={broadcastAlert}
          userPlan={liveUserProfile.activePlan}
        />

        {proxyAuthRequired && (
          <div className="px-4 py-2 bg-rose-500/12 border-b border-rose-500/25 flex items-center justify-between gap-3 text-xs text-rose-800 dark:text-rose-200 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <span className="truncate">
                Backend preview session expired or blocked by browser cookies — reload the page to reconnect cleanly.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reload Session</span>
              </button>
              <button
                type="button"
                onClick={() => setProxyAuthRequired(false)}
                className="px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {profileLoadError && (
          <div className="px-4 py-2 bg-amber-500/12 border-b border-amber-500/25 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="truncate">
                Cloud profile sync pending — retrying in background ({profileLoadError})
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isRetryingProfileSync}
                onClick={() => void handleRetryProfileSync()}
                className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {isRetryingProfileSync ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                <span>{isRetryingProfileSync ? 'Syncing…' : 'Retry Cloud Sync'}</span>
              </button>
              <button
                type="button"
                onClick={() => setProfileLoadError(null)}
                className="px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {chatPersistWarning && (
          <div className="px-4 py-2 bg-amber-500/12 border-b border-amber-500/25 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200 shrink-0">
            <span className="truncate">{chatPersistWarning}</span>
            <div className="flex items-center gap-2 shrink-0">
              {!activeChatId && messages.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await handleSaveCurrentChat();
                      setChatPersistWarning(null);
                    } catch {
                      // Keep warning visible if retry fails
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-semibold cursor-pointer"
                >
                  Retry Save
                </button>
              )}
              <button
                type="button"
                onClick={() => setChatPersistWarning(null)}
                className="px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {activeSheet === 'upgrade' ? (
          <PricingModal
            isOpen
            displayMode="screen"
            user={liveUserProfile}
            paymentSettings={paymentSettings}
            pricingSettings={pricingSettings}
            quotaSettings={quotaSettings}
            subscriptionSnapshot={alignedSubscriptionSnapshot}
            subscriptionHistory={subscriptionHistory}
            onSubscriptionSnapshotUpdated={setSubscriptionSnapshot}
            onRefreshSubscription={refreshSubscriptionStatus}
            onPlanUpdated={handlePlanUpdated}
            onClose={() => setActiveSheet(null)}
          />
        ) : activeSheet === 'alarms' || (!activeSheet && activeNavTab === 'alarms') ? (
          <VoiceAlarmsModal
            isOpen
            displayMode="screen"
            onClose={() => {
              setActiveSheet(null);
              setActiveNavTab('chat');
            }}
            voiceLanguage={userProfile.voiceLanguage}
            alarms={alarms}
            onAddAlarm={async (alarm) => {
              const alarmId = await addVoiceAlarm(userProfile.uid, alarm);
              scheduleNativeAndroidAlarm({
                id: alarmId,
                uid: userProfile.uid,
                ...alarm,
                enabled: true,
                createdAt: Date.now(),
                updatedAt: Date.now(),
              });
            }}
            onToggleAlarm={async (id, enabled) => {
              await toggleVoiceAlarm(userProfile.uid, id, enabled);
            }}
            onDeleteAlarm={async (id) => {
              await deleteVoiceAlarm(userProfile.uid, id);
            }}
          />
        ) : activeSheet === 'activity-history' || (!activeSheet && activeNavTab === 'history') ? (
          <ActivityHistoryView
            entries={activityHistory}
            isLoading={activityHistoryLoading}
            errorMessage={activityHistoryError}
            onRetrySync={() => setActivityRefreshTick((t) => t + 1)}
            onAddEntry={async (input, options) => {
              await addActivityHistoryEntry(userProfile.uid, input, options);
            }}
            onUpdateStatus={async (activityId, status) => {
              await updateActivityHistoryEntry(userProfile.uid, activityId, { status });
            }}
            onDeleteEntry={async (activityId) => {
              await deleteActivityHistoryEntry(userProfile.uid, activityId);
            }}
            onOpenHisabNotes={() => setActiveSheet('hisab-notes')}
            onBack={() => {
              setActiveSheet(null);
              setActiveNavTab('chat');
            }}
          />
        ) : activeSheet === 'hisab-notes' ||
          activeSheet === 'code-vault' ||
          activeSheet === 'agent-settings' ||
          (!activeSheet && activeNavTab === 'hisab') ? (
          <DrawerFeatureSheet
            displayMode="screen"
            activeSheet={
              activeSheet === 'code-vault' || activeSheet === 'agent-settings'
                ? activeSheet
                : 'hisab-notes'
            }
            focusSection={sheetFocusSection}
            featureKillSwitch={featureKillSwitch}
            onClose={() => {
              setActiveSheet(null);
              setSheetFocusSection(null);
              if (activeNavTab === 'hisab') {
                setActiveNavTab('chat');
              }
            }}
            theme={theme}
            onSetTheme={setTheme}
            codeSnippets={codeSnippets}
            onAddCode={async (item) => {
              await addCodeSnippet(userProfile.uid, item);
            }}
            onDeleteCode={async (id) => {
              await deleteCodeSnippet(userProfile.uid, id);
            }}
            hisabEntries={hisabEntries}
            onAddHisab={async (item) => {
              await addHisabEntry(userProfile.uid, item);
            }}
            onDeleteHisab={async (id) => {
              await deleteHisabEntry(userProfile.uid, id);
            }}
            notes={notes}
            onAddNote={async (item) => {
              await addNoteEntry(userProfile.uid, item);
            }}
            onDeleteNote={async (id) => {
              await deleteNoteEntry(userProfile.uid, id);
            }}
            settings={currentSettings}
            onUpdateSettings={async (next) => {
              await updateAgentSettingsInCloud(userProfile.uid, next);
            }}
          />
        ) : activeNavTab === 'search' ? (
          <SearchChatsView
            chats={chats}
            activeChatId={activeChatId}
            onSelectChat={handleSelectChat}
            onRenameChat={handleRenameChat}
            onDeleteChat={handleDeleteChat}
            onNewChat={handleNewChat}
            onBack={() => setActiveNavTab('chat')}
          />
        ) : activeNavTab === 'profile' ? (
          <ProfileView
            user={liveUserProfile}
            quotaSettings={quotaSettings}
            subscriptionSnapshot={alignedSubscriptionSnapshot}
            walletCreditsRemaining={walletCreditsRemaining}
            activityHistoryCount={activityHistory.length}
            onRefreshSubscription={refreshSubscriptionStatus}
            onOpenSheet={setActiveSheet}
            onSwitchAccount={handleSwitchAccount}
            onSignOut={handleSignOut}
            onBack={() => setActiveNavTab('chat')}
          />
        ) : (
          <ChatCanvas
            activeChatId={currentScopeKey}
            messages={messages}
            isThinking={isThinking}
            processingSteps={processingSteps}
            streamingReply={streamingReply}
            composerMode={composerMode}
            onChangeComposerMode={setComposerMode}
            voiceLanguage={userProfile.voiceLanguage}
            preferredVoice={userProfile.preferredVoice || DEFAULT_VOICE_ID}
            userName={userProfile.name}
            currentPlan={liveUserProfile.activePlan}
            quotaRemainingLabel={quotaRemainingLabel}
            featureKillSwitch={featureKillSwitch}
            quotaError={quotaError}
            onDismissQuotaError={() => setQuotaError(null)}
            onOpenUpgrade={() => setActiveSheet('upgrade')}
            onOpenHisabNotes={() => setActiveSheet('hisab-notes')}
            onOpenVoiceAlarms={() => setActiveSheet('alarms')}
            onOpenActivityHistory={() => setActiveSheet('activity-history')}
            activityHistoryCount={activityHistory.length}
            activityTotalSpendInr={activityTotalSpendInr}
            todayHisabExpenseInr={memoryPulse.todayHisabExpenseInr}
            todayHisabIncomeInr={memoryPulse.todayHisabIncomeInr}
            todayHisabCount={memoryPulse.todayHisabCount}
            totalHisabEntriesCount={memoryPulse.totalHisabEntriesCount}
            savedNotesCount={memoryPulse.savedNotesCount}
            nextAlarmLabel={memoryPulse.nextAlarmLabel}
            activeAlarmsCount={memoryPulse.activeAlarmsCount}
            onOpenLiveVoice={() => {
              if (featureKillSwitch.liveVoiceMode !== false) {
                setIsLiveVoiceOpen(true);
              }
            }}
            onSendMessage={handleSendMessage}
            onStopGenerating={() => handleStopGenerating(currentScopeKey)}
          />
        )}

        <BottomNav
          activeTab={derivedBottomTab}
          onSelectTab={(tab) => {
            setActiveSheet(null);
            setSheetFocusSection(null);
            setActiveNavTab(tab);
          }}
        />
      </div>

      <LiveVoiceOverlay
        isOpen={isLiveVoiceOpen && featureKillSwitch.liveVoiceMode !== false}
        onClose={() => setIsLiveVoiceOpen(false)}
        messages={messages}
        isThinking={isThinking}
        processingSteps={processingSteps}
        streamingReplyText={streamingReply?.text}
        voiceLanguage={userProfile.voiceLanguage}
        preferredVoice={userProfile.preferredVoice || DEFAULT_VOICE_ID}
        continuousBackgroundVoice={continuousVoiceHud}
        onToggleContinuousBackgroundVoice={(next) => {
          setContinuousVoiceHud(next);
          if (next) {
            requestNativeAudioPermission();
            void syncNativeAgentSession(userProfile.voiceLanguage);
            showFloatingHud('AI Memory Pass', 'Continuous Voice Bridge active');
          } else {
            hideFloatingHud();
          }
        }}
        onSendMessage={handleSendMessage}
        onOpenVoiceSettings={() => {
          setSheetFocusSection('voice');
          setActiveSheet('agent-settings');
        }}
      />

      <AnnouncementPopupModal
        banner={popupBanner}
        userPlan={liveUserProfile.activePlan}
      />

      <RingingAlarmOverlay
        alarm={ringingAlarm}
        onDismiss={() => setRingingAlarm(null)}
        onSnooze={async () => {
          if (!ringingAlarm) return;
          const activeAlarm = ringingAlarm;
          setRingingAlarm(null);
          try {
            const snoozed = new Date(Date.now() + 5 * 60 * 1000);
            const hhmm = `${String(snoozed.getHours()).padStart(2, '0')}:${String(
              snoozed.getMinutes()
            ).padStart(2, '0')}`;
            const alarmId = await addVoiceAlarm(userProfile.uid, {
              title: `${activeAlarm.title} (Snoozed)`,
              spokenMessage: activeAlarm.spokenMessage,
              timeHHMM: hhmm,
              repeatDaily: false,
            });
            scheduleNativeAndroidAlarm({
              id: alarmId,
              uid: userProfile.uid,
              title: `${activeAlarm.title} (Snoozed)`,
              spokenMessage: activeAlarm.spokenMessage,
              timeHHMM: hhmm,
              repeatDaily: false,
              enabled: true,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            });
          } catch (err) {
            console.warn('[RingingAlarmOverlay] snooze failed:', err);
          }
        }}
      />
    </div>
  );
}
