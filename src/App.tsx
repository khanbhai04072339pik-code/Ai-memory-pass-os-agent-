import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, onIdTokenChanged, signInWithPopup, signOut } from 'firebase/auth';
import { AlertTriangle, Ban, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { AuthWelcomeScreen } from './components/AuthWelcomeScreen';
import { TopBar } from './components/TopBar';
import { SideDrawer } from './components/SideDrawer';
import { ChatCanvas } from './components/ChatCanvas';
import { SecurityShieldModal } from './components/SecurityShieldModal';
import { PricingModal } from './components/PricingModal';
import { DrawerFeatureSheet } from './components/DrawerFeatureSheet';
import { CallSecretaryModal } from './components/CallSecretaryModal';
import {
  RingingAlarmOverlay,
  VoiceAlarmsModal,
} from './components/VoiceAlarmsModal';
import { AgentPauseModal } from './components/AgentPauseModal';
import { AppControlCenterModal } from './components/AppControlCenterModal';
import { CheckoutStopModal } from './components/CheckoutStopModal';
import { LiveVoiceOverlay } from './components/LiveVoiceOverlay';
import { AdminCommandCenter } from './components/AdminCommandCenter';
import { AnnouncementPopupModal } from './components/AnnouncementPopupModal';
import { BroadcastAlertBanner } from './components/BroadcastAlertBanner';
import { OfflineIndicator } from './components/PWAInstallButton';
import { BottomNav, type BottomNavTab } from './components/BottomNav';
import { SearchChatsView } from './components/SearchChatsView';
import { ProfileView } from './components/ProfileView';
import { MoreHubView } from './components/MoreHubView';
import { RobotMascot } from './components/RobotMascot';
import { UNIVERSAL_APP_REGISTRY } from './lib/appRegistry';
import {
  isCapacitorNativeApk,
  launchApkGoogleBrowserSignIn,
} from './lib/apkAuthBridge';
import {
  DEFAULT_APP_MASTER_SWITCHES,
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
import { auth, googleProvider } from './lib/firebase';
import {
  buildDefaultPermissions,
  executeAndroidOSAction,
  executeCrossAppStep,
  getBridgeCapabilities,
  hideFloatingHud,
  openPlayStoreForApp,
  requestNativeAudioPermission,
  showFloatingHud,
  subscribeNativeAgentEvents,
  syncNativeAgentSession,
} from './lib/androidBridge';
import {
  detectDirectInAppOrStepCommand,
  type CrossAppStepIntent,
  type InAppNavigationIntent,
} from './lib/inAppRouter';
import { speakNarration } from './lib/narrationEngine';
import {
  scheduleNativeAndroidAlarm,
  triggerProactiveVoiceAlarm,
} from './lib/alarmEngine';
import { useThemeMode } from './lib/theme';
import {
  addCallLog,
  addChatMessage,
  addCodeSnippet,
  addHisabEntry,
  addNoteEntry,
  addVoiceAlarm,
  buildFallbackUserProfile,
  consumeWalletMessageCredit,
  createChatSession,
  deleteCallLog,
  deleteChatSession,
  deleteCodeSnippet,
  deleteHisabEntry,
  deleteMediaItem,
  deleteNoteEntry,
  deleteVoiceAlarm,
  ensureUserProfile,
  fetchServerSubscriptionStatus,
  getCurrentIstMonthKey,
  getScopedUsageCount,
  getTodayIstDateKey,
  incrementScopedUsageCount,
  logScamReport,
  markAlarmTriggered,
  recordUserTokenUsage,
  renameChatSession,
  resolveUserAdminRole,
  subscribeAlarms,
  subscribeAppMasterSwitches,
  subscribeBroadcastAlert,
  subscribeCallLogs,
  subscribeChats,
  subscribeCodeSnippets,
  subscribeFeatureKillSwitch,
  subscribeGlobalKillSwitch,
  subscribeHisab,
  subscribeMediaItems,
  subscribeMessages,
  subscribeNotes,
  subscribeOwnSessionStatus,
  subscribePaymentSettings,
  subscribePopupBanner,
  subscribePricingSettings,
  subscribeQuotaSettings,
  subscribeUserPaymentRequests,
  subscribeUserProfile,
  subscribeUserSubscriptionHistory,
  toggleVoiceAlarm,
  updateAgentSettingsInCloud,
  updateMessageActionState,
  updateUserPlanInCloud,
  uploadGeneratedChatImage,
  uploadMediaFileToVault,
  upsertUserSessionHeartbeat,
} from './lib/firestoreService';
import { PERMANENT_PAID_MONTHLY_QUOTAS } from './lib/plans';
import type {
  ActiveDrawerSheet,
  AdminRoleType,
  AgentAction,
  AgentPausePrompt,
  AgentSettings,
  AppMasterSwitchesConfig,
  BroadcastAlertConfig,
  CallLogEntry,
  ChatImageAttachment,
  ChatMessage,
  ChatSession,
  CodeSnippet,
  ComposerMode,
  FeatureKillSwitchConfig,
  GeneratedChatImage,
  GlobalKillSwitchConfig,
  HisabEntry,
  MediaItem,
  MemorySaveRecord,
  NoteEntry,
  PaymentSettingsConfig,
  PaymentVerificationRequest,
  PlanTier,
  PopupBannerConfig,
  PricingSettingsConfig,
  ProcessingStep,
  QuotaExceededError,
  QuotaSettingsConfig,
  StreamingReplyState,
  SubscriptionHistoryEntry,
  SubscriptionUsageSnapshot,
  TargetApp,
  TokenUsageMetrics,
  UserProfile,
  VoiceAlarm,
} from './types';

interface PendingShieldState {
  chatId: string;
  messageId: string;
  action: AgentAction;
}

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
  const [isRetryingProfileSync, setIsRetryingProfileSync] = useState(false);
  const [chatPersistWarning, setChatPersistWarning] = useState<string | null>(null);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettingsConfig>(
    DEFAULT_PAYMENT_SETTINGS
  );
  const [pricingSettings, setPricingSettings] = useState<PricingSettingsConfig>(
    DEFAULT_PRICING_SETTINGS
  );
  const [quotaSettings, setQuotaSettings] = useState<QuotaSettingsConfig>(
    DEFAULT_QUOTA_SETTINGS
  );
  const [appMasterSwitches, setAppMasterSwitches] = useState<AppMasterSwitchesConfig>(
    DEFAULT_APP_MASTER_SWITCHES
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
  const [userPaymentRequests, setUserPaymentRequests] = useState<
    PaymentVerificationRequest[]
  >([]);

  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [hisabEntries, setHisabEntries] = useState<HisabEntry[]>([]);
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [codeSnippets, setCodeSnippets] = useState<CodeSnippet[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([]);
  const [alarms, setAlarms] = useState<VoiceAlarm[]>([]);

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
  const [sheetFocusSection, setSheetFocusSection] = useState<
    'voice' | 'android' | 'theme' | null
  >(null);
  const [mediaVaultQuery, setMediaVaultQuery] = useState('');
  const [appControlQuery, setAppControlQuery] = useState('');
  const [highlightedApp, setHighlightedApp] = useState<TargetApp | null>(null);
  const [ephemeralScopeId, setEphemeralScopeId] = useState<string>(
    () => `ephemeral_${Date.now()}`
  );
  const [inFlightByScope, setInFlightByScope] = useState<
    Record<string, ScopeInFlightState>
  >({});
  const [pausePrompt, setPausePrompt] = useState<AgentPausePrompt | null>(null);
  const [ringingAlarm, setRingingAlarm] = useState<VoiceAlarm | null>(null);
  const [pendingShield, setPendingShield] = useState<PendingShieldState | null>(
    null
  );
  const [pendingCheckout, setPendingCheckout] =
    useState<PendingShieldState | null>(null);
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
    setUserPaymentRequests([]);
    setChats([]);
    setActiveChatId(null);
    setEphemeralScopeId(nextScope);
    setInFlightByScope({});
    setMessages([]);
    setHisabEntries([]);
    setNotes([]);
    setCodeSnippets([]);
    setMediaItems([]);
    setCallLogs([]);
    setAlarms([]);
    setPendingShield(null);
    setPausePrompt(null);
    setRingingAlarm(null);
    setPendingCheckout(null);
  };

  // Firebase Auth listener with exclusive Super-Admin lock & strict UID-change reset
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      const seq = ++authTransitionSeqRef.current;

      if (!fbUser) {
        lastAuthUidRef.current = null;
        setAdminSession(null);
        setUserProfile(null);
        setProfileLoadError(null);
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
          await activeFbUser.reload();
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

      const adminRole = await resolveUserAdminRole(
        resolvedEmail,
        activeFbUser.emailVerified
      );
      if (authTransitionSeqRef.current !== seq || auth.currentUser?.uid !== activeFbUser.uid) {
        return;
      }
      if (adminRole) {
        try {
          await activeFbUser.getIdToken(true);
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
      const providerId = activeFbUser.providerData?.[0]?.providerId;
      const authProvider =
        providerId === 'phone'
          ? 'phone'
          : providerId === 'password'
            ? 'email'
            : 'google';

      try {
        setProfileLoadError(null);
        const profile = await ensureUserProfile(activeFbUser, authProvider);
        if (authTransitionSeqRef.current !== seq || auth.currentUser?.uid !== activeFbUser.uid) {
          return;
        }
        setUserProfile(profile);
        setProfileLoadError(null);
      } catch (err) {
        if (authTransitionSeqRef.current !== seq || auth.currentUser?.uid !== activeFbUser.uid) {
          return;
        }
        console.error('Failed to load user profile, continuing with provisional session:', err);
        setUserProfile(buildFallbackUserProfile(activeFbUser, authProvider));
        setProfileLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to sync your profile with Cloud Firestore.'
        );
      } finally {
        if (authTransitionSeqRef.current === seq) {
          setAuthReady(true);
        }
      }
    });

    return () => unsub();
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
    const unsubAppSwitches = subscribeAppMasterSwitches(setAppMasterSwitches);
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
    const unsubUserPayReqs = subscribeUserPaymentRequests(uid, setUserPaymentRequests);
    const unsubSubHistory = subscribeUserSubscriptionHistory(uid, setSubscriptionHistory);
    const unsubChats = subscribeChats(uid, setChats);
    const unsubHisab = subscribeHisab(uid, setHisabEntries);
    const unsubNotes = subscribeNotes(uid, setNotes);
    const unsubCode = subscribeCodeSnippets(uid, setCodeSnippets);
    const unsubMedia = subscribeMediaItems(uid, setMediaItems);
    const unsubCalls = subscribeCallLogs(uid, setCallLogs);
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
      unsubAppSwitches();
      unsubKillSwitch();
      unsubBroadcastAlert();
      unsubPopupBanner();
      unsubOwnSession();
      unsubUserPayReqs();
      unsubSubHistory();
      unsubChats();
      unsubHisab();
      unsubNotes();
      unsubCode();
      unsubMedia();
      unsubCalls();
      unsubAlarms();
    };
  }, [userProfile?.uid, adminSession]);

  const refreshSubscriptionStatus = async () => {
    const snap = await fetchServerSubscriptionStatus();
    if (snap) {
      setSubscriptionSnapshot(snap);
    }
  };

  const latestPaymentReq = Array.isArray(userPaymentRequests)
    ? userPaymentRequests[0]
    : undefined;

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
    latestPaymentReq?.status,
    latestPaymentReq?.updatedAt,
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
            summary: 'Photo shared in chat — auto-saved to Media Vault',
            saveToMediaVault: featureKillSwitch.mediaVault !== false,
          });
          if (uploadedUrl) {
            persistedContent = `![Uploaded image](${uploadedUrl})\n\n${persistedContent}`.trim();
          }
        }
        if (msg.generatedImage?.dataUrl) {
          const imageUrl = await uploadGeneratedChatImage(uid, msg.generatedImage.dataUrl, {
            title: (msg.generatedImage.prompt || 'AI Generated Image').slice(0, 80),
            summary: `AI Image (${msg.generatedImage.aspectRatio}) — auto-saved from chat`,
            saveToMediaVault: featureKillSwitch.mediaVault !== false,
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
          action: msg.action,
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

  const patchMessageActionState = async (
    uid: string,
    chatId: string | null,
    messageId: string,
    action: AgentAction,
    targetScopeKey?: string
  ): Promise<void> => {
    if (
      chatId &&
      chatId !== 'ephemeral' &&
      !messageId.startsWith('local_') &&
      auth.currentUser?.uid === uid
    ) {
      try {
        await updateMessageActionState(uid, chatId, messageId, action);
        return;
      } catch (err) {
        console.warn('[Chat] Cloud action state update failed; updating locally:', err);
      }
    }
    const resolvedScope = targetScopeKey || currentScopeKeyRef.current;
    const existing =
      ephemeralChatsRef.current.get(resolvedScope) ??
      (currentScopeKeyRef.current === resolvedScope ? messagesRef.current : []);
    const next = existing.map((m) =>
      m.id === messageId ? { ...m, action } : m
    );
    ephemeralChatsRef.current.set(resolvedScope, next);
    if (currentScopeKeyRef.current === resolvedScope) {
      messagesRef.current = next;
      setMessages(next);
    }
  };

  // Listen to real-time Android APK Accessibility workflow, Call Screening & Update Guard events
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid) return;
    const voiceLang = userProfile.voiceLanguage || 'hinglish';
    const chatId = activeChatId || 'ephemeral';
    const scopeKey = currentScopeKey;

    return subscribeNativeAgentEvents(async (ev) => {
      if (ev.stage === 'incoming_call_screened') {
        speakNarration(ev.message, voiceLang, true);
        if (userProfile.callSecretaryEnabled && featureKillSwitch.callSecretary !== false) {
          try {
            const parsedCall = ev.output ? (JSON.parse(ev.output) as { callerNumber?: string; isUnknown?: boolean }) : {};
            const callerNumber = String(parsedCall.callerNumber || 'Unknown').slice(0, 40);
            await addCallLog(uid, {
              callerNumber,
              callerLabel: 'Unknown Incoming Call (Android Shield)',
              riskLevel: 'suspicious',
              fraudIndicators: ['Unsaved / Unknown Caller ID'],
              summary: ev.message || `Intercepted unknown incoming call from ${callerNumber}.`,
              transcript: `Android CallScreeningService intercepted unknown number: ${callerNumber}`,
            });
          } catch {
            // Non-fatal if output payload is missing or Firestore write skipped
          }
        }
        return;
      }

      if (ev.stage === 'voice_alarm_triggered') {
        speakNarration(ev.message, voiceLang, true);
        return;
      }

      const targetMsg = messagesRef.current.find((m) => m.action?.id === ev.actionId);
      if (!targetMsg?.action) return;

      if (ev.stage === 'ui_drift_or_update') {
        speakNarration(ev.message, voiceLang, true);
        setPausePrompt({
          actionId: ev.actionId,
          chatId,
          messageId: targetMsg.id,
          app: targetMsg.action.app,
          packageName: targetMsg.action.packageName,
          reason: 'app_update_required',
          spokenPrompt: ev.message,
        });
        await patchMessageActionState(
          uid,
          chatId,
          targetMsg.id,
          {
            ...targetMsg.action,
            status: 'paused_update',
            executionNote: ev.message,
          },
          scopeKey
        );
        return;
      }

      if (ev.stage === 'checkout_ready') {
        speakNarration(ev.message, voiceLang, true);
        const readyAction: AgentAction = {
          ...targetMsg.action,
          status: 'checkout_ready',
          liveStepIndex: Math.max(3, (targetMsg.action.steps?.length ?? 4) - 1),
          executionNote: ev.message,
          capturedOutput: ev.output || targetMsg.action.capturedOutput,
        };
        await patchMessageActionState(uid, chatId, targetMsg.id, readyAction, scopeKey);
        setPendingCheckout({ chatId, messageId: targetMsg.id, action: readyAction });
        return;
      }

      const stageStepMap: Record<string, number> = {
        entered_app: 1,
        scrolled: 1,
        text_injected: 2,
        submitted: 3,
        result_captured: 4,
        completed: 4,
      };
      const nextStep = stageStepMap[ev.stage] ?? targetMsg.action.liveStepIndex ?? 1;
      const isDone =
        ev.stage === 'completed' ||
        ev.stage === 'result_captured' ||
        ev.stage === 'timeout';

      await patchMessageActionState(
        uid,
        chatId,
        targetMsg.id,
        {
          ...targetMsg.action,
          status: isDone ? 'executed' : 'running',
          liveStepIndex: nextStep,
          executionNote: ev.message,
          capturedOutput: ev.output || targetMsg.action.capturedOutput,
        },
        scopeKey
      );
    });
  }, [userProfile?.uid, userProfile?.voiceLanguage, activeChatId, currentScopeKey]);

  const handleNewChat = () => {
    const nextScope = `ephemeral_${Date.now()}`;
    ephemeralChatsRef.current.set(nextScope, []);
    creatingChatScopeRef.current = null;
    setActiveSheet(null);
    setActiveNavTab('chat');
    setQuotaError(null);
    setPendingShield(null);
    setPendingCheckout(null);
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
    setPendingShield(null);
    setPendingCheckout(null);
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
            summary: 'Photo shared in chat — auto-saved to Media Vault',
            saveToMediaVault: featureKillSwitch.mediaVault !== false,
          });
          if (uploadedUrl) {
            persistedContent = `![Uploaded image](${uploadedUrl})\n\n${persistedContent}`.trim();
          }
        }
        if (msg.generatedImage?.dataUrl) {
          const imageUrl = await uploadGeneratedChatImage(uid, msg.generatedImage.dataUrl, {
            title: (msg.generatedImage.prompt || 'AI Generated Image').slice(0, 80),
            summary: `AI Image (${msg.generatedImage.aspectRatio}) — auto-saved from chat`,
            saveToMediaVault: featureKillSwitch.mediaVault !== false,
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
          action: msg.action,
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
    status: 'verified' | 'downgraded'
  ) => {
    if (!userProfile) return;
    // Never activate paid plans purely from client side; only Free downgrade is allowed here
    if (plan !== 'free' || status !== 'downgraded') {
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
    setActiveSheet(null);
    setActiveNavTab('chat');
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
    setAdminSession(null);
    setUserProfile(null);
    setProfileLoadError(null);
    resetUserWorkspaceState();
    await signOut(auth);
  };

  const handleRetryProfileSync = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser || adminSession || isRetryingProfileSync) return;
    setIsRetryingProfileSync(true);
    const providerId = fbUser.providerData?.[0]?.providerId;
    const authProvider =
      providerId === 'phone'
        ? 'phone'
        : providerId === 'password'
          ? 'email'
          : 'google';
    try {
      const profile = await ensureUserProfile(fbUser, authProvider);
      if (auth.currentUser?.uid !== fbUser.uid) return;
      setUserProfile(profile);
      setProfileLoadError(null);
    } catch (err) {
      if (auth.currentUser?.uid !== fbUser.uid) return;
      setProfileLoadError(
        err instanceof Error ? err.message : 'Unable to reach Cloud Firestore.'
      );
    } finally {
      setIsRetryingProfileSync(false);
    }
  };

  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid || !profileLoadError || adminSession || auth.currentUser?.uid !== uid) {
      return;
    }
    const timer = window.setTimeout(() => {
      void handleRetryProfileSync();
    }, 4000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userProfile?.uid, profileLoadError, adminSession]);

  const handleSwitchAccount = async () => {
    setActiveSheet(null);
    setActiveNavTab('chat');
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
    const prevUid = userProfile?.uid || auth.currentUser?.uid || null;
    try {
      let closeSignalTimer: number | undefined;
      let timeoutTimer: number | undefined;
      let popupClosedListener: (() => void) | undefined;

      const cred = await Promise.race([
        signInWithPopup(auth, googleProvider),
        new Promise<never>((_, reject) => {
          timeoutTimer = window.setTimeout(() => {
            reject(
              Object.assign(new Error('Google sign-in timed out.'), {
                code: 'auth/popup-closed-by-user',
              })
            );
          }, 90_000);
          popupClosedListener = () => {
            if (closeSignalTimer !== undefined) window.clearTimeout(closeSignalTimer);
            closeSignalTimer = window.setTimeout(() => {
              reject(
                Object.assign(new Error('Sign-in popup closed.'), {
                  code: 'auth/popup-closed-by-user',
                })
              );
            }, 900);
          };
          window.addEventListener('amp-oauth-popup-closed', popupClosedListener);
        }),
      ]).finally(() => {
        if (timeoutTimer !== undefined) window.clearTimeout(timeoutTimer);
        if (closeSignalTimer !== undefined) window.clearTimeout(closeSignalTimer);
        if (popupClosedListener) {
          window.removeEventListener('amp-oauth-popup-closed', popupClosedListener);
        }
      });

      if (cred.user?.uid && cred.user.uid !== prevUid) {
        resetUserWorkspaceState();
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : 'auth/unknown';
      const message = err instanceof Error ? err.message : String(err);
      console.error('[App] Google switch-account signInWithPopup failed:', { code, message, err });
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (
        isCapacitorNativeApk() &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/disallowed-useragent' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/unauthorized-domain')
      ) {
        await handleSignOut();
        try {
          const res = await launchApkGoogleBrowserSignIn();
          if (!res.launched) {
            console.error('[App] Native APK switch account Chrome bridge unavailable:', {
              error: res.error,
            });
          }
        } catch (bridgeErr) {
          console.error('[App] Native APK switch account error:', bridgeErr);
        }
        return;
      }
      setAdminSession(null);
      setUserProfile(null);
      setProfileLoadError(null);
      resetUserWorkspaceState();
      await signOut(auth);
    }
  };

  const persistMemoryRecord = async (uid: string, record: MemorySaveRecord) => {
    if (record.kind === 'hisab') {
      await addHisabEntry(uid, {
        title: record.title,
        amount: record.amount ?? 1,
        type: record.hisabType ?? 'expense',
        category: record.category ?? 'Daily Spend',
      });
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

  const effectiveEnabledApps = useMemo(() => {
    const merged: Record<string, boolean> = {
      ...(userProfile?.enabledApps || {}),
    };
    for (const [appName, masterOn] of Object.entries(appMasterSwitches.apps)) {
      if (masterOn === false) {
        merged[appName] = false;
      }
    }
    return merged;
  }, [userProfile?.enabledApps, appMasterSwitches.apps]);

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

    const applyInAppControlIntent = async (intent: InAppNavigationIntent) => {
      if (intent.setTheme) {
        setTheme(intent.setTheme);
      }
      if (intent.toggleApp && userProfile) {
        const currentEnabled = userProfile.enabledApps || {};
        await updateAgentSettingsInCloud(userProfile.uid, {
          voiceLanguage: userProfile.voiceLanguage,
          preferredVoice: userProfile.preferredVoice || DEFAULT_VOICE_ID,
          securityShieldAlwaysOn: userProfile.securityShieldAlwaysOn,
          callSecretaryEnabled: userProfile.callSecretaryEnabled,
          enabledApps: {
            ...currentEnabled,
            [intent.toggleApp.app]: intent.toggleApp.enabled,
          },
        });
      }
      setSheetFocusSection(intent.focusSection ?? null);
      setMediaVaultQuery(intent.mediaQuery ?? '');
      setAppControlQuery(intent.appQuery ?? '');
      setHighlightedApp(intent.highlightedApp ?? null);
      if (intent.sheet) {
        setIsLiveVoiceOpen(false);
        setActiveSheet(intent.sheet);
      }
    };

    const runCrossAppStepIntent = async (step: CrossAppStepIntent) => {
      const bridgeCaps = getBridgeCapabilities();
      if (bridgeCaps.isNativeApk && continuousVoiceHud) {
        showFloatingHud(
          step.appName || 'Active App',
          step.assistantReply
        );
      }
      const stepRes = await executeCrossAppStep(step.stepType, {
        appName: step.appName,
        targetLabel: step.targetLabel,
        voiceLanguage: userProfile.voiceLanguage || 'hinglish',
      });
      if (!isLiveVoiceOpenRef.current) {
        speakNarration(
          stepRes.note || step.assistantReply,
          userProfile.voiceLanguage || 'hinglish',
          true
        );
      }
      return stepRes;
    };

    const attachedImage = options?.attachedImage;
    const requestMode: ComposerMode =
      options?.mode === 'image' || options?.mode === 'deep'
        ? options.mode
        : 'chat';

    const directCommand =
      !attachedImage && requestMode === 'chat'
        ? detectDirectInAppOrStepCommand(text)
        : null;

    if (directCommand) {
      await appendChatMessage(
        uid,
        targetChatId,
        { role: 'user', content: text },
        originScopeKey
      );
      if (directCommand.kind === 'in_app') {
        await applyInAppControlIntent(directCommand.intent);
        await appendChatMessage(
          uid,
          targetChatId,
          { role: 'assistant', content: directCommand.intent.assistantReply },
          originScopeKey
        );
      } else {
        const stepOut = await runCrossAppStepIntent(directCommand.step);
        const reply = stepOut.screenText
          ? `${directCommand.step.assistantReply}\n\n**Screen text:**\n${stepOut.screenText}`
          : stepOut.note || directCommand.step.assistantReply;
        await appendChatMessage(
          uid,
          targetChatId,
          { role: 'assistant', content: reply },
          originScopeKey
        );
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
    );

    const abortController = new AbortController();

    sessionActionRef.current =
      requestMode === 'image'
        ? 'Generating AI Image'
        : requestMode === 'deep'
          ? 'Deep Reasoning Query'
          : 'Sending AI Command';
    updateScopeInFlight(originScopeKey, () => ({
      isThinking: true,
      abortController,
      processingSteps: [
        {
          id: `step_${Date.now()}_0`,
          label:
            requestMode === 'image'
              ? 'Creating your image…'
              : requestMode === 'deep'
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
              history: historySnapshot.slice(-10).map((m) => ({
                role: m.role,
                content: m.content,
              })),
              voiceLanguage: userProfile.voiceLanguage,
              enabledApps: effectiveEnabledApps,
              activePlan: userProfile.activePlan,
              chatId: originScopeKey,
              clientMessageCount: currentScopedCount,
              walletCreditsRemaining,
            }),
          });

          if (!response.ok || !response.body) {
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
      const actionData = data.action as Record<string, unknown> | undefined;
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

      let builtAction: AgentAction | undefined;
      if (data.hasAction && actionData) {
        const baseAction: AgentAction = {
          id: `act_${Date.now()}`,
          app: actionData.app as AgentAction['app'],
          category: actionData.category as AgentAction['category'],
          actionType: String(actionData.actionType || ''),
          title: String(actionData.title || ''),
          target: String(actionData.target || ''),
          payload: String(actionData.payload || ''),
          packageName: String(actionData.packageName || ''),
          uriScheme: String(actionData.uriScheme || ''),
          riskLevel: (actionData.riskLevel as AgentAction['riskLevel']) ?? 'high',
          requiresCheckoutStop: Boolean(actionData.requiresCheckoutStop),
          deliverResultInApp: Boolean(actionData.deliverResultInApp),
          steps: Array.isArray(actionData.steps)
            ? (actionData.steps as string[])
            : [],
          status:
            featureKillSwitch.appAutomation58 === false
              ? 'cancelled'
              : 'pending_approval',
        };
        if (actionData.nativeUriScheme) {
          baseAction.nativeUriScheme = String(actionData.nativeUriScheme);
        }
        if (actionData.webFallbackUrl) {
          baseAction.webFallbackUrl = String(actionData.webFallbackUrl);
        }
        if (actionData.orderSummary && typeof actionData.orderSummary === 'object') {
          baseAction.orderSummary = actionData.orderSummary as AgentAction['orderSummary'];
        }
        if (Array.isArray(actionData.buttonCandidates) && actionData.buttonCandidates.length > 0) {
          baseAction.buttonCandidates = actionData.buttonCandidates as string[];
        }
        if (featureKillSwitch.appAutomation58 === false) {
          baseAction.executionNote =
            '58-App Automation module is currently paused by the administrator.';
        }
        baseAction.requestedPermissions = buildDefaultPermissions(baseAction);
        builtAction = baseAction;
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
      let effectiveActionChatId: string = targetChatId || 'ephemeral';
      let effectiveActionMsgId = await appendChatMessage(
        uid,
        targetChatId,
        {
          role: 'assistant',
          content: finalText,
          modelUsed: data.modelUsed ? String(data.modelUsed) : undefined,
          action: builtAction,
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
          const savedChat = await handleSaveCurrentChat(
            typeof data.chatSaveTitle === 'string' ? data.chatSaveTitle : undefined,
            originScopeKey
          );
          if (savedChat) {
            effectiveActionChatId = savedChat.chatId;
            if (savedChat.lastMessageId) {
              effectiveActionMsgId = savedChat.lastMessageId;
            }
          }
        }
      }

      clearScopeInFlight(originScopeKey);

      if (data.hasInAppControl && data.inAppControl && typeof data.inAppControl === 'object') {
        const ctrl = data.inAppControl as Record<string, unknown>;
        const mappedIntent: InAppNavigationIntent = {
          sheet: typeof ctrl.sheet === 'string' ? (ctrl.sheet as ActiveDrawerSheet) : undefined,
          focusSection:
            ctrl.focusSection === 'voice' ||
            ctrl.focusSection === 'android' ||
            ctrl.focusSection === 'theme'
              ? ctrl.focusSection
              : undefined,
          mediaQuery: typeof ctrl.mediaQuery === 'string' ? ctrl.mediaQuery : undefined,
          appQuery: typeof ctrl.appName === 'string' ? ctrl.appName : undefined,
          highlightedApp:
            typeof ctrl.appName === 'string' ? (ctrl.appName as TargetApp) : undefined,
          toggleApp:
            typeof ctrl.appName === 'string' && typeof ctrl.toggleAppEnabled === 'boolean'
              ? { app: ctrl.appName as TargetApp, enabled: ctrl.toggleAppEnabled }
              : undefined,
          setTheme:
            ctrl.setTheme === 'light' || ctrl.setTheme === 'dark' ? ctrl.setTheme : undefined,
          assistantReply: finalText,
        };
        if (mappedIntent.setTheme) {
          setTheme(mappedIntent.setTheme);
        }
        if (mappedIntent.toggleApp) {
          await updateAgentSettingsInCloud(uid, {
            voiceLanguage: userProfile.voiceLanguage,
            preferredVoice: userProfile.preferredVoice || DEFAULT_VOICE_ID,
            securityShieldAlwaysOn: userProfile.securityShieldAlwaysOn,
            callSecretaryEnabled: userProfile.callSecretaryEnabled,
            enabledApps: {
              ...(userProfile.enabledApps || {}),
              [mappedIntent.toggleApp.app]: mappedIntent.toggleApp.enabled,
            },
          });
        }
        setSheetFocusSection(mappedIntent.focusSection ?? null);
        setMediaVaultQuery(mappedIntent.mediaQuery ?? '');
        setAppControlQuery(mappedIntent.appQuery ?? '');
        setHighlightedApp(mappedIntent.highlightedApp ?? null);
        if (mappedIntent.sheet) {
          setIsLiveVoiceOpen(false);
          setActiveSheet(mappedIntent.sheet);
        }
      }

      if (data.hasCrossAppStep && data.crossAppStep && typeof data.crossAppStep === 'object') {
        const st = data.crossAppStep as Record<string, unknown>;
        await executeCrossAppStep(
          (st.stepType as CrossAppStepIntent['stepType']) || 'scroll_down',
          {
            appName: typeof st.appName === 'string' ? (st.appName as TargetApp) : undefined,
            targetLabel: typeof st.targetLabel === 'string' ? st.targetLabel : undefined,
            voiceLanguage: userProfile.voiceLanguage || 'hinglish',
          }
        );
        if (!isLiveVoiceOpenRef.current) {
          speakNarration(finalText, userProfile.voiceLanguage || 'hinglish', true);
        }
      }

      if (builtAction && featureKillSwitch.appAutomation58 !== false) {
        if (userProfile.securityShieldAlwaysOn || builtAction.riskLevel === 'high') {
          if (currentScopeKeyRef.current === originScopeKey) {
            setIsLiveVoiceOpen(false);
            setPendingShield({
              chatId: effectiveActionChatId,
              messageId: effectiveActionMsgId,
              action: builtAction,
            });
          }
        } else {
          await runApprovedAction(
            uid,
            effectiveActionChatId,
            effectiveActionMsgId,
            builtAction,
            {
              launch_app: true,
              accessibility_input: true,
              auto_submit: true,
              clipboard_handoff: true,
              deliver_result: Boolean(builtAction.deliverResultInApp),
            },
            originScopeKey
          );
        }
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
          );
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
        );
      }
    } finally {
      sessionActionRef.current = 'Active on Chat';
      clearScopeInFlight(originScopeKey);
    }
  };

  const pauseShort = (ms: number) =>
    new Promise<void>((resolve) => window.setTimeout(resolve, ms));

  const runApprovedAction = async (
    uid: string,
    chatId: string,
    messageId: string,
    editedAction: AgentAction,
    grantedPermissions: Record<string, boolean>,
    originScopeKey?: string
  ) => {
    const scopeKey = originScopeKey || (chatId === 'ephemeral' ? currentScopeKeyRef.current : chatId);
    // Strictly block disabled apps (either user OFF or Admin Global Master Switch OFF)
    if (effectiveEnabledApps?.[editedAction.app] === false) {
      const blockedNote = `Blocked: ${editedAction.app} is disabled in App Control Center.`;
      await patchMessageActionState(
        uid,
        chatId,
        messageId,
        {
          ...editedAction,
          status: 'cancelled',
          executionNote: blockedNote,
        },
        scopeKey
      );
      await appendChatMessage(
        uid,
        chatId,
        {
          role: 'assistant',
          content: `${blockedNote} Ensure ${editedAction.app} is turned ON in App Control Center to allow automation.`,
        },
        scopeKey
      );
      return;
    }

    const openingNarration =
      userProfile?.voiceLanguage === 'en-IN'
        ? `Opening ${editedAction.app} now...`
        : `Ok sir, ${editedAction.app} khol raha hoon...`;
    updateScopeInFlight(scopeKey, (curr) => ({
      isThinking: curr?.isThinking ?? false,
      streamingReply: curr?.streamingReply ?? null,
      abortController: curr?.abortController,
      processingSteps: [
        { id: `act_${Date.now()}_0`, label: 'Permissions verified…', status: 'done' },
        { id: `act_${Date.now()}_1`, label: `Accessing ${editedAction.app}…`, status: 'active' },
      ],
    }));
    speakNarration(openingNarration, userProfile?.voiceLanguage || 'hinglish', true);

    await patchMessageActionState(
      uid,
      chatId,
      messageId,
      {
        ...editedAction,
        status: 'running',
        liveStepIndex: 1,
        executionNote: openingNarration,
      },
      scopeKey
    );

    await pauseShort(getBridgeCapabilities().isNativeApk ? 280 : 620);

    const preparingNarration = editedAction.requiresCheckoutStop
      ? `Preparing "${editedAction.payload.slice(0, 36)}" inside ${editedAction.app}…`
      : `Injecting task inside ${editedAction.app}…`;
    pushProcessingStep(scopeKey, preparingNarration);

    const activeVoiceLang = userProfile?.voiceLanguage || 'hinglish';
    await syncNativeAgentSession(activeVoiceLang);
    if (continuousVoiceHud || getBridgeCapabilities().isNativeApk) {
      requestNativeAudioPermission();
      showFloatingHud(editedAction.app, openingNarration);
    }
    const execResult = await executeAndroidOSAction(
      editedAction,
      grantedPermissions,
      activeVoiceLang
    );

    // Pre-Payment & Booking Stop for Food, Grocery, Cabs/Travel, Shopping & UPI:
    // In Native APK with Accessibility ON, let the service open & assist inside the app
    // and trigger checkout_ready dynamically when an actual payment/checkout button appears.
    const nativeAccessibilityHandlesCheckout =
      execResult.channel === 'android_apk_bridge' && execResult.accessibilityActive;
    if (
      execResult.ok &&
      editedAction.requiresCheckoutStop &&
      !grantedPermissions._checkoutConfirmed &&
      !nativeAccessibilityHandlesCheckout &&
      editedAction.payload.trim().length > 0
    ) {
      await pauseShort(300);
      pushProcessingStep(scopeKey, 'Waiting for user confirmation before payment…');
      const checkoutPrompt = `Sir, order is ready in ${editedAction.app}. Shall I proceed to payment or do you want to handle it?`;
      clearScopeInFlight(scopeKey);
      speakNarration(checkoutPrompt, userProfile?.voiceLanguage || 'hinglish', true);

      const readyAction: AgentAction = {
        ...editedAction,
        status: 'checkout_ready',
        liveStepIndex: Math.max(2, (editedAction.steps?.length ?? 4) - 1),
        executionChannel: execResult.channel,
        executionNote: `${execResult.note} Paused safely before payment/booking.`,
      };
      await patchMessageActionState(uid, chatId, messageId, readyAction, scopeKey);
      if (currentScopeKeyRef.current === scopeKey) {
        setIsLiveVoiceOpen(false);
        setPendingCheckout({ chatId, messageId, action: readyAction });
      }
      return;
    }

    const shouldDeliverInApp =
      Boolean(grantedPermissions.deliver_result) ||
      Boolean(editedAction.deliverResultInApp);

    if (execResult.ok && shouldDeliverInApp) {
      const workNarration = `Working inside ${editedAction.app}, typing & generating deliverable…`;
      pushProcessingStep(scopeKey, workNarration);

      await patchMessageActionState(
        uid,
        chatId,
        messageId,
        {
          ...editedAction,
          status: 'running',
          liveStepIndex: 2,
          executionChannel: execResult.channel,
          executionNote: `${execResult.note} Executing task and preparing deliverable…`,
        },
        scopeKey
      );

      try {
        const res = await fetchWithFirebaseAuth('/api/execute-autonomous-task', {
          method: 'POST',
          body: JSON.stringify({
            app: editedAction.app,
            payload: editedAction.payload,
            actionType: editedAction.actionType,
            activePlan: userProfile?.activePlan || 'free',
            voiceLanguage: userProfile?.voiceLanguage || 'hinglish',
          }),
        });
        const taskParsed = await safeParseJsonResponse<{
          code?: string;
          title?: string;
          error?: string;
          mode?: string;
          artifact?: AgentAction['deliveredArtifact'];
          capturedOutput?: string;
        }>(res, '/api/execute-autonomous-task');
        const taskData = taskParsed.data || {};
        if (res.status === 503 && taskData?.code === 'APP_SHUTDOWN') {
          setGlobalKillSwitch((prev) => ({
            ...prev,
            appShutdown: true,
            shutdownTitle:
              typeof taskData.title === 'string' ? taskData.title : prev.shutdownTitle,
            shutdownMessage:
              typeof taskData.error === 'string' ? taskData.error : prev.shutdownMessage,
          }));
          throw new Error(taskData.error || 'App temporarily paused for maintenance.');
        }
        if (!taskParsed.ok) {
          throw new Error(taskParsed.errorMessage || 'Autonomous task execution failed.');
        }

        if (taskData.mode === 'app_artifact' && taskData.artifact) {
          const canSaveCode = featureKillSwitch.codeVault !== false && Boolean(taskData.artifact.htmlCode);
          if (canSaveCode) {
            void addCodeSnippet(uid, {
              title: String(taskData.artifact.title || 'Generated Live App'),
              language: 'html',
              code: String(taskData.artifact.htmlCode),
            }).catch(() => undefined);
          }
          const finalAction: AgentAction = {
            ...editedAction,
            status: 'executed',
            liveStepIndex: editedAction.steps.length,
            executionChannel: execResult.channel,
            executionNote: canSaveCode
              ? `${execResult.note} Live app ready in chat & auto-saved to Code Vault.`
              : `${execResult.note} Live app ready in chat.`,
            deliveredArtifact: taskData.artifact,
          };

          clearScopeInFlight(scopeKey);
          await patchMessageActionState(uid, chatId, messageId, finalAction, scopeKey);
          await appendChatMessage(
            uid,
            chatId,
            {
              role: 'assistant',
              content: `"${taskData.artifact.title}" tayyar hai! ${taskData.artifact.summary} Aap upar "Open Live App" par click karke ise yahin chala sakte hain${canSaveCode ? ' (Code Vault mein automatically save kar diya gaya hai)' : ''}.`,
            },
            scopeKey
          );
          return;
        }

        if (taskData.mode === 'text_result' && taskData.capturedOutput) {
          const finalAction: AgentAction = {
            ...editedAction,
            status: 'executed',
            liveStepIndex: editedAction.steps.length,
            executionChannel: execResult.channel,
            executionNote: `${execResult.note} Output delivered inside AI Memory Pass.`,
            capturedOutput: String(taskData.capturedOutput),
          };
          clearScopeInFlight(scopeKey);
          await patchMessageActionState(uid, chatId, messageId, finalAction, scopeKey);
          await appendChatMessage(
            uid,
            chatId,
            {
              role: 'assistant',
              content: `${editedAction.app} task complete! Result card mein aur yahin deliver kar diya gaya hai:\n\n${taskData.capturedOutput}`,
            },
            scopeKey
          );
          return;
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Autonomous delivery failed.';
        clearScopeInFlight(scopeKey);
        await patchMessageActionState(
          uid,
          chatId,
          messageId,
          {
            ...editedAction,
            status: 'executed',
            liveStepIndex: editedAction.steps.length,
            executionChannel: execResult.channel,
            executionNote: `${execResult.note} (In-app delivery note: ${errMsg})`,
          },
          scopeKey
        );
        return;
      }
    }

    const updatedAction: AgentAction = {
      ...editedAction,
      status: execResult.ok ? 'executed' : 'failed',
      liveStepIndex: editedAction.steps.length,
      executionChannel: execResult.channel,
      executionNote: execResult.note,
    };

    clearScopeInFlight(scopeKey);
    await patchMessageActionState(uid, chatId, messageId, updatedAction, scopeKey);
    await appendChatMessage(
      uid,
      chatId,
      {
        role: 'assistant',
        content: execResult.ok
          ? `${editedAction.app} approved & running. ${execResult.note}`
          : `${editedAction.app} dispatch error: ${execResult.note}`,
      },
      scopeKey
    );
  };

  const handleApproveShield = async (
    editedPayload: string,
    grantedPermissions: Record<string, boolean>
  ) => {
    if (!pendingShield || !userProfile) return;
    const { chatId, messageId, action } = pendingShield;
    setPendingShield(null);

    const editedAction: AgentAction = {
      ...action,
      payload: editedPayload,
      requestedPermissions: action.requestedPermissions?.map((p) => ({
        ...p,
        granted: grantedPermissions[p.id] ?? p.granted,
      })),
    };

    await runApprovedAction(
      userProfile.uid,
      chatId,
      messageId,
      editedAction,
      grantedPermissions
    );
  };

  const handleCancelShield = async () => {
    if (!pendingShield || !userProfile) return;
    const { chatId, messageId, action } = pendingShield;
    setPendingShield(null);

    await patchMessageActionState(userProfile.uid, chatId, messageId, {
      ...action,
      status: 'cancelled',
      executionNote: 'Cancelled by user via Security Shield.',
    });

    await appendChatMessage(userProfile.uid, chatId, {
      role: 'assistant',
      content: `Action cancelled via Security Shield. Nothing was dispatched to ${action.app}.`,
    });
  };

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

  const safeCallLogs = Array.isArray(callLogs) ? callLogs : [];
  const flaggedCalls = safeCallLogs.filter(
    (c) => (c.riskLevel === 'scam' || c.riskLevel === 'suspicious') && !c.dismissedAlert
  );

  const activeAppCount = UNIVERSAL_APP_REGISTRY.filter(
    (entry) => effectiveEnabledApps[entry.name] !== false
  ).length;

  // Immediate reactive alignment: if Firestore userProfile updates activePlan (e.g. Admin Approval), reflect live plan/quota instantly even before /api/subscription/status resolves
  const alignedSubscriptionSnapshot: SubscriptionUsageSnapshot | null = subscriptionSnapshot
    ? subscriptionSnapshot.activePlan === userProfile.activePlan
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

  const derivedBottomTab: BottomNavTab =
    activeSheet === 'app-control' || (!activeSheet && activeNavTab === 'automation')
      ? 'automation'
      : activeSheet === 'upgrade' || (!activeSheet && activeNavTab === 'profile')
        ? 'profile'
        : (!activeSheet && activeNavTab === 'more') ||
            (activeSheet !== null &&
              [
                'media-vault',
                'code-vault',
                'hisab-notes',
                'call-shield',
                'alarms',
                'agent-settings',
              ].includes(activeSheet))
          ? 'more'
          : 'chat';

  return (
    <div className="h-dvh w-full cosmic-canvas text-slate-900 dark:text-slate-100 flex overflow-hidden transition-colors">
      <SideDrawer
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        user={userProfile}
        chats={chats}
        activeChatId={activeChatId}
        theme={theme}
        undismissedScamCount={flaggedCalls.length}
        activeAppCount={activeAppCount}
        totalAppCount={UNIVERSAL_APP_REGISTRY.length}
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
          currentPlan={userProfile.activePlan}
          onOpenUpgrade={() => setActiveSheet('upgrade')}
          onOpenSearchChats={() => {
            setActiveSheet(null);
            setActiveNavTab('search');
          }}
        />

        <BroadcastAlertBanner
          alert={broadcastAlert}
          userPlan={userProfile.activePlan}
        />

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
            user={userProfile}
            paymentSettings={paymentSettings}
            pricingSettings={pricingSettings}
            quotaSettings={quotaSettings}
            subscriptionSnapshot={alignedSubscriptionSnapshot}
            subscriptionHistory={subscriptionHistory}
            userPaymentRequests={userPaymentRequests}
            onRefreshSubscription={refreshSubscriptionStatus}
            onPlanUpdated={handlePlanUpdated}
            onClose={() => setActiveSheet(null)}
          />
        ) : activeSheet === 'app-control' ? (
          <AppControlCenterModal
            isOpen
            displayMode="screen"
            onClose={() => {
              setActiveSheet(null);
              setAppControlQuery('');
              setHighlightedApp(null);
            }}
            settings={currentSettings}
            masterAppSwitches={appMasterSwitches.apps}
            initialSearchQuery={appControlQuery}
            highlightedApp={highlightedApp}
            onUpdateSettings={async (next) => {
              await updateAgentSettingsInCloud(userProfile.uid, next);
            }}
            onTriggerSampleCommand={(cmd) => {
              void handleSendMessage(cmd);
            }}
          />
        ) : activeSheet === 'call-shield' ? (
          <CallSecretaryModal
            isOpen
            displayMode="screen"
            onClose={() => setActiveSheet(null)}
            ownerName={userProfile.name}
            voiceLanguage={userProfile.voiceLanguage}
            callSecretaryEnabled={userProfile.callSecretaryEnabled}
            onToggleCallSecretary={async (enabled) => {
              await updateAgentSettingsInCloud(userProfile.uid, {
                ...currentSettings,
                callSecretaryEnabled: enabled,
              });
            }}
            callLogs={callLogs}
            onSaveScreenedCall={async (entry) => {
              await addCallLog(userProfile.uid, entry);
            }}
            onDeleteCallLog={async (id) => {
              await deleteCallLog(userProfile.uid, id);
            }}
            onReportScamCall={async (report) => {
              await logScamReport({
                uid: userProfile.uid,
                userEmail: userProfile.email || '',
                ...report,
              });
            }}
          />
        ) : activeSheet === 'alarms' ? (
          <VoiceAlarmsModal
            isOpen
            displayMode="screen"
            onClose={() => setActiveSheet(null)}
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
        ) : activeSheet ? (
          <DrawerFeatureSheet
            displayMode="screen"
            activeSheet={activeSheet}
            focusSection={sheetFocusSection}
            initialMediaQuery={mediaVaultQuery}
            featureKillSwitch={featureKillSwitch}
            onClose={() => {
              setActiveSheet(null);
              setSheetFocusSection(null);
              setMediaVaultQuery('');
            }}
            onOpenAppControl={() => {
              setSheetFocusSection(null);
              setActiveSheet('app-control');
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
            mediaItems={mediaItems}
            onUploadMedia={async (file, title, summary, onProgress) => {
              await uploadMediaFileToVault(
                userProfile.uid,
                file,
                title,
                summary,
                onProgress
              );
            }}
            onDeleteMedia={async (item) => {
              await deleteMediaItem(userProfile.uid, item);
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
            onTriggerCommandFromSheet={(cmd) => {
              handleSendMessage(cmd);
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
        ) : activeNavTab === 'automation' ? (
          <AppControlCenterModal
            isOpen
            displayMode="screen"
            onClose={() => {
              setActiveNavTab('chat');
              setAppControlQuery('');
              setHighlightedApp(null);
            }}
            settings={currentSettings}
            masterAppSwitches={appMasterSwitches.apps}
            initialSearchQuery={appControlQuery}
            highlightedApp={highlightedApp}
            onUpdateSettings={async (next) => {
              await updateAgentSettingsInCloud(userProfile.uid, next);
            }}
            onTriggerSampleCommand={(cmd) => {
              void handleSendMessage(cmd);
            }}
          />
        ) : activeNavTab === 'profile' ? (
          <ProfileView
            user={userProfile}
            quotaSettings={quotaSettings}
            subscriptionSnapshot={alignedSubscriptionSnapshot}
            walletCreditsRemaining={walletCreditsRemaining}
            activeAppCount={activeAppCount}
            totalAppCount={UNIVERSAL_APP_REGISTRY.length}
            onRefreshSubscription={refreshSubscriptionStatus}
            onOpenSheet={setActiveSheet}
            onSwitchAccount={handleSwitchAccount}
            onSignOut={handleSignOut}
            onBack={() => setActiveNavTab('chat')}
          />
        ) : activeNavTab === 'more' ? (
          <MoreHubView
            theme={theme}
            onSetTheme={setTheme}
            currentPlan={userProfile.activePlan}
            chatsCount={chats.length}
            activeAppCount={activeAppCount}
            totalAppCount={UNIVERSAL_APP_REGISTRY.length}
            mediaCount={mediaItems.length}
            codeCount={codeSnippets.length}
            hisabCount={hisabEntries.length}
            notesCount={notes.length}
            callLogsCount={callLogs.length}
            undismissedScamCount={flaggedCalls.length}
            activeAlarmsCount={alarms.filter((a) => a.enabled).length}
            featureKillSwitch={featureKillSwitch}
            onOpenSearchChats={() => setActiveNavTab('search')}
            onOpenSheet={setActiveSheet}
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
            currentPlan={userProfile.activePlan}
            quotaRemainingLabel={quotaRemainingLabel}
            featureKillSwitch={featureKillSwitch}
            quotaError={quotaError}
            onDismissQuotaError={() => setQuotaError(null)}
            onOpenUpgrade={() => setActiveSheet('upgrade')}
            onOpenAppControl={() => setActiveSheet('app-control')}
            onOpenHisabNotes={() => setActiveSheet('hisab-notes')}
            onOpenCallShield={() => setActiveSheet('call-shield')}
            onOpenVoiceAlarms={() => setActiveSheet('alarms')}
            onOpenLiveVoice={() => {
              if (featureKillSwitch.liveVoiceMode !== false) {
                setIsLiveVoiceOpen(true);
              }
            }}
            onSendMessage={handleSendMessage}
            onStopGenerating={() => handleStopGenerating(currentScopeKey)}
            onOpenShieldForAction={(action, messageId) => {
              setPendingShield({
                chatId: activeChatId || 'ephemeral',
                messageId,
                action,
              });
            }}
            onOpenCheckoutForAction={(action, messageId) => {
              setPendingCheckout({
                chatId: activeChatId || 'ephemeral',
                messageId,
                action,
              });
            }}
          />
        )}

        <BottomNav
          activeTab={derivedBottomTab}
          onSelectTab={(tab) => {
            setActiveSheet(null);
            setSheetFocusSection(null);
            setAppControlQuery('');
            setHighlightedApp(null);
            setMediaVaultQuery('');
            setActiveNavTab(tab);
          }}
          alertBadgeCount={flaggedCalls.length}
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
        userPlan={userProfile.activePlan}
      />

      <SecurityShieldModal
        action={pendingShield?.action ?? null}
        onApprove={handleApproveShield}
        onCancel={handleCancelShield}
      />

      <CheckoutStopModal
        action={pendingCheckout?.action ?? null}
        onProceedToPayment={async () => {
          if (!pendingCheckout) return;
          const { chatId, messageId, action } = pendingCheckout;
          setPendingCheckout(null);
          try {
            await executeAndroidOSAction(action, {
              launch_app: true,
              accessibility_input: false,
              auto_submit: false,
              clipboard_handoff: true,
            });
            await patchMessageActionState(userProfile.uid, chatId, messageId, {
              ...action,
              status: 'executed',
              liveStepIndex: action.steps.length,
              executionNote: `Confirmed by user: handed off cleanly to ${action.app} payment screen.`,
            });
            await appendChatMessage(userProfile.uid, chatId, {
              role: 'assistant',
              content: `Approved! ${action.app} payment/booking screen open kar di gayi hai.`,
            });
          } catch (err) {
            console.warn('[CheckoutStopModal] proceed failed:', err);
          }
        }}
        onHandleMyself={async () => {
          if (!pendingCheckout) return;
          const { chatId, messageId, action } = pendingCheckout;
          setPendingCheckout(null);
          try {
            await patchMessageActionState(userProfile.uid, chatId, messageId, {
              ...action,
              status: 'executed',
              liveStepIndex: action.steps.length,
              executionNote: `Handed over to user to complete payment manually inside ${action.app}.`,
            });
            await appendChatMessage(userProfile.uid, chatId, {
              role: 'assistant',
              content: `Thik hai sir, ${action.app} ka order aapke liye ready hai. Aap khud payment complete kar sakte hain.`,
            });
          } catch (err) {
            console.warn('[CheckoutStopModal] manual handoff failed:', err);
          }
        }}
        onCancelOrder={async () => {
          if (!pendingCheckout) return;
          const { chatId, messageId, action } = pendingCheckout;
          setPendingCheckout(null);
          try {
            await patchMessageActionState(userProfile.uid, chatId, messageId, {
              ...action,
              status: 'cancelled',
              executionNote: `Cancelled before payment by user.`,
            });
            await appendChatMessage(userProfile.uid, chatId, {
              role: 'assistant',
              content: `${action.app} order payment se pehle safely cancel kar diya gaya hai.`,
            });
          } catch (err) {
            console.warn('[CheckoutStopModal] cancel failed:', err);
          }
        }}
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

      <AgentPauseModal
        pausePrompt={pausePrompt}
        onUpdateApp={() => {
          if (!pausePrompt) return;
          openPlayStoreForApp(pausePrompt.packageName);
          setPausePrompt(null);
        }}
        onHandleMyself={() => {
          if (!pausePrompt) return;
          const { chatId, messageId } = pausePrompt;
          const targetMsg = messagesRef.current.find((m) => m.id === messageId);
          setPausePrompt(null);
          if (targetMsg?.action) {
            void runApprovedAction(
              userProfile.uid,
              chatId,
              messageId,
              targetMsg.action,
              {
                launch_app: true,
                accessibility_input: true,
                auto_submit: true,
                clipboard_handoff: true,
                deliver_result: Boolean(targetMsg.action.deliverResultInApp),
              }
            );
          }
        }}
        onCancel={async () => {
          if (!pausePrompt) return;
          const { chatId, messageId } = pausePrompt;
          const targetMsg = messagesRef.current.find((m) => m.id === messageId);
          setPausePrompt(null);
          if (targetMsg?.action) {
            await patchMessageActionState(userProfile.uid, chatId, messageId, {
              ...targetMsg.action,
              status: 'cancelled',
              executionNote: 'Workflow cancelled after app update/UI pause prompt.',
            });
          }
        }}
      />
    </div>
  );
}
