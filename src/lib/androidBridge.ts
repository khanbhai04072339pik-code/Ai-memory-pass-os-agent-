import { Capacitor } from '@capacitor/core';
import { apiUrl } from './apiClient';
import { auth } from './firebase';
import {
  APP_BY_NAME,
  resolveAppDispatchTargets,
} from './appRegistry';
import type { AgentAction, AgentPermissionRequest, TargetApp } from '../types';

export interface NativeAndroidBridgeEvent {
  actionId: string;
  stage:
    | 'entered_app'
    | 'scrolled'
    | 'text_injected'
    | 'submitted'
    | 'checkout_ready'
    | 'result_captured'
    | 'completed'
    | 'timeout'
    | 'ui_drift_or_update'
    | 'incoming_call_screened'
    | 'voice_alarm_triggered';
  message: string;
  output?: string;
}

export interface NativeGoogleAuthBridgePayload {
  ok?: boolean;
  cancelled?: boolean;
  fallbackToChrome?: boolean;
  idToken?: string;
  email?: string;
  displayName?: string;
  code?: string;
  error?: string;
}

export interface NativeAndroidBridgeInterface {
  isNativeBridgeAvailable?: () => boolean;
  isAccessibilityEnabled?: () => boolean;
  openAccessibilitySettings?: () => void;
  openCallScreeningSettings?: () => void;
  openBatteryOptimizationSettings?: () => void;
  openAppDetailsSettings?: () => void;
  openPlayStoreUpdate?: (packageName: string) => void;
  copyToClipboard?: (text: string) => void;
  launchUpiPayment?: (upiUri: string, targetPackage: string) => string;
  scheduleVoiceAlarm?: (payloadJson: string) => void;
  executeAction?: (payloadJson: string) => string;
  speakNarration?: (text: string, lang: string, flush: boolean) => void;
  stopNarration?: () => void;
  showFloatingHud?: (statusText: string) => void;
  hideFloatingHud?: () => void;
  executeInteractiveStep?: (payloadJson: string) => string;
  syncAgentSession?: (backendBaseUrl: string, authToken: string, voiceLanguage: string) => void;
  requestAudioPermission?: () => void;
  openExternalAuthUrl?: (url: string) => string;
  consumePendingApkAuthResult?: () => string;
  startNativeGoogleSignIn?: (serverClientId: string) => string;
  consumePendingNativeGoogleAuthResult?: () => string;
}

declare global {
  interface Window {
    AndroidOSBridge?: NativeAndroidBridgeInterface;
    __onMemoryPassAgentEvent?: (event: NativeAndroidBridgeEvent) => void;
    __onMemoryPassApkAuthCallback?: (payload: {
      idToken?: string;
      accessToken?: string;
      nonce?: string;
      error?: string;
    }) => void;
    __onMemoryPassNativeGoogleAuthResult?: (
      payload: NativeGoogleAuthBridgePayload
    ) => void;
  }
}

export interface AppIntentTarget {
  packageName: string;
  nativeScheme: string;
  requiresExternalApiKey: false;
  defaultButtons: string[];
  buildDeepLink: (payload: string, target?: string) => string;
}

export const ANDROID_APP_REGISTRY: Record<TargetApp, AppIntentTarget> = Object.fromEntries(
  Object.entries(APP_BY_NAME).map(([name, entry]) => [
    name,
    {
      packageName: entry.packageName,
      nativeScheme: entry.nativeScheme,
      requiresExternalApiKey: false as const,
      defaultButtons: entry.defaultButtons,
      buildDeepLink: entry.buildDeepLink,
    },
  ])
) as Record<TargetApp, AppIntentTarget>;

