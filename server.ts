import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type FunctionDeclaration,
} from '@google/genai';

import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  APP_BY_NAME,
  UNIVERSAL_APP_REGISTRY,
  normalizeAppName,
  resolveAppDispatchTargets,
} from './src/lib/appRegistry.ts';
import { cleanTextForSpeech, getVoiceById } from './src/lib/voiceRegistry.ts';
import {
  PLAN_CATALOG,
  PERMANENT_PLAN_PRICES_INR,
  SUBSCRIPTION_BILLING_PERIOD_MS,
} from './src/lib/plans.ts';
import {
  appendSubscriptionHistoryViaRest,
  buildSubscriptionSnapshot,
  checkAndConsumeSubscriptionQuota,
  commitFirestoreUserFieldsViaRest,
  createDefaultServerQuotaPolicy,
  fetchFirestoreUserSubscriptionViaRest,
  fetchQuotaPolicyFromFirestoreViaRest,
  loadSubscriptionStore,
  normalizeServerQuotaPolicy,
  reconcileUsageCounters,
  resolveCycleUsageKey,
  resolveEffectiveSubscription,
  saveSubscriptionStore,
  syncExpiredPlanToFreeViaRest,
  syncUsageToFirestoreViaRest,
  type ServerQuotaPolicy,
} from './server/subscriptionService.ts';
import { ALL_TARGET_APPS, type TargetApp } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveFirebaseConfigMeta(): { projectId: string; databaseId: string } {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      return {
        projectId:
          parsed.projectId ||
          process.env.FIREBASE_PROJECT_ID ||
          process.env.GOOGLE_CLOUD_PROJECT ||
          'practical-starlight-s7cdj',
        databaseId: parsed.firestoreDatabaseId || '(default)',
      };
    }
  } catch {
    // Fallback to env vars below
  }
  return {
    projectId:
      process.env.FIREBASE_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      'practical-starlight-s7cdj',
    databaseId: '(default)',
  };
}

const { projectId: FIREBASE_PROJECT_ID, databaseId: FIREBASE_DATABASE_ID } =
  resolveFirebaseConfigMeta();
const firebaseAdminApp =
  getApps().length > 0
    ? getApp()
    : initializeApp({ projectId: FIREBASE_PROJECT_ID });

function resolvePublicFirebaseWebConfig(): Record<string, string> {
  const pickPublicFields = (src: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const key of ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId']) {
      const val = src[key];
      if (typeof val === 'string' && val.trim()) {
        out[key] = val.trim();
      }
    }
    return out;
  };
  const envCfg = (
    process.env.VITE_FIREBASE_CONFIG ||
    process.env.FIREBASE_WEB_CONFIG ||
    ''
  ).trim();
  if (envCfg.startsWith('{')) {
    try {
      const parsed = JSON.parse(envCfg) as Record<string, unknown>;
      const picked = pickPublicFields(parsed);
      if (picked.apiKey && picked.projectId) return picked;
    } catch {
      // Fallback to firebase-applet-config.json
    }
  }
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<string, unknown>;
      return pickPublicFields(parsed);
    }
  } catch {
    // Ignore
  }
  return {
    projectId: FIREBASE_PROJECT_ID,
    authDomain: `${FIREBASE_PROJECT_ID}.firebaseapp.com`,
  };
}

const PUBLIC_FIREBASE_WEB_CONFIG = resolvePublicFirebaseWebConfig();

function buildAllowedCorsOrigins(): Set<string> {
  const allowed = new Set<string>([
    'https://localhost',
    'http://localhost',
    'http://localhost:3000',
    'https://localhost:3000',
    'capacitor://localhost',
  ]);
  const rawExtras = [
    process.env.APP_URL || '',
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ];
  for (const item of rawExtras) {
    const clean = item.trim().replace(/\/+$/, '');
    if (clean && /^https?:\/\//i.test(clean)) {
      allowed.add(clean);
    }
  }
  return allowed;
}

const ALLOWED_CORS_ORIGINS = buildAllowedCorsOrigins();

function isCorsOriginAllowed(origin: string): boolean {
  const clean = origin.trim().replace(/\/+$/, '');
  if (ALLOWED_CORS_ORIGINS.has(clean)) return true;
  // Allow AI Studio Cloud Run preview/deployed *.run.app, Netlify sites/previews *.netlify.app, and localhost ports
  if (/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(clean)) return true;
  if (/^https:\/\/[a-z0-9-]+(?:--[a-z0-9-]+)?\.netlify\.app$/i.test(clean)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return true;
  return false;
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isCorsOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,Accept');
  }
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

app.use(express.json({ limit: '10mb' }));
app.use(
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      if (req.path.startsWith('/api')) {
        return res.status(400).json({ error: 'Invalid JSON payload sent to server.' });
      }
    }
    return next(err);
  }
);

const ALLOWED_APPS = ALL_TARGET_APPS;
type AllowedApp = TargetApp;
type PlanTier = 'free' | 'pro' | 'ultra';

const PACKAGE_BY_APP: Record<AllowedApp, string> = Object.fromEntries(
  UNIVERSAL_APP_REGISTRY.map((a) => [a.name, a.packageName])
) as Record<AllowedApp, string>;

const PLAN_PRICING_PAISE: Record<'pro' | 'ultra', { amountPaise: number; amountInr: number; modelId: string }> = {
  pro: { amountPaise: 39900, amountInr: PERMANENT_PLAN_PRICES_INR.pro, modelId: PLAN_CATALOG.pro.modelId },
  ultra: { amountPaise: 59900, amountInr: PERMANENT_PLAN_PRICES_INR.ultra, modelId: PLAN_CATALOG.ultra.modelId },
};

let liveQuotaConfig: ServerQuotaPolicy = createDefaultServerQuotaPolicy();
const subscriptionUsageStore = loadSubscriptionStore();

type AiTonePreset =
  | 'balanced'
  | 'hinglish_friendly'
  | 'executive_concise'
  | 'technical_expert'
  | 'formal_polite';

interface ServerAiBehaviorConfig {
  tonePreset: AiTonePreset;
  systemPromptOverride: string;
  responseLength: 'concise' | 'balanced' | 'detailed';
  enforceLanguage: 'auto' | 'en-IN' | 'hi-IN' | 'hinglish';
  hindiVoiceEnabled: boolean;
  statusAnnouncementsEnabled: boolean;
  customErrorMessage: string;
  updatedAt: number;
}

let liveAiBehaviorConfig: ServerAiBehaviorConfig = {
  tonePreset: 'balanced',
  systemPromptOverride: '',
  responseLength: 'balanced',
  enforceLanguage: 'auto',
  hindiVoiceEnabled: true,
  statusAnnouncementsEnabled: true,
  customErrorMessage: '',
  updatedAt: 0,
};

interface ServerGlobalKillSwitchConfig {
  appShutdown: boolean;
  shutdownTitle: string;
  shutdownMessage: string;
  updatedBy: string;
  updatedAt: number;
}

interface ServerFeatureKillSwitchConfig {
  liveVoiceMode: boolean;
  appAutomation58: boolean;
  callSecretary: boolean;
  voiceAlarms: boolean;
  codeVault: boolean;
  mediaVault: boolean;
  autoHisab: boolean;
  updatedAt: number;
}

let liveGlobalKillSwitch: ServerGlobalKillSwitchConfig = {
  appShutdown: false,
  shutdownTitle: 'App Temporarily Paused',
  shutdownMessage:
    'AI Memory Pass is temporarily paused for maintenance by the Founder. Access will resume shortly.',
  updatedBy: 'khanbhai04072339pik@gmail.com',
  updatedAt: 0,
};

let liveFeatureKillSwitch: ServerFeatureKillSwitchConfig = {
  liveVoiceMode: true,
  appAutomation58: true,
  callSecretary: true,
  voiceAlarms: true,
  codeVault: true,
  mediaVault: true,
  autoHisab: true,
  updatedAt: 0,
};

interface TerminatedSessionRecord {
  terminatedAt: number;
  terminatedBy: string;
}

let terminatedSessions: Record<string, TerminatedSessionRecord> = {};

interface ServerErrorLogItem {
  id: string;
  timestamp: number;
  route: string;
  statusCode: number;
  message: string;
}

const recentServerErrors: ServerErrorLogItem[] = [];

function sanitizeSensitiveString(input: string): string {
  return input
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 260);
}

function recordServerError(route: string, statusCode: number, err: unknown) {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown server error');
  recentServerErrors.unshift({
    id: `err_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    route,
    statusCode,
    message: sanitizeSensitiveString(raw),
  });
  if (recentServerErrors.length > 40) {
    recentServerErrors.length = 40;
  }
}

const securityTelemetry = {
  failedAdminAuthCount: 0,
  quotaBlockedCount: 0,
  rejectedPaymentCount: 0,
  suspiciousAttemptsCount: 0,
  recentEvents: [] as Array<{
    id: string;
    timestamp: number;
    kind: string;
    detail: string;
    actorOrUid?: string;
  }>,
};

function recordSecurityEvent(kind: string, detail: string, actorOrUid?: string) {
  if (kind === 'admin_auth_denied') securityTelemetry.failedAdminAuthCount += 1;
  if (kind === 'quota_blocked') securityTelemetry.quotaBlockedCount += 1;
  if (kind === 'payment_rejected') securityTelemetry.rejectedPaymentCount += 1;
  if (kind === 'suspicious_activity') securityTelemetry.suspiciousAttemptsCount += 1;
  securityTelemetry.recentEvents.unshift({
    id: `sec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    kind,
    detail: sanitizeSensitiveString(detail),
    ...(actorOrUid ? { actorOrUid: String(actorOrUid).slice(0, 120) } : {}),
  });
  if (securityTelemetry.recentEvents.length > 50) {
    securityTelemetry.recentEvents.length = 50;
  }
}

const ADMIN_RUNTIME_STATE_PATH = path.resolve(__dirname, '.app-killswitch-state.json');

function normalizeAiBehaviorConfig(raw: unknown): ServerAiBehaviorConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const tonePreset: AiTonePreset =
    obj.tonePreset === 'hinglish_friendly' ||
    obj.tonePreset === 'executive_concise' ||
    obj.tonePreset === 'technical_expert' ||
    obj.tonePreset === 'formal_polite'
      ? obj.tonePreset
      : 'balanced';
  const responseLength =
    obj.responseLength === 'concise' || obj.responseLength === 'detailed'
      ? obj.responseLength
      : 'balanced';
  const enforceLanguage =
    obj.enforceLanguage === 'en-IN' ||
    obj.enforceLanguage === 'hi-IN' ||
    obj.enforceLanguage === 'hinglish'
      ? obj.enforceLanguage
      : 'auto';
  return {
    tonePreset,
    systemPromptOverride:
      typeof obj.systemPromptOverride === 'string'
        ? obj.systemPromptOverride.trim().slice(0, 2000)
        : '',
    responseLength,
    enforceLanguage,
    hindiVoiceEnabled: obj.hindiVoiceEnabled !== false,
    statusAnnouncementsEnabled: obj.statusAnnouncementsEnabled !== false,
    customErrorMessage:
      typeof obj.customErrorMessage === 'string'
        ? obj.customErrorMessage.trim().slice(0, 400)
        : '',
    updatedAt: Number(obj.updatedAt) || 0,
  };
}

// #8 Server-Side Unlimited Gemini API Key Vault & Automatic Failover
interface KeySlotInternal {
  id: string;
  label: string;
  source: 'env' | 'admin';
  apiKey: string;
  enabled: boolean;
  status: 'healthy' | 'cooldown' | 'exhausted' | 'unconfigured';
  errorCount: number;
  requestCount: number;
  lastError?: string;
  lastUsedAt?: number;
  cooldownUntil?: number;
}

interface PersistedVaultData {
  activeSlotId: string | null;
  disabledEnvIds: string[];
  adminSlots: Array<{
    id: string;
    label: string;
    encryptedKey: string;
    enabled: boolean;
  }>;
}

const VAULT_FILE_PATH = path.resolve(__dirname, '.gemini-key-vault.json');
const RAW_CUSTOM_VAULT_SECRET = (process.env.KEY_VAULT_SECRET || '').trim();
const HAS_CUSTOM_VAULT_SECRET = Boolean(
  RAW_CUSTOM_VAULT_SECRET && RAW_CUSTOM_VAULT_SECRET !== 'CHANGE_ME_TO_A_STRONG_RANDOM_SECRET'
);
if (!HAS_CUSTOM_VAULT_SECRET) {
  console.warn(
    '[KeyVault] KEY_VAULT_SECRET is not set; using deterministic project-bound cipher key with Firestore encrypted backup.'
  );
}
const VAULT_CIPHER_KEY = crypto.scryptSync(
  HAS_CUSTOM_VAULT_SECRET
    ? RAW_CUSTOM_VAULT_SECRET
    : `amp-vault:${FIREBASE_PROJECT_ID}:${FIREBASE_DATABASE_ID}`,
  'zeeshan-admin-salt-v1',
  32
);

const LEGACY_VAULT_CIPHER_KEYS: Buffer[] = [
  crypto.scryptSync(`ai-memory-pass-vault:${__dirname}`, 'zeeshan-admin-salt-v1', 32),
  crypto.scryptSync('ai-memory-pass-vault:/app/applet', 'zeeshan-admin-salt-v1', 32),
  crypto.scryptSync('ai-memory-pass-vault:/app/applet/dist', 'zeeshan-admin-salt-v1', 32),
];

function encryptVaultSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_CIPHER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function encryptCompactVaultBundle(plaintext: string): string {
  const compressed = zlib.gzipSync(Buffer.from(plaintext, 'utf8'));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_CIPHER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `gzv1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptWithCandidateKey(payload: string, key: Buffer): string {
  if (payload.startsWith('gzv1:')) {
    const [, ivB64, tagB64, dataB64] = payload.split(':');
    if (!ivB64 || !tagB64 || !dataB64) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decryptedGz = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return zlib.gunzipSync(decryptedGz).toString('utf8');
  }
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) return '';
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function decryptVaultSecret(payload: string): string {
  const keys = [VAULT_CIPHER_KEY, ...LEGACY_VAULT_CIPHER_KEYS];
  for (const key of keys) {
    try {
      const result = decryptWithCandidateKey(payload, key);
      if (result) return result;
    } catch {
      // Try next candidate cipher key
    }
  }
  return '';
}

function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean || clean === 'MY_GEMINI_API_KEY') return 'Not configured';
  if (clean.length <= 10) return `${clean.slice(0, 3)}••••`;
  return `${clean.slice(0, 6)}••••••${clean.slice(-4)}`;
}

const keySlots: KeySlotInternal[] = [];
let activeSlotId: string | null = null;
const KEY_COOLDOWN_MS = 90_000;

function refreshKeyCooldowns() {
  const now = Date.now();
  for (const slot of keySlots) {
    if (
      slot.enabled &&
      slot.apiKey &&
      slot.status === 'cooldown' &&
      typeof slot.cooldownUntil === 'number' &&
      now >= slot.cooldownUntil
    ) {
      slot.status = 'healthy';
      slot.cooldownUntil = undefined;
      slot.lastError = undefined;
    }
  }
}

function ensureValidActiveSlotId(): string | null {
  refreshKeyCooldowns();
  const current = keySlots.find((s) => s.id === activeSlotId && s.enabled && Boolean(s.apiKey));
  if (current) return current.id;
  const nextHealthy =
    keySlots.find((s) => s.enabled && Boolean(s.apiKey) && s.status === 'healthy') ||
    keySlots.find((s) => s.enabled && Boolean(s.apiKey) && s.status === 'cooldown') ||
    keySlots.find((s) => s.enabled && Boolean(s.apiKey)) ||
    null;
  activeSlotId = nextHealthy ? nextHealthy.id : null;
  return activeSlotId;
}

function buildPersistedVaultData(): PersistedVaultData {
  return {
    activeSlotId,
    disabledEnvIds: keySlots
      .filter((s) => s.source === 'env' && !s.enabled)
      .map((s) => s.id),
    adminSlots: keySlots
      .filter((s) => s.source === 'admin' && Boolean(s.apiKey))
      .map((s) => ({
        id: s.id,
        label: s.label,
        encryptedKey: encryptVaultSecret(s.apiKey),
        enabled: s.enabled,
      })),
  };
}

function saveKeyVaultToDisk() {
  try {
    const data = buildPersistedVaultData();
    const tmpPath = `${VAULT_FILE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, VAULT_FILE_PATH);
  } catch (err) {
    console.warn('[KeyVault] Failed to persist vault:', err instanceof Error ? err.message : err);
  }
}

function exportEncryptedVaultBackup(): {
  encryptedPayload: string;
  slotCount: number;
  activeSlotId: string;
} {
  const bundle = buildPersistedVaultData();
  const encryptedPayload = encryptCompactVaultBundle(JSON.stringify(bundle));
  return {
    encryptedPayload,
    slotCount: bundle.adminSlots.length,
    activeSlotId: bundle.activeSlotId || '',
  };
}

