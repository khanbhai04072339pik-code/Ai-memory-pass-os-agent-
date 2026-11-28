import { buildDefaultEnabledApps } from './appRegistry';
import { DEFAULT_VOICE_ID } from './voiceRegistry';
import type { AgentSettings, PlanTier } from '../types';

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  priceInr: number;
  priceLabel: string;
  modelId: string;
  modelDisplayName: string;
  subtitle: string;
  highlighted?: boolean;
  features: string[];
}

export const PLAN_CATALOG: Record<PlanTier, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free Tier',
    priceInr: 0,
    priceLabel: '₹0',
    modelId: 'gemini-3.1-flash-lite',
    modelDisplayName: 'Gemini Flash Lite',
    subtitle: 'Clean cloud memory & starter commands',
    features: [
      'Real-time Firestore sync across devices',
      'Gemini Flash Lite multi-lingual reasoning',
      'Auto-Hisab ledger & Personal Notes',
      'Human-in-the-Loop Security Shield',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro Plan',
    priceInr: 299,
    priceLabel: '₹299',
    modelId: 'gemini-4-hydrogen',
    modelDisplayName: 'Gemini 4 Flash',
    subtitle: 'Fast autonomous actions & Firebase Storage vaults',
    features: [
      'Gemini 4 Flash model routing with tool calling',
      'Android OS Bridge & deep-link automation',
      'Firebase Storage Code & Media Vault uploads',
      'Multi-lingual Hindi, English & Hinglish Voice',
    ],
  },
  ultra: {
    id: 'ultra',
    name: 'Ultra Pro Plan',
    priceInr: 399,
    priceLabel: '₹399',
    modelId: 'gemini-4-hydrogen-xhigh',
    modelDisplayName: 'Gemini 4 Pro Reasoning',
    subtitle: 'Maximum reasoning depth & full OS agent priority',
    highlighted: true,
    features: [
      'Deep reasoning Gemini 4 Pro routing (XHIGH thinking)',
      'Universal 58-app Accessibility Service & Intent hub',
      'Unlimited Auto-Hisab, Code Vault & Media Storage sync',
      'Priority Security Shield & Pre-Payment Checkout Guard',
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
