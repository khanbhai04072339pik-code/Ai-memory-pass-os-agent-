import { buildDefaultEnabledApps } from './appRegistry';
import type {
  AiBehaviorSettingsConfig,
  AppMasterSwitchesConfig,
  BroadcastAlertConfig,
  FeatureKillSwitchConfig,
  GlobalKillSwitchConfig,
  PaymentSettingsConfig,
  PopupBannerConfig,
  PricingSettingsConfig,
  QuotaSettingsConfig,
} from '../types';

export const SUPER_ADMIN_EMAIL = 'khanbhai04072339pik@gmail.com';

export function isSuperAdminUser(
  email?: string | null,
  emailVerified?: boolean
): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettingsConfig = {
  upiVpa: '9580065311@ptyes',
  merchantName: 'Zeeshan',
  proPriceInr: 399,
  ultraPriceInr: 599,
  paymentsEnabled: true,
  qrMode: 'dynamic',
  customQrUrl: '',
  customQrStoragePath: '',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_PRICING_SETTINGS: PricingSettingsConfig = {
  proPriceInr: 399,
  ultraPriceInr: 599,
  proSubtitle: '100 AI messages/month with expanded automation & Hindi voice status',
  ultraSubtitle: '250 AI messages/month with priority processing & full agent capacity',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_QUOTA_SETTINGS: QuotaSettingsConfig = {
  enforced: true,
  limitScope: 'daily',
  freeLimit: 10,
  proLimit: 100,
  ultraLimit: 250,
  freeDailyLimit: 10,
  freeMonthlyLimit: 100,
  proMonthlyLimit: 100,
  ultraMonthlyLimit: 250,
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_APP_MASTER_SWITCHES: AppMasterSwitchesConfig = {
  apps: buildDefaultEnabledApps(),
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_BROADCAST_ALERT: BroadcastAlertConfig = {
  active: false,
  title: '',
  message: '',
  severity: 'info',
  audience: 'all',
  startDate: '',
  endDate: '',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_FEATURE_KILL_SWITCH: FeatureKillSwitchConfig = {
  liveVoiceMode: true,
  appAutomation58: true,
  callSecretary: true,
  voiceAlarms: true,
  codeVault: true,
  mediaVault: true,
  autoHisab: true,
  lastActionReason: '',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_GLOBAL_KILL_SWITCH: GlobalKillSwitchConfig = {
  appShutdown: false,
  shutdownTitle: 'App Temporarily Paused',
  shutdownMessage:
    'AI Memory Pass is temporarily paused for maintenance by the Founder. Access will resume shortly.',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_AI_BEHAVIOR_SETTINGS: AiBehaviorSettingsConfig = {
  tonePreset: 'balanced',
  systemPromptOverride: '',
  responseLength: 'balanced',
  enforceLanguage: 'auto',
  hindiVoiceEnabled: true,
  statusAnnouncementsEnabled: true,
  customErrorMessage: '',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_POPUP_BANNER: PopupBannerConfig = {
  active: false,
  title: '',
  message: '',
  imageUrl: '',
  imageStoragePath: '',
  ctaLabel: '',
  ctaUrl: '',
  audience: 'all',
  startDate: '',
  endDate: '',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};