function restoreEncryptedVaultBackup(encryptedPayload: string): { restoredCount: number } {
  const jsonText = decryptVaultSecret(encryptedPayload);
  if (!jsonText) {
    throw new Error('Could not decrypt cloud Key Vault backup payload.');
  }
  const parsed = JSON.parse(jsonText) as PersistedVaultData;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.adminSlots)) {
    throw new Error('Malformed encrypted Key Vault backup bundle.');
  }

  let restoredCount = 0;
  const disabledSet = new Set(Array.isArray(parsed.disabledEnvIds) ? parsed.disabledEnvIds : []);
  for (const slot of keySlots) {
    if (slot.source === 'env' && slot.apiKey && disabledSet.has(slot.id)) {
      slot.enabled = false;
    }
  }

  for (const saved of parsed.adminSlots) {
    if (!saved || typeof saved.encryptedKey !== 'string') continue;
    const rawKey = decryptVaultSecret(saved.encryptedKey);
    if (!rawKey) continue;
    const exists = keySlots.find((s) => s.id === saved.id || s.apiKey === rawKey);
    if (exists) continue;
    keySlots.push({
      id: typeof saved.id === 'string' && saved.id ? saved.id : `slot_admin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      label: typeof saved.label === 'string' && saved.label ? saved.label.slice(0, 60) : 'Gemini Backup Key',
      source: 'admin',
      apiKey: rawKey,
      enabled: saved.enabled !== false,
      status: 'healthy',
      errorCount: 0,
      requestCount: 0,
    });
    restoredCount += 1;
  }

  if (parsed.activeSlotId && keySlots.some((s) => s.id === parsed.activeSlotId && s.enabled && s.apiKey)) {
    activeSlotId = parsed.activeSlotId;
  } else {
    ensureValidActiveSlotId();
  }
  saveKeyVaultToDisk();
  return { restoredCount };
}

function initKeySlots() {
  if (keySlots.length > 0) return;

  let persisted: PersistedVaultData | null = null;
  try {
    if (fs.existsSync(VAULT_FILE_PATH)) {
      persisted = JSON.parse(fs.readFileSync(VAULT_FILE_PATH, 'utf8')) as PersistedVaultData;
    }
  } catch {
    persisted = null;
  }
  const disabledEnv = new Set(persisted?.disabledEnvIds ?? []);

  const primary = (process.env.GEMINI_API_KEY || '').trim();
  const hasPrimary = Boolean(primary && primary !== 'MY_GEMINI_API_KEY');
  keySlots.push({
    id: 'slot_primary_env',
    label: 'Primary Env Key',
    source: 'env',
    apiKey: hasPrimary ? primary : '',
    enabled: hasPrimary && !disabledEnv.has('slot_primary_env'),
    status: hasPrimary ? 'healthy' : 'unconfigured',
    errorCount: 0,
    requestCount: 0,
  });

  const envBackup1 = (process.env.GEMINI_BACKUP_API_KEY_1 || '').trim();
  if (envBackup1) {
    keySlots.push({
      id: 'slot_backup_env_1',
      label: 'Env Backup Key #1',
      source: 'env',
      apiKey: envBackup1,
      enabled: !disabledEnv.has('slot_backup_env_1'),
      status: 'healthy',
      errorCount: 0,
      requestCount: 0,
    });
  }
  const envBackup2 = (process.env.GEMINI_BACKUP_API_KEY_2 || '').trim();
  if (envBackup2) {
    keySlots.push({
      id: 'slot_backup_env_2',
      label: 'Env Backup Key #2',
      source: 'env',
      apiKey: envBackup2,
      enabled: !disabledEnv.has('slot_backup_env_2'),
      status: 'healthy',
      errorCount: 0,
      requestCount: 0,
    });
  }

  let decryptFailures = 0;
  for (const saved of persisted?.adminSlots ?? []) {
    try {
      const apiKey = decryptVaultSecret(saved.encryptedKey);
      if (!apiKey) {
        decryptFailures += 1;
        continue;
      }
      keySlots.push({
        id: saved.id,
        label: saved.label || 'Gemini Backup Key',
        source: 'admin',
        apiKey,
        enabled: saved.enabled !== false,
        status: 'healthy',
        errorCount: 0,
        requestCount: 0,
      });
    } catch {
      decryptFailures += 1;
    }
  }
  if (decryptFailures > 0) {
    console.warn(`[KeyVault] ${decryptFailures} disk-encrypted key(s) could not be decrypted; cloud Firestore backup will auto-restore if present.`);
  }

  if (persisted?.activeSlotId) {
    activeSlotId = persisted.activeSlotId;
  }
  ensureValidActiveSlotId();
}
initKeySlots();

function syncPrimaryEnvKeySlot() {
  const primary = (process.env.GEMINI_API_KEY || '').trim();
  const hasPrimary = Boolean(primary && primary !== 'MY_GEMINI_API_KEY' && primary !== 'YOUR_API_KEY');
  const slot = keySlots.find((s) => s.id === 'slot_primary_env');
  if (!slot) return;

  if (hasPrimary && slot.apiKey !== primary) {
    const wasUnconfigured = !slot.apiKey || slot.status === 'unconfigured';
    slot.apiKey = primary;
    if (wasUnconfigured) {
      slot.enabled = true;
      slot.status = 'healthy';
      slot.errorCount = 0;
      slot.lastError = undefined;
      slot.cooldownUntil = undefined;
    } else if (slot.status === 'unconfigured') {
      slot.status = 'healthy';
    }
    ensureValidActiveSlotId();
  }
}

function getPublicKeySlots() {
  syncPrimaryEnvKeySlot();
  const currentActiveId = ensureValidActiveSlotId();
  return keySlots.map((slot, index) => ({
    id: slot.id,
    label: slot.label,
    source: slot.source,
    maskedKey: maskApiKey(slot.apiKey),
    enabled: slot.enabled,
    isActive: slot.id === currentActiveId,
    priority: index + 1,
    status: slot.status,
    errorCount: slot.errorCount,
    requestCount: slot.requestCount,
    lastError: slot.lastError,
    lastUsedAt: slot.lastUsedAt,
    cooldownUntil: slot.cooldownUntil,
  }));
}

function getKeyVaultPersistenceInfo() {
  const envSlotsCount = keySlots.filter((s) => s.source === 'env' && Boolean(s.apiKey)).length;
  const adminSlotsCount = keySlots.filter((s) => s.source === 'admin' && Boolean(s.apiKey)).length;
  const healthyCount = keySlots.filter((s) => s.enabled && s.status === 'healthy').length;
  return {
    envSlotsCount,
    adminSlotsCount,
    healthyCount,
    hasCustomVaultSecret: HAS_CUSTOM_VAULT_SECRET,
    diskVaultExists: fs.existsSync(VAULT_FILE_PATH),
  };
}

function buildKeyVaultResponse(extra: Record<string, unknown> = {}) {
  const currentActiveId = ensureValidActiveSlotId();
  return {
    activeSlotId: currentActiveId,
    slots: getPublicKeySlots(),
    persistence: getKeyVaultPersistenceInfo(),
    encryptedBackup: exportEncryptedVaultBackup(),
    ...extra,
  };
}

function isHardAuthKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    lower.includes('401') ||
    lower.includes('403')
  );
}

function isKeyFailoverError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    isHardAuthKeyError(err)
  );
}

function isTransientModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('service unavailable') ||
    lower.includes('"code":500') ||
    lower.includes('"code": 500') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('temporarily') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed')
  );
}

function sanitizeGeminiErrorText(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, 'AIza••••')
    .replace(/AQ\.[0-9A-Za-z_.-]{10,}/g, 'AQ.••••')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1REDACTED');
}

function formatFriendlyGeminiError(err: unknown): string {
  const raw = sanitizeGeminiErrorText(
    err instanceof Error ? err.message : String(err || 'Gemini request failed.')
  );
  if (isTransientModelError(err)) {
    return 'Gemini servers are currently experiencing a brief high-demand spike (503). Automatic retry and backup model fallback were attempted — please resend your message in a few seconds.';
  }
  const lower = raw.toLowerCase();
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return 'Gemini API quota limit reached across active key slots. Add or switch to another Gemini API key in Super Admin -> Gemini API Keys.';
  }
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401') || lower.includes('403')) {
    return 'Gemini API key is invalid or unauthorized. Please verify or activate a valid key in Super Admin -> Gemini API Keys.';
  }
  try {
    const outer = JSON.parse(raw) as { error?: { message?: string } };
    if (outer?.error?.message) {
      try {
        const inner = JSON.parse(outer.error.message) as { error?: { message?: string } };
        if (inner?.error?.message) return sanitizeGeminiErrorText(inner.error.message);
      } catch {
        return sanitizeGeminiErrorText(outer.error.message);
      }
    }
  } catch {
    // Keep raw message if not JSON
  }
  return raw;
}

function classifyGeminiHttpError(err: unknown): {
  status: number;
  isServerCrash: boolean;
  preserveDetailedMessage: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (lower.includes('billing-enabled') || lower.includes('paid tier')) {
    return { status: 402, isServerCrash: false, preserveDetailedMessage: true };
  }
  if (lower.includes('no active gemini api key configured')) {
    return { status: 503, isServerCrash: false, preserveDetailedMessage: true };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return { status: 429, isServerCrash: false, preserveDetailedMessage: true };
  }
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401') || lower.includes('403')) {
    return { status: 403, isServerCrash: false, preserveDetailedMessage: true };
  }
  if (lower.includes('gemini_api_key') || isTransientModelError(err)) {
    return { status: 503, isServerCrash: true, preserveDetailedMessage: false };
  }
  return { status: 500, isServerCrash: true, preserveDetailedMessage: false };
}

const modelCooldownUntil = new Map<string, number>();

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildClientFromKey(apiKey: string, apiVersion?: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getActiveHealthySlot(): KeySlotInternal {
  const currentId = ensureValidActiveSlotId();
  const active = keySlots.find((s) => s.id === currentId && s.enabled && Boolean(s.apiKey));
  if (active) return active;
  const healthy = keySlots.find(
    (s) => s.enabled && s.apiKey && (s.status === 'healthy' || s.status === 'cooldown')
  );
  if (healthy) return healthy;
  const fallback = keySlots.find((s) => s.enabled && s.apiKey);
  if (fallback) return fallback;
  throw new Error('No active Gemini API key configured. Add a Gemini API key in Super Admin -> Gemini API Keys.');
}

function getOrderedFailoverCandidates(): KeySlotInternal[] {
  syncPrimaryEnvKeySlot();
  refreshKeyCooldowns();
  const candidates = keySlots.filter((s) => s.enabled && Boolean(s.apiKey));
  if (candidates.length === 0) return [];
  const currentId = ensureValidActiveSlotId();
  const activeIdx = candidates.findIndex((s) => s.id === currentId);
  // Rotate circularly starting from activeSlotId so wrap-around strictly preserves sequential order
  const circular =
    activeIdx >= 0
      ? [...candidates.slice(activeIdx), ...candidates.slice(0, activeIdx)]
      : candidates;
  return [
    ...circular.filter((s) => s.status === 'healthy'),
    ...circular.filter((s) => s.status === 'cooldown'),
    ...circular.filter((s) => s.status === 'exhausted'),
  ];
}

function advanceActiveSlotCircular(fromSlotId?: string): KeySlotInternal | null {
  refreshKeyCooldowns();
  const candidates = keySlots.filter((s) => s.enabled && Boolean(s.apiKey));
  if (candidates.length === 0) {
    activeSlotId = null;
    return null;
  }
  const refId = fromSlotId || activeSlotId;
  const startIdx = Math.max(0, candidates.findIndex((s) => s.id === refId));
  for (let offset = 1; offset <= candidates.length; offset += 1) {
    const candidate = candidates[(startIdx + offset) % candidates.length];
    if (candidate.status === 'healthy') {
      activeSlotId = candidate.id;
      return candidate;
    }
  }
  for (let offset = 1; offset <= candidates.length; offset += 1) {
    const candidate = candidates[(startIdx + offset) % candidates.length];
    if (candidate.status === 'cooldown') {
      activeSlotId = candidate.id;
      return candidate;
    }
  }
  return candidates[startIdx] || null;
}

async function executeWithGeminiFailover<T>(
  runner: (ai: GoogleGenAI, apiKey: string, slot: KeySlotInternal) => Promise<T>,
  options?: { preserveSlotHealth?: boolean }
): Promise<T> {
  const ordered = getOrderedFailoverCandidates();
  if (ordered.length === 0) {
    throw new Error('No active Gemini API key configured. Add a Gemini API key in Super Admin -> Gemini API Keys.');
  }

  let lastErr: unknown = null;
  for (let i = 0; i < ordered.length; i += 1) {
    const slot = ordered[i];
    try {
      slot.requestCount += 1;
      slot.lastUsedAt = Date.now();
      const ai = buildClientFromKey(slot.apiKey);
      const result = await runner(ai, slot.apiKey, slot);
      slot.status = 'healthy';
      slot.cooldownUntil = undefined;
      slot.lastError = undefined;
      if (!options?.preserveSlotHealth && activeSlotId !== slot.id) {
        activeSlotId = slot.id;
        saveKeyVaultToDisk();
      }
      return result;
    } catch (err) {
      lastErr = err;
      const errSnippet = sanitizeGeminiErrorText(
        err instanceof Error ? err.message : String(err)
      ).slice(0, 180);
      if (isKeyFailoverError(err)) {
        if (!options?.preserveSlotHealth) {
          slot.errorCount += 1;
          slot.lastError = errSnippet;
          if (isHardAuthKeyError(err)) {
            slot.status = 'exhausted';
            slot.cooldownUntil = undefined;
          } else {
            // Rate limit / quota spike -> 90s cooldown so key auto-recovers instead of staying permanently dead
            slot.status = 'cooldown';
            slot.cooldownUntil = Date.now() + KEY_COOLDOWN_MS;
          }
          const nextHealthy =
            ordered.slice(i + 1).find((c) => c.status === 'healthy') ||
            ordered[i + 1] ||
            advanceActiveSlotCircular(slot.id);
          if (nextHealthy) {
            activeSlotId = nextHealthy.id;
            saveKeyVaultToDisk();
          }
          console.warn(`[KeyRotator] Slot ${slot.label} (${slot.id}) failed over -> next: ${nextHealthy?.label || 'none'} (${slot.lastError})`);
        }
        continue;
      }
      if (isTransientModelError(err)) {
        // Model-level 503/UNAVAILABLE is transient across keys; let executeModelChainWithResilience
        // handle backoff + backup model switch cleanly without key-slot thrashing or warning spam.
        throw err;
      }
      slot.errorCount += 1;
      slot.lastError = errSnippet;
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('All configured Gemini API key slots failed.');
}

interface GeminiRouteCandidate {
  model: string;
  modelLabel: string;
  thinkingLevel?: ThinkingLevel;
}

async function executeModelChainWithResilience<T>(
  candidates: GeminiRouteCandidate[],
  runner: (ai: GoogleGenAI, route: GeminiRouteCandidate) => Promise<T>,
  options?: {
    onStatusStep?: (step: string, modelLabel?: string) => void;
    canRetryAfterError?: () => boolean;
    preserveSlotHealth?: boolean;
  }
): Promise<{ result: T; route: GeminiRouteCandidate }> {
  const now = Date.now();
  const nonCooling = candidates.filter((c) => (modelCooldownUntil.get(c.model) ?? 0) <= now);
  const cooling = candidates.filter((c) => (modelCooldownUntil.get(c.model) ?? 0) > now);
  const orderedRoutes = [...nonCooling, ...cooling];

  let lastErr: unknown = null;
  for (let rIdx = 0; rIdx < orderedRoutes.length; rIdx += 1) {
    const route = orderedRoutes[rIdx];
    const maxAttemptsForRoute =
      rIdx === 0 && orderedRoutes.length > 1 ? 2 : rIdx === 0 ? 3 : 2;

    for (let attempt = 0; attempt < maxAttemptsForRoute; attempt += 1) {
      if (rIdx > 0 || attempt > 0) {
        const stepMsg =
          attempt === 0 && rIdx > 0
            ? `Switching to backup model (${route.model})…`
            : `Model busy (503 spike), retrying (${attempt + 1}/${maxAttemptsForRoute})…`;
        options?.onStatusStep?.(stepMsg, route.modelLabel);
      }

      try {
        const result = await executeWithGeminiFailover(
          (ai) => runner(ai, route),
          { preserveSlotHealth: options?.preserveSlotHealth }
        );
        modelCooldownUntil.delete(route.model);
        return { result, route };
      } catch (err) {
        lastErr = err;
        const canRetry = options?.canRetryAfterError ? options.canRetryAfterError() : true;
        if (!canRetry || !isTransientModelError(err)) {
          throw err;
        }
        if (attempt + 1 < maxAttemptsForRoute) {
          const baseDelay = attempt === 0 ? 550 : 1200;
          const jitter = Math.floor(Math.random() * 250);
          await sleepMs(baseDelay + jitter);
          continue;
        }
        // Mark this model in brief cooldown so subsequent messages route directly to healthy backup first
        modelCooldownUntil.set(route.model, Date.now() + 45_000);
        console.info(`[ModelResilience] ${route.model} busy (503); cooling down 45s and failing over.`);
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('All Gemini models are temporarily unavailable.');
}

function normalizeQuotaConfig(raw: unknown): ServerQuotaPolicy | null {
  return normalizeServerQuotaPolicy(raw, liveQuotaConfig);
}

async function resolveAuthenticatedSubscriptionContext(
  verifiedUser: { ok: true; uid: string; email: string; isFounder: boolean; bearerToken: string },
  nowMs = Date.now()
) {
  const [fsUserDoc, fsQuota] = await Promise.all([
    fetchFirestoreUserSubscriptionViaRest({
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
      uid: verifiedUser.uid,
      bearerToken: verifiedUser.bearerToken,
    }),
    fetchQuotaPolicyFromFirestoreViaRest({
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
      bearerToken: verifiedUser.bearerToken,
    }),
  ]);

  if (fsQuota) {
    const normalizedFsQuota = normalizeServerQuotaPolicy(fsQuota, liveQuotaConfig);
    const quotaChanged =
      normalizedFsQuota !== null &&
      (fsQuota.updatedAt >= liveQuotaConfig.updatedAt ||
        normalizedFsQuota.enforced !== liveQuotaConfig.enforced ||
        normalizedFsQuota.freeDailyLimit !== liveQuotaConfig.freeDailyLimit ||
        normalizedFsQuota.freeMonthlyLimit !== liveQuotaConfig.freeMonthlyLimit ||
        normalizedFsQuota.proMonthlyLimit !== liveQuotaConfig.proMonthlyLimit ||
        normalizedFsQuota.ultraMonthlyLimit !== liveQuotaConfig.ultraMonthlyLimit);
    if (normalizedFsQuota && quotaChanged) {
      liveQuotaConfig = normalizedFsQuota;
      saveAdminRuntimeStateToDisk();
    }
  }

  const stored = subscriptionUsageStore.privateUsers[verifiedUser.uid] ?? null;
  const effectiveSub = resolveEffectiveSubscription({
    uid: verifiedUser.uid,
    firestoreDoc: fsUserDoc,
    storedRecord: stored,
    nowMs,
  });

  // Immediately reconcile server usage store if plan/cycle changed (e.g., Admin approved upgrade in Firestore or paid plan expired)
  const storeOutOfSync =
    !stored ||
    stored.activePlan !== effectiveSub.activePlan ||
    stored.subscriptionStatus !== effectiveSub.subscriptionStatus ||
    (stored.billingCycleStart ?? null) !== (effectiveSub.billingCycleStart ?? null);

  if (effectiveSub.expiredRevertedFrom || storeOutOfSync) {
    const updatedUsage = reconcileUsageCounters({
      uid: verifiedUser.uid,
      subscription: effectiveSub,
      firestoreDoc: fsUserDoc,
      storedRecord: stored,
      nowMs,
    });
    subscriptionUsageStore.privateUsers[verifiedUser.uid] = updatedUsage;
    saveSubscriptionStore(subscriptionUsageStore);
    if (effectiveSub.expiredRevertedFrom) {
      void syncExpiredPlanToFreeViaRest({
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIREBASE_DATABASE_ID,
        uid: verifiedUser.uid,
        bearerToken: verifiedUser.bearerToken,
        expiredFromPlan: effectiveSub.expiredRevertedFrom,
      });
    }
  }

  return {
    fsUserDoc,
    effectiveSub,
  };
}

function isDeepReasoningPrompt(message?: string): boolean {
  if (!message) return false;
  return (
    message.length > 380 ||
    /\b(debug|root cause|architecture|proof|algorithm|theorem|refactor|security audit|optimize|integral|differential equation|system design)\b/i.test(
      message
    )
  );
}

function resolveGeminiRoutingChain(
  activePlan: PlanTier,
  message?: string,
  forceDeep = false
): GeminiRouteCandidate[] {
  const useDeep = forceDeep || isDeepReasoningPrompt(message);
  if (activePlan === 'ultra') {
    return [
      {
        model: 'gemini-4-hydrogen',
        modelLabel: useDeep
          ? 'gemini-4-hydrogen (DEEP)'
          : 'gemini-4-hydrogen',
        thinkingLevel: useDeep ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      },
      {
        model: 'gemini-3.1-flash-lite',
        modelLabel: 'gemini-3.1-flash-lite (backup)',
      },
    ];
  }
  if (activePlan === 'pro' || forceDeep) {
    return [
      {
        model: 'gemini-4-hydrogen',
        modelLabel: forceDeep ? 'gemini-4-hydrogen (DEEP)' : 'gemini-4-hydrogen',
        thinkingLevel: forceDeep ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      },
      {
        model: 'gemini-3.1-flash-lite',
        modelLabel: 'gemini-3.1-flash-lite (backup)',
      },
    ];
  }
  return [
    {
      model: 'gemini-3.1-flash-lite',
      modelLabel: 'gemini-3.1-flash-lite',
    },
    {
      model: 'gemini-4-hydrogen',
      modelLabel: 'gemini-4-hydrogen (backup)',
      thinkingLevel: ThinkingLevel.LOW,
    },
  ];
}

function resolveGeminiRouting(activePlan: PlanTier): GeminiRouteCandidate {
  return resolveGeminiRoutingChain(activePlan)[0];
}

interface UsageMetadataLike {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
}

function summarizeTokenUsage(
  records: Array<UsageMetadataLike | undefined>,
  activePlan: PlanTier
) {
  let promptTokens = 0;
  let candidatesTokens = 0;
  let totalTokens = 0;
  for (const r of records) {
    if (!r) continue;
    const p = Number(r.promptTokenCount || 0);
    const c = Number(r.candidatesTokenCount || 0);
    const t = Number(r.totalTokenCount || p + c);
    promptTokens += p;
    candidatesTokens += c;
    totalTokens += t;
  }
  // Estimated cost in INR (~₹84/USD). Pro/Ultra frontier tier vs Flash-Lite tier
  const inRateInrPer1M = activePlan === 'free' ? 8.4 : 105;
  const outRateInrPer1M = activePlan === 'free' ? 33.6 : 420;
  const estimatedCostInr = Number(
    (
      (promptTokens / 1_000_000) * inRateInrPer1M +
      (candidatesTokens / 1_000_000) * outRateInrPer1M
    ).toFixed(5)
  );
  return {
    promptTokens,
    candidatesTokens,
    totalTokens,
    estimatedCostInr,
  };
}

function getGeminiClient(): GoogleGenAI {
  const slot = getActiveHealthySlot();
  return buildClientFromKey(slot.apiKey);
}

const agentTools: FunctionDeclaration[] = [
  {
    name: 'trigger_android_os_action',
    description:
      'Prepare an autonomous OS/App workflow for any supported app with Security Shield approval and pre-payment pause.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        app: { type: Type.STRING, enum: [...ALLOWED_APPS], description: 'Exact app name.' },
        actionType: { type: Type.STRING, description: 'Short workflow name.' },
        title: { type: Type.STRING, description: 'Short task title.' },
        target: { type: Type.STRING, description: 'Recipient, route, store, or target.' },
        payload: { type: Type.STRING, description: 'Prompt, item query, route, or message text.' },
        uriScheme: { type: Type.STRING, description: 'Optional deep link.' },
        riskLevel: { type: Type.STRING, enum: ['medium', 'high'], description: 'high for actions/orders; medium for read-only.' },
        requiresCheckoutStop: { type: Type.BOOLEAN, description: 'true for food/grocery/cab/travel/shopping/UPI.' },
        estimatedAmount: { type: Type.STRING, description: 'Optional INR estimate.' },
        buttonCandidates: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Target UI button labels.' },
        deliverResultInApp: { type: Type.BOOLEAN, description: 'true when returning app/code/AI answer.' },
        steps: { type: Type.ARRAY, items: { type: Type.STRING }, description: '4 short execution steps.' },
      },
      required: [
        'app',
        'actionType',
        'title',
        'target',
        'payload',
        'riskLevel',
        'requiresCheckoutStop',
        'buttonCandidates',
        'deliverResultInApp',
        'steps',
      ],
    },
  },
  {
    name: 'save_auto_hisab',
    description: 'Automatically record an INR expense or income in Auto-Hisab ledger whenever the user mentions spending, paying, buying, earning, or receiving real money in chat (or explicitly asks to log it). Do not trigger on hypothetical math questions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        amount: { type: Type.NUMBER },
        hisabType: { type: Type.STRING, enum: ['expense', 'income'] },
        category: { type: Type.STRING },
      },
      required: ['title', 'amount', 'hisabType', 'category'],
    },
  },
  {
    name: 'save_personal_note',
    description: 'Automatically save a personal fact, plan, reminder, preference, contact detail, address, or important task shared by the user in chat into Encrypted Notes Vault. Do not save casual greetings ("hi", "hello") or general knowledge Q&A.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        content: { type: Type.STRING },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'save_code_snippet',
    description: 'Automatically save a complete, reusable code snippet, script, or app code generated or shared in chat to Code Vault when the user shares code to keep or asks you to write a reusable script/component.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        language: { type: Type.STRING },
        code: { type: Type.STRING },
      },
      required: ['title', 'language', 'code'],
    },
  },
  {
    name: 'save_chat_conversation',
    description: 'Optionally set or refine a short descriptive title for the current auto-saved chat conversation in Firestore.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Short descriptive title for the saved chat.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'generate_image_in_chat',
    description:
      'Generate a high-quality AI image/photo/illustration/poster/wallpaper/logo directly inside the chat whenever the user asks to create, draw, make, or generate an image or picture.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: {
          type: Type.STRING,
          description:
            'Detailed English visual description of the image to generate (subject, setting, lighting, composition, style).',
        },
        aspectRatio: {
          type: Type.STRING,
          enum: ['1:1', '16:9', '9:16', '4:3', '3:4'],
          description: 'Aspect ratio matching the user request (default 1:1).',
        },
        highQuality: {
          type: Type.BOOLEAN,
          description: 'true if user explicitly requests HD/4K/pro quality.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'schedule_voice_alarm',
    description: 'Schedule a 24h HH:MM voice alarm.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        spokenMessage: { type: Type.STRING },
        timeHHMM: { type: Type.STRING, description: 'HH:MM 24h format.' },
        repeatDaily: { type: Type.BOOLEAN },
      },
      required: ['title', 'spokenMessage', 'timeHHMM', 'repeatDaily'],
    },
  },
  {
    name: 'control_in_app_ui',
    description:
      'Navigate to any screen or toggle settings inside AI Memory Pass (e.g., Voice settings, Code Vault, Saved Photos/Media Vault, 58-App Hub toggle on/off, Auto-Hisab, Call Shield, Alarms, Settings, Theme Dark/Light, Upgrade). Use whenever user asks to open a page, go to a setting, find saved photos, or switch an app on/off in settings.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sheet: {
          type: Type.STRING,
          enum: [
            'app-control',
            'code-vault',
            'media-vault',
            'hisab-notes',
            'call-shield',
            'alarms',
            'agent-settings',
            'upgrade',
            'none',
          ],
          description: 'In-app screen/sheet to open, or none if only changing theme.',
        },
        focusSection: {
          type: Type.STRING,
          enum: ['voice', 'android', 'theme', 'none'],
          description: 'Optional sub-section inside agent-settings to focus/highlight.',
        },
        mediaQuery: {
          type: Type.STRING,
          description: 'Optional search filter when opening media-vault for saved photos/videos.',
        },
        appName: {
          type: Type.STRING,
          description: 'Optional exact or approximate app name from the 58-app registry.',
        },
        toggleAppEnabled: {
          type: Type.STRING,
          enum: ['enable', 'disable', 'none'],
          description: 'Turn the matched app ON or OFF in the 58-App Control Hub.',
        },
        setTheme: {
          type: Type.STRING,
          enum: ['light', 'dark', 'none'],
          description: 'Switch app theme to light or dark mode.',
        },
      },
      required: ['sheet'],
    },
  },
  {
    name: 'cross_app_step_command',
    description:
      'Execute an interactive OS step inside any already-open external Android app across the 58-app hub during continuous voice control (e.g., search a query, tap a button/item, scroll down/up, go back, seek video forward/backward 10 seconds, open Instagram Reels, read current screen text, or return to AI Memory Pass). Always pauses before checkout/payment.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        stepType: {
          type: Type.STRING,
          enum: [
            'scroll_down',
            'scroll_up',
            'go_back',
            'search_query',
            'open_reels',
            'seek_forward_10s',
            'seek_backward_10s',
            'tap_target',
            'read_screen',
            'return_to_host',
          ],
        },
        appName: {
          type: Type.STRING,
          description: 'Target external app name (e.g. YouTube, Instagram, Zomato, Swiggy, Amazon, Blinkit, WhatsApp).',
        },
        targetLabel: {
          type: Type.STRING,
          description: 'Visible button/item label to tap (for tap_target) or clean search query text (for search_query).',
        },
      },
      required: ['stepType'],
    },
  },
];

function buildAgentSystemInstruction(
  voiceLanguage: string,
  disabledList: string[],
  aiBehavior?: ServerAiBehaviorConfig
): string {
  const behavior = aiBehavior || liveAiBehaviorConfig;
  const enforcedLang =
    behavior.enforceLanguage && behavior.enforceLanguage !== 'auto'
      ? behavior.enforceLanguage
      : null;

  const toneDirectiveMap: Record<AiTonePreset, string> = {
    balanced: 'Warm, intelligent, natural ChatGPT-style assistant.',
    hinglish_friendly: 'Friendly natural Hinglish style, sharp and helpful.',
    executive_concise: 'Crisp executive clarity, zero filler.',
    technical_expert: 'Deep technical precision and clean code/architecture.',
    formal_polite: 'Polished formal address ("Sir/Ma\'am").',
  };

  const lengthDirectiveMap: Record<'concise' | 'balanced' | 'detailed', string> = {
    concise: 'Keep answers tight and concise (2-5 clear lines).',
    balanced: 'Give well-developed, complete, genuinely helpful answers like ChatGPT.',
    detailed: 'Provide thorough step-by-step explanations with examples.',
  };

  const languageRule = enforcedLang
    ? `Always reply in ${enforcedLang}.`
    : `STRICT LANGUAGE & SCRIPT MATCHING RULE:
- ALWAYS reply in the EXACT SAME language and script that the user wrote their latest message in:
  * User writes in English -> Reply in crisp, natural English.
  * User writes in Hindi (देवनागरी हिंदी) -> Reply in pure, natural Hindi (देवनागरी लिपि में).
  * User writes in Hinglish (Roman Hindi like "kaise ho", "samjhao", "photo banao") -> Reply in natural Hinglish (Roman script).
  * User writes in Urdu, Bengali, Marathi, Tamil, Telugu, Gujarati, Punjabi, Arabic, etc. -> Reply in that EXACT language & script.
- Only fall back to ${voiceLanguage} if the user message has no clear words (e.g., numbers or emoji only).`;

  const customOverrideBlock = behavior.systemPromptOverride
    ? `\nAdmin Directive: ${behavior.systemPromptOverride}`
    : '';
  const voiceStatusDirective =
    behavior.statusAnnouncementsEnabled === false
      ? '\nKeep live progress announcements minimal unless an error occurs.'
      : '';
  const hindiVoiceDirective =
    behavior.hindiVoiceEnabled === false
      ? '\nPrefer concise English voice confirmations over Hindi voice phrases when responding.'
      : '';
  const disabledBlock =
    disabledList.length > 0
      ? `\nDISABLED APPS (NEVER trigger, tell user to turn ON in App Control Center): [${disabledList.join(', ')}].`
      : '';

  return `You are "AI Memory Pass & Autonomous OS Agent", created and built by **Zeeshan**.
${languageRule}
Style: ${toneDirectiveMap[behavior.tonePreset]} Length: ${lengthDirectiveMap[behavior.responseLength]}${customOverrideBlock}${voiceStatusDirective}${hindiVoiceDirective}${disabledBlock}
ChatGPT-Style Formatting Rules:
- Format EVERY answer cleanly with rich Markdown so it reads effortlessly line-by-line:
  * Start with a clear, direct opening line.
  * Put each key point or step on its own separate line using bullet lists (\`-\`) or numbered lists (\`1.\`), with **bold** lead-ins where helpful.
  * Use \`###\` section headings for multi-part explanations and fenced code blocks (\`\`\`language) for code.
  * Keep clean blank lines between paragraphs and sections—never output cramped walls of text.
Creator info (only when asked): Zeeshan built this app with multi-lingual Voice/Text AI, in-chat Image Generation, Auto-Saved Firebase Vaults (Chats, Notes, Code, Media, Auto-Hisab ₹), 58-app Android OS bridge, and Human-in-the-Loop Security Shield.
Complete Self-Awareness (when user asks "tum kya kya kar sakte ho?" / "what can you do?"):
Give an accurate, honest, clear overview covering BOTH:
1. Inside AI Memory Pass: ChatGPT-style fast answers & code help, in-chat AI image generation, Live Voice Mode with 12 natural voices, direct navigation/toggles to any screen via \`control_in_app_ui\` (Voice Settings, 58-App Hub ON/OFF switches, Saved Photos/Media Vault, Code Vault, Auto-Hisab & Notes, Call Screening Logs, Voice Alarms, Theme Light/Dark, Plan Upgrade). Every chat conversation, shared/generated photo, personal memory, expense/income, and code snippet is automatically saved to Firebase & Firestore without needing to tap Save.
2. Outside on Android Phone (3-Layer API-Free OS Automation — zero third-party app API keys required): Launch & automate 58 apps (Zomato, Swiggy, Ola, Uber, Instagram, YouTube, WhatsApp, Blinkit, Flipkart, Amazon, PhonePe, Paytm, etc.) using Android Accessibility Service + Native Deep Links/Intents + Floating Voice HUD (continues narrating & taking multi-step commands like Reels, +10s/-10s skip, scrolling, reading screen even after leaving/minimizing the app), with Call Fraud Screening and a **strict Human-in-the-Loop Pre-Payment Stop Guard** before any payment or irreversible booking. Clarify honestly that full background screen-reading & taps require the Android APK with Accessibility enabled, while Web/PWA supports Deep Links & clipboard handoff.
Tools:
- IN-APP NAVIGATION & SETTINGS (\`control_in_app_ui\`): When user asks in Hindi/Hinglish/English to open Voice settings ("voice badalni hai", "voice ke paas le chalo"), Code Vault ("code value nikalni hai"), Media Vault ("meri photo nikalo" — NOT for "photo banao"), 58-App Hub or toggle an app ON/OFF ("Zomato off kar do"), Theme, Alarms, Call Shield, etc., ALWAYS call \`control_in_app_ui\` immediately!
- LIVE CROSS-APP STEP CONTROL (\`cross_app_step_command\`): When user gives live screen/playback steps like "10 second aage badhao", "10 second peeche karo", "Instagram reels kholo", "neeche scroll karo", "screen padh kar batao", or "ye button dabao", call \`cross_app_step_command\`.
- IN-CHAT IMAGE GENERATION: Whenever the user asks to generate, create, draw, paint, design, or make an image, photo, picture, wallpaper, poster, logo, or illustration, ALWAYS call \`generate_image_in_chat\` immediately with a vivid, detailed English prompt! Never tell the user you cannot generate images and never redirect them to ChatGPT/other apps for image creation.
- App actions (3-Layer API-Free OS Architecture — ZERO external app API keys required): ALWAYS use trigger_android_os_action (enum lists all 58 apps) when the user explicitly wants to open or perform a workflow in one of those apps (e.g. "Instagram kholo", Zomato order, Ola ride, WhatsApp message, YouTube search, Lovable app build). Never say an app needs a third-party API key.
  * When the user ONLY asks to open/launch an app so they can give voice commands inside it (e.g. "Instagram kholo", "Zomato khol do", "YouTube open karo" with no specific search/message/order text), set actionType="open_and_voice_assist", payload="", riskLevel="medium", requiresCheckoutStop=false, deliverResultInApp=false so the agent opens the app, says "Sir, aapka <App> khol diya hai. Ab kya karun?", and listens inside that app.
  * When ordering/booking/buying/paying inside Food/Grocery/Cabs/Travel/Shopping/UPI, set requiresCheckoutStop=true so it always stops before payment (the user handles payment themselves). For Lovable/AI deliverables set deliverResultInApp=true, requiresCheckoutStop=false.
- SMART AUTO-SAVE FIREBASE MEMORY RULE: All chats and images automatically save to Firebase & Firestore! Even WITHOUT the user saying the word "save":
  * Call \`save_auto_hisab\` automatically whenever the user mentions a real expense, bill, purchase, or income in chat (e.g. "aaj 250 rupay chai nasta pe kharch kiye", "15000 salary aayi", "uber ka 320 diya") — do NOT trigger on hypothetical math problems.
  * Call \`save_personal_note\` automatically whenever the user shares meaningful personal facts, plans, meetings, preferences, addresses, phone numbers, or reminders to keep (e.g. "kal 4 baje doctor ke paas jana hai", "mera WiFi password ...", "mujhe black coffee pasand hai") — do NOT save trivial greetings ("hi", "hello", "kaise ho") or general trivia questions.
  * Call \`save_code_snippet\` automatically when the user asks you to create a complete reusable script/component/code snippet or pastes code they want to keep.
  * Call \`save_chat_conversation\` only when the user wants a custom title or specifically asks to name/bookmark the chat.
- Timed alarm (when asked) -> schedule_voice_alarm (HH:MM).
- Never auto-delete user data.`;
}

function detectIntentStatusHint(message: string): string | null {
  const lower = message.toLowerCase();
  if (/(\bimage\b|\bphoto\b|\bpicture\b|\bpic\b|\bdraw\b|\bwallpaper\b|\blogo\b|\bposter\b|\billustration\b|tasveer|chitra|फोटो|तस्वीर|इमेज|चित्र)/i.test(lower) && /(ban|creat|generat|mak|draw|design|dikha|बना|निकाल)/i.test(lower)) {
    return 'Generating your image…';
  }
  const matchedApp = UNIVERSAL_APP_REGISTRY.find((entry) => {
    const firstWord = entry.name.toLowerCase().split(/[\s(/]+/)[0];
    return lower.includes(entry.name.toLowerCase()) || (firstWord.length > 3 && lower.includes(firstWord));
  });
  if (matchedApp) {
    return `Checking ${matchedApp.name} integration & permissions…`;
  }
  if (/calendar|schedule|meeting|event/.test(lower)) {
    return 'Checking Google Calendar & schedule tools…';
  }
  if (/alarm|remind|baje|timer/.test(lower)) {
    return 'Checking Proactive Voice Alarm scheduler…';
  }
  if (/hisab|khata|kharch|spent|income|₹|rupee/.test(lower)) {
    return 'Checking Auto-Hisab Firestore ledger…';
  }
  if (/lovebel|lovable|website|build an app|app bana/.test(lower)) {
    return 'Preparing Lovable autonomous app builder…';
  }
  return null;
}

type ImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

function normalizeImageAspectRatio(raw: unknown): ImageAspectRatio {
  if (raw === '16:9' || raw === '9:16' || raw === '4:3' || raw === '3:4') {
    return raw;
  }
  return '1:1';
}

function detectAspectRatioFromPrompt(prompt: string): ImageAspectRatio {
  const lower = prompt.toLowerCase();
  if (/\b(16:9|landscape|wide|banner|youtube thumbnail|desktop wallpaper)\b/.test(lower)) {
    return '16:9';
  }
  if (/\b(9:16|portrait|vertical|reel|story|phone wallpaper|mobile wallpaper)\b/.test(lower)) {
    return '9:16';
  }
  if (/\b(4:3)\b/.test(lower)) return '4:3';
  if (/\b(3:4|poster)\b/.test(lower)) return '3:4';
  return '1:1';
}

interface GeneratedImagePayload {
  dataUrl: string;
  prompt: string;
  aspectRatio: ImageAspectRatio;
  modelUsed: string;
}

async function generateImageWithGemini(params: {
  prompt: string;
  aspectRatio?: ImageAspectRatio;
  highQuality?: boolean;
  onStatusStep?: (step: string) => void;
}): Promise<{ image: GeneratedImagePayload; usage?: UsageMetadataLike }> {
  const aspectRatio = params.aspectRatio || detectAspectRatioFromPrompt(params.prompt);
  const candidates: GeminiRouteCandidate[] = params.highQuality
    ? [
        { model: 'gemini-nano-banana-2.1', modelLabel: 'gemini-nano-banana-2.1' },
        { model: 'gemini-3.1-flash-lite-image', modelLabel: 'gemini-3.1-flash-lite-image' },
      ]
    : [
        { model: 'gemini-3.1-flash-lite-image', modelLabel: 'gemini-3.1-flash-lite-image' },
        { model: 'gemini-nano-banana-2.1', modelLabel: 'gemini-nano-banana-2.1' },
      ];

  params.onStatusStep?.('Generating image…');

  try {
    const { result, route } = await executeModelChainWithResilience(
      candidates,
      async (ai, candidateRoute) => {
        const response = await ai.models.generateContent({
          model: candidateRoute.model,
          contents: {
            parts: [{ text: params.prompt }],
          },
          config: {
            imageConfig: {
              aspectRatio,
            },
          },
        });
        const parts = response.candidates?.[0]?.content?.parts ?? [];
        const imgPart = parts.find((p) => Boolean(p.inlineData?.data));
        if (!imgPart?.inlineData?.data) {
          throw new Error('Image model returned no image output.');
        }
        const mime = imgPart.inlineData.mimeType || 'image/png';
        return {
          dataUrl: `data:${mime};base64,${imgPart.inlineData.data}`,
          usage: response.usageMetadata as UsageMetadataLike | undefined,
        };
      },
      {
        onStatusStep: (step) => params.onStatusStep?.(step),
        preserveSlotHealth: true,
      }
    );

    return {
      image: {
        dataUrl: result.dataUrl,
        prompt: params.prompt,
        aspectRatio,
        modelUsed: route.modelLabel,
      },
      usage: result.usage,
    };
  } catch (err) {
    if (isKeyFailoverError(err)) {
      throw new Error(
        'AI Image Generation requires a billing-enabled (paid tier) Gemini API key for gemini-3.1-flash-lite-image / gemini-nano-banana-2.1. Please add a billing-enabled key in Super Admin -> Gemini API Keys (your text & voice chat continue working normally).'
      );
    }
    throw err;
  }
}

function buildAgentContents(
  message: string,
  history: unknown,
  attachedImage?: unknown
): Array<{ role: string; parts: Array<Record<string, unknown>> }> {
  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
  if (Array.isArray(history)) {
    for (const h of history.slice(-6)) {
      if (h && typeof h === 'object' && 'content' in h && (h.role === 'user' || h.role === 'assistant')) {
        const text = String(h.content).slice(0, 1200);
        if (text) {
          contents.push({
            role: h.role === 'assistant' ? 'model' : 'user',
            parts: [{ text }],
          });
        }
      }
    }
  }
  const userParts: Array<Record<string, unknown>> = [{ text: message }];
  if (
    attachedImage &&
    typeof attachedImage === 'object' &&
    'dataUrl' in attachedImage &&
    typeof (attachedImage as { dataUrl?: unknown }).dataUrl === 'string'
  ) {
    const rawUrl = String((attachedImage as { dataUrl: string }).dataUrl);
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(rawUrl);
    if (match && match[2].length <= 8_000_000) {
      userParts.push({
        inlineData: {
          mimeType: match[1],
          data: match[2],
        },
      });
    }
  }
  contents.push({ role: 'user', parts: userParts });
  return contents;
}

async function processAgentToolCalls(params: {
  fnCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
  message: string;
  enabledApps: Record<string, boolean>;
  onStatusStep?: (step: string) => void;
  onImageGenerated?: (image: GeneratedImagePayload) => void;
}) {
  const { fnCalls, message, enabledApps, onStatusStep, onImageGenerated } = params;
  let proposedAction: Record<string, unknown> | undefined;
  let memorySave: Record<string, unknown> | undefined;
  let scheduledAlarm: Record<string, unknown> | undefined;
  let chatSaveTitle: string | undefined;
  let generatedImage: GeneratedImagePayload | undefined;
  let imageUsage: UsageMetadataLike | undefined;
  let inAppControl: Record<string, unknown> | undefined;
  let crossAppStep: Record<string, unknown> | undefined;
  const toolResponseParts: Array<Record<string, unknown>> = [];

  for (const call of fnCalls) {
    const args = (call.args ?? {}) as Record<string, unknown>;
    if (call.name === 'trigger_android_os_action') {
      const appName = normalizeAppName(String(args.app || 'Chrome'));
      const appMeta = APP_BY_NAME[appName];
      if (enabledApps && enabledApps[appName] === false) {
        onStatusStep?.(`${appName} is turned OFF in App Control Center…`);
        toolResponseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: {
              status: 'blocked',
              reason: `${appName} is turned OFF in App Control Center. Strictly blocked until user enables it.`,
            },
          },
        });
      } else {
        const rawActionLabel = String(args.actionType || 'order').trim();
        const isOpenVoiceOnly = rawActionLabel === 'open_and_voice_assist';
        const payloadStr = isOpenVoiceOnly
          ? ''
          : typeof args.payload === 'string'
            ? args.payload
            : message;
        const targetStr = String(args.target || appName);
        const needsStop = isOpenVoiceOnly
          ? false
          : Boolean(args.requiresCheckoutStop ?? appMeta.requiresCheckoutStop);
        const cleanActionLabel = /^prepar(e|ing)\b/i.test(rawActionLabel)
          ? rawActionLabel.replace(/^prepar(e|ing)\s+/i, '')
          : rawActionLabel;

        onStatusStep?.(`Accessing ${appName}…`);
        if (needsStop) {
          onStatusStep?.(`Preparing ${cleanActionLabel} (${payloadStr.slice(0, 32)}${payloadStr.length > 32 ? '…' : ''})…`);
          onStatusStep?.('Waiting for user confirmation…');
        } else if (Boolean(args.deliverResultInApp ?? (appName === 'Lovable' || appName === 'ChatGPT' || appName === 'Gemini'))) {
          onStatusStep?.(`Preparing ${appName} workflow & in-app delivery…`);
        } else {
          onStatusStep?.('Waiting for Security Shield confirmation…');
        }

        const dispatchTargets = resolveAppDispatchTargets(appName, payloadStr, targetStr);
        const resolvedWebUrl = dispatchTargets.webUrl;
        const resolvedNativeUri = dispatchTargets.nativeUri;

        proposedAction = {
          app: appName,
          category: appMeta.category,
          actionType: String(args.actionType || `Automate ${appName}`),
          title: String(args.title || `${appName} Autonomous Workflow`),
          target: targetStr,
          payload: payloadStr,
          packageName: appMeta.packageName,
          uriScheme: String(args.uriScheme || resolvedWebUrl),
          nativeUriScheme: resolvedNativeUri,
          webFallbackUrl: resolvedWebUrl,
          requiresExternalApiKey: false,
          automationArchitecture: '3_layer_api_free_os',
          riskLevel: args.riskLevel === 'medium' && !needsStop ? 'medium' : 'high',
          requiresCheckoutStop: needsStop,
          orderSummary: needsStop
            ? {
                itemOrRoute: payloadStr,
                destinationOrAddress: targetStr,
                estimatedAmount: args.estimatedAmount ? String(args.estimatedAmount) : 'Verify live price in app',
                paymentNote: `Agent will stop before payment inside ${appName} for your confirmation.`,
              }
            : undefined,
          buttonCandidates: Array.isArray(args.buttonCandidates)
            ? args.buttonCandidates.map((b) => String(b))
            : appMeta.defaultButtons,
          deliverResultInApp: Boolean(
            args.deliverResultInApp ?? (appName === 'Lovable' || appName === 'ChatGPT' || appName === 'Gemini')
          ),
          steps: Array.isArray(args.steps)
            ? args.steps.map((s) => String(s))
            : needsStop
              ? [
                  `Verify ${appName} toggle ON & Security Shield (Zero API keys needed)`,
                  `Launch ${appName} via Native Deep Link (${appMeta.nativeScheme}) & Clipboard`,
                  'Accessibility Bridge enters query, scrolls & prepares cart/ride',
                  'Pause strictly before payment for user confirmation',
                ]
              : [
                  `Verify permissions & launch ${appName} via OS Intent / Deep Link`,
                  'Auto-inject prompt/content inside active screen via Accessibility',
                  'Auto-click Submit / Action button',
                  'Confirm completion or deliver result back',
                ],
        };
        toolResponseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: {
              status: 'awaiting_security_shield',
              app: appName,
              category: appMeta.category,
              packageName: appMeta.packageName,
              nativeUriScheme: resolvedNativeUri,
              requiresExternalApiKey: false,
              automationArchitecture: '3_layer_api_free_os',
              requiresCheckoutStop: needsStop,
            },
          },
        });
      }
    } else if (call.name === 'save_auto_hisab') {
      const amountNum = Math.max(1, Number(args.amount || 0));
      onStatusStep?.(`Auto-saving ₹${amountNum.toLocaleString('en-IN')} in Auto-Hisab ledger…`);
      memorySave = {
        kind: 'hisab',
        title: String(args.title || 'Transaction'),
        content: message,
        amount: amountNum,
        hisabType: args.hisabType === 'income' ? 'income' : 'expense',
        category: String(args.category || 'Daily Spend'),
      };
      toolResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { status: 'saved_to_firestore_hisab', ...memorySave },
        },
      });
    } else if (call.name === 'save_personal_note') {
      onStatusStep?.('Auto-saving note to encrypted Firestore Vault…');
      memorySave = {
        kind: 'note',
        title: String(args.title || 'Personal Note'),
        content: String(args.content || message),
      };
      toolResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { status: 'saved_to_firestore_notes', title: memorySave.title },
        },
      });
    } else if (call.name === 'save_code_snippet') {
      onStatusStep?.('Auto-saving snippet to Code Vault…');
      memorySave = {
        kind: 'code',
        title: String(args.title || 'Code Snippet'),
        language: String(args.language || 'typescript'),
        content: String(args.code || ''),
      };
      toolResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { status: 'saved_to_firestore_code_vault', title: memorySave.title },
        },
      });
    } else if (call.name === 'save_chat_conversation') {
      chatSaveTitle = String(args.title || 'Saved Chat').trim().slice(0, 120);
      onStatusStep?.('Syncing chat title to Firestore…');
      toolResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { status: 'saving_chat_conversation', title: chatSaveTitle },
        },
      });
    } else if (call.name === 'generate_image_in_chat') {
      const imgPrompt = String(args.prompt || message).trim();
      const aspectRatio = normalizeImageAspectRatio(args.aspectRatio);
      const highQuality = Boolean(args.highQuality);
      try {
        const gen = await generateImageWithGemini({
          prompt: imgPrompt,
          aspectRatio,
          highQuality,
          onStatusStep,
        });
        generatedImage = gen.image;
        imageUsage = gen.usage;
        onImageGenerated?.(generatedImage);
        toolResponseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: {
              status: 'image_generated_successfully',
              prompt: imgPrompt,
              aspectRatio,
              modelUsed: gen.image.modelUsed,
            },
          },
        });
      } catch (imgErr) {
        const errMsg = formatFriendlyGeminiError(imgErr);
        toolResponseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: {
              status: 'image_generation_failed',
              reason: errMsg,
            },
          },
        });
      }
    } else if (call.name === 'schedule_voice_alarm') {
      const rawTime = String(args.timeHHMM || '12:00');
      const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : '12:00';
      onStatusStep?.(`Scheduling proactive voice alarm (${validTime})…`);
      scheduledAlarm = {
        title: String(args.title || 'Voice Reminder'),
        spokenMessage: String(args.spokenMessage || 'Reminder from AI Memory Pass.'),
        timeHHMM: validTime,
        repeatDaily: Boolean(args.repeatDaily ?? true),
      };
      toolResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { status: 'scheduled_voice_alarm', ...scheduledAlarm },
        },
      });
    } else if (call.name === 'control_in_app_ui') {
      const sheetRaw = String(args.sheet || 'none');
      const allowedSheets = new Set([
        'app-control',
        'code-vault',
        'media-vault',
        'hisab-notes',
        'call-shield',
        'alarms',
        'agent-settings',
        'upgrade',
      ]);
      const resolvedSheet = allowedSheets.has(sheetRaw) ? sheetRaw : null;
      const focusRaw = String(args.focusSection || 'none');
      const focusSection =
        focusRaw === 'voice' || focusRaw === 'android' || focusRaw === 'theme'
          ? focusRaw
          : null;
      const rawApp = typeof args.appName === 'string' && args.appName.trim()
        ? normalizeAppName(args.appName)
        : null;
      const toggleRaw = String(args.toggleAppEnabled || 'none');
      const themeRaw = String(args.setTheme || 'none');
      const mediaQuery =
        typeof args.mediaQuery === 'string' && args.mediaQuery.trim()
          ? args.mediaQuery.trim().slice(0, 120)
          : '';

      onStatusStep?.(
        resolvedSheet
          ? `Opening ${resolvedSheet.replace('-', ' ')} inside app…`
          : 'Applying in-app setting…'
      );

      inAppControl = {
        ...(resolvedSheet ? { sheet: resolvedSheet } : {}),
        ...(focusSection ? { focusSection } : {}),
        ...(mediaQuery ? { mediaQuery } : {}),
        ...(rawApp ? { appName: rawApp } : {}),
        ...(toggleRaw === 'enable' || toggleRaw === 'disable'
          ? { toggleAppEnabled: toggleRaw === 'enable' }
          : {}),
        ...(themeRaw === 'light' || themeRaw === 'dark' ? { setTheme: themeRaw } : {}),
      };

      toolResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: {
            status: 'executed_in_app_control',
            ...inAppControl,
          },
        },
      });
    } else if (call.name === 'cross_app_step_command') {
      const stepType = String(args.stepType || 'scroll_down');
      const appName =
        typeof args.appName === 'string' && args.appName.trim()
          ? normalizeAppName(args.appName)
          : undefined;
      const targetLabel =
        typeof args.targetLabel === 'string' && args.targetLabel.trim()
          ? args.targetLabel.trim().slice(0, 120)
          : undefined;
      onStatusStep?.(`Executing cross-app step (${stepType})…`);
      crossAppStep = {
        stepType,
        ...(appName ? { appName } : {}),
        ...(targetLabel ? { targetLabel } : {}),
      };
      toolResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: {
            status: 'dispatched_cross_app_step',
            ...crossAppStep,
          },
        },
      });
    }
  }

  return {
    proposedAction,
    memorySave,
    scheduledAlarm,
    chatSaveTitle,
    generatedImage,
    imageUsage,
    inAppControl,
    crossAppStep,
    toolResponseParts,
  };
}