export function buildDefaultPermissions(action: AgentAction): AgentPermissionRequest[] {
  const registryEntry = ANDROID_APP_REGISTRY[action.app] || ANDROID_APP_REGISTRY.Chrome;
  const perms: AgentPermissionRequest[] = [
    {
      id: 'launch_app',
      label: `Enter ${action.app} (API-Free OS Bridge)`,
      description: `Open ${action.app} via Native Intent / Deep Link (no external API key required)`,
      granted: true,
    },
    {
      id: 'accessibility_input',
      label: 'Auto-Input inside app',
      description: 'Type or paste the prompt/message inside the active target screen',
      granted: true,
    },
    {
      id: 'auto_submit',
      label: action.requiresCheckoutStop
        ? 'Prepare Cart / Booking (Stops Before Payment)'
        : 'Auto-Click Submit / Send',
      description: `Trigger (${(action.buttonCandidates?.length ? action.buttonCandidates : registryEntry.defaultButtons).slice(0, 3).join(', ')}) inside ${action.app}`,
      granted: true,
    },
    {
      id: 'clipboard_handoff',
      label: 'Clipboard Handoff',
      description: 'Copy prepared prompt/payload to clipboard for instant fallback',
      granted: true,
    },
  ];

  if (action.deliverResultInApp || action.app === 'Lovable' || action.app === 'ChatGPT' || action.app === 'Gemini') {
    perms.push({
      id: 'deliver_result',
      label: 'Bring Result Back to AI Memory Pass',
      description:
        action.app === 'Lovable'
          ? 'Build live interactive app preview here, save code to Code Vault & sync with Lovable'
          : `Capture output and deliver it back inside this chat`,
      granted: true,
    });
  }

  return perms;
}

export function getBridgeCapabilities() {
  const hasNativeWebViewBridge = Boolean(
    typeof window !== 'undefined' &&
      window.AndroidOSBridge?.isNativeBridgeAvailable?.()
  );
  const isCapacitorNative = Capacitor.isNativePlatform();
  const accessibilityEnabled = Boolean(
    typeof window !== 'undefined' &&
      window.AndroidOSBridge?.isAccessibilityEnabled?.()
  );

  return {
    isNativeApk: hasNativeWebViewBridge || isCapacitorNative,
    hasNativeWebViewBridge,
    accessibilityEnabled,
    platform: Capacitor.getPlatform(),
    requiresExternalApiKeys: false as const,
  };
}

export function openAndroidAccessibilitySettings(): boolean {
  if (typeof window !== 'undefined' && window.AndroidOSBridge?.openAccessibilitySettings) {
    window.AndroidOSBridge.openAccessibilitySettings();
    return true;
  }
  return false;
}

export function openAndroidCallScreeningSettings(): boolean {
  if (typeof window !== 'undefined' && window.AndroidOSBridge?.openCallScreeningSettings) {
    window.AndroidOSBridge.openCallScreeningSettings();
    return true;
  }
  return false;
}

export function openAndroidBatterySettings(): boolean {
  if (typeof window !== 'undefined' && window.AndroidOSBridge?.openBatteryOptimizationSettings) {
    window.AndroidOSBridge.openBatteryOptimizationSettings();
    return true;
  }
  return false;
}

export function openAndroidAppDetailsSettings(): boolean {
  if (typeof window !== 'undefined' && window.AndroidOSBridge?.openAppDetailsSettings) {
    window.AndroidOSBridge.openAppDetailsSettings();
    return true;
  }
  return false;
}

export function requestNativeAudioPermission(): void {
  if (typeof window !== 'undefined' && window.AndroidOSBridge?.requestAudioPermission) {
    window.AndroidOSBridge.requestAudioPermission();
  }
}

export async function syncNativeAgentSession(
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish' = 'hinglish'
): Promise<void> {
  if (typeof window === 'undefined' || !window.AndroidOSBridge?.syncAgentSession) {
    return;
  }
  try {
    const resolvedProbe = apiUrl('/api/health');
    const backendBase = resolvedProbe.startsWith('http')
      ? resolvedProbe.replace(/\/api\/health$/, '')
      : window.location.origin.startsWith('https://')
        ? window.location.origin
        : '';
    const token = auth.currentUser ? await auth.currentUser.getIdToken(false) : '';
    window.AndroidOSBridge.syncAgentSession(backendBase, token || '', voiceLanguage);
  } catch {
    // Non-fatal
  }
}

/**
 * Safe Phone Bridge Test Flow:
 * Tests Deep Link / Accessibility launch without touching any Submit or Payment button
 * (auto_submit is explicitly disabled and pre-payment stop guard stays active).
 */
