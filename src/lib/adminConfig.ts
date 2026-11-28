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
  proPriceInr: 299,
  ultraPriceInr: 399,
  paymentsEnabled: true,
  qrMode: 'dynamic',
  customQrUrl: '',
  customQrStoragePath: '',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_PRICING_SETTINGS: PricingSettingsConfig = {
  proPriceInr: 299,
  ultraPriceInr: 399,
  proSubtitle: 'Fast autonomous actions & Firebase Storage vaults',
  ultraSubtitle: 'Maximum reasoning depth & full OS agent priority',
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};

export const DEFAULT_QUOTA_SETTINGS: QuotaSettingsConfig = {
  enforced: false,
  limitScope: 'daily',
  freeLimit: 10,
  proLimit: 50,
  ultraLimit: 250,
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
  updatedBy: SUPER_ADMIN_EMAIL,
  updatedAt: 0,
};