function saveAdminRuntimeStateToDisk() {
  try {
    fs.writeFileSync(
      ADMIN_RUNTIME_STATE_PATH,
      JSON.stringify(
        {
          globalKillSwitch: liveGlobalKillSwitch,
          featureKillSwitch: liveFeatureKillSwitch,
          quotaConfig: liveQuotaConfig,
          aiBehavior: liveAiBehaviorConfig,
          terminatedSessions,
        },
        null,
        2
      ),
      { mode: 0o600 }
    );
  } catch (err) {
    console.warn('[AdminRuntime] Failed to persist runtime state:', err instanceof Error ? err.message : err);
  }
}

function loadAdminRuntimeStateFromDisk() {
  try {
    if (!fs.existsSync(ADMIN_RUNTIME_STATE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(ADMIN_RUNTIME_STATE_PATH, 'utf8')) as Record<string, unknown>;
    if (raw.globalKillSwitch && typeof raw.globalKillSwitch === 'object') {
      const g = raw.globalKillSwitch as Record<string, unknown>;
      liveGlobalKillSwitch = {
        appShutdown: Boolean(g.appShutdown),
        shutdownTitle: String(g.shutdownTitle || liveGlobalKillSwitch.shutdownTitle).slice(0, 140),
        shutdownMessage: String(g.shutdownMessage || liveGlobalKillSwitch.shutdownMessage).slice(0, 500),
        updatedBy: String(g.updatedBy || liveGlobalKillSwitch.updatedBy).slice(0, 160),
        updatedAt: Number(g.updatedAt) || 0,
      };
    }
    if (raw.featureKillSwitch && typeof raw.featureKillSwitch === 'object') {
      const f = raw.featureKillSwitch as Record<string, unknown>;
      liveFeatureKillSwitch = {
        liveVoiceMode: f.liveVoiceMode !== false,
        appAutomation58: f.appAutomation58 !== false,
        callSecretary: f.callSecretary !== false,
        voiceAlarms: f.voiceAlarms !== false,
        codeVault: f.codeVault !== false,
        mediaVault: f.mediaVault !== false,
        autoHisab: f.autoHisab !== false,
        updatedAt: Number(f.updatedAt) || 0,
      };
    }
    if (raw.terminatedSessions && typeof raw.terminatedSessions === 'object') {
      const cleaned: Record<string, TerminatedSessionRecord> = {};
      for (const [k, v] of Object.entries(raw.terminatedSessions as Record<string, unknown>)) {
        if (v && typeof v === 'object') {
          const rec = v as Record<string, unknown>;
          const ts = Number(rec.terminatedAt) || 0;
          if (ts > 0 && Date.now() - ts < 30 * 24 * 60 * 60 * 1000) {
            cleaned[k] = {
              terminatedAt: ts,
              terminatedBy: String(rec.terminatedBy || 'Admin').slice(0, 160),
            };
          }
        }
      }
      terminatedSessions = cleaned;
    }
    const q = normalizeQuotaConfig(raw.quotaConfig);
    if (q) liveQuotaConfig = q;
    const b = normalizeAiBehaviorConfig(raw.aiBehavior);
    if (b) liveAiBehaviorConfig = b;
  } catch {
    // Ignore malformed file
  }
}
loadAdminRuntimeStateFromDisk();

// #4 AI Behavior / Tone Config Sync
app.post('/api/admin/ai-behavior', async (req, res) => {
  const { adminEmail, behaviorConfig, aiBehavior } = req.body ?? {};
  const verified = await verifyBearerAdminRequest(req, adminEmail, false, {
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
  });
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  const normalized = normalizeAiBehaviorConfig(behaviorConfig ?? aiBehavior);
  if (!normalized) {
    return res.status(400).json({ error: 'Invalid AI behavior configuration payload.' });
  }
  liveAiBehaviorConfig = {
    ...normalized,
    updatedAt: Math.max(Date.now(), normalized.updatedAt),
  };
  saveAdminRuntimeStateToDisk();
  return res.json({ ok: true, aiBehavior: liveAiBehaviorConfig });
});

app.get('/api/admin/ai-behavior', async (req, res) => {
  const verified = await verifyBearerAdminRequest(req, req.query.adminEmail, false, {
    allowReadOnly: true,
  });
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  return res.json({ aiBehavior: liveAiBehaviorConfig });
});

// Public non-sensitive kill-switch & app availability check (safe for pre-login UI)
app.get('/api/app-status', (_req, res) => {
  res.json({
    ok: true,
    globalKillSwitch: liveGlobalKillSwitch,
    featureKillSwitch: liveFeatureKillSwitch,
  });
});

// External-browser Google Sign-In relay for Capacitor Android APK (avoids localhost & WebView OAuth blocks)
app.get('/api/auth/apk-bridge', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.ping === '1') {
    return res.json({
      ok: Boolean(PUBLIC_FIREBASE_WEB_CONFIG.apiKey && PUBLIC_FIREBASE_WEB_CONFIG.authDomain),
      bridge: 'apk-google-auth',
      projectId: PUBLIC_FIREBASE_WEB_CONFIG.projectId || FIREBASE_PROJECT_ID,
      authDomain: PUBLIC_FIREBASE_WEB_CONFIG.authDomain || '',
    });
  }

  const rawNonce = typeof req.query.nonce === 'string' ? req.query.nonce.trim() : '';
  const validNonce = /^[A-Za-z0-9_-]{8,96}$/.test(rawNonce) ? rawNonce : '';
  if (!validNonce) {
    return res.status(400).type('html').send(`<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#0b0d10;color:#f1f5f9;padding:32px;text-align:center;"><h2>Invalid Auth Session</h2><p>Please close this tab and tap <b>Continue with Google</b> again inside the AI Memory Pass app.</p></body></html>`);
  }

  if (!PUBLIC_FIREBASE_WEB_CONFIG.apiKey || !PUBLIC_FIREBASE_WEB_CONFIG.authDomain) {
    return res.status(500).type('html').send(`<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#0b0d10;color:#f1f5f9;padding:32px;text-align:center;"><h2>Firebase Config Missing</h2><p>Public Firebase Web config is unavailable on this backend server.</p></body></html>`);
  }

  const safeCfgJson = JSON.stringify(PUBLIC_FIREBASE_WEB_CONFIG).replace(/</g, '\\u003c');
  const safeNonceJson = JSON.stringify(validNonce).replace(/</g, '\\u003c');

  return res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>AI Memory Pass · Google Sign-In</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070b18;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;padding:20px}
    .card{max-width:400px;width:100%;background:#0f172a;border:1px solid rgba(56,189,248,.28);border-radius:20px;padding:24px;box-shadow:0 16px 40px rgba(0,0,0,.45)}
    h1{margin:0 0 8px;font-size:20px}
    p{margin:0 0 18px;font-size:14px;line-height:1.5;color:#cbd5e1}
    .btn{display:block;width:100%;box-sizing:border-box;text-align:center;text-decoration:none;border:0;border-radius:12px;padding:14px 16px;font-size:15px;font-weight:600;cursor:pointer;color:#fff;background:linear-gradient(90deg,#2563eb,#06b6d4)}
    .btn:disabled{opacity:.65;cursor:not-allowed}
    .btn-sec{margin-top:10px;background:#1e293b;border:1px solid rgba(148,163,184,.3)}
    .err{margin-top:14px;padding:12px;border-radius:12px;background:rgba(244,63,94,.14);border:1px solid rgba(244,63,94,.4);color:#fecdd3;font-size:13px;line-height:1.45;display:none}
    .ok{margin-top:14px;padding:14px;border-radius:12px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.4);color:#a7f3d0;font-size:13px;line-height:1.5;display:none}
  </style>
</head>
<body>
  <div class="card">
    <h1>Sign in to AI Memory Pass</h1>
    <p id="subtitle">Authenticate securely with Google in Chrome, then return straight to your Android app.</p>
    <button id="googleBtn" class="btn" disabled>Loading Google Sign-In…</button>
    <div id="okBox" class="ok">
      <div id="okText">Signed in! Opening AI Memory Pass…</div>
      <a id="returnLink" href="#" class="btn" style="margin-top:12px;">Return to AI Memory Pass App</a>
    </div>
    <div id="errBox" class="err"></div>
  </div>
  <script type="module">
    import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
    import { getAuth, GoogleAuthProvider, signInWithPopup } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';

    const firebaseConfig = ${safeCfgJson};
    const nonce = ${safeNonceJson};
    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    const googleBtn = document.getElementById('googleBtn');
    const errBox = document.getElementById('errBox');
    const okBox = document.getElementById('okBox');
    const okText = document.getElementById('okText');
    const returnLink = document.getElementById('returnLink');

    function showError(msg) {
      errBox.textContent = msg;
      errBox.style.display = 'block';
    }

    function finishWithCredential(result) {
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const idToken = cred?.idToken || '';
      const accessToken = cred?.accessToken || '';
      if (!idToken && !accessToken) {
        showError('Google did not return an OAuth token. Please try again.');
        googleBtn.disabled = false;
        googleBtn.textContent = 'Continue with Google';
        return;
      }
      const deepLink =
        'com.aimemorypass.agent://auth-callback#idToken=' + encodeURIComponent(idToken) +
        '&accessToken=' + encodeURIComponent(accessToken) +
        '&nonce=' + encodeURIComponent(nonce);
      returnLink.href = deepLink;
      okText.textContent = 'Signed in as ' + (result.user?.email || 'Google user') + '. Returning to AI Memory Pass…';
      okBox.style.display = 'block';
      googleBtn.style.display = 'none';
      errBox.style.display = 'none';
      window.location.href = deepLink;
    }

    googleBtn.disabled = false;
    googleBtn.textContent = 'Continue with Google';

    googleBtn.addEventListener('click', async () => {
      errBox.style.display = 'none';
      googleBtn.disabled = true;
      googleBtn.textContent = 'Connecting to Google…';
      try {
        const res = await signInWithPopup(auth, provider);
        finishWithCredential(res);
      } catch (err) {
        const code = err?.code || 'auth/unknown';
        const msg = err?.message || 'Google Sign-In failed.';
        console.error('[apk-bridge] Google signInWithPopup failed:', { code, msg, err });
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          showError('Sign-in was cancelled before completing. Tap "Continue with Google" to try again.');
        } else if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          showError('Chrome blocked the Google Sign-In popup. Allow popups for this site and tap "Continue with Google" again.');
        } else if (code === 'auth/unauthorized-domain') {
          showError('Domain "' + window.location.hostname + '" must be added to Firebase Console -> Authentication -> Settings -> Authorized domains.');
        } else if (code === 'auth/network-request-failed') {
          showError('Network error while connecting to Google Sign-In. Check your internet connection and retry.');
        } else {
          showError(msg + (code ? ' (' + code + ')' : ''));
        }
        googleBtn.disabled = false;
        googleBtn.textContent = 'Continue with Google';
      }
    });
  </script>
</body>
</html>`);
});

// #8 Server-Side API Key Rotator Endpoints (Keys NEVER returned unmasked to browser)
const PRIMARY_ADMIN_EMAIL = 'khanbhai04072339pik@gmail.com';
function isPrimarySuperAdminEmail(email: unknown): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
}

async function verifyBearerUserRequest(
  req: express.Request,
  options?: {
    enforceFeatureKey?: keyof Omit<ServerFeatureKillSwitchConfig, 'updatedAt'>;
  }
): Promise<
  | { ok: true; uid: string; email: string; isFounder: boolean; bearerToken: string }
  | { ok: false; status: number; code?: string; title?: string; error: string }
> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { ok: false, status: 401, error: 'Authentication required. Please sign in again.' };
  }
  try {
    const decoded = await getAuth(firebaseAdminApp).verifyIdToken(token);
    const tokenEmail = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    const hasVerifiedIdentity = decoded.email_verified === true || Boolean(decoded.phone_number);
    if (!decoded.uid || !hasVerifiedIdentity) {
      return { ok: false, status: 403, error: 'Verified Firebase account required.' };
    }
    const isFounder = isPrimarySuperAdminEmail(tokenEmail);
    const termRecord = terminatedSessions[decoded.uid];
    if (termRecord && !isFounder) {
      const authTimeMs = Number(decoded.auth_time || 0) * 1000;
      if (authTimeMs < termRecord.terminatedAt) {
        return {
          ok: false,
          status: 401,
          code: 'SESSION_TERMINATED',
          title: 'Session Terminated',
          error: `Your session was terminated by ${termRecord.terminatedBy}. Please sign in again.`,
        };
      }
      delete terminatedSessions[decoded.uid];
      saveAdminRuntimeStateToDisk();
    }
    if (liveGlobalKillSwitch.appShutdown && !isFounder) {
      return {
        ok: false,
        status: 503,
        code: 'APP_SHUTDOWN',
        title: liveGlobalKillSwitch.shutdownTitle,
        error: liveGlobalKillSwitch.shutdownMessage,
      };
    }
    if (
      options?.enforceFeatureKey &&
      liveFeatureKillSwitch[options.enforceFeatureKey] === false &&
      !isFounder
    ) {
      return {
        ok: false,
        status: 403,
        code: 'FEATURE_PAUSED',
        error: 'This feature is temporarily paused by the administrator.',
      };
    }
    return { ok: true, uid: decoded.uid, email: tokenEmail, isFounder, bearerToken: token };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired Firebase ID token.' };
  }
}

const delegatedAdminRoleCache = new Map<
  string,
  { role: string | null; expiresAt: number }
>();

async function resolveDelegatedAdminRoleViaRest(
  email: string,
  bearerToken: string
): Promise<string | null> {
  const cached = delegatedAdminRoleCache.get(email);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.role;
  }
  try {
    const dbName = FIREBASE_DATABASE_ID || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(dbName)}/documents/adminRoles/${encodeURIComponent(email)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (!resp.ok) {
      delegatedAdminRoleCache.set(email, { role: null, expiresAt: Date.now() + 20_000 });
      return null;
    }
    const doc = (await resp.json()) as {
      fields?: {
        active?: { booleanValue?: boolean };
        role?: { stringValue?: string };
      };
    };
    const isActive = doc?.fields?.active?.booleanValue === true;
    const roleVal = doc?.fields?.role?.stringValue || null;
    const allowed =
      isActive &&
      (roleVal === 'super_admin' ||
        roleVal === 'admin' ||
        roleVal === 'support_admin' ||
        roleVal === 'finance_admin' ||
        roleVal === 'readonly_admin')
        ? roleVal
        : null;
    delegatedAdminRoleCache.set(email, { role: allowed, expiresAt: Date.now() + 45_000 });
    return allowed;
  } catch {
    return null;
  }
}

async function verifyBearerAdminRequest(
  req: express.Request,
  claimedEmail: unknown,
  requirePrimarySuperAdmin: boolean,
  options?: {
    allowReadOnly?: boolean;
    allowedRoles?: string[];
  }
): Promise<{ ok: true; email: string; role: string } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { ok: false, status: 401, error: 'Missing Firebase Authentication Bearer token.' };
  }
  try {
    const decoded = await getAuth(firebaseAdminApp).verifyIdToken(token);
    const tokenEmail = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!tokenEmail || decoded.email_verified !== true) {
      recordSecurityEvent('admin_auth_denied', `Unverified email blocked on ${req.path}`, tokenEmail || decoded.uid);
      return { ok: false, status: 403, error: 'Verified admin email account required.' };
    }
    if (
      typeof claimedEmail === 'string' &&
      claimedEmail.trim() &&
      claimedEmail.trim().toLowerCase() !== tokenEmail
    ) {
      recordSecurityEvent('admin_auth_denied', `Claimed admin email mismatch on ${req.path}`, tokenEmail);
      return { ok: false, status: 403, error: 'Authenticated token email does not match admin request.' };
    }
    if (isPrimarySuperAdminEmail(tokenEmail)) {
      return { ok: true, email: tokenEmail, role: 'founder_super_admin' };
    }
    if (requirePrimarySuperAdmin) {
      recordSecurityEvent('admin_auth_denied', `Non-founder attempted founder route ${req.path}`, tokenEmail);
      return { ok: false, status: 403, error: 'Restricted to Primary Super Admin only.' };
    }
    const delegatedRole = await resolveDelegatedAdminRoleViaRest(tokenEmail, token);
    if (!delegatedRole) {
      recordSecurityEvent('admin_auth_denied', `Unauthorized admin access attempt on ${req.path}`, tokenEmail);
      return { ok: false, status: 403, error: 'Restricted to authorized Super Admin or delegated admin accounts.' };
    }
    if (delegatedRole === 'readonly_admin' && !options?.allowReadOnly) {
      recordSecurityEvent('admin_auth_denied', `Read-only admin mutation blocked on ${req.path}`, tokenEmail);
      return {
        ok: false,
        status: 403,
        error: 'Read-Only Admin accounts cannot modify configuration or execute state-changing actions.',
      };
    }
    if (options?.allowedRoles && !options.allowedRoles.includes(delegatedRole)) {
      recordSecurityEvent('admin_auth_denied', `Role ${delegatedRole} blocked on ${req.path}`, tokenEmail);
      return {
        ok: false,
        status: 403,
        error: `Admin role "${delegatedRole}" is not permitted for this action.`,
      };
    }
    return { ok: true, email: tokenEmail, role: delegatedRole };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired Firebase ID token.' };
  }
}

app.post('/api/admin/global-kill-switch', async (req, res) => {
  const { adminEmail, appShutdown, shutdownTitle, shutdownMessage } = req.body ?? {};
  const verified = await verifyBearerAdminRequest(req, adminEmail, true);
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  if (typeof appShutdown !== 'boolean') {
    return res.status(400).json({ error: 'appShutdown boolean flag is required.' });
  }
  liveGlobalKillSwitch = {
    appShutdown,
    shutdownTitle:
      typeof shutdownTitle === 'string' && shutdownTitle.trim()
        ? shutdownTitle.trim().slice(0, 140)
        : liveGlobalKillSwitch.shutdownTitle,
    shutdownMessage:
      typeof shutdownMessage === 'string' && shutdownMessage.trim()
        ? shutdownMessage.trim().slice(0, 500)
        : liveGlobalKillSwitch.shutdownMessage,
    updatedBy: verified.email,
    updatedAt: Date.now(),
  };
  saveAdminRuntimeStateToDisk();
  return res.json({ ok: true, globalKillSwitch: liveGlobalKillSwitch });
});

app.post('/api/admin/feature-kill-switch', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { adminEmail, featureKillSwitch } = body;
  const verified = await verifyBearerAdminRequest(req, adminEmail, false, {
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
  });
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  const f = (
    featureKillSwitch && typeof featureKillSwitch === 'object' ? featureKillSwitch : body
  ) as Record<string, unknown>;
  liveFeatureKillSwitch = {
    liveVoiceMode: f.liveVoiceMode !== false,
    appAutomation58: f.appAutomation58 !== false,
    callSecretary: f.callSecretary !== false,
    voiceAlarms: f.voiceAlarms !== false,
    codeVault: f.codeVault !== false,
    mediaVault: f.mediaVault !== false,
    autoHisab: f.autoHisab !== false,
    updatedAt: Math.max(Date.now(), Number(f.updatedAt) || 0),
  };
  saveAdminRuntimeStateToDisk();
  return res.json({ ok: true, featureKillSwitch: liveFeatureKillSwitch });
});

app.post('/api/admin/sessions/terminate', async (req, res) => {
  const { adminEmail, targetUid } = req.body ?? {};
  const verified = await verifyBearerAdminRequest(req, adminEmail, false, {
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
  });
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  if (typeof targetUid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid.trim())) {
    return res.status(400).json({ error: 'Valid targetUid is required.' });
  }
  const cleanUid = targetUid.trim();
  try {
    const userRecord = await getAuth(firebaseAdminApp).getUser(cleanUid).catch(() => null);
    if (userRecord?.email && isPrimarySuperAdminEmail(userRecord.email)) {
      return res.status(403).json({ error: 'Primary Super Admin session cannot be terminated.' });
    }
    await getAuth(firebaseAdminApp).revokeRefreshTokens(cleanUid).catch(() => null);
  } catch {
    // Non-fatal if Cloud Run lacks Service Account Token Creator; server terminatedSessions enforces immediate 401
  }
  const nowMs = Date.now();
  terminatedSessions[cleanUid] = {
    terminatedAt: nowMs,
    terminatedBy: verified.email,
  };
  saveAdminRuntimeStateToDisk();
  recordSecurityEvent('session_terminated', `Terminated active session for UID ${cleanUid}`, verified.email);
  return res.json({ ok: true, targetUid: cleanUid, terminatedAt: nowMs });
});

app.get('/api/admin/system-health', async (req, res) => {
  const verified = await verifyBearerAdminRequest(req, req.query.adminEmail, false, {
    allowReadOnly: true,
  });
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }

  const probeGemini = req.query.probeGemini === 'true';
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  // 1. Backend API check
  const backendCheck = {
    id: 'backend_api',
    label: 'Backend Server (Express)',
    status: 'operational' as const,
    detail: `Running on port ${PORT} · Uptime ${Math.round(process.uptime())}s`,
    checkedAt: Date.now(),
  };

  // 2. Cloud Firestore live REST check
  let firestoreStatus: 'operational' | 'degraded' | 'disconnected' = 'disconnected';
  let firestoreDetail = 'Unable to reach Cloud Firestore REST endpoint.';
  let firestoreLatency: number | undefined;
  try {
    const fsStart = Date.now();
    const dbName = FIREBASE_DATABASE_ID || '(default)';
    const fsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(dbName)}/documents/config/quotaSettings`;
    const fsResp = await fetch(fsUrl, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      signal: AbortSignal.timeout(4500),
    });
    firestoreLatency = Date.now() - fsStart;
    if (fsResp.ok || fsResp.status === 404) {
      firestoreStatus = 'operational';
      firestoreDetail = `Project ${FIREBASE_PROJECT_ID} · REST verified in ${firestoreLatency}ms`;
    } else if (fsResp.status === 401 || fsResp.status === 403) {
      firestoreStatus = 'degraded';
      firestoreDetail = `Firestore responded HTTP ${fsResp.status} (check rules/permissions)`;
    } else {
      firestoreStatus = 'degraded';
      firestoreDetail = `Firestore responded HTTP ${fsResp.status}`;
    }
  } catch (fsErr) {
    firestoreStatus = 'disconnected';
    firestoreDetail = fsErr instanceof Error ? fsErr.message.slice(0, 140) : 'Firestore connection timeout.';
  }

  // 3. Firebase Auth check (current admin token already verified above)
  const authCheck = {
    id: 'firebase_auth',
    label: 'Firebase Authentication',
    status: firebaseAdminApp ? ('operational' as const) : ('degraded' as const),
    detail: firebaseAdminApp
      ? `Admin ID token verification active (${FIREBASE_PROJECT_ID})`
      : 'Firebase Admin SDK not initialized.',
    checkedAt: Date.now(),
  };

  // 4. Gemini API & Key Rotator check
  refreshKeyCooldowns();
  const enabledSlots = keySlots.filter((s) => s.enabled && Boolean(s.apiKey));
  const healthySlots = enabledSlots.filter((s) => s.status === 'healthy');
  const cooldownSlots = enabledSlots.filter((s) => s.status === 'cooldown');
  const exhaustedSlots = enabledSlots.filter((s) => s.status === 'exhausted');
  let geminiStatus: 'operational' | 'degraded' | 'disconnected' | 'not_configured' = 'not_configured';
  let geminiDetail = 'No active Gemini API key configured in server key vault.';
  let geminiLatency: number | undefined;

  if (enabledSlots.length === 0) {
    geminiStatus = 'not_configured';
  } else if (probeGemini) {
    const active = getActiveHealthySlot();
    const gStart = Date.now();
    try {
      const ai = buildClientFromKey(active.apiKey);
      await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: 'Reply with OK.',
      });
      geminiLatency = Date.now() - gStart;
      geminiStatus = 'operational';
      geminiDetail = `Live probe passed via "${active.label}" (${geminiLatency}ms) · ${healthySlots.length}/${enabledSlots.length} healthy`;
    } catch (gErr) {
      geminiLatency = Date.now() - gStart;
      geminiStatus = isTransientModelError(gErr) ? 'degraded' : 'disconnected';
      geminiDetail = `Live probe failed: ${formatFriendlyGeminiError(gErr).slice(0, 140)}`;
    }
  } else if (healthySlots.length > 0) {
    geminiStatus = cooldownSlots.length > 0 || exhaustedSlots.length > 0 ? 'degraded' : 'operational';
    geminiDetail = `${healthySlots.length} healthy · ${cooldownSlots.length} cooldown · ${exhaustedSlots.length} exhausted (${enabledSlots.length} active slots)`;
  } else if (cooldownSlots.length > 0) {
    geminiStatus = 'degraded';
    geminiDetail = `All ${cooldownSlots.length} active slots currently in 90s rate-limit cooldown.`;
  } else {
    geminiStatus = 'disconnected';
    geminiDetail = `All ${exhaustedSlots.length} active key slots are marked exhausted/invalid.`;
  }

  // 5. Subscription & Quota enforcement engine
  const subCount = Object.keys(subscriptionUsageStore.privateUsers).length;
  const subCheck = {
    id: 'subscription_verification',
    label: 'Subscription & Quota Engine',
    status: 'operational' as const,
    detail: `Quota gate ${liveQuotaConfig.enforced ? 'Enforced' : 'Advisories only'} · ${subCount} tracked user ledger(s)`,
    checkedAt: Date.now(),
  };

  // 6. Payment / UPI readiness
  const merchant = resolveUpiMerchant();
  const hasPlaceholderVpa = !merchant.upiVpa || merchant.upiVpa.includes('YOUR_UPI_ID');
  const paymentCheck = {
    id: 'payment_verification',
    label: 'UPI & UTR Verification Pipeline',
    status: hasPlaceholderVpa ? ('degraded' as const) : ('operational' as const),
    detail: hasPlaceholderVpa
      ? 'Server fallback UPI VPA is unset (relies on Admin config/paymentSettings in Firestore).'
      : `Server merchant fallback active (${merchant.merchantName}) · UTR approval queue enabled`,
    checkedAt: Date.now(),
  };

  // 7. Netlify / Hosted Web App check (honest not_configured when unset)
  const netlifyUrl = (process.env.NETLIFY_APP_URL || process.env.VITE_PUBLIC_WEB_URL || '').trim().replace(/\/+$/, '');
  let netlifyStatus: 'operational' | 'degraded' | 'disconnected' | 'not_configured' = 'not_configured';
  let netlifyDetail = 'NETLIFY_APP_URL is not configured on backend environment — skipping synthetic pass.';
  let netlifyLatency: number | undefined;
  if (netlifyUrl && /^https?:\/\//i.test(netlifyUrl)) {
    try {
      const nStart = Date.now();
      const nResp = await fetch(netlifyUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(4000),
      });
      netlifyLatency = Date.now() - nStart;
      if (nResp.ok || (nResp.status >= 300 && nResp.status < 400)) {
        netlifyStatus = 'operational';
        netlifyDetail = `${netlifyUrl} reachable (${nResp.status}, ${netlifyLatency}ms)`;
      } else {
        netlifyStatus = 'degraded';
        netlifyDetail = `${netlifyUrl} returned HTTP ${nResp.status}`;
      }
    } catch (nErr) {
      netlifyStatus = 'disconnected';
      netlifyDetail = `Failed to reach ${netlifyUrl}: ${nErr instanceof Error ? nErr.message.slice(0, 120) : 'network error'}`;
    }
  }

  const services = [
    backendCheck,
    {
      id: 'cloud_firestore',
      label: 'Cloud Firestore Database',
      status: firestoreStatus,
      latencyMs: firestoreLatency,
      detail: firestoreDetail,
      checkedAt: Date.now(),
    },
    authCheck,
    {
      id: 'gemini_api',
      label: 'Gemini API & Key Rotation',
      status: geminiStatus,
      latencyMs: geminiLatency,
      detail: geminiDetail,
      checkedAt: Date.now(),
    },
    subCheck,
    paymentCheck,
    {
      id: 'netlify_webapp',
      label: 'Netlify / Public Web Deployment',
      status: netlifyStatus,
      latencyMs: netlifyLatency,
      detail: netlifyDetail,
      checkedAt: Date.now(),
    },
  ];

  const hasDisconnected = services.some((s) => s.id !== 'netlify_webapp' && s.status === 'disconnected');
  const hasDegraded = services.some((s) => s.status === 'degraded' || (s.id === 'gemini_api' && s.status === 'not_configured'));
  const overallStatus = hasDisconnected ? 'disconnected' : hasDegraded ? 'degraded' : 'operational';

  return res.json({
    ok: true,
    checkedAt: Date.now(),
    overallStatus,
    serverUptimeSec: Math.round(process.uptime()),
    memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    services,
    keyVaultSummary: {
      totalSlots: keySlots.length,
      healthy: healthySlots.length,
      cooldown: cooldownSlots.length,
      exhausted: exhaustedSlots.length,
      totalRequests: keySlots.reduce((acc, s) => acc + s.requestCount, 0),
      totalErrors: keySlots.reduce((acc, s) => acc + s.errorCount, 0),
      slots: getPublicKeySlots(),
    },
    recentErrors: recentServerErrors.slice(0, 25),
    telemetry: securityTelemetry,
  });
});

