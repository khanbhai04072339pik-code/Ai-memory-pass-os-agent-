import { buildDefaultEnabledApps } from './appRegistry.ts';
import { DEFAULT_VOICE_ID } from './voiceRegistry.ts';
import type { AgentSettings, PlanTier } from '../types.ts';

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  priceInr: number;
  priceLabel: string;
  billingCycleLabel: string;
  monthlyMessageQuota: number | null;
  modelId: string;
  modelDisplayName: string;
  subtitle: string;
  highlighted?: boolean;
  features: string[];
}

export const PERMANENT_PLAN_PRICES_INR = {
  free: 0,
  pro: 399,
  ultra: 599,
} as const;

export const PERMANENT_PAID_MONTHLY_QUOTAS = {
  pro: 100,
  ultra: 250,
} as const;

export const SUBSCRIPTION_BILLING_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

export const PLAN_CATALOG: Record<PlanTier, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free Plan',
    priceInr: 0,
    priceLabel: '₹0',
    billingCycleLabel: 'Always free · No expiry',
    monthlyMessageQuota: null,
    modelId: 'gemini-3.1-flash-lite',
    modelDisplayName: 'Gemini Flash Lite',
    subtitle: 'Permanently free starter AI memory, notes & voice commands',
    features: [
      'Fixed daily & monthly AI message quota',
      'Basic Personal Memory',
      'Basic Notes and Daily Records',
      'Basic Alarm and Reminders',
      'Limited Voice Commands',
      'Limited App Automation',
      'Basic Task History',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro Plan',
    priceInr: 399,
    priceLabel: '₹399',
    billingCycleLabel: '/month · 100 AI messages',
    monthlyMessageQuota: 100,
    modelId: 'gemini-4-hydrogen',
    modelDisplayName: 'Gemini 4 Flash',
    subtitle: '100 AI messages/month with expanded automation & Hindi voice status',
    features: [
      '100 AI messages per month',
      'Extended Personal Memory',
      'More Voice Commands',
      'Expanded App Automation',
      'Live Hindi Voice Status',
      'Daily Expense and Transaction Records',
      'More Reminders and Alarms',
      'Extended Task History',
      'Priority Support',
    ],
  },
  ultra: {
    id: 'ultra',
    name: 'Ultra Pro Plan',
    priceInr: 599,
    priceLabel: '₹599',
    billingCycleLabel: '/month · 250 AI messages',
    monthlyMessageQuota: 250,
    modelId: 'gemini-4-hydrogen-xhigh',
    modelDisplayName: 'Gemini 4 Pro Reasoning',
    subtitle: '250 AI messages/month with priority processing & full agent capacity',
    highlighted: true,
    features: [
      '250 AI messages per month',
      'All Pro features included',
      'Advanced Personal Memory',
      'Higher Automation Capacity',
      'More Voice Interactions',
      'Advanced Daily Records and Reports',
      'Extended Task History',
      'Priority Processing',
      'Advanced Agent Features',
      'Priority Support',
    ],
  },
};

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  voiceLanguage: 'hinglish',
  preferredVoice: DEFAULT_VOICE_ID,
  securityShieldAlwaysOn: true,
  callSecretaryEnabled: true,
  enabledApps: buildDefaultEnabledApps(),
};