export async function runSafeBridgeSelfTest(
  targetApp: 'Zomato' | 'Ola' | 'WhatsApp'
): Promise<BridgeExecutionResult> {
  const samplePayload =
    targetApp === 'Zomato'
      ? 'Masala Dosa'
      : targetApp === 'Ola'
        ? 'Airport Terminal'
        : 'AI Memory Pass Android OS Bridge check';

  const registryEntry = APP_BY_NAME[targetApp];
  const targets = resolveAppDispatchTargets(targetApp, samplePayload);
  const sampleAction: AgentAction = {
    id: `selftest_${Date.now()}`,
    app: targetApp,
    category: registryEntry.category,
    actionType: 'safe_bridge_test',
    title: `Safe OS Bridge Test (${targetApp})`,
    target: targetApp === 'WhatsApp' ? 'Test Contact' : 'Search / Booking Screen',
    payload: samplePayload,
    packageName: targets.packageName,
    uriScheme: targets.webUrl,
    nativeUriScheme: targets.nativeUri,
    webFallbackUrl: targets.webUrl,
    riskLevel: 'high',
    requiresCheckoutStop: registryEntry.requiresCheckoutStop,
    steps: [
      `Open ${targetApp} via 3-Layer API-Free OS Bridge`,
      'Copy sample query to clipboard',
      'Stop safely before any submit or payment action',
    ],
    status: 'running',
  };

  return executeAndroidOSAction(sampleAction, {
    launch_app: true,
    accessibility_input: false,
    auto_submit: false,
    clipboard_handoff: true,
    deliver_result: false,
  });
}