// Reconcile server runtime state from Firestore after container restart (when server updatedAt === 0 or stale)
app.post('/api/admin/reconcile-runtime', async (req, res) => {
  const { adminEmail, globalKillSwitch, featureKillSwitch, quotaConfig, aiBehavior } = req.body ?? {};
  const verified = await verifyBearerAdminRequest(req, adminEmail, false);
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  let changed = false;

  if (
    isPrimarySuperAdminEmail(verified.email) &&
    globalKillSwitch &&
    typeof globalKillSwitch === 'object'
  ) {
    const g = globalKillSwitch as Record<string, unknown>;
    const incomingTs = Number(g.updatedAt) || 0;
    if (incomingTs > liveGlobalKillSwitch.updatedAt) {
      liveGlobalKillSwitch = {
        appShutdown: Boolean(g.appShutdown),
        shutdownTitle:
          typeof g.shutdownTitle === 'string' && g.shutdownTitle.trim()
            ? g.shutdownTitle.trim().slice(0, 140)
            : liveGlobalKillSwitch.shutdownTitle,
        shutdownMessage:
          typeof g.shutdownMessage === 'string' && g.shutdownMessage.trim()
            ? g.shutdownMessage.trim().slice(0, 500)
            : liveGlobalKillSwitch.shutdownMessage,
        updatedBy: verified.email,
        updatedAt: incomingTs,
      };
      changed = true;
    }
  }

  if (featureKillSwitch && typeof featureKillSwitch === 'object') {
    const f = featureKillSwitch as Record<string, unknown>;
    const incomingTs = Number(f.updatedAt) || 0;
    if (incomingTs > liveFeatureKillSwitch.updatedAt) {
      liveFeatureKillSwitch = {
        liveVoiceMode: f.liveVoiceMode !== false,
        appAutomation58: f.appAutomation58 !== false,
        callSecretary: f.callSecretary !== false,
        voiceAlarms: f.voiceAlarms !== false,
        codeVault: f.codeVault !== false,
        mediaVault: f.mediaVault !== false,
        autoHisab: f.autoHisab !== false,
        updatedAt: incomingTs,
      };
      changed = true;
    }
  }

  const normalizedQuota = normalizeQuotaConfig(quotaConfig);
  if (normalizedQuota && normalizedQuota.updatedAt > liveQuotaConfig.updatedAt) {
    liveQuotaConfig = normalizedQuota;
    changed = true;
  }

  const normalizedBehavior = normalizeAiBehaviorConfig(aiBehavior);
  if (normalizedBehavior && normalizedBehavior.updatedAt > liveAiBehaviorConfig.updatedAt) {
    liveAiBehaviorConfig = normalizedBehavior;
    changed = true;
  }

  if (changed) {
    saveAdminRuntimeStateToDisk();
  }
  return res.json({
    ok: true,
    reconciled: changed,
    globalKillSwitch: liveGlobalKillSwitch,
    featureKillSwitch: liveFeatureKillSwitch,
    quotaConfig: liveQuotaConfig,
    aiBehavior: liveAiBehaviorConfig,
  });
});

