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
    subtitle: 'Free Hinglish AI chat, Auto-Hisab ₹ ledger, notes & voice alarms',
    features: [
      'Free daily & monthly AI message quota',
      'Hinglish, Hindi & English Voice Chat',
      'Auto-Hisab (₹ Expense & Income Ledger)',
      'Personal Cloud Notes & Code Vault',
      'Proactive Voice Alarms & Reminders',
      'Activity & Payment History Ledger',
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
    subtitle: '100 monthly messages with Deep Reasoning & Live Voice Mode',
    features: [
      '100 AI messages per month',
      'Faster Gemini 4 Flash intelligence',
      'Live Voice Mode with 12 Natural Voices',
      'Deep Reasoning for complex questions',
      'Unlimited Auto-Hisab & Cloud Notes',
      'Priority response & extended history',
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
    subtitle: '250 monthly messages with maximum reasoning depth & priority speed',
    highlighted: true,
    features: [
      '250 AI messages per month',
      'All Pro features included',
      'Deep Reasoning for coding & analysis',
      'Higher daily & monthly token capacity',
      'Complete Voice & Cloud Memory suite',
      'Priority support',
    ],
  },
};

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  voiceLanguage: 'hinglish',
  preferredVoice: DEFAULT_VOICE_ID,
  securityShieldAlwaysOn: true,
  callSecretaryEnabled: false,
  enabledApps: buildDefaultEnabledApps(),
};