export function openPlayStoreForApp(packageName: string): void {
  if (typeof window !== 'undefined' && window.AndroidOSBridge?.openPlayStoreUpdate) {
    window.AndroidOSBridge.openPlayStoreUpdate(packageName);
    return;
  }
  const url = packageName
    ? `https://play.google.com/store/apps/details?id=${encodeURIComponent(packageName)}`
    : 'https://play.google.com/store';
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function subscribeNativeAgentEvents(
  handler: (event: NativeAndroidBridgeEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__onMemoryPassAgentEvent = handler;
  return () => {
    if (window.__onMemoryPassAgentEvent === handler) {
      delete window.__onMemoryPassAgentEvent;
    }
  };
}

export interface BridgeExecutionResult {
  ok: boolean;
  channel: 'android_apk_bridge' | 'os_deep_link';
  launchedUri: string;
  nativeUri: string;
  webFallbackUrl: string;
  packageName: string;
  accessibilityActive: boolean;
  requiresExternalApiKey: false;
  note: string;
}

/**
 * Executes an approved action through our 3-Layer API-Free OS Automation Architecture:
 * Layer 1: Native Android Accessibility Bridge (AndroidOSBridge.kt + MemoryPassAccessibilityService.kt)
 * Layer 2: Universal Deep Links, Android Intent URLs & Clipboard Handoff (os_deep_link)
 * Layer 3: Dynamic 58-App Registry with ZERO external third-party API keys
 */
export async function executeAndroidOSAction(
  action: AgentAction,
  grantedPermissions?: Record<string, boolean>,
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish' = 'hinglish'
): Promise<BridgeExecutionResult> {
  const registryEntry = APP_BY_NAME[action.app] || APP_BY_NAME.Chrome;
  const targets = resolveAppDispatchTargets(action.app, action.payload, action.target);
  const packageName = action.packageName || targets.packageName;
  const nativeUri = action.nativeUriScheme?.trim() || targets.nativeUri;
  const webFallbackUrl = action.webFallbackUrl?.trim() || targets.webUrl;
  const resolvedPrimaryUri =
    action.app === 'Lovable'
      ? webFallbackUrl
      : action.uriScheme && action.uriScheme.trim().length > 0
        ? action.uriScheme
        : webFallbackUrl;

  const allowClipboard = grantedPermissions?.clipboard_handoff ?? true;
  const allowLaunch = grantedPermissions?.launch_app ?? true;
  const allowAutoSubmit = grantedPermissions?.auto_submit ?? true;
  const allowAccessibilityInput = grantedPermissions?.accessibility_input ?? true;
  const allowDeliverResult =
    grantedPermissions?.deliver_result ?? Boolean(action.deliverResultInApp);

  if (allowClipboard && action.payload.trim()) {
    try {
      if (window.AndroidOSBridge?.copyToClipboard) {
        window.AndroidOSBridge.copyToClipboard(action.payload);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(action.payload);
      }
    } catch {
      // Clipboard write may require focus; non-fatal
    }
  }

  if (!allowLaunch) {
    return {
      ok: true,
      channel: 'os_deep_link',
      launchedUri: webFallbackUrl,
      nativeUri,
      webFallbackUrl,
      packageName,
      accessibilityActive: false,
      requiresExternalApiKey: false,
      note: `Executed API-free workflow without launching external ${action.app} window (Launch permission unchecked).`,
    };
  }

  // LAYER 1: Native Android APK WebView Bridge (AndroidOSBridge.kt + MemoryPassAccessibilityService.kt)
  if (typeof window !== 'undefined' && window.AndroidOSBridge?.executeAction) {
    try {
      const buttonCandidates =
        action.buttonCandidates && action.buttonCandidates.length > 0
          ? action.buttonCandidates
          : registryEntry.defaultButtons;

      const raw = window.AndroidOSBridge.executeAction(
        JSON.stringify({
          actionId: action.id,
          app: action.app,
          packageName,
          nativeUriScheme: nativeUri,
          uriScheme: resolvedPrimaryUri,
          webFallbackUrl,
          payload: allowAccessibilityInput ? action.payload : '',
          target: action.target,
          actionType: action.actionType,
          autoSubmit: allowAutoSubmit,
          stopBeforePayment: Boolean(
            action.requiresCheckoutStop || registryEntry.requiresCheckoutStop
          ),
          buttonCandidates,
          returnResultToApp: allowDeliverResult,
          voiceLanguage,
        })
      );
      const parsed = JSON.parse(raw) as {
        ok?: boolean;
        error?: string;
        accessibilityActive?: boolean;
      };
      if (!parsed.ok) {
        return {
          ok: false,
          channel: 'android_apk_bridge',
          launchedUri: nativeUri || resolvedPrimaryUri,
          nativeUri,
          webFallbackUrl,
          packageName,
          accessibilityActive: Boolean(parsed.accessibilityActive),
          requiresExternalApiKey: false,
          note: parsed.error || `Failed to launch ${action.app} (${packageName}).`,
        };
      }
      return {
        ok: true,
        channel: 'android_apk_bridge',
        launchedUri: nativeUri || resolvedPrimaryUri,
        nativeUri,
        webFallbackUrl,
        packageName,
        accessibilityActive: Boolean(parsed.accessibilityActive),
        requiresExternalApiKey: false,
        note: parsed.accessibilityActive
          ? `Entered ${action.app} via Native Accessibility Bridge (Auto-Input & Tap active, 0 API keys needed).`
          : `Opened ${action.app} via Android Intent. Enable Accessibility Service in Settings for hands-free clicking inside the app.`,
      };
    } catch (err) {
      return {
        ok: false,
        channel: 'android_apk_bridge',
        launchedUri: webFallbackUrl,
        nativeUri,
        webFallbackUrl,
        packageName,
        accessibilityActive: false,
        requiresExternalApiKey: false,
        note: err instanceof Error ? err.message : 'Native bridge invocation failed.',
      };
    }
  }

  // LAYER 2: Universal Deep Links, Android Intent URLs & Clipboard Handoff (Zero API Keys)
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroidBrowser = /Android/i.test(ua);
  const isIosBrowser = /iPhone|iPad|iPod/i.test(ua);

  let dispatchUrl = webFallbackUrl;
  if (isAndroidBrowser && action.app !== 'Lovable' && action.app !== 'Chrome') {
    // On Android Chrome / Vivo Browser, Android Intent URI launches the installed app directly
    // and automatically falls back to S.browser_fallback_url if the app isn't installed.
    dispatchUrl = targets.androidIntentUrl || resolvedPrimaryUri;
  } else if (isIosBrowser && nativeUri && /^(whatsapp:|upi:|mailto:|tel:|geo:)/i.test(nativeUri)) {
    dispatchUrl = nativeUri;
  } else {
    dispatchUrl = resolvedPrimaryUri;
  }

  const link = document.createElement('a');
  link.href = dispatchUrl;
  if (!dispatchUrl.startsWith('intent://') && !dispatchUrl.startsWith('upi://')) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return {
    ok: true,
    channel: 'os_deep_link',
    launchedUri: dispatchUrl,
    nativeUri,
    webFallbackUrl,
    packageName,
    accessibilityActive: false,
    requiresExternalApiKey: false,
    note:
      action.app === 'Lovable'
        ? `Opened Lovable with auto-submit prompt & copied prompt to clipboard. Building live preview here as well.`
        : isAndroidBrowser
          ? `Launched ${action.app} via Android Deep Link Intent (${registryEntry.nativeScheme}) & copied payload to clipboard (API-free).`
          : `Opened ${action.app} via Universal Deep Link & copied payload to clipboard (API-free).`,
  };
}

export type UpiAppId = 'chooser' | 'gpay' | 'phonepe' | 'paytm' | 'bhim';

export const UPI_APP_OPTIONS: Array<{
  id: UpiAppId;
  label: string;
  packageName: string;
  iosScheme?: string;
}> = [
  { id: 'chooser', label: 'Any UPI App', packageName: '' },
  {
    id: 'gpay',
    label: 'Google Pay',
    packageName: 'com.google.android.apps.nbu.paisa.user',
    iosScheme: 'tez://upi/pay',
  },
  {
    id: 'phonepe',
    label: 'PhonePe',
    packageName: 'com.phonepe.app',
    iosScheme: 'phonepe://pay',
  },
  {
    id: 'paytm',
    label: 'Paytm',
    packageName: 'net.one97.paytm',
    iosScheme: 'paytmmp://pay',
  },
  {
    id: 'bhim',
    label: 'BHIM',
    packageName: 'in.org.npci.upiapp',
  },
];

export function buildUpiPaymentUri(params: {
  vpa: string;
  merchantName: string;
  amountInr: number;
  transactionNote: string;
  transactionRef?: string;
}): string {
  const qs = new URLSearchParams({
    pa: params.vpa,
    pn: params.merchantName,
    am: params.amountInr.toFixed(2),
    cu: 'INR',
  });
  if (params.transactionNote.trim()) {
    qs.set('tn', params.transactionNote.trim());
  }
  if (params.transactionRef?.trim()) {
    qs.set('tr', params.transactionRef.trim());
  }
  return `upi://pay?${qs.toString()}`;
}

export function launchUpiIntent(
  upiUri: string,
  preferredApp: UpiAppId = 'chooser'
): { launched: boolean; isMobileDevice: boolean; error?: string } {
  if (typeof window === 'undefined') {
    return { launched: false, isMobileDevice: false, error: 'Window unavailable.' };
  }
  const cleanUri = upiUri.trim();
  if (!/^upi:\/\/pay\?/i.test(cleanUri)) {
    return { launched: false, isMobileDevice: false, error: 'Invalid UPI payment URI.' };
  }

  const appMeta = UPI_APP_OPTIONS.find((item) => item.id === preferredApp) || UPI_APP_OPTIONS[0];
  const ua = navigator.userAgent || '';
  const isNativeApk = Boolean(window.AndroidOSBridge?.isNativeBridgeAvailable?.());
  const isAndroid = /Android/i.test(ua);
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isAndroidOrMobile = isAndroid || isIos || isNativeApk || Capacitor.isNativePlatform();

  // 1. Installed Android APK bridge: invoke native ACTION_VIEW / createChooser directly
  if (isNativeApk && typeof window.AndroidOSBridge?.launchUpiPayment === 'function') {
    try {
      const rawResult = window.AndroidOSBridge.launchUpiPayment(cleanUri, appMeta.packageName);
      const parsed = JSON.parse(rawResult) as { ok?: boolean; error?: string };
      if (!parsed.ok) {
        return {
          launched: false,
          isMobileDevice: true,
          error: parsed.error || `Unable to launch ${appMeta.label}.`,
        };
      }
      return { launched: true, isMobileDevice: true };
    } catch {
      // Fall through to link dispatch if bridge JSON parsing fails
    }
  }

  if (!isAndroidOrMobile) {
    // Desktop browser cannot invoke Android UPI apps directly; guide user to QR scanner cleanly
    return {
      launched: true,
      isMobileDevice: false,
    };
  }

  // 2. Android / iOS mobile web deep link / intent dispatch
  let dispatchUri = cleanUri;
  const queryPart = cleanUri.replace(/^upi:\/\/pay\?/i, '');
  if (isAndroid && appMeta.packageName) {
    dispatchUri = `intent://pay?${queryPart}#Intent;scheme=upi;package=${appMeta.packageName};end`;
  } else if (isIos && appMeta.iosScheme) {
    dispatchUri = `${appMeta.iosScheme}?${queryPart}`;
  }

  const anchor = document.createElement('a');
  anchor.href = dispatchUri;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  return {
    launched: true,
    isMobileDevice: true,
  };
}

export function showFloatingHud(appLabel: string, statusText?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const label = statusText ? `${appLabel} · ${statusText}` : appLabel;
    window.AndroidOSBridge?.showFloatingHud?.(label.slice(0, 80));
  } catch {
    // Non-fatal
  }
}

export function hideFloatingHud(): void {
  if (typeof window === 'undefined') return;
  try {
    window.AndroidOSBridge?.hideFloatingHud?.();
  } catch {
    // Non-fatal
  }
}

export type CrossAppStepType =
  | 'scroll_down'
  | 'scroll_up'
  | 'go_back'
  | 'search_query'
  | 'open_reels'
  | 'seek_forward_10s'
  | 'seek_backward_10s'
  | 'tap_target'
  | 'read_screen'
  | 'return_to_host';

export interface CrossAppStepResult {
  ok: boolean;
  channel: 'android_apk_bridge' | 'os_deep_link';
  accessibilityActive: boolean;
  message: string;
  note: string;
  screenText?: string;
}

export interface CrossAppStepOptions {
  appName?: string;
  targetLabel?: string;
  voiceLanguage?: 'en-IN' | 'hi-IN' | 'hinglish';
}

/**
 * Continuous Cross-App Voice-Guided Step Controller
 * Executes interactive steps inside already-open external apps (all 58 hub apps: search, click/tap,
 * scroll, go back, Reels, seek +10s/-10s, read screen) via Android Accessibility Bridge,
 * or falls back gracefully with honest feedback in Web/PWA.
 */
export function executeCrossAppStep(
  stepTypeOrParams:
    | CrossAppStepType
    | (CrossAppStepOptions & { stepType: CrossAppStepType }),
  options?: CrossAppStepOptions
): CrossAppStepResult {
  const stepType: CrossAppStepType =
    typeof stepTypeOrParams === 'string'
      ? stepTypeOrParams
      : stepTypeOrParams.stepType;
  const resolvedOpts: CrossAppStepOptions =
    typeof stepTypeOrParams === 'string'
      ? options ?? {}
      : stepTypeOrParams;

  const voiceLanguage = resolvedOpts.voiceLanguage || 'hinglish';
  const appName = (resolvedOpts.appName || '').trim();
  const matchedEntry = appName
    ? APP_BY_NAME[appName as TargetApp] ||
      Object.values(APP_BY_NAME).find(
        (e) => e.name.toLowerCase() === appName.toLowerCase()
      )
    : undefined;
  const packageName = matchedEntry?.packageName || '';

  if (typeof window !== 'undefined' && window.AndroidOSBridge?.executeInteractiveStep) {
    try {
      const raw = window.AndroidOSBridge.executeInteractiveStep(
        JSON.stringify({
          stepType,
          appName: matchedEntry?.name || appName,
          packageName,
          targetLabel: resolvedOpts.targetLabel || '',
          voiceLanguage,
        })
      );
      const parsed = JSON.parse(raw) as {
        ok?: boolean;
        accessibilityActive?: boolean;
        message?: string;
      };
      const resolvedMsg =
        parsed.message ||
        `Step ${stepType} dispatched inside ${matchedEntry?.name || appName || 'current app'}.`;
      return {
        ok: Boolean(parsed.ok),
        channel: 'android_apk_bridge',
        accessibilityActive: Boolean(parsed.accessibilityActive),
        message: resolvedMsg,
        note: resolvedMsg,
        ...(stepType === 'read_screen' && parsed.ok && parsed.message
          ? { screenText: parsed.message }
          : {}),
      };
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Native step execution failed.';
      return {
        ok: false,
        channel: 'android_apk_bridge',
        accessibilityActive: false,
        message: errMsg,
        note: errMsg,
      };
    }
  }

  // Web / PWA Graceful Deep-Link Fallback
  if (stepType === 'open_reels') {
    const a = document.createElement('a');
    a.href = 'https://www.instagram.com/reels/';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    const msg =
      voiceLanguage === 'hi-IN'
        ? 'मैं Instagram Reels खोल रहा हूँ। दूसरे ऐप्स के अंदर क्लिक/स्क्रॉल कंट्रोल के लिए Android APK में Accessibility ON करें।'
        : voiceLanguage === 'en-IN'
          ? 'Opening Instagram Reels via deep link. Install the Android APK with Accessibility ON for full hands-free tapping and scrolling.'
          : 'Instagram Reels open kar diya hai. Full hands-free screen tap & scroll control ke liye Android APK mein Accessibility Bridge ON karein.';
    return {
      ok: true,
      channel: 'os_deep_link',
      accessibilityActive: false,
      message: msg,
      note: msg,
    };
  }

  if (stepType === 'search_query' && matchedEntry && resolvedOpts.targetLabel?.trim()) {
    const queryText = resolvedOpts.targetLabel.trim();
    const targets = resolveAppDispatchTargets(matchedEntry.name, queryText);
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const dispatchUrl = /Android/i.test(ua) && matchedEntry.name !== 'Chrome'
      ? targets.androidIntentUrl || targets.webUrl
      : targets.webUrl;
    const a = document.createElement('a');
    a.href = dispatchUrl;
    if (!dispatchUrl.startsWith('intent://')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    document.body.appendChild(a);
    a.click();
    a.remove();
    const msg =
      voiceLanguage === 'hi-IN'
        ? `मैं ${matchedEntry.name} में "${queryText}" का लिंक खोल रहा हूँ, लेकिन ब्राउज़र दूसरे ऐप के अंदर खुद टाइप/क्लिक नहीं कर सकता — इसके लिए Android APK + Accessibility ON होना ज़रूरी है।`
        : voiceLanguage === 'en-IN'
          ? `Opened ${matchedEntry.name} deep link for "${queryText}". Browser mode cannot automate taps inside external apps—use the Android APK with Accessibility enabled for in-app control.`
          : `${matchedEntry.name} mein "${queryText}" ka deep link khol raha hoon, lekin browser mode doosre app ke andar tap/type nahi kar sakta — uske liye Android APK + Accessibility ON karein.`;
    return {
      ok: true,
      channel: 'os_deep_link',
      accessibilityActive: false,
      message: msg,
      note: msg,
    };
  }

  const label = resolvedOpts.targetLabel ? ` (${resolvedOpts.targetLabel})` : '';
  const targetAppLabel = matchedEntry?.name || appName || 'external app';
  const fallbackMsg =
    voiceLanguage === 'hi-IN'
      ? `मैं यह नहीं कर पा रहा हूँ — कारण: अभी आप ब्राउज़र मोड में हैं, जो "${targetAppLabel}" की स्क्रीन पर "${stepType}"${label} नहीं कर सकता। पूरे 58 ऐप्स के अंदर सर्च, क्लिक और स्क्रॉल चलाने के लिए Android APK इंस्टॉल करके Accessibility Service ON करें।`
      : voiceLanguage === 'en-IN'
        ? `I cannot perform "${stepType}"${label} inside "${targetAppLabel}" right now — Reason: Browser mode blocks cross-app screen control. Please install the Android APK and enable the Accessibility Service.`
        : `Main yeh nahi kar pa raha hoon — Kaaran: Abhi aap browser mode mein hain, jo "${targetAppLabel}" ke andar "${stepType}"${label} nahi kar sakta. Installed Android APK mein Accessibility ON karne par yeh sabhi 58 apps mein chalega.`;

  return {
    ok: false,
    channel: 'os_deep_link',
    accessibilityActive: false,
    message: fallbackMsg,
    note: fallbackMsg,
  };
}