const handleKeyRotatorGet = async (req: express.Request, res: express.Response) => {
  try {
    const verified = await verifyBearerAdminRequest(req, req.query.adminEmail, true);
    if (!verified.ok) {
      return res.status(verified.status).json({ ok: false, error: verified.error });
    }
    return res.json(buildKeyVaultResponse({ ok: true }));
  } catch (err) {
    console.error('[KeyVault] GET /api/admin/key-rotator error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ ok: false, error: 'Failed to inspect Key Vault status.' });
  }
};

app.get(['/api/admin/key-rotator', '/api/admin/key-rotator/status'], handleKeyRotatorGet);

const handleKeyRotatorMutate = async (req: express.Request, res: express.Response) => {
  try {
    const {
      adminEmail,
      action,
      label,
      apiKey,
      keys,
      slotId,
      activateImmediately,
      encryptedPayload,
    } = req.body ?? {};
    const verified = await verifyBearerAdminRequest(req, adminEmail, true);
    if (!verified.ok) {
      return res.status(verified.status).json({ ok: false, error: verified.error });
    }

  const isValidKeyString = (raw: string): boolean =>
    Boolean(
      raw &&
        raw !== 'MY_GEMINI_API_KEY' &&
        raw !== 'YOUR_API_KEY' &&
        /^[A-Za-z0-9_.\-]{20,180}$/.test(raw)
    );

  if (action === 'restore_backup') {
    if (typeof encryptedPayload !== 'string' || encryptedPayload.trim().length < 10) {
      return res.status(400).json({ ok: false, error: 'Valid encrypted backup payload is required.' });
    }
    try {
      const { restoredCount } = restoreEncryptedVaultBackup(encryptedPayload.trim());
      return res.json(
        buildKeyVaultResponse({
          ok: true,
          restoredCount,
          note:
            restoredCount > 0
              ? `Restored ${restoredCount} encrypted Gemini key(s) from Firestore cloud backup.`
              : 'Cloud Key Vault already in sync with server.',
        })
      );
    } catch (err) {
      return res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to restore encrypted backup.',
      });
    }
  }

  if (action === 'bulk_add') {
    if (!Array.isArray(keys) || keys.length === 0) {
      return res.status(400).json({ ok: false, error: 'Provide at least one Gemini API key to import.' });
    }
    const capped = keys.slice(0, 500);
    let addedCount = 0;
    let updatedCount = 0;
    let rejectedCount = 0;
    const rejectedErrors: string[] = [];

    for (let i = 0; i < capped.length; i += 1) {
      const item = capped[i];
      const rawKey =
        typeof item === 'string'
          ? item.trim()
          : item && typeof item === 'object' && typeof (item as { apiKey?: unknown }).apiKey === 'string'
            ? (item as { apiKey: string }).apiKey.trim()
            : '';
      const rawLabel =
        item && typeof item === 'object' && typeof (item as { label?: unknown }).label === 'string'
          ? (item as { label: string }).label.trim()
          : '';

      if (!isValidKeyString(rawKey)) {
        rejectedCount += 1;
        if (rejectedErrors.length < 5) {
          rejectedErrors.push(`Entry #${i + 1}: invalid key format`);
        }
        continue;
      }

      const duplicate = keySlots.find((s) => s.apiKey === rawKey);
      if (duplicate) {
        duplicate.enabled = true;
        duplicate.status = 'healthy';
        duplicate.cooldownUntil = undefined;
        duplicate.lastError = undefined;
        if (rawLabel) {
          duplicate.label = rawLabel.slice(0, 60);
        }
        updatedCount += 1;
        continue;
      }

      const newSlot: KeySlotInternal = {
        id: `slot_admin_${Date.now().toString(36)}_${i.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        label: rawLabel ? rawLabel.slice(0, 60) : `Gemini Key #${keySlots.length + 1}`,
        source: 'admin',
        apiKey: rawKey,
        enabled: true,
        status: 'healthy',
        errorCount: 0,
        requestCount: 0,
      };
      keySlots.push(newSlot);
      if (!activeSlotId) {
        activeSlotId = newSlot.id;
      }
      addedCount += 1;
    }

    if (addedCount === 0 && updatedCount === 0) {
      return res.status(400).json({
        ok: false,
        addedCount: 0,
        updatedCount: 0,
        rejectedCount,
        rejectedErrors,
        error: 'No valid Gemini API keys found in bulk import batch.',
      });
    }

    ensureValidActiveSlotId();
    saveKeyVaultToDisk();
    return res.json(
      buildKeyVaultResponse({
        ok: true,
        addedCount,
        updatedCount,
        rejectedCount,
        rejectedErrors,
        note: `Vault merged ${addedCount} new key(s)${updatedCount > 0 ? `, refreshed ${updatedCount} existing` : ''}${rejectedCount > 0 ? `, skipped ${rejectedCount} invalid` : ''}.`,
      })
    );
  }

  if (action === 'add') {
    const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!isValidKeyString(cleanKey)) {
      return res.status(400).json({
        ok: false,
        error: 'Enter a valid Gemini API key (e.g. AIza... or AQ..., minimum 20 characters, no spaces).',
      });
    }
    const duplicate = keySlots.find((s) => s.apiKey === cleanKey);
    if (duplicate) {
      duplicate.enabled = true;
      duplicate.status = 'healthy';
      duplicate.cooldownUntil = undefined;
      duplicate.lastError = undefined;
      if (typeof label === 'string' && label.trim()) {
        duplicate.label = label.trim().slice(0, 60);
      }
      if (activateImmediately) {
        activeSlotId = duplicate.id;
      }
      saveKeyVaultToDisk();
      return res.json(buildKeyVaultResponse({ ok: true, note: `Updated existing key slot "${duplicate.label}".` }));
    }
    const cleanLabel =
      typeof label === 'string' && label.trim()
        ? label.trim().slice(0, 60)
        : `Gemini Key #${keySlots.length + 1}`;
    const newSlot: KeySlotInternal = {
      id: `slot_admin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel,
      source: 'admin',
      apiKey: cleanKey,
      enabled: true,
      status: 'healthy',
      errorCount: 0,
      requestCount: 0,
    };
    keySlots.push(newSlot);
    if (activateImmediately || !activeSlotId) {
      activeSlotId = newSlot.id;
    }
    saveKeyVaultToDisk();
    return res.json(buildKeyVaultResponse({ ok: true, note: `Added "${cleanLabel}" to encrypted Key Vault.` }));
  }

  if (action === 'rotate_next') {
    const next = advanceActiveSlotCircular();
    saveKeyVaultToDisk();
    return res.json(
      buildKeyVaultResponse({
        ok: true,
        note: next ? `Rotated active slot sequentially to "${next.label}".` : 'No enabled key slots available.',
      })
    );
  }

  if (action === 'activate') {
    if (typeof slotId !== 'string' || !slotId.trim()) {
      return res.status(400).json({ ok: false, error: 'Valid slotId is required to activate a key slot.' });
    }
    const target = keySlots.find((s) => s.id === slotId);
    if (!target) return res.status(404).json({ ok: false, error: 'Key slot not found.' });
    if (!target.apiKey) return res.status(400).json({ ok: false, error: 'Slot has no configured key.' });
    target.enabled = true;
    target.status = 'healthy';
    target.cooldownUntil = undefined;
    target.lastError = undefined;
    activeSlotId = target.id;
    saveKeyVaultToDisk();
    return res.json(buildKeyVaultResponse({ ok: true }));
  }

  if (action === 'toggle') {
    if (typeof slotId !== 'string' || !slotId.trim()) {
      return res.status(400).json({ ok: false, error: 'Valid slotId is required to toggle a key slot.' });
    }
    const target = keySlots.find((s) => s.id === slotId);
    if (!target) return res.status(404).json({ ok: false, error: 'Key slot not found.' });
    if (!target.apiKey) return res.status(400).json({ ok: false, error: 'Slot has no configured key.' });
    target.enabled = !target.enabled;
    if (target.enabled) {
      target.status = 'healthy';
      target.cooldownUntil = undefined;
      target.lastError = undefined;
    } else if (activeSlotId === target.id) {
      activeSlotId = null;
    }
    ensureValidActiveSlotId();
    saveKeyVaultToDisk();
    return res.json(buildKeyVaultResponse({ ok: true }));
  }

  if (action === 'remove') {
    if (typeof slotId !== 'string' || !slotId.trim()) {
      return res.status(400).json({ ok: false, error: 'Valid slotId is required to remove a key slot.' });
    }
    const idx = keySlots.findIndex((s) => s.id === slotId);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Key slot not found.' });
    const target = keySlots[idx];
    if (target.source === 'env') {
      // Allow bypassing/disabling env key and auto-switching to next key
      target.enabled = false;
      if (activeSlotId === target.id) activeSlotId = null;
      ensureValidActiveSlotId();
      saveKeyVaultToDisk();
      return res.json(
        buildKeyVaultResponse({
          ok: true,
          note: 'Environment key disabled and bypassed to next active key.',
        })
      );
    }
    const wasActive = activeSlotId === target.id;
    keySlots.splice(idx, 1);
    if (wasActive) activeSlotId = null;
    ensureValidActiveSlotId();
    saveKeyVaultToDisk();
    return res.json(buildKeyVaultResponse({ ok: true }));
  }

  if (action === 'test') {
    if (typeof slotId !== 'string' || !slotId.trim()) {
      return res.status(400).json({ ok: false, error: 'Valid slotId is required to test a key slot.' });
    }
    const target = keySlots.find((s) => s.id === slotId);
    if (!target) return res.status(404).json({ ok: false, error: 'Key slot not found.' });
    if (!target.apiKey) return res.status(400).json({ ok: false, error: 'Slot has no configured key.' });
    const started = Date.now();
    try {
      const ai = buildClientFromKey(target.apiKey);
      let testedModel = 'gemini-3.1-flash-lite';
      try {
        await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: 'Reply with OK only.',
        });
      } catch (liteErr) {
        if (!isTransientModelError(liteErr)) throw liteErr;
        testedModel = 'gemini-4-hydrogen';
        await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: 'Reply with OK only.',
          config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
        });
      }
      target.status = 'healthy';
      target.cooldownUntil = undefined;
      target.lastError = undefined;
      target.lastUsedAt = Date.now();
      return res.json(
        buildKeyVaultResponse({
          ok: true,
          testResult: {
            ok: true,
            latencyMs: Date.now() - started,
            message: `Key verified live (${testedModel}).`,
          },
        })
      );
    } catch (err) {
      const msg = formatFriendlyGeminiError(err).slice(0, 180);
      target.errorCount += 1;
      target.lastError = msg;
      if (isHardAuthKeyError(err)) {
        target.status = 'exhausted';
        target.cooldownUntil = undefined;
      } else if (isKeyFailoverError(err)) {
        target.status = 'cooldown';
        target.cooldownUntil = Date.now() + KEY_COOLDOWN_MS;
      } else if (!isTransientModelError(err)) {
        target.status = 'cooldown';
        target.cooldownUntil = Date.now() + KEY_COOLDOWN_MS;
      }
      return res.json(
        buildKeyVaultResponse({
          ok: true,
          testResult: { ok: false, latencyMs: Date.now() - started, message: msg },
        })
      );
    }
  }

  if (action === 'reset') {
    for (const slot of keySlots) {
      if (slot.apiKey) {
        slot.status = 'healthy';
        slot.cooldownUntil = undefined;
        slot.lastError = undefined;
      }
    }
    ensureValidActiveSlotId();
    saveKeyVaultToDisk();
    return res.json(buildKeyVaultResponse({ ok: true }));
  }

    return res.status(400).json({ ok: false, error: 'Unsupported key rotator action.' });
  } catch (err) {
    console.error('[KeyVault] POST /api/admin/key-rotator error:', err instanceof Error ? err.message : err);
    return res.status(500).json({
      ok: false,
      error: 'Internal Key Vault error while processing request.',
    });
  }
};

app.post('/api/admin/key-rotator', handleKeyRotatorMutate);
app.put('/api/admin/key-rotator', handleKeyRotatorMutate);

// #3 Session Heartbeat (returns server-observed IP for Live User & Device Inspector)
app.post('/api/session/heartbeat', async (req, res) => {
  const verifiedUser = await verifyBearerUserRequest(req);
  if (!verifiedUser.ok) {
    return res.status(verifiedUser.status).json({
      error: verifiedUser.error,
      ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
    });
  }
  const fwd = req.headers['x-forwarded-for'];
  let ip = Array.isArray(fwd)
    ? fwd[0]
    : typeof fwd === 'string'
      ? fwd.split(',')[0].trim()
      : req.socket.remoteAddress || '127.0.0.1';
  ip = ip.replace(/^::ffff:/, '').slice(0, 64);
  res.json({
    ok: true,
    ipAddress: ip || '127.0.0.1',
    serverTimeMs: Date.now(),
  });
});

app.post('/api/admin/quota-config', async (req, res) => {
  const { adminEmail, quotaConfig } = req.body ?? {};
  const verified = await verifyBearerAdminRequest(req, adminEmail, false, {
    allowedRoles: ['super_admin', 'admin', 'finance_admin', 'support_admin'],
  });
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  const normalized = normalizeQuotaConfig(quotaConfig);
  if (!normalized) {
    return res.status(400).json({ error: 'Invalid quota configuration payload.' });
  }
  liveQuotaConfig = {
    ...normalized,
    updatedAt: Math.max(Date.now(), normalized.updatedAt),
  };
  saveAdminRuntimeStateToDisk();
  return res.json({ ok: true, quotaConfig: liveQuotaConfig });
});

app.get('/api/admin/quota-config', (_req, res) => {
  res.json({ quotaConfig: liveQuotaConfig });
});

// Server-authoritative Subscription & Usage Status Endpoints
app.get('/api/subscription/status', async (req, res) => {
  const verifiedUser = await verifyBearerUserRequest(req);
  if (!verifiedUser.ok) {
    return res.status(verifiedUser.status).json({
      error: verifiedUser.error,
      ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
    });
  }
  const nowMs = Date.now();
  const { fsUserDoc, effectiveSub } = await resolveAuthenticatedSubscriptionContext(
    verifiedUser,
    nowMs
  );
  const usage = reconcileUsageCounters({
    uid: verifiedUser.uid,
    subscription: effectiveSub,
    firestoreDoc: fsUserDoc,
    storedRecord: subscriptionUsageStore.privateUsers[verifiedUser.uid] ?? null,
    nowMs,
  });
  const snapshot = buildSubscriptionSnapshot({
    subscription: effectiveSub,
    usage,
    policy: liveQuotaConfig,
    nowMs,
  });
  return res.json({ ok: true, subscription: snapshot });
});

app.post('/api/subscription/downgrade', async (req, res) => {
  const verifiedUser = await verifyBearerUserRequest(req);
  if (!verifiedUser.ok) {
    return res.status(verifiedUser.status).json({
      error: verifiedUser.error,
      ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
    });
  }
  const nowMs = Date.now();
  const { fsUserDoc, effectiveSub } = await resolveAuthenticatedSubscriptionContext(
    verifiedUser,
    nowMs
  );
  const prevPlan = effectiveSub.activePlan;
  const updatedOk = await commitFirestoreUserFieldsViaRest({
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIREBASE_DATABASE_ID,
    uid: verifiedUser.uid,
    bearerToken: verifiedUser.bearerToken,
    fields: {
      activePlan: { stringValue: 'free' },
      activeModel: { stringValue: PLAN_CATALOG.free.modelId },
      subscriptionStatus: { stringValue: 'cancelled' },
      subscriptionExpiresAt: { integerValue: '0' },
      billingCycleStart: { integerValue: '0' },
      billingCycleEnd: { integerValue: '0' },
      lastSubscriptionPlan: { stringValue: prevPlan },
    },
  });
  if (!updatedOk) {
    return res.status(500).json({ error: 'Unable to update subscription status in Firestore.' });
  }
  if (prevPlan !== 'free') {
    await appendSubscriptionHistoryViaRest({
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
      uid: verifiedUser.uid,
      bearerToken: verifiedUser.bearerToken,
      plan: 'free',
      previousPlan: prevPlan,
      action: 'downgraded',
      amountInr: 0,
      note: 'User switched back to permanently free plan.',
    });
  }
  const existing = subscriptionUsageStore.privateUsers[verifiedUser.uid];
  const freeSub = resolveEffectiveSubscription({
    uid: verifiedUser.uid,
    firestoreDoc: fsUserDoc
      ? {
          ...fsUserDoc,
          activePlan: 'free',
          subscriptionStatus: 'cancelled',
          subscriptionExpiresAt: 0,
          billingCycleStart: 0,
          billingCycleEnd: 0,
          lastSubscriptionPlan: prevPlan,
        }
      : null,
    storedRecord: existing,
    nowMs,
  });
  const usage = reconcileUsageCounters({
    uid: verifiedUser.uid,
    subscription: freeSub,
    firestoreDoc: fsUserDoc,
    storedRecord: existing,
    nowMs,
  });
  subscriptionUsageStore.privateUsers[verifiedUser.uid] = usage;
  saveSubscriptionStore(subscriptionUsageStore);

  return res.json({
    ok: true,
    subscription: buildSubscriptionSnapshot({
      subscription: freeSub,
      usage,
      policy: liveQuotaConfig,
      nowMs,
    }),
  });
});

app.post('/api/subscription/admin-update', async (req, res) => {
  const { adminEmail, targetUid, plan, mode, note } = req.body ?? {};
  const verified = await verifyBearerAdminRequest(req, adminEmail, false, {
    allowedRoles: ['super_admin', 'admin', 'finance_admin', 'support_admin'],
  });
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  if (
    typeof targetUid !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid.trim()) ||
    (plan !== 'free' && plan !== 'pro' && plan !== 'ultra')
  ) {
    return res.status(400).json({ error: 'Valid targetUid and plan (free | pro | ultra) are required.' });
  }

  const cleanUid = targetUid.trim();
  const targetPlan = plan as PlanTier;
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const nowMs = Date.now();
  const existingUser = await fetchFirestoreUserSubscriptionViaRest({
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIREBASE_DATABASE_ID,
    uid: cleanUid,
    bearerToken,
  });
  if (!existingUser) {
    return res.status(404).json({ error: 'Target user profile not found.' });
  }

  const prevPlan = existingUser.activePlan;
  const isRenewal = mode === 'renew' && targetPlan !== 'free';
  const currentExp = existingUser.subscriptionExpiresAt ?? 0;
  const nextExpiresAt =
    targetPlan === 'free'
      ? 0
      : isRenewal && currentExp > nowMs
        ? currentExp + SUBSCRIPTION_BILLING_PERIOD_MS
        : nowMs + SUBSCRIPTION_BILLING_PERIOD_MS;
  const cycleStart = targetPlan === 'free' ? 0 : nowMs;
  const cycleEnd = targetPlan === 'free' ? 0 : nowMs + SUBSCRIPTION_BILLING_PERIOD_MS;
  const nextMonthlyKey = resolveCycleUsageKey(
    targetPlan,
    targetPlan === 'free' ? null : cycleStart,
    nowMs
  );

  const fields: Record<string, { stringValue?: string; integerValue?: string }> = {
    activePlan: { stringValue: targetPlan },
    activeModel: { stringValue: PLAN_CATALOG[targetPlan].modelId },
    subscriptionStatus: { stringValue: targetPlan === 'free' ? 'free' : 'active' },
    subscriptionStartedAt: { integerValue: String(targetPlan === 'free' ? 0 : nowMs) },
    subscriptionExpiresAt: { integerValue: String(nextExpiresAt) },
    billingCycleStart: { integerValue: String(cycleStart) },
    billingCycleEnd: { integerValue: String(cycleEnd) },
    lastSubscriptionPlan: { stringValue: prevPlan },
  };
  if (targetPlan !== 'free') {
    fields.monthlyUsageKey = { stringValue: nextMonthlyKey };
    fields.monthlyMessagesUsed = { integerValue: '0' };
  }

  const savedOk = await commitFirestoreUserFieldsViaRest({
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIREBASE_DATABASE_ID,
    uid: cleanUid,
    bearerToken,
    fields,
  });
  if (!savedOk) {
    return res.status(500).json({ error: 'Failed to update subscription in Firestore.' });
  }

  const historyAction =
    targetPlan === 'free'
      ? 'downgraded'
      : isRenewal
        ? 'renewed'
        : prevPlan === 'pro' && targetPlan === 'ultra'
          ? 'upgraded'
          : 'activated';

  await appendSubscriptionHistoryViaRest({
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIREBASE_DATABASE_ID,
    uid: cleanUid,
    bearerToken,
    plan: targetPlan,
    previousPlan: prevPlan,
    action: historyAction,
    amountInr: PERMANENT_PLAN_PRICES_INR[targetPlan],
    note:
      typeof note === 'string' && note.trim()
        ? note.trim().slice(0, 300)
        : `Admin (${verified.email}) ${historyAction} plan to ${PLAN_CATALOG[targetPlan].name}.`,
    actorEmail: verified.email,
    expiresAt: nextExpiresAt,
  });

  // Update server ledger cleanly so quota reset on renewal/upgrade applies immediately
  const cached = subscriptionUsageStore.privateUsers[cleanUid];
  subscriptionUsageStore.privateUsers[cleanUid] = {
    uid: cleanUid,
    activePlan: targetPlan,
    subscriptionStatus: targetPlan === 'free' ? 'free' : 'active',
    subscriptionStartedAt: targetPlan === 'free' ? null : nowMs,
    subscriptionExpiresAt: targetPlan === 'free' ? null : nextExpiresAt,
    billingCycleStart: targetPlan === 'free' ? null : cycleStart,
    billingCycleEnd: targetPlan === 'free' ? null : cycleEnd,
    lastSubscriptionPlan: prevPlan,
    dailyUsageDate: cached?.dailyUsageDate || '',
    dailyMessagesUsed: cached?.dailyMessagesUsed || 0,
    monthlyUsageKey: nextMonthlyKey,
    monthlyMessagesUsed: targetPlan === 'free' ? cached?.monthlyMessagesUsed || 0 : 0,
    updatedAt: nowMs,
  };
  saveSubscriptionStore(subscriptionUsageStore);

  return res.json({
    ok: true,
    activePlan: targetPlan,
    subscriptionExpiresAt: nextExpiresAt || null,
  });
});

// AI-Driven Super-Admin Dashboard Copilot Route
const adminCopilotTools: FunctionDeclaration[] = [
  {
    name: 'inspect_daily_token_stats',
    description:
      'Analyze today (IST) and overall token consumption from live telemetry: who spent the most tokens today, who spent the least tokens today, and total tokens/cost.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeZeroUsers: {
          type: Type.BOOLEAN,
          description: 'If true, also mention registered users with 0 tokens today alongside lowest active spender.',
        },
      },
    },
  },
  {
    name: 'inspect_utr_requests',
    description: 'List or summarize pending/recent UPI UTR payment verification requests.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        statusFilter: { type: Type.STRING, enum: ['all', 'pending', 'approved', 'rejected'] },
      },
    },
  },
  {
    name: 'navigate_admin_tab',
    description: 'Open or switch directly to an Admin Dashboard page/tab.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tabId: {
          type: Type.STRING,
          enum: [
            'overview',
            'reports',
            'payments',
            'pricing',
            'quotas',
            'promos',
            'keys',
            'tokens',
            'wallet',
            'ai_tone',
            'killswitch',
            'apps',
            'users',
            'roles',
            'sessions',
            'scams',
            'announcements',
            'broadcast',
            'popup',
            'audit',
            'health',
          ],
        },
      },
      required: ['tabId'],
    },
  },
  {
    name: 'set_plan_pricing',
    description: 'Update Pro or Ultra Pro plan subtitles/taglines (permanent prices are fixed at Pro ₹399/mo & Ultra Pro ₹599/mo).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        proPriceInr: { type: Type.NUMBER },
        ultraPriceInr: { type: Type.NUMBER },
        proSubtitle: { type: Type.STRING },
        ultraSubtitle: { type: Type.STRING },
      },
    },
  },
  {
    name: 'set_quota_policy',
    description: 'Update central AI message quota settings (enforced toggle, Free daily limit & Free monthly limit).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        enforced: { type: Type.BOOLEAN },
        limitScope: { type: Type.STRING, enum: ['daily', 'monthly', 'hourly', 'session'] },
        freeDailyLimit: { type: Type.NUMBER },
        freeMonthlyLimit: { type: Type.NUMBER },
        freeLimit: { type: Type.NUMBER },
        proLimit: { type: Type.NUMBER },
        ultraLimit: { type: Type.NUMBER },
      },
    },
  },
  {
    name: 'manage_user_suspension',
    description: 'Suspend/ban or reactivate/unban a specific user account by email, name, or UID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetQuery: { type: Type.STRING, description: 'User email, phone, name, or UID.' },
        suspend: { type: Type.BOOLEAN },
        reason: { type: Type.STRING },
      },
      required: ['targetQuery', 'suspend'],
    },
  },
  {
    name: 'change_user_plan',
    description: 'Upgrade or downgrade a user plan to free, pro, or ultra.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetQuery: { type: Type.STRING },
        plan: { type: Type.STRING, enum: ['free', 'pro', 'ultra'] },
      },
      required: ['targetQuery', 'plan'],
    },
  },
  {
    name: 'grant_wallet_or_token_offer',
    description:
      'Credit or launch a wallet token/message bonus offer for a specific user or across a user segment (e.g., "aaj 2000 token ka offer chalu kar do" -> scope=all_users, tokenBonus=2000, optional broadcast announcement).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        scope: {
          type: Type.STRING,
          enum: ['single_user', 'all_users', 'free_users', 'pro_users', 'ultra_users'],
        },
        targetQuery: {
          type: Type.STRING,
          description: 'Required when scope is single_user (email, name, phone, or UID).',
        },
        tokenBonus: { type: Type.NUMBER, description: 'Token bonus amount (e.g. 2000).' },
        messageCredits: { type: Type.NUMBER, description: 'Optional extra bonus message credits.' },
        reason: { type: Type.STRING },
        broadcastTitle: { type: Type.STRING, description: 'Optional live banner announcement title.' },
        broadcastMessage: { type: Type.STRING, description: 'Optional live banner announcement text.' },
      },
      required: ['scope', 'tokenBonus'],
    },
  },
  {
    name: 'manage_promo_code',
    description: 'Create, update, pause/resume, or delete a UPI checkout promo code.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: { type: Type.STRING, enum: ['create_or_update', 'pause', 'resume', 'delete'] },
        code: { type: Type.STRING },
        discountPercent: { type: Type.NUMBER },
        applicablePlans: { type: Type.STRING, enum: ['all', 'pro', 'ultra'] },
        validUntil: { type: Type.STRING, description: 'YYYY-MM-DD' },
      },
      required: ['mode', 'code'],
    },
  },
  {
    name: 'set_broadcast_banner',
    description: 'Publish or clear the live top broadcast banner shown to all users.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        active: { type: Type.BOOLEAN },
        title: { type: Type.STRING },
        message: { type: Type.STRING },
        severity: { type: Type.STRING, enum: ['info', 'warning', 'promo'] },
      },
      required: ['active'],
    },
  },
  {
    name: 'set_popup_banner',
    description: 'Publish or turn off the startup pop-up announcement modal shown to users.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        active: { type: Type.BOOLEAN },
        title: { type: Type.STRING },
        message: { type: Type.STRING },
        ctaLabel: { type: Type.STRING },
        ctaUrl: { type: Type.STRING },
      },
      required: ['active'],
    },
  },
  {
    name: 'set_feature_kill_switch',
    description: 'Enable or pause a major app feature globally via Remote Kill-Switch.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        featureKey: {
          type: Type.STRING,
          enum: [
            'liveVoiceMode',
            'appAutomation58',
            'callSecretary',
            'voiceAlarms',
            'codeVault',
            'mediaVault',
            'autoHisab',
          ],
        },
        enabled: { type: Type.BOOLEAN },
      },
      required: ['featureKey', 'enabled'],
    },
  },
  {
    name: 'set_master_app_switch',
    description: 'Globally turn ON or OFF a specific app or all 58 apps in the Admin 58-App Hub.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: { type: Type.STRING, description: 'Specific app name (or "ALL" if batchScope=all).' },
        enabled: { type: Type.BOOLEAN },
        batchScope: { type: Type.STRING, enum: ['single', 'all'] },
      },
      required: ['enabled'],
    },
  },
  {
    name: 'set_ai_behavior',
    description: 'Update global AI tone preset, response length, enforced language, or custom system prompt override.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tonePreset: {
          type: Type.STRING,
          enum: ['balanced', 'hinglish_friendly', 'executive_concise', 'technical_expert', 'formal_polite'],
        },
        responseLength: { type: Type.STRING, enum: ['concise', 'balanced', 'detailed'] },
        enforceLanguage: { type: Type.STRING, enum: ['auto', 'en-IN', 'hi-IN', 'hinglish'] },
        systemPromptOverride: { type: Type.STRING },
      },
    },
  },
  {
    name: 'trigger_key_vault_action',
    description: 'Founder-only action for the server-side Gemini API Key Vault (reset cooldown/exhausted slots or activate/toggle a slot). Never expose full raw keys.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ['open_vault', 'reset_health', 'activate_slot', 'toggle_slot'] },
        slotIdOrLabel: { type: Type.STRING },
      },
      required: ['action'],
    },
  },
  {
    name: 'export_admin_csv',
    description: 'Download a CSV report for users, payments, or token usage leaderboard.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: { type: Type.STRING, enum: ['users', 'payments', 'tokens'] },
      },
      required: ['kind'],
    },
  },
];

app.post('/api/admin/ai-command', async (req, res) => {
  try {
    const { adminEmail, command, history = [], snapshot = {} } = req.body ?? {};
    const verified = await verifyBearerAdminRequest(req, adminEmail, false, { allowReadOnly: true });
    if (!verified.ok) {
      return res.status(verified.status).json({ error: verified.error });
    }
    if (!command || typeof command !== 'string' || !command.trim()) {
      return res.status(400).json({ error: 'Admin command text is required.' });
    }

    const isFounder = isPrimarySuperAdminEmail(verified.email);
    const isReadOnly = verified.role === 'readonly_admin';
    const snapshotJson = JSON.stringify(snapshot).slice(0, 28000);

    const systemInstruction = `You are the **Super-Admin AI Command Copilot** for AI Memory Pass, helping ${verified.email} (${isFounder ? 'Founder Super Admin' : verified.role}).
Match the exact language/script of the admin's command (Hindi, Hinglish, or English) naturally and concisely.
You have full read access to the live Admin Dashboard snapshot below:
LIVE SNAPSHOT:
${snapshotJson}

Rules:
- For analytics/status questions (like "aaj sabse zyada aur sabse kam token kisne kharch kiya?", "pending UTR kitne hain?", "revenue kya hai?"), inspect the snapshot carefully (and/or call inspect_daily_token_stats / inspect_utr_requests) and quote exact names/emails, numbers, and IST date. Note both the lowest active spender (>0 tokens today) AND count of 0-token registered users when relevant.
- ${isReadOnly ? 'READ-ONLY ACCESS: This admin has Read-Only permissions and CANNOT modify settings, prices, plans, keys, or users. Politely explain if asked to mutate anything.' : 'For offer/action commands (e.g., "aaj 2000 token ka offer chalu kar do", "banner lagao", "Zomato global off kar do", "price badal do", "user ko ban/upgrade karo"), call the matching tool(s)! All state-modifying actions will automatically be shown to the admin as Confirm/Cancel cards before execution.'}
- Only Founder Super Admin (${PRIMARY_ADMIN_EMAIL}) can mutate Gemini API Key Vault or Admin Roles; if a non-founder asks, explain that politely and skip key/role mutation tools.
- Never invent user emails or UTR numbers not present in the snapshot.`;

    const chatContents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
    if (Array.isArray(history)) {
      for (const h of history.slice(-6)) {
        if (h && typeof h === 'object' && 'content' in h && (h.role === 'user' || h.role === 'assistant')) {
          chatContents.push({
            role: h.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: String(h.content).slice(0, 1000) }],
          });
        }
      }
    }
    chatContents.push({ role: 'user', parts: [{ text: command.trim().slice(0, 2000) }] });

    const routingChain: GeminiRouteCandidate[] = [
      { model: 'gemini-4-hydrogen', modelLabel: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
      { model: 'gemini-3.1-flash-lite', modelLabel: 'gemini-3.1-flash-lite (backup)' },
    ];

    const snapObj = (snapshot && typeof snapshot === 'object' ? snapshot : {}) as Record<string, unknown>;
    const tokenStats = (snapObj.tokenStats && typeof snapObj.tokenStats === 'object'
      ? snapObj.tokenStats
      : {}) as Record<string, unknown>;
    const pendingUtrs = Array.isArray(snapObj.pendingUtrs) ? snapObj.pendingUtrs : [];

    const proposedActions: Array<{
      id: string;
      tool: string;
      title: string;
      summary: string;
      riskLevel: 'read' | 'medium' | 'high';
      requiresConfirmation: boolean;
      params: Record<string, unknown>;
    }> = [];

    const readOnlyAllowedTools = new Set([
      'inspect_daily_token_stats',
      'inspect_utr_requests',
      'navigate_admin_tab',
      'export_admin_csv',
    ]);
    const activeCopilotTools = isReadOnly
      ? adminCopilotTools.filter((t) => readOnlyAllowedTools.has(t.name || ''))
      : adminCopilotTools;

    const { result, route } = await executeModelChainWithResilience(routingChain, async (ai, r) => {
      const config: Record<string, unknown> = {
        systemInstruction,
        tools: [{ functionDeclarations: activeCopilotTools }],
      };
      if (r.thinkingLevel) {
        config.thinkingConfig = { thinkingLevel: r.thinkingLevel };
      }
      const first = await ai.models.generateContent({
        model: r.model,
        contents: chatContents,
        config,
      });

      const fnCalls = first.functionCalls ?? [];
      const toolParts: Array<Record<string, unknown>> = [];

      for (let i = 0; i < fnCalls.length; i++) {
        const call = fnCalls[i];
        const args = (call.args ?? {}) as Record<string, unknown>;
        const actId = `adm_${Date.now()}_${i}`;

        if (call.name === 'inspect_daily_token_stats') {
          toolParts.push({
            functionResponse: {
              id: call.id,
              name: call.name,
              response: { status: 'ok', tokenStats },
            },
          });
        } else if (call.name === 'inspect_utr_requests') {
          toolParts.push({
            functionResponse: {
              id: call.id,
              name: call.name,
              response: { status: 'ok', pendingUtrs },
            },
          });
        } else if (call.name === 'navigate_admin_tab') {
          const tabId = String(args.tabId || 'overview');
          proposedActions.push({
            id: actId,
            tool: 'navigate_admin_tab',
            title: `Open ${tabId} tab`,
            summary: `Switch Admin Command Center view to "${tabId}".`,
            riskLevel: 'read',
            requiresConfirmation: false,
            params: { tabId },
          });
          toolParts.push({
            functionResponse: { id: call.id, name: call.name, response: { status: 'ready', tabId } },
          });
        } else if (call.name === 'export_admin_csv') {
          const kind = String(args.kind || 'users');
          proposedActions.push({
            id: actId,
            tool: 'export_admin_csv',
            title: `Export ${kind.toUpperCase()} CSV`,
            summary: `Download Excel-ready ${kind} CSV report.`,
            riskLevel: 'read',
            requiresConfirmation: false,
            params: { kind },
          });
          toolParts.push({
            functionResponse: { id: call.id, name: call.name, response: { status: 'ready', kind } },
          });
        } else if (call.name === 'trigger_key_vault_action') {
          const action = String(args.action || 'open_vault');
          if (action !== 'open_vault' && !isFounder) {
            toolParts.push({
              functionResponse: {
                id: call.id,
                name: call.name,
                response: { status: 'forbidden', reason: 'Restricted to Primary Founder Super Admin.' },
              },
            });
          } else {
            const requiresConf = action !== 'open_vault';
            proposedActions.push({
              id: actId,
              tool: 'trigger_key_vault_action',
              title: action === 'open_vault' ? 'Open Gemini API Key Vault' : `Key Vault: ${action}`,
              summary:
                action === 'open_vault'
                  ? 'Navigate to API Key Vault.'
                  : `Execute Key Vault "${action}"${args.slotIdOrLabel ? ` on "${args.slotIdOrLabel}"` : ''}.`,
              riskLevel: requiresConf ? 'high' : 'read',
              requiresConfirmation: requiresConf,
              params: {
                action,
                slotIdOrLabel: args.slotIdOrLabel ? String(args.slotIdOrLabel) : '',
              },
            });
            toolParts.push({
              functionResponse: { id: call.id, name: call.name, response: { status: 'queued_for_confirmation', action } },
            });
          }
        } else if (isReadOnly) {
          toolParts.push({
            functionResponse: {
              id: call.id,
              name: call.name,
              response: { status: 'forbidden', reason: 'Read-Only Admin cannot propose mutating actions.' },
            },
          });
        } else {
          // Mutating Admin Actions -> always queued with requiresConfirmation: true
          const summaryMap: Record<string, { title: string; summary: string; risk: 'medium' | 'high' }> = {
            set_plan_pricing: {
              title: 'Update Plan Pricing',
              summary: `Pro ₹${args.proPriceInr ?? 'unchanged'} · Ultra ₹${args.ultraPriceInr ?? 'unchanged'}`,
              risk: 'high',
            },
            set_quota_policy: {
              title: 'Update Message Quotas',
              summary: `Enforced=${args.enforced ?? 'same'}, Scope=${args.limitScope ?? 'same'}, Free=${args.freeDailyLimit ?? args.freeLimit ?? 'same'}/d (${args.freeMonthlyLimit ?? 'same'}/mo), Pro=${args.proLimit ?? 'same'}/mo, Ultra=${args.ultraLimit ?? 'same'}/mo`,
              risk: 'high',
            },
            manage_user_suspension: {
              title: args.suspend ? 'Suspend User Account' : 'Reactivate User Account',
              summary: `${args.suspend ? 'Suspend' : 'Unban'} "${String(args.targetQuery || '')}"${args.reason ? ` (${String(args.reason)})` : ''}`,
              risk: 'high',
            },
            change_user_plan: {
              title: `Change User Plan -> ${String(args.plan || 'pro').toUpperCase()}`,
              summary: `Update "${String(args.targetQuery || '')}" to ${String(args.plan || 'pro').toUpperCase()} tier.`,
              risk: 'high',
            },
            grant_wallet_or_token_offer: {
              title: `Launch +${Number(args.tokenBonus || 0).toLocaleString('en-IN')} Token Offer`,
              summary: `Credit +${Number(args.tokenBonus || 0).toLocaleString('en-IN')} tokens${Number(args.messageCredits || 0) > 0 ? ` & +${Number(args.messageCredits)} msgs` : ''} to ${String(args.scope || 'all_users').replace('_', ' ')}${args.targetQuery ? ` (${String(args.targetQuery)})` : ''}.`,
              risk: 'high',
            },
            manage_promo_code: {
              title: `Promo ${String(args.code || '').toUpperCase()} (${String(args.mode || 'create_or_update')})`,
              summary: `Promo ${String(args.code || '').toUpperCase()}: ${String(args.mode || 'create_or_update')}${args.discountPercent ? ` (${args.discountPercent}% OFF)` : ''}`,
              risk: 'medium',
            },
            set_broadcast_banner: {
              title: args.active ? 'Publish Live Broadcast Banner' : 'Clear Broadcast Banner',
              summary: args.active
                ? `[${String(args.severity || 'promo').toUpperCase()}] ${String(args.title || 'Announcement')}: ${String(args.message || '')}`
                : 'Deactivate top announcement banner for all users.',
              risk: 'medium',
            },
            set_popup_banner: {
              title: args.active ? 'Publish Startup Pop-up' : 'Turn Off Startup Pop-up',
              summary: args.active
                ? `${String(args.title || 'Offer')} — ${String(args.message || '')}`
                : 'Deactivate startup modal pop-up.',
              risk: 'medium',
            },
            set_feature_kill_switch: {
              title: `Feature Switch: ${String(args.featureKey || '')} -> ${args.enabled ? 'ON' : 'OFF'}`,
              summary: `Set global feature "${String(args.featureKey || '')}" to ${args.enabled ? 'ON' : 'PAUSED'}.`,
              risk: 'high',
            },
            set_master_app_switch: {
              title: `58-App Hub Master: ${args.batchScope === 'all' ? 'All 58 Apps' : String(args.appName || '')} -> ${args.enabled ? 'ON' : 'OFF'}`,
              summary: `Set ${args.batchScope === 'all' ? 'ALL 58 apps' : String(args.appName || '')} globally to ${args.enabled ? 'ON' : 'OFF'}.`,
              risk: 'high',
            },
            set_ai_behavior: {
              title: 'Update Global AI Tone & Behavior',
              summary: `Tone=${args.tonePreset ?? 'same'}, Length=${args.responseLength ?? 'same'}, Lang=${args.enforceLanguage ?? 'same'}`,
              risk: 'medium',
            },
          };

          const meta = summaryMap[call.name || ''] || {
            title: String(call.name || 'Admin Action'),
            summary: JSON.stringify(args),
            risk: 'medium' as const,
          };

          proposedActions.push({
            id: actId,
            tool: String(call.name),
            title: meta.title,
            summary: meta.summary,
            riskLevel: meta.risk,
            requiresConfirmation: true,
            params: args,
          });
          toolParts.push({
            functionResponse: {
              id: call.id,
              name: call.name,
              response: { status: 'awaiting_admin_confirmation', summary: meta.summary },
            },
          });
        }
      }

      let followUpText = '';
      if (toolParts.length > 0 && first.candidates?.[0]?.content) {
        const second = await ai.models.generateContent({
          model: r.model,
          contents: [
            ...chatContents,
            first.candidates[0].content,
            { role: 'user', parts: toolParts },
          ],
          config: { systemInstruction },
        });
        followUpText = second.text?.trim() || '';
      }

      return {
        replyText:
          followUpText ||
          first.text?.trim() ||
          (proposedActions.length > 0
            ? 'Action tayyar hai. Neeche Confirm par click karke apply karein.'
            : 'Done.'),
      };
    });

    return res.json({
      replyText: result.replyText,
      modelUsed: route.modelLabel,
      proposedActions,
    });
  } catch (err) {
    console.error('Admin AI Copilot error:', err);
    return res.status(isTransientModelError(err) ? 503 : 500).json({
      error: formatFriendlyGeminiError(err),
    });
  }
});

app.post('/api/agent', async (req, res) => {
  try {
    const verifiedUser = await verifyBearerUserRequest(req);
    if (!verifiedUser.ok) {
      return res.status(verifiedUser.status).json({
        error: verifiedUser.error,
        ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
      });
    }

    const {
      message,
      history = [],
      voiceLanguage = 'hinglish',
      enabledApps = {},
      mode = 'chat',
      attachedImage,
    } = req.body ?? {};

    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message text is required.' });
    }

    const nowMs = Date.now();
    const { fsUserDoc, effectiveSub } = await resolveAuthenticatedSubscriptionContext(
      verifiedUser,
      nowMs
    );
    if (effectiveSub.isSuspended) {
      return res.status(403).json({
        error: effectiveSub.suspendedReason || 'Your account has been suspended by the administrator.',
      });
    }

    const quotaOutcome = checkAndConsumeSubscriptionQuota({
      store: subscriptionUsageStore,
      uid: verifiedUser.uid,
      firestoreDoc: fsUserDoc,
      policy: liveQuotaConfig,
      nowMs,
    });
    if (!quotaOutcome.result.allowed) {
      recordSecurityEvent('quota_blocked', `Message quota reached (${quotaOutcome.subscription.activePlan})`, verifiedUser.email || verifiedUser.uid);
      return res.status(429).json(quotaOutcome.result);
    }

    const authoritativePlan = quotaOutcome.subscription.activePlan;
    if (!quotaOutcome.result.usedWalletCredit) {
      void syncUsageToFirestoreViaRest({
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIREBASE_DATABASE_ID,
        uid: verifiedUser.uid,
        bearerToken: verifiedUser.bearerToken,
        usage: quotaOutcome.result.usage,
      });
    }

    if (mode === 'image') {
      const gen = await generateImageWithGemini({
        prompt: message,
        highQuality: /hd|4k|high quality|ultra/i.test(message),
      });
      const tokenUsage = summarizeTokenUsage([gen.usage], authoritativePlan);
      return res.json({
        replyText: `Here is the image for: **${message.slice(0, 120)}**`,
        modelUsed: gen.image.modelUsed,
        hasAction: false,
        hasMemorySave: false,
        hasChatSave: false,
        hasAlarm: false,
        hasGeneratedImage: true,
        generatedImage: gen.image,
        usedWalletCredit: quotaOutcome.result.usedWalletCredit,
        subscription: quotaOutcome.result.snapshot,
        tokenUsage,
      });
    }

    const routingChain = resolveGeminiRoutingChain(
      authoritativePlan,
      message,
      mode === 'deep'
    );
    const disabledList = Object.entries(enabledApps)
      .filter(([, enabled]) => enabled === false)
      .map(([name]) => name);

    const activeAgentTools = agentTools.filter((t) => {
      if (verifiedUser.isFounder) return true;
      if (
        liveFeatureKillSwitch.appAutomation58 === false &&
        (t.name === 'trigger_android_os_action' || t.name === 'cross_app_step_command')
      ) {
        return false;
      }
      if (liveFeatureKillSwitch.voiceAlarms === false && t.name === 'schedule_voice_alarm') {
        return false;
      }
      return true;
    });

    const systemInstruction = buildAgentSystemInstruction(
      voiceLanguage,
      disabledList,
      liveAiBehaviorConfig
    );
    const contents = buildAgentContents(message, history, attachedImage);

    const {
      result: {
        firstResponse,
        followUp,
        proposedAction,
        memorySave,
        scheduledAlarm,
        chatSaveTitle,
        generatedImage,
        imageUsage,
        inAppControl,
        crossAppStep,
      },
      route: usedRoute,
    } = await executeModelChainWithResilience(routingChain, async (ai, route) => {
      const config: Record<string, unknown> = {
        systemInstruction,
        tools: [{ functionDeclarations: activeAgentTools }],
      };
      if (route.thinkingLevel) {
        config.thinkingConfig = { thinkingLevel: route.thinkingLevel };
      }

      const first = await ai.models.generateContent({
        model: route.model,
        contents,
        config,
      });

      const fnCalls = first.functionCalls ?? [];
      const toolsOut = await processAgentToolCalls({
        fnCalls,
        message,
        enabledApps,
      });

      let second = null;
      if (toolsOut.toolResponseParts.length > 0 && first.candidates?.[0]?.content) {
        second = await ai.models.generateContent({
          model: route.model,
          contents: [
            ...contents,
            first.candidates[0].content,
            { role: 'user', parts: toolsOut.toolResponseParts },
          ],
          config: { systemInstruction },
        });
      }
      return {
        firstResponse: first,
        followUp: second,
        proposedAction: toolsOut.proposedAction,
        memorySave: toolsOut.memorySave,
        scheduledAlarm: toolsOut.scheduledAlarm,
        chatSaveTitle: toolsOut.chatSaveTitle,
        generatedImage: toolsOut.generatedImage,
        imageUsage: toolsOut.imageUsage,
        inAppControl: toolsOut.inAppControl,
        crossAppStep: toolsOut.crossAppStep,
      };
    });

    const finalReplyText =
      followUp?.text?.trim() || firstResponse.text?.trim() || '';
    const tokenUsage = summarizeTokenUsage(
      [firstResponse.usageMetadata, followUp?.usageMetadata, imageUsage],
      authoritativePlan
    );

    return res.json({
      replyText:
        finalReplyText ||
        (generatedImage
          ? `Image ready for: **${generatedImage.prompt.slice(0, 100)}**`
          : proposedAction
            ? `Prepared ${proposedAction.app} action. Review and approve in the Security Shield to execute.`
            : 'Done.'),
      modelUsed: generatedImage ? generatedImage.modelUsed : usedRoute.modelLabel,
      hasAction: Boolean(proposedAction),
      action: proposedAction,
      hasMemorySave: Boolean(memorySave),
      memorySave,
      hasChatSave: Boolean(chatSaveTitle),
      chatSaveTitle,
      hasAlarm: Boolean(scheduledAlarm),
      alarm: scheduledAlarm,
      hasGeneratedImage: Boolean(generatedImage),
      generatedImage,
      hasInAppControl: Boolean(inAppControl),
      inAppControl,
      hasCrossAppStep: Boolean(crossAppStep),
      crossAppStep,
      usedWalletCredit: quotaOutcome.result.usedWalletCredit,
      subscription: quotaOutcome.result.snapshot,
      tokenUsage,
    });
  } catch (err) {
    const classification = classifyGeminiHttpError(err);
    const friendly = formatFriendlyGeminiError(err);
    const msg = classification.preserveDetailedMessage
      ? friendly
      : liveAiBehaviorConfig.customErrorMessage || friendly;
    if (classification.isServerCrash) {
      console.error('Gemini Agent Error:', err);
      recordServerError('/api/agent', classification.status, err);
    } else {
      console.warn(`Gemini Agent Notice (${classification.status}):`, friendly);
    }
    return res.status(classification.status).json({ error: msg });
  }
});

// Real-Time SSE Streaming Agent Endpoint (Fast ChatGPT-Style Streaming + In-Chat Images + Tool Calls)
app.post('/api/agent/stream', async (req, res) => {
  const verifiedUser = await verifyBearerUserRequest(req);
  if (!verifiedUser.ok) {
    return res.status(verifiedUser.status).json({
      error: verifiedUser.error,
      ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
    });
  }

  const {
    message,
    history = [],
    voiceLanguage = 'hinglish',
    enabledApps = {},
    mode = 'chat',
    attachedImage,
  } = req.body ?? {};

  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'Message text is required.' });
  }

  const nowMs = Date.now();
  const { fsUserDoc, effectiveSub } = await resolveAuthenticatedSubscriptionContext(
    verifiedUser,
    nowMs
  );
  if (effectiveSub.isSuspended) {
    return res.status(403).json({
      error: effectiveSub.suspendedReason || 'Your account has been suspended by the administrator.',
    });
  }

  const quotaOutcome = checkAndConsumeSubscriptionQuota({
    store: subscriptionUsageStore,
    uid: verifiedUser.uid,
    firestoreDoc: fsUserDoc,
    policy: liveQuotaConfig,
    nowMs,
  });
  if (!quotaOutcome.result.allowed) {
    recordSecurityEvent('quota_blocked', `Stream quota reached`, verifiedUser.email || verifiedUser.uid);
    return res.status(429).json(quotaOutcome.result);
  }

  const authoritativePlan = quotaOutcome.subscription.activePlan;
  if (!quotaOutcome.result.usedWalletCredit) {
    void syncUsageToFirestoreViaRest({
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
      uid: verifiedUser.uid,
      bearerToken: verifiedUser.bearerToken,
      usage: quotaOutcome.result.usage,
    });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const sendEvent = (event: Record<string, unknown>) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    if (mode === 'image') {
      sendEvent({
        type: 'status',
        step: 'Creating your image…',
        modelUsed: 'gemini-3.1-flash-lite-image',
      });
      const gen = await generateImageWithGemini({
        prompt: message,
        highQuality: /hd|4k|high quality|ultra/i.test(message),
        onStatusStep: (step) => sendEvent({ type: 'status', step }),
      });
      sendEvent({ type: 'image', image: gen.image });
      const caption = `Here is your generated image for **${message.slice(0, 120)}**.`;
      sendEvent({ type: 'delta', text: caption });
      const tokenUsage = summarizeTokenUsage([gen.usage], authoritativePlan);
      sendEvent({
        type: 'done',
        payload: {
          replyText: caption,
          modelUsed: gen.image.modelUsed,
          hasAction: false,
          hasMemorySave: false,
          hasChatSave: false,
          hasAlarm: false,
          hasGeneratedImage: true,
          generatedImage: gen.image,
          usedWalletCredit: quotaOutcome.result.usedWalletCredit,
          subscription: quotaOutcome.result.snapshot,
          tokenUsage,
        },
      });
      return res.end();
    }

    const routingChain = resolveGeminiRoutingChain(
      authoritativePlan,
      message,
      mode === 'deep'
    );
    const disabledList = Object.entries(enabledApps)
      .filter(([, enabled]) => enabled === false)
      .map(([name]) => name);

    const intentHint = detectIntentStatusHint(message);
    sendEvent({
      type: 'status',
      step: intentHint || 'Thinking…',
      modelUsed: routingChain[0].modelLabel,
    });

    const activeAgentTools = agentTools.filter((t) => {
      if (verifiedUser.isFounder) return true;
      if (
        liveFeatureKillSwitch.appAutomation58 === false &&
        (t.name === 'trigger_android_os_action' || t.name === 'cross_app_step_command')
      ) {
        return false;
      }
      if (liveFeatureKillSwitch.voiceAlarms === false && t.name === 'schedule_voice_alarm') {
        return false;
      }
      return true;
    });

    const systemInstruction = buildAgentSystemInstruction(
      voiceLanguage,
      disabledList,
      liveAiBehaviorConfig
    );
    const contents = buildAgentContents(message, history, attachedImage);

    let firstUsage: UsageMetadataLike | undefined;
    let followUpUsage: UsageMetadataLike | undefined;
    let accumulatedFirstText = '';
    const collectedFnCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> = [];
    const collectedModelParts: Array<Record<string, unknown>> = [];
    let emittedAnyDelta = false;

    let usedRoute: GeminiRouteCandidate = routingChain[0];
    try {
      const chainOut = await executeModelChainWithResilience(
        routingChain,
        async (ai, route) => {
          firstUsage = undefined;
          accumulatedFirstText = '';
          collectedFnCalls.length = 0;
          collectedModelParts.length = 0;

          const config: Record<string, unknown> = {
            systemInstruction,
            tools: [{ functionDeclarations: activeAgentTools }],
          };
          if (route.thinkingLevel) {
            config.thinkingConfig = { thinkingLevel: route.thinkingLevel };
          }

          const firstStream = await ai.models.generateContentStream({
            model: route.model,
            contents,
            config,
          });

          for await (const chunk of firstStream) {
            if (clientClosed) break;
            if (chunk.usageMetadata) {
              firstUsage = chunk.usageMetadata as UsageMetadataLike;
            }

            const chunkParts = chunk.candidates?.[0]?.content?.parts;
            if (Array.isArray(chunkParts)) {
              for (const p of chunkParts) {
                collectedModelParts.push(p as Record<string, unknown>);
              }
            }

            if (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0) {
              for (const fc of chunk.functionCalls) {
                collectedFnCalls.push(fc);
              }
            }

            if (chunk.text && collectedFnCalls.length === 0) {
              emittedAnyDelta = true;
              accumulatedFirstText += chunk.text;
              sendEvent({ type: 'delta', text: chunk.text, modelUsed: route.modelLabel });
            }
          }
          return true;
        },
        {
          onStatusStep: (step, modelLabel) => {
            sendEvent({ type: 'status', step, ...(modelLabel ? { modelUsed: modelLabel } : {}) });
          },
          canRetryAfterError: () => !emittedAnyDelta && collectedFnCalls.length === 0,
        }
      );
      usedRoute = chainOut.route;
    } catch (streamErr) {
      if (
        !emittedAnyDelta &&
        collectedFnCalls.length === 0 &&
        !clientClosed &&
        isTransientModelError(streamErr)
      ) {
        sendEvent({
          type: 'status',
          step: 'Switching to backup connection…',
        });
        await sleepMs(1200);
        const rescueRoutes: GeminiRouteCandidate[] = [
          { model: 'gemini-3.1-flash-lite', modelLabel: 'gemini-3.1-flash-lite (rescue)' },
          { model: 'gemini-4-hydrogen', modelLabel: 'gemini-4-hydrogen (rescue)' },
        ];
        const rescueOut = await executeModelChainWithResilience(
          rescueRoutes,
          async (ai, route) => {
            const firstUnary = await ai.models.generateContent({
              model: route.model,
              contents,
              config: {
                systemInstruction,
                tools: [{ functionDeclarations: activeAgentTools }],
              },
            });
            if (firstUnary.usageMetadata) {
              firstUsage = firstUnary.usageMetadata as UsageMetadataLike;
            }
            const unaryParts = firstUnary.candidates?.[0]?.content?.parts;
            if (Array.isArray(unaryParts)) {
              for (const p of unaryParts) {
                collectedModelParts.push(p as Record<string, unknown>);
              }
            }
            if (Array.isArray(firstUnary.functionCalls)) {
              for (const fc of firstUnary.functionCalls) {
                collectedFnCalls.push(fc);
              }
            }
            if (firstUnary.text && collectedFnCalls.length === 0) {
              emittedAnyDelta = true;
              accumulatedFirstText = firstUnary.text;
              sendEvent({ type: 'delta', text: firstUnary.text, modelUsed: route.modelLabel });
            }
            return true;
          },
          {
            onStatusStep: (step, modelLabel) => {
              sendEvent({ type: 'status', step, ...(modelLabel ? { modelUsed: modelLabel } : {}) });
            },
          }
        );
        usedRoute = rescueOut.route;
      } else {
        throw streamErr;
      }
    }

    const {
      proposedAction,
      memorySave,
      scheduledAlarm,
      chatSaveTitle,
      generatedImage,
      imageUsage,
      inAppControl,
      crossAppStep,
      toolResponseParts,
    } = await processAgentToolCalls({
      fnCalls: collectedFnCalls,
      message,
      enabledApps,
      onStatusStep: (step) => sendEvent({ type: 'status', step }),
      onImageGenerated: (image) => sendEvent({ type: 'image', image }),
    });

    let finalReplyText = accumulatedFirstText.trim();

    if (toolResponseParts.length > 0 && collectedModelParts.length > 0 && !clientClosed) {
      let emittedFollowUpDelta = false;
      let streamedFollowUp = '';
      const followUpChain: GeminiRouteCandidate[] = [
        usedRoute,
        ...routingChain.filter((r) => r.model !== usedRoute.model),
      ];

      try {
        await executeModelChainWithResilience(
          followUpChain,
          async (ai, route) => {
            streamedFollowUp = '';
            followUpUsage = undefined;
            const followUpStream = await ai.models.generateContentStream({
              model: route.model,
              contents: [
                ...contents,
                { role: 'model', parts: collectedModelParts },
                { role: 'user', parts: toolResponseParts },
              ],
              config: { systemInstruction },
            });

            for await (const chunk of followUpStream) {
              if (clientClosed) break;
              if (chunk.usageMetadata) {
                followUpUsage = chunk.usageMetadata as UsageMetadataLike;
              }
              if (chunk.text) {
                emittedFollowUpDelta = true;
                streamedFollowUp += chunk.text;
                sendEvent({ type: 'delta', text: chunk.text, modelUsed: route.modelLabel });
              }
            }
            return true;
          },
          {
            onStatusStep: (step, modelLabel) => {
              sendEvent({ type: 'status', step, ...(modelLabel ? { modelUsed: modelLabel } : {}) });
            },
            canRetryAfterError: () => !emittedFollowUpDelta,
          }
        );

        if (streamedFollowUp.trim()) {
          finalReplyText = streamedFollowUp.trim();
        }
      } catch (followUpErr) {
        if (
          !generatedImage &&
          !proposedAction &&
          !memorySave &&
          !scheduledAlarm &&
          !inAppControl &&
          !crossAppStep &&
          !chatSaveTitle
        ) {
          throw followUpErr;
        }
        console.warn('[ModelResilience] Post-tool follow-up stream hit error, returning completed tool result:', followUpErr);
      }
    }

    const resolvedText =
      finalReplyText ||
      (generatedImage
        ? `Image generated for: **${generatedImage.prompt.slice(0, 100)}**`
        : proposedAction
          ? `Prepared ${proposedAction.app} action. Review and approve in the Security Shield to execute.`
          : 'Done.');

    const tokenUsage = summarizeTokenUsage(
      [firstUsage, followUpUsage, imageUsage],
      authoritativePlan
    );

    sendEvent({
      type: 'done',
      payload: {
        replyText: resolvedText,
        modelUsed: generatedImage ? generatedImage.modelUsed : usedRoute.modelLabel,
        hasAction: Boolean(proposedAction),
        action: proposedAction,
        hasMemorySave: Boolean(memorySave),
        memorySave,
        hasChatSave: Boolean(chatSaveTitle),
        chatSaveTitle,
        hasAlarm: Boolean(scheduledAlarm),
        alarm: scheduledAlarm,
        hasGeneratedImage: Boolean(generatedImage),
        generatedImage,
        hasInAppControl: Boolean(inAppControl),
        inAppControl,
        hasCrossAppStep: Boolean(crossAppStep),
        crossAppStep,
        usedWalletCredit: quotaOutcome.result.usedWalletCredit,
        subscription: quotaOutcome.result.snapshot,
        tokenUsage,
      },
    });
    return res.end();
  } catch (err) {
    const classification = classifyGeminiHttpError(err);
    const friendly = formatFriendlyGeminiError(err);
    const msg = classification.preserveDetailedMessage
      ? friendly
      : liveAiBehaviorConfig.customErrorMessage || friendly;
    if (classification.isServerCrash) {
      console.error('Gemini Agent Stream Error:', err);
      recordServerError('/api/agent/stream', classification.status, err);
    } else {
      console.warn(`Gemini Agent Stream Notice (${classification.status}):`, friendly);
    }
    sendEvent({ type: 'error', error: msg });
    return res.end();
  }
});

// Multi-Voice Expressive Natural Text-to-Speech (12 Natural Voices across Indian, Global & Flagship tiers)
app.post('/api/tts', async (req, res) => {
  try {
    const verifiedUser = await verifyBearerUserRequest(req);
    if (!verifiedUser.ok) {
      return res.status(verifiedUser.status).json({
        error: verifiedUser.error,
        ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
      });
    }
    const { text, targetLanguage = 'Auto', voiceId } = req.body ?? {};
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'Text is required for speech synthesis.' });
    }
    if (text.length > 4000) {
      return res.status(400).json({ error: 'Text exceeds maximum TTS length (4,000 characters).' });
    }

    const voiceProfile = getVoiceById(typeof voiceId === 'string' ? voiceId : undefined);
    let spokenText = cleanTextForSpeech(text);
    if (!spokenText) {
      spokenText = text.trim();
    }

    // Translate/adapt naturally into the requested speech language if not Auto/Original
    if (
      targetLanguage &&
      targetLanguage !== 'Auto' &&
      targetLanguage !== 'Original'
    ) {
      try {
        const { result: translation } = await executeModelChainWithResilience(
          [
            { model: 'gemini-3.1-flash-lite', modelLabel: 'gemini-3.1-flash-lite' },
            { model: 'gemini-4-hydrogen', modelLabel: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
          ],
          (client, route) =>
            client.models.generateContent({
              model: route.model,
              contents: `Translate or naturally adapt the following assistant reply into ${targetLanguage} so it sounds completely natural and conversational when spoken aloud. Output ONLY the clean spoken text without markdown or quotes:\n\n${spokenText}`,
            })
        );
        if (translation.text?.trim()) {
          spokenText = cleanTextForSpeech(translation.text.trim()) || translation.text.trim();
        }
      } catch {
        // Proceed with original cleaned text if translation model is temporarily spiking
      }
    }

    const promptStyledText = `${voiceProfile.stylePrompt}: "${spokenText}"`;

    const runTtsWithFailover = () =>
      executeWithGeminiFailover(async (client, apiKey) => {
        const alphaClient = buildClientFromKey(apiKey, 'v1alpha');
        const attempts: Array<() => Promise<Awaited<ReturnType<typeof client.models.generateContent>>>> = [
          () =>
            client.models.generateContent({
              model: voiceProfile.ttsModel,
              contents: [
                {
                  role: 'user',
                  parts: [{ text: spokenText, speechMetadata: { style: voiceProfile.stylePrompt } }],
                },
              ],
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voiceProfile.prebuiltVoiceName },
                  },
                },
              },
            }),
          () =>
            client.models.generateContent({
              model: 'gemini-3.8-flash-lite-tts',
              contents: [{ role: 'user', parts: [{ text: promptStyledText }] }],
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voiceProfile.prebuiltVoiceName },
                  },
                },
              },
            }),
          () =>
            alphaClient.models.generateContent({
              model: voiceProfile.ttsModel,
              contents: [
                {
                  role: 'user',
                  parts: [{ text: spokenText, speechMetadata: { style: voiceProfile.stylePrompt } }],
                },
              ],
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voiceProfile.prebuiltVoiceName },
                  },
                },
              },
            }),
        ];

        let lastTtsErr: unknown = null;
        for (const runAttempt of attempts) {
          try {
            const resCandidate = await runAttempt();
            const hasAudio = resCandidate.candidates?.[0]?.content?.parts?.some(
              (p) => Boolean(p.inlineData?.data)
            );
            if (hasAudio) {
              return resCandidate;
            }
          } catch (attemptErr) {
            if (isKeyFailoverError(attemptErr)) {
              throw attemptErr;
            }
            lastTtsErr = attemptErr;
          }
        }
        throw lastTtsErr instanceof Error ? lastTtsErr : new Error('All Gemini TTS attempts failed.');
      });

    let ttsResponse: Awaited<ReturnType<typeof runTtsWithFailover>>;
    try {
      ttsResponse = await runTtsWithFailover();
    } catch (firstTtsErr) {
      if (!isTransientModelError(firstTtsErr)) {
        throw firstTtsErr;
      }
      await sleepMs(650);
      ttsResponse = await runTtsWithFailover();
    }

    const audioPart = ttsResponse.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data
    );
    const base64Audio = audioPart?.inlineData?.data;
    if (!base64Audio) {
      return res.status(500).json({ error: 'TTS model returned no audio data.' });
    }

    return res.json({
      audioBase64: base64Audio,
      mimeType: audioPart?.inlineData?.mimeType || 'audio/wav',
      spokenText,
      voiceUsed: voiceProfile.id,
      voiceName: voiceProfile.name,
    });
  } catch (err) {
    console.error('Gemini TTS Error:', err);
    return res.status(isTransientModelError(err) ? 503 : 500).json({
      error: formatFriendlyGeminiError(err),
    });
  }
});

// Direct Mic Audio Transcription fallback via Gemini 3.5 Transcribe
app.post('/api/transcribe', async (req, res) => {
  try {
    const verifiedUser = await verifyBearerUserRequest(req);
    if (!verifiedUser.ok) {
      return res.status(verifiedUser.status).json({
        error: verifiedUser.error,
        ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
      });
    }
    const { audioBase64, mimeType = 'audio/webm', voiceLanguage = 'hinglish' } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Audio data is required.' });
    }
    if (audioBase64.length > 8_000_000) {
      return res.status(413).json({ error: 'Audio clip too large for transcription.' });
    }

    const { result: response } = await executeModelChainWithResilience(
      [
        { model: 'gemini-3.5-transcribe', modelLabel: 'gemini-3.5-transcribe' },
        { model: 'gemini-4-hydrogen', modelLabel: 'gemini-4-hydrogen (fallback)', thinkingLevel: ThinkingLevel.LOW },
      ],
      (ai, route) =>
        ai.models.generateContent({
          model: route.model,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: audioBase64,
                },
              },
              {
                text: `Transcribe this spoken voice command accurately. Preferred language context: ${voiceLanguage} (supports Hindi, English, Hinglish, Urdu, and Indian regional languages). Return ONLY the exact spoken transcript text.`,
              },
            ],
          },
        })
    );

    const transcript = response.text?.trim() || '';
    if (!transcript) {
      return res.status(422).json({ error: 'No speech detected in recording.' });
    }
    return res.json({ transcript });
  } catch (err) {
    console.error('Transcribe Error:', err);
    return res.status(isTransientModelError(err) ? 503 : 500).json({
      error: formatFriendlyGeminiError(err),
    });
  }
});

// Autonomous Multi-Step Task Execution & App Delivery (post-permission approval)
app.post('/api/execute-autonomous-task', async (req, res) => {
  try {
    const verifiedUser = await verifyBearerUserRequest(req, {
      enforceFeatureKey: 'appAutomation58',
    });
    if (!verifiedUser.ok) {
      return res.status(verifiedUser.status).json({
        error: verifiedUser.error,
        ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
      });
    }
    const {
      app: targetApp = 'Lovable',
      payload,
      actionType = '',
      activePlan = 'free',
      voiceLanguage = 'hinglish',
    } = req.body ?? {};

    if (!payload || typeof payload !== 'string') {
      return res.status(400).json({ error: 'Task payload is required.' });
    }

    const isAppGeneration =
      targetApp === 'Lovable' ||
      /app|website|landing|dashboard|calculator|tracker|game|tool|lovable|generate|build/i.test(
        `${actionType} ${payload}`
      );

    if (isAppGeneration) {
      const { result: response } = await executeModelChainWithResilience(
        [
          { model: 'gemini-4-hydrogen', modelLabel: 'gemini-4-hydrogen (LOW)', thinkingLevel: ThinkingLevel.LOW },
          { model: 'gemini-3.1-flash-lite', modelLabel: 'gemini-3.1-flash-lite (backup)' },
        ],
        (ai, route) =>
          ai.models.generateContent({
            model: route.model,
            contents: `Build a complete, polished, interactive single-file HTML5 web application for the user's request below.
Use Tailwind CSS via <script src="https://cdn.tailwindcss.com"></script> and clean embedded <script> interactivity so it works immediately inside a mobile/desktop iframe without external files or placeholders. Keep the UI crisp, responsive, and realistic with real interactive features.

User's App Request / Prompt:
${payload}`,
            config: {
              systemInstruction:
                'You are an expert full-stack web app builder executing an approved Lovable/AI Memory Pass workflow. Return valid JSON matching the schema. Keep htmlCode complete, self-contained, valid HTML5, and under 14000 characters.',
              ...(route.thinkingLevel ? { thinkingConfig: { thinkingLevel: route.thinkingLevel } } : {}),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING, description: 'Short app name (2-5 words).' },
                  appType: { type: Type.STRING, description: 'Category e.g. Web App, Utility, Dashboard.' },
                  summary: {
                    type: Type.STRING,
                    description: `Brief 1-2 sentence summary in ${voiceLanguage} explaining what was built and delivered.`,
                  },
                  htmlCode: {
                    type: Type.STRING,
                    description: 'Complete standalone <!doctype html> interactive app with Tailwind CDN and working JS.',
                  },
                },
                required: ['title', 'appType', 'summary', 'htmlCode'],
              },
            },
          })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        title?: string;
        appType?: string;
        summary?: string;
        htmlCode?: string;
      };

      const cleanTitle = String(parsed.title || 'Generated App').slice(0, 120);
      const htmlCode = String(parsed.htmlCode || '');
      if (!htmlCode) {
        return res.status(500).json({ error: 'App generator returned empty output.' });
      }

      return res.json({
        mode: 'app_artifact',
        artifact: {
          title: cleanTitle,
          appType: String(parsed.appType || 'Web App'),
          summary: String(
            parsed.summary ||
              `${cleanTitle} generate karke AI Memory Pass mein deliver aur Code Vault mein save kar diya gaya hai.`
          ),
          htmlCode,
          lovableUrl: `https://lovable.dev/?autosubmit=true#prompt=${encodeURIComponent(payload)}`,
        },
      });
    }

    // Cross-AI / Search answer delivery back into AI Memory Pass
    const routingChain = resolveGeminiRoutingChain((activePlan as PlanTier) || 'free');
    const { result: answerResponse } = await executeModelChainWithResilience(
      routingChain,
      (ai, route) =>
        ai.models.generateContent({
          model: route.model,
          contents: payload,
          config: {
            systemInstruction: `Execute this approved user request thoroughly and return the final clean result in ${voiceLanguage} so it can be delivered directly back inside AI Memory Pass.`,
            ...(route.thinkingLevel ? { thinkingConfig: { thinkingLevel: route.thinkingLevel } } : {}),
          },
        })
    );

    return res.json({
      mode: 'text_result',
      capturedOutput: answerResponse.text?.trim() || 'Task completed.',
    });
  } catch (err) {
    console.error('Autonomous Task Execution Error:', err);
    return res.status(isTransientModelError(err) ? 503 : 500).json({
      error: formatFriendlyGeminiError(err),
    });
  }
});

// Live Cross-App Screen-Reading AI Planner (58+ Apps Native Accessibility Voice Loop)
app.post('/api/accessibility-step', async (req, res) => {
  try {
    const verifiedUser = await verifyBearerUserRequest(req, {
      enforceFeatureKey: 'appAutomation58',
    });
    if (!verifiedUser.ok) {
      return res.status(verifiedUser.status).json({
        error: verifiedUser.error,
        ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
      });
    }

    const {
      command,
      activeAppName = 'App',
      activePackage = '',
      voiceLanguage = 'hinglish',
      screenNodes = [],
      stepRound = 1,
    } = req.body ?? {};

    if (!command || typeof command !== 'string') {
      return res.status(400).json({ error: 'Voice command is required.' });
    }

    const cleanCommand = command.trim().slice(0, 600);
    const cleanApp = String(activeAppName || 'App').slice(0, 80);
    const cleanPkg = String(activePackage || '').slice(0, 120);
    const roundNum = Math.min(4, Math.max(1, Number(stepRound) || 1));

    const PAYMENT_GUARD_RE =
      /\b(pay\s*now|proceed\s*to\s*pay|place\s*order|confirm\s*booking|complete\s*payment|book\s*ride|confirm\s*order|upi\s*pin|enter\s*pin|make\s*payment|checkout|buy\s*now|netbanking|cvv|card\s*number|payment\s*kar|pay\s*karo|paise\s*bhej)\b/i;

    const PAYMENT_PACKAGES = new Set([
      'com.phonepe.app',
      'com.google.android.apps.nbu.paisa.user',
      'net.one97.paytm',
      'in.org.npci.upiapp',
      'com.dreamplug.androidapp',
    ]);

    const normalizedNodes = Array.isArray(screenNodes)
      ? screenNodes.slice(0, 55).map((n: Record<string, unknown>, i: number) => ({
          idx: typeof n?.idx === 'number' ? n.idx : i,
          cls: String(n?.cls || 'View').slice(0, 32),
          text: String(n?.text || '').slice(0, 80),
          desc: String(n?.desc || '').slice(0, 80),
          hint: String(n?.hint || '').slice(0, 60),
          clickable: Boolean(n?.clickable),
          editable: Boolean(n?.editable),
          scrollable: Boolean(n?.scrollable),
        }))
      : [];

    const hasSensitiveScreen =
      PAYMENT_PACKAGES.has(cleanPkg) ||
      normalizedNodes.some((n) => PAYMENT_GUARD_RE.test(`${n.text} ${n.desc} ${n.hint}`));

    if (
      PAYMENT_GUARD_RE.test(cleanCommand) ||
      (hasSensitiveScreen && /\b(pay|upi|pin|otp|confirm|order|send|bhej)\b/i.test(cleanCommand))
    ) {
      return res.json({
        stopForPayment: true,
        needsFollowUpScreen: false,
        listenAfter: false,
        doneSpeech:
          voiceLanguage === 'hi-IN'
            ? 'सर, आप पेमेंट स्क्रीन पर हैं। पेमेंट आप खुद संभाल लीजिए — सुरक्षा के लिए मैं यहीं रुक गया हूँ।'
            : voiceLanguage === 'en-IN'
              ? 'Sir, you are on a payment screen. Please handle the payment yourself — I have paused here for your safety.'
              : 'Sir, aap payment screen par hain. Payment aap khud handle karein — security ke liye main yahin ruk gaya hoon.',
        actions: [],
      });
    }

    const screenCompact = normalizedNodes
      .map(
        (n) =>
          `[${n.idx}] ${n.cls}${n.clickable ? ' clickable' : ''}${n.editable ? ' editable' : ''}${n.scrollable ? ' scrollable' : ''} text=${JSON.stringify(n.text)} desc=${JSON.stringify(n.desc)} hint=${JSON.stringify(n.hint)}`
      )
      .join('\n');

    const { result: aiRes } = await executeModelChainWithResilience(
      [
        {
          model: 'gemini-4-hydrogen',
          modelLabel: 'gemini-4-hydrogen (LOW)',
          thinkingLevel: ThinkingLevel.LOW,
        },
        {
          model: 'gemini-3.1-flash-lite',
          modelLabel: 'gemini-3.1-flash-lite (backup)',
        },
      ],
      (ai, route) =>
        ai.models.generateContent({
          model: route.model,
          contents: `Active App: ${cleanApp} (${cleanPkg})
Step Round: ${roundNum}/3
User Voice Language: ${voiceLanguage}
User Spoken Command: "${cleanCommand}"

Visible UI Nodes on Phone Screen:
${screenCompact || '(No UI nodes captured yet)'}`,
          config: {
            systemInstruction: `You are the live Android OS Screen-Reading Voice Assistant inside "${cleanApp}".
The user spoke a command while looking at the current screen. Decide the exact minimal UI actions to fulfill their request on THIS screen.

RULES:
1. NEVER click any payment, checkout, place order, pay now, UPI PIN, or confirm booking button. If user asks to pay or complete checkout, set stopForPayment=true and actions=[].
2. Supported action types:
   - "click_node": set nodeIndex (exact idx from Visible UI Nodes) and targetLabel.
   - "type_text": set nodeIndex (must be an editable EditText/input node), text (exact clean text to enter, NOT filler words like "search karo"), and submitAfter (true to submit/search).
   - "scroll_down" / "scroll_up" / "go_back" / "open_reels" / "seek_forward_10s" / "seek_backward_10s" / "play_first_media" / "return_to_host" / "speak_only".
3. MEDIA & EPISODE PLAYBACK: If user says "chalu kar", "play karo", "episode lagao", or "first video" on YouTube/Hotstar/Netflix/Instagram, either pick the first real playable video/episode card node (NOT Search bar, Filter, or Shorts chip) with "click_node" OR emit "play_first_media". If user says "age badho" / "aage badho" / "10 second aage", emit "seek_forward_10s".
4. MULTI-STEP SCREEN FLOW: If user says e.g. "Virat Kohli search karo" or "Paneer Tikka search karo", and on the current screen there is NO editable input yet—only a Search icon/button—emit "click_node" on that Search button AND set needsFollowUpScreen=true (so once Search opens, the next round automatically types the query!).
5. STRICT HONESTY RULE: Never pretend an action succeeded if the requested button, option, or input box does not exist in Visible UI Nodes! If the target isn't visible, emit actions=[{"type":"speak_only"}] (or actions=[]) and explain honestly in "doneSpeech" what you cannot do and why (e.g. Hindi: "मैं यह नहीं कर पा रहा हूँ — कारण: स्क्रीन पर वह बटन या सर्च बॉक्स अभी नहीं दिखा।").
6. Keep "doneSpeech" short, warm, natural in ${voiceLanguage}, clearly stating what you are doing ("मैं यह कर रहा हूँ") or why you cannot ("मैं यह नहीं कर पा रहा हूँ — कारण: ..."). If needsFollowUpScreen=true, keep doneSpeech very brief like "सर्च खोल रहा हूँ...".
7. Set listenAfter=true unless user asked to stop or exit.`,
            ...(route.thinkingLevel ? { thinkingConfig: { thinkingLevel: route.thinkingLevel } } : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                stopForPayment: { type: Type.BOOLEAN },
                needsFollowUpScreen: { type: Type.BOOLEAN },
                listenAfter: { type: Type.BOOLEAN },
                doneSpeech: { type: Type.STRING },
                actions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      type: {
                        type: Type.STRING,
                        enum: [
                          'click_node',
                          'type_text',
                          'scroll_down',
                          'scroll_up',
                          'go_back',
                          'open_reels',
                          'seek_forward_10s',
                          'seek_backward_10s',
                          'play_first_media',
                          'return_to_host',
                          'speak_only',
                        ],
                      },
                      nodeIndex: { type: Type.INTEGER },
                      targetLabel: { type: Type.STRING },
                      text: { type: Type.STRING },
                      submitAfter: { type: Type.BOOLEAN },
                    },
                    required: ['type'],
                  },
                },
              },
              required: ['stopForPayment', 'needsFollowUpScreen', 'listenAfter', 'doneSpeech', 'actions'],
            },
          },
        })
    );

    const parsed = JSON.parse((aiRes.text ?? '{}').trim()) as {
      stopForPayment?: boolean;
      needsFollowUpScreen?: boolean;
      listenAfter?: boolean;
      doneSpeech?: string;
      actions?: Array<Record<string, unknown>>;
    };

    return res.json({
      stopForPayment: Boolean(parsed.stopForPayment),
      needsFollowUpScreen: Boolean(parsed.needsFollowUpScreen),
      listenAfter: parsed.listenAfter !== false,
      doneSpeech: String(
        parsed.doneSpeech || `Ho gaya sir, ${cleanApp} mein step kar diya. Ab kya karun?`
      ).slice(0, 280),
      actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 4) : [],
    });
  } catch (err) {
    console.error('Accessibility Step Planner Error:', err);
    return res.status(isTransientModelError(err) ? 503 : 500).json({
      error: formatFriendlyGeminiError(err),
    });
  }
});

// AI Call Secretary & Fraud Shield Screening Endpoint
app.post('/api/calls/screen', async (req, res) => {
  try {
    const verifiedUser = await verifyBearerUserRequest(req, {
      enforceFeatureKey: 'callSecretary',
    });
    if (!verifiedUser.ok) {
      return res.status(verifiedUser.status).json({
        error: verifiedUser.error,
        ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
      });
    }
    const {
      callerNumber = 'Unknown',
      callerUtterance,
      transcriptSoFar = '',
      ownerName = 'Sir',
      voiceLanguage = 'hinglish',
    } = req.body ?? {};

    if (!callerUtterance || typeof callerUtterance !== 'string') {
      return res.status(400).json({ error: 'Caller utterance is required.' });
    }

    const combinedTranscript = transcriptSoFar
      ? `${transcriptSoFar}\nCaller: ${callerUtterance}`
      : `Caller: ${callerUtterance}`;

    const { result: response } = await executeModelChainWithResilience(
      [
        { model: 'gemini-4-hydrogen', modelLabel: 'gemini-4-hydrogen (LOW)', thinkingLevel: ThinkingLevel.LOW },
        { model: 'gemini-3.1-flash-lite', modelLabel: 'gemini-3.1-flash-lite (backup)' },
      ],
      (ai, route) =>
        ai.models.generateContent({
          model: route.model,
          contents: `Incoming unknown call from: ${callerNumber}
Owner Name: ${ownerName}
Preferred Language: ${voiceLanguage}

Full Conversation So Far:
${combinedTranscript}`,
          config: {
            systemInstruction: `You are the AI Call Secretary & Fraud Shield for ${ownerName}.
Speak naturally, politely, and firmly to the unknown caller to ask their identity and purpose. Never disclose OTPs, PINs, passwords, or private banking data.
Carefully scan the entire conversation for Indian & global scam/fraud indicators such as: "OTP", "KYC", "Lottery", "Bank fraud", "UPI PIN", "CVV", "Account blocked", "Digital arrest", "AnyDesk", "TeamViewer", "Prize money", "Refund link", "Reward points", "Electricity cut", "Customs parcel".
Return valid JSON matching the schema.`,
            ...(route.thinkingLevel ? { thinkingConfig: { thinkingLevel: route.thinkingLevel } } : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                secretaryReply: {
                  type: Type.STRING,
                  description: `Natural spoken response as AI Call Secretary in ${voiceLanguage} (1-2 concise sentences).`,
                },
                riskLevel: {
                  type: Type.STRING,
                  enum: ['safe', 'suspicious', 'scam'],
                  description: 'scam if OTP/KYC/lottery/bank threat/fraud indicators detected; suspicious if vague/pressuring; otherwise safe.',
                },
                fraudIndicators: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Exact matched scam keywords or tactics found (empty array if none).',
                },
                callerLabel: {
                  type: Type.STRING,
                  description: 'Short label for caller e.g. Delivery Agent, Potential KYC Scam, Bank Impersonator, Unknown Inquiry.',
                },
                summary: {
                  type: Type.STRING,
                  description: 'Concise 1-2 sentence summary of who called, what they asked, and fraud risk assessment.',
                },
              },
              required: ['secretaryReply', 'riskLevel', 'fraudIndicators', 'callerLabel', 'summary'],
            },
          },
        })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      secretaryReply?: string;
      riskLevel?: 'safe' | 'suspicious' | 'scam';
      fraudIndicators?: string[];
      callerLabel?: string;
      summary?: string;
    };

    const fullTranscript = `${combinedTranscript}\nAI Secretary: ${
      parsed.secretaryReply || 'Noted, I will inform them.'
    }`;

    return res.json({
      secretaryReply:
        parsed.secretaryReply ||
        `Hello, this is ${ownerName}'s AI Call Secretary. May I know who is calling and regarding what?`,
      riskLevel:
        parsed.riskLevel === 'scam' || parsed.riskLevel === 'suspicious'
          ? parsed.riskLevel
          : 'safe',
      fraudIndicators: Array.isArray(parsed.fraudIndicators)
        ? parsed.fraudIndicators.map((x) => String(x))
        : [],
      callerLabel: String(parsed.callerLabel || 'Unknown Caller'),
      summary: String(parsed.summary || 'Screened incoming call.'),
      fullTranscript,
    });
  } catch (err) {
    console.error('Call Screening Error:', err);
    return res.status(isTransientModelError(err) ? 503 : 500).json({
      error: formatFriendlyGeminiError(err),
    });
  }
});

// Direct UPI & QR Code Payment Configuration (Zero third-party gateway)
const DEFAULT_UPI_VPA = '9580065311@ptyes';
const DEFAULT_UPI_MERCHANT_NAME = 'Zeeshan';

function resolveUpiMerchant() {
  const upiVpa = (
    process.env.UPI_MERCHANT_VPA ||
    process.env.VITE_UPI_VPA ||
    DEFAULT_UPI_VPA
  ).trim();
  const merchantName = (
    process.env.UPI_MERCHANT_NAME ||
    process.env.VITE_UPI_MERCHANT_NAME ||
    DEFAULT_UPI_MERCHANT_NAME
  ).trim();
  return {
    upiVpa,
    merchantName,
    isPlaceholderVpa: !upiVpa || upiVpa.includes('YOUR_UPI_ID'),
  };
}

function buildDirectUpiUri(params: {
  vpa: string;
  merchantName: string;
  amountInr: number;
  transactionNote: string;
  transactionRef: string;
}): string {
  const qs = new URLSearchParams({
    pa: params.vpa,
    pn: params.merchantName,
    am: params.amountInr.toFixed(2),
    cu: 'INR',
    tn: params.transactionNote,
    tr: params.transactionRef,
  });
  return `upi://pay?${qs.toString()}`;
}

interface AuthoritativePaymentSettings {
  upiVpa: string;
  merchantName: string;
  paymentsEnabled: boolean;
  qrMode: 'dynamic' | 'custom';
  customQrUrl?: string;
}

async function fetchAuthoritativePaymentSettings(
  bearerToken: string
): Promise<AuthoritativePaymentSettings> {
  const fallback = resolveUpiMerchant();
  const base: AuthoritativePaymentSettings = {
    upiVpa: fallback.upiVpa,
    merchantName: fallback.merchantName,
    paymentsEnabled: true,
    qrMode: 'dynamic',
  };
  try {
    const dbName = FIREBASE_DATABASE_ID || '(default)';
    const cfgUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(dbName)}/documents/config/paymentSettings`;
    const resp = await fetch(cfgUrl, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return base;
    const rawText = await resp.text();
    if (!rawText.trim()) return base;
    const parsed = JSON.parse(rawText) as {
      fields?: Record<
        string,
        {
          booleanValue?: boolean;
          stringValue?: string;
        }
      >;
    };
    const f = parsed?.fields;
    if (!f) return base;
    const fsVpa = typeof f.upiVpa?.stringValue === 'string' ? f.upiVpa.stringValue.trim().slice(0, 120) : '';
    const fsName =
      typeof f.merchantName?.stringValue === 'string'
        ? f.merchantName.stringValue.trim().slice(0, 120)
        : '';
    const fsEnabled =
      typeof f.paymentsEnabled?.booleanValue === 'boolean' ? f.paymentsEnabled.booleanValue : true;
    const fsQrMode = f.qrMode?.stringValue === 'custom' ? 'custom' : 'dynamic';
    const fsCustomQrUrl =
      typeof f.customQrUrl?.stringValue === 'string' ? f.customQrUrl.stringValue.trim().slice(0, 2000) : '';

    return {
      upiVpa: fsVpa.length > 2 ? fsVpa : base.upiVpa,
      merchantName: fsName.length > 0 ? fsName : base.merchantName,
      paymentsEnabled: fsEnabled,
      qrMode: fsQrMode,
      ...(fsCustomQrUrl ? { customQrUrl: fsCustomQrUrl } : {}),
    };
  } catch {
    return base;
  }
}

app.get('/api/payments/config', async (req, res) => {
  const merchant = resolveUpiMerchant();
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

  if (bearerToken) {
    try {
      const authSettings = await fetchAuthoritativePaymentSettings(bearerToken);
      return res.json({
        ok: true,
        paymentMode: 'direct_upi_qr',
        upiVpa: authSettings.upiVpa,
        merchantName: authSettings.merchantName,
        paymentsEnabled: authSettings.paymentsEnabled,
        qrMode: authSettings.qrMode,
        ...(authSettings.customQrUrl ? { customQrUrl: authSettings.customQrUrl } : {}),
        isPlaceholderVpa: !authSettings.upiVpa || authSettings.upiVpa.includes('YOUR_UPI_ID'),
        supportedPlans: {
          pro: { amountInr: PLAN_PRICING_PAISE.pro.amountInr, modelId: PLAN_PRICING_PAISE.pro.modelId },
          ultra: { amountInr: PLAN_PRICING_PAISE.ultra.amountInr, modelId: PLAN_PRICING_PAISE.ultra.modelId },
        },
      });
    } catch {
      // Fall through to env merchant fallback
    }
  }

  return res.json({
    ok: true,
    paymentMode: 'direct_upi_qr',
    upiVpa: merchant.upiVpa,
    merchantName: merchant.merchantName,
    paymentsEnabled: true,
    qrMode: 'dynamic',
    isPlaceholderVpa: merchant.isPlaceholderVpa,
    supportedPlans: {
      pro: { amountInr: PLAN_PRICING_PAISE.pro.amountInr, modelId: PLAN_PRICING_PAISE.pro.modelId },
      ultra: { amountInr: PLAN_PRICING_PAISE.ultra.amountInr, modelId: PLAN_PRICING_PAISE.ultra.modelId },
    },
  });
});

// Generate Direct UPI Payment Intent URI & QR payload for Pro or Ultra Pro
app.post('/api/payments/upi-intent', async (req, res) => {
  try {
    const verifiedUser = await verifyBearerUserRequest(req);
    if (!verifiedUser.ok) {
      return res.status(verifiedUser.status).json({
        error: verifiedUser.error,
        ...(verifiedUser.code ? { code: verifiedUser.code, title: verifiedUser.title } : {}),
      });
    }
    const { plan, promoCode, isRenewal } = req.body ?? {};
    if (plan !== 'pro' && plan !== 'ultra') {
      return res.status(400).json({ error: 'Only paid plans (pro, ultra) generate a UPI payment link.' });
    }

    const authSettings = await fetchAuthoritativePaymentSettings(verifiedUser.bearerToken);
    if (!authSettings.paymentsEnabled) {
      return res.status(403).json({
        error: 'Payments are temporarily paused by the administrator. Free plan remains available.',
      });
    }

    const pricing = PLAN_PRICING_PAISE[plan as 'pro' | 'ultra'];
    const resolvedVpa = authSettings.upiVpa;
    const resolvedName = authSettings.merchantName;
    if (!resolvedVpa || resolvedVpa.includes('YOUR_UPI_ID')) {
      return res.status(503).json({
        error: 'Merchant UPI ID (VPA) is not configured yet. Please contact the administrator.',
      });
    }

    // Server-side authoritative pricing: always starts from locked permanent price (₹399 Pro / ₹599 Ultra)
    // and only discounts if promoCode validates against Firestore /promoCodes
    let resolvedAmount = pricing.amountInr;
    let appliedPromoCode: string | undefined;
    let appliedDiscountPercent = 0;

    if (typeof promoCode === 'string' && promoCode.trim().length >= 2) {
      const cleanPromo = promoCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 32);
      if (cleanPromo.length >= 2) {
        const dbName = FIREBASE_DATABASE_ID || '(default)';
        const promoUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          FIREBASE_PROJECT_ID
        )}/databases/${encodeURIComponent(dbName)}/documents/promoCodes/${encodeURIComponent(cleanPromo)}`;
        const promoResp = await fetch(promoUrl, {
          headers: { Authorization: `Bearer ${verifiedUser.bearerToken}` },
          signal: AbortSignal.timeout(3500),
        }).catch(() => null);
        if (promoResp && promoResp.ok) {
          const promoText = await promoResp.text().catch(() => '');
          let pDoc: {
            fields?: Record<
              string,
              {
                booleanValue?: boolean;
                stringValue?: string;
                integerValue?: string;
                doubleValue?: number;
              }
            >;
          } | null = null;
          if (promoText.trim()) {
            try {
              pDoc = JSON.parse(promoText);
            } catch {
              pDoc = null;
            }
          }
          const f = pDoc?.fields;
          const isActive = f?.active?.booleanValue === true;
          const validUntil = f?.validUntil?.stringValue || '';
          const appPlans = f?.applicablePlans?.stringValue || 'all';
          const pct = Number(f?.discountPercent?.doubleValue ?? f?.discountPercent?.integerValue ?? 0);
          const maxRedemptions = Number(f?.maxRedemptions?.doubleValue ?? f?.maxRedemptions?.integerValue ?? 0);
          const redemptionsCount = Number(
            f?.redemptionsCount?.doubleValue ?? f?.redemptionsCount?.integerValue ?? 0
          );
          const withinRedemptionCap = maxRedemptions <= 0 || redemptionsCount < maxRedemptions;
          const todayKey = new Date().toISOString().slice(0, 10);
          if (
            isActive &&
            withinRedemptionCap &&
            (!validUntil || validUntil >= todayKey) &&
            (appPlans === 'all' || appPlans === plan) &&
            pct >= 1 &&
            pct <= 95
          ) {
            appliedPromoCode = cleanPromo;
            appliedDiscountPercent = Math.round(pct);
            resolvedAmount = Math.max(1, Math.round(pricing.amountInr * (1 - appliedDiscountPercent / 100)));
          }
        }
      }
    }

    const nonce = crypto.randomBytes(2).toString('hex').toUpperCase();
    const transactionRef = `AMP_UPI_${plan.toUpperCase()}_${Date.now()}_${nonce}`;
    const transactionNote = `${plan === 'ultra' ? 'Ultra Pro' : 'Pro'} ${isRenewal ? 'Renewal' : 'Subscription'}`;

    const upiUri = buildDirectUpiUri({
      vpa: resolvedVpa,
      merchantName: resolvedName,
      amountInr: resolvedAmount,
      transactionNote,
      transactionRef,
    });

    return res.json({
      ok: true,
      plan,
      uid: verifiedUser.uid,
      amountInr: resolvedAmount,
      amountFormatted: resolvedAmount.toFixed(2),
      baseAmountInr: pricing.amountInr,
      promoCode: appliedPromoCode,
      discountPercent: appliedDiscountPercent,
      modelId: pricing.modelId,
      upiVpa: resolvedVpa,
      merchantName: resolvedName,
      qrMode: authSettings.qrMode,
      ...(authSettings.customQrUrl ? { customQrUrl: authSettings.customQrUrl } : {}),
      isPlaceholderVpa: false,
      transactionRef,
      upiUri,
      billingPeriodDays: 30,
    });
  } catch (err) {
    console.error('UPI intent generation error:', err);
    recordServerError('/api/payments/upi-intent', 500, err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to generate UPI intent URI.',
    });
  }
});

// Direct client confirmation stub disabled; upgrades require Finance/Super Admin UTR verification
app.post('/api/payments/confirm-upi', (_req, res) => {
  return res.status(410).json({
    error: 'Direct client confirmation is disabled. Submit your UPI Reference / UTR number for verified Admin approval.',
  });
});

// Authorized Admin UTR approval/rejection server ledger sync
app.post('/api/payments/admin-verify', async (req, res) => {
  const { adminEmail, targetUid, decision, plan, utrNumber } = req.body ?? {};
  const verified = await verifyBearerAdminRequest(req, adminEmail, false, {
    allowedRoles: ['super_admin', 'admin', 'finance_admin'],
  });
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  const cleanUid = typeof targetUid === 'string' ? targetUid.trim() : '';
  if (!cleanUid || !/^[a-zA-Z0-9_-]{3,128}$/.test(cleanUid)) {
    return res.status(400).json({ error: 'Valid targetUid is required.' });
  }
  const nowMs = Date.now();
  if (decision === 'reject') {
    recordSecurityEvent(
      'payment_rejected',
      `UTR ${String(utrNumber || 'N/A').slice(0, 64)} rejected for UID ${cleanUid}`,
      verified.email
    );
    const existing = subscriptionUsageStore.privateUsers[cleanUid];
    if (existing) {
      existing.activePlan = 'free';
      existing.subscriptionStatus = 'free';
      existing.subscriptionExpiresAt = null;
      existing.billingCycleStart = null;
      existing.billingCycleEnd = null;
      existing.updatedAt = nowMs;
      saveSubscriptionStore(subscriptionUsageStore);
    }
    return res.json({ ok: true, decision: 'rejected', uid: cleanUid });
  }

  if (decision !== 'approve' || (plan !== 'pro' && plan !== 'ultra')) {
    return res.status(400).json({ error: 'Valid decision (approve/reject) and paid plan required.' });
  }

  const prev = subscriptionUsageStore.privateUsers[cleanUid];
  const isRenewal =
    prev &&
    prev.activePlan === plan &&
    typeof prev.subscriptionExpiresAt === 'number' &&
    prev.subscriptionExpiresAt > nowMs;
  const nextExpiresAt = isRenewal
    ? prev.subscriptionExpiresAt! + SUBSCRIPTION_BILLING_PERIOD_MS
    : nowMs + SUBSCRIPTION_BILLING_PERIOD_MS;

  subscriptionUsageStore.privateUsers[cleanUid] = {
    uid: cleanUid,
    activePlan: plan,
    subscriptionStatus: 'active',
    subscriptionStartedAt: nowMs,
    subscriptionExpiresAt: nextExpiresAt,
    billingCycleStart: nowMs,
    billingCycleEnd: nowMs + SUBSCRIPTION_BILLING_PERIOD_MS,
    lastSubscriptionPlan: prev?.activePlan || 'free',
    dailyUsageDate: prev?.dailyUsageDate || '',
    dailyMessagesUsed: prev?.dailyMessagesUsed || 0,
    monthlyUsageKey: `${plan}_cycle_${nowMs}`,
    monthlyMessagesUsed: 0,
    updatedAt: nowMs,
  };
  saveSubscriptionStore(subscriptionUsageStore);

  return res.json({
    ok: true,
    decision: 'approved',
    uid: cleanUid,
    plan,
    expiresAt: nextExpiresAt,
  });
});

app.get('/api/health', (_req, res) => {
  const activeId = ensureValidActiveSlotId();
  const configuredSlots = keySlots.filter((s) => s.enabled && Boolean(s.apiKey));
  const healthySlots = configuredSlots.filter((s) => s.status === 'healthy');
  const activeSlot = keySlots.find((s) => s.id === activeId);
  res.json({
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    firebaseProjectId: FIREBASE_PROJECT_ID,
    firestoreDatabaseId: FIREBASE_DATABASE_ID,
    firebaseAdminReady: Boolean(firebaseAdminApp),
    geminiEnvConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    geminiKeySlotsConfigured: configuredSlots.length,
    healthyKeySlots: healthySlots.length,
    activeSlotMasked: activeSlot ? maskApiKey(activeSlot.apiKey) : 'Not configured',
    quotaEnforced: liveQuotaConfig.enforced,
    appShutdown: liveGlobalKillSwitch.appShutdown,
    corsConfigured: true,
  });
});

app.use('/api', (req, res) => {
  return res.status(404).json({
    ok: false,
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

app.use(
  '/api',
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    if (res.headersSent) return;
    const rawStatus =
      err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
    const message =
      err instanceof Error && err.message
        ? sanitizeGeminiErrorText(err.message)
        : 'Internal API server error.';
    return res.status(status).json({
      ok: false,
      error: message,
    });
  }
);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Memory Pass server running at http://localhost:${PORT}`);
  });
}

startServer();
