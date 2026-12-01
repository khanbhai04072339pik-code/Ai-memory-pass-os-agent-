import type { ServerKeySlotSummary } from '../types';

export interface ClientVaultKeyRecord {
  id: string;
  label: string;
  apiKey: string;
  enabled: boolean;
  createdAt: number;
}

export interface LocalVaultCacheSnapshot {
  slots: ServerKeySlotSummary[];
  activeSlotId: string | null;
  pendingEncryptedKeys: string;
  pendingCount: number;
  updatedAt: number;
}

const LOCAL_CACHE_PREFIX = 'amp_key_vault_v1_';

export function isValidGeminiKeyFormat(rawKey: string): boolean {
  const clean = rawKey.trim();
  if (!clean || clean === 'MY_GEMINI_API_KEY' || clean === 'YOUR_API_KEY') return false;
  return /^[A-Za-z0-9_.\-]{20,180}$/.test(clean);
}

export function maskApiKeyClient(key: string): string {
  const clean = key.trim();
  if (!clean) return 'Not configured';
  if (clean.length <= 10) return `${clean.slice(0, 3)}••••`;
  return `${clean.slice(0, 6)}••••••${clean.slice(-4)}`;
}

/**
 * Parses pasted lines / CSV / `label: key` / `KEY_1=AIza...` text into validated Gemini API keys.
 * Built to process 200+ keys instantaneously in the browser without crashing or dropping valid entries.
 */
export function parseBulkApiKeysInput(
  rawText: string,
  existingCount = 0
): {
  entries: Array<{ apiKey: string; label: string }>;
  invalidLines: string[];
  duplicateInPasteCount: number;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  const seen = new Set<string>();
  const entries: Array<{ apiKey: string; label: string }> = [];
  const invalidLines: string[] = [];
  let duplicateInPasteCount = 0;

  for (const line of lines) {
    // Support multiple keys separated by spaces or commas on a single line if all tokens look like keys
    const commaParts = line.split(',').map((s) => s.trim().replace(/^["']|["']$/g, ''));
    if (commaParts.length >= 2 && commaParts.every((p) => isValidGeminiKeyFormat(p))) {
      for (const token of commaParts) {
        if (seen.has(token)) {
          duplicateInPasteCount += 1;
          continue;
        }
        seen.add(token);
        entries.push({
          apiKey: token,
          label: `Vault Key #${existingCount + entries.length + 1}`,
        });
      }
      continue;
    }

    let extractedLabel = '';
    let candidateKey = line.replace(/^["'`]+|["'`,;]+$/g, '').trim();

    // Check `Label: AIza...`, `Label, AIza...`, or `GEMINI_KEY_1=AIza...`
    const delimMatch = line.match(/^([^:=,|]{1,60}?)\s*[:=,|]\s*(.+)$/);
    if (delimMatch) {
      const possibleLabel = delimMatch[1].trim().replace(/^["']|["']$/g, '');
      const possibleKey = delimMatch[2].trim().replace(/^["'`]+|["'`,;]+$/g, '').trim();
      if (isValidGeminiKeyFormat(possibleKey)) {
        extractedLabel = possibleLabel.slice(0, 60);
        candidateKey = possibleKey;
      }
    }

    if (!isValidGeminiKeyFormat(candidateKey)) {
      invalidLines.push(line);
      continue;
    }

    if (seen.has(candidateKey)) {
      duplicateInPasteCount += 1;
      continue;
    }

    seen.add(candidateKey);
    entries.push({
      apiKey: candidateKey,
      label: extractedLabel || `Vault Key #${existingCount + entries.length + 1}`,
    });
  }

  return { entries, invalidLines, duplicateInPasteCount };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveWebCryptoAesKey(secretSeed: string): Promise<CryptoKey | null> {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
    return null;
  }
  const enc = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(`amp-client-vault-v1:${secretSeed}`),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode('zeeshan-client-vault-salt-v1'),
      iterations: 60000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts pending/offline client vault records using WebCrypto AES-256-GCM
 * before persisting to Firestore `adminVault/clientVault` or localStorage fallback.
 * Never persists plaintext API keys.
 */
export async function encryptClientVaultRecords(
  secretSeed: string,
  records: ClientVaultKeyRecord[]
): Promise<string> {
  const aesKey = await deriveWebCryptoAesKey(secretSeed);
  if (!aesKey || !globalThis.crypto?.getRandomValues) {
    throw new Error('Secure WebCrypto AES-GCM encryption is unavailable in this environment.');
  }
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plaintextBytes = new TextEncoder().encode(JSON.stringify({ v: 1, records }));
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plaintextBytes
  );
  return `cw1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptClientVaultRecords(
  secretSeed: string,
  encryptedPayload: string
): Promise<ClientVaultKeyRecord[]> {
  if (!encryptedPayload || !encryptedPayload.startsWith('cw1:')) return [];
  const parts = encryptedPayload.split(':');
  if (parts.length !== 3) return [];
  const aesKey = await deriveWebCryptoAesKey(secretSeed);
  if (!aesKey) return [];
  try {
    const ivBytes = base64ToBytes(parts[1]);
    const ivCopy = new Uint8Array(ivBytes.length);
    ivCopy.set(ivBytes);
    const cipherBytes = base64ToBytes(parts[2]);
    const cipherCopy = new Uint8Array(cipherBytes.length);
    cipherCopy.set(cipherBytes);
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivCopy },
      aesKey,
      cipherCopy
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as {
      v?: number;
      records?: ClientVaultKeyRecord[];
    };
    if (!parsed || !Array.isArray(parsed.records)) return [];
    return parsed.records.filter(
      (r) => r && typeof r.apiKey === 'string' && isValidGeminiKeyFormat(r.apiKey)
    );
  } catch {
    return [];
  }
}

function localStorageKeyForAdmin(adminEmail: string): string {
  const clean = (adminEmail || 'founder').trim().toLowerCase().replace(/[^a-z0-9@._-]/g, '');
  return `${LOCAL_CACHE_PREFIX}${clean}`;
}

export function loadLocalKeyVaultCache(adminEmail: string): LocalVaultCacheSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(localStorageKeyForAdmin(adminEmail));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalVaultCacheSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      slots: Array.isArray(parsed.slots) ? parsed.slots : [],
      activeSlotId: typeof parsed.activeSlotId === 'string' ? parsed.activeSlotId : null,
      pendingEncryptedKeys:
        typeof parsed.pendingEncryptedKeys === 'string' ? parsed.pendingEncryptedKeys : '',
      pendingCount: Math.max(0, Number(parsed.pendingCount || 0)),
      updatedAt: Number(parsed.updatedAt || 0),
    };
  } catch {
    return null;
  }
}

export function saveLocalKeyVaultCache(
  adminEmail: string,
  snapshot: LocalVaultCacheSnapshot
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    // Strip any accidental non-summary fields before saving masked summary + encrypted pending bundle
    const safeSlots: ServerKeySlotSummary[] = (Array.isArray(snapshot.slots) ? snapshot.slots : []).map(
      (s) => ({
        id: s.id,
        label: s.label,
        source: s.source,
        maskedKey: s.maskedKey,
        enabled: s.enabled,
        isActive: s.isActive,
        priority: s.priority,
        status: s.status,
        errorCount: s.errorCount,
        requestCount: s.requestCount,
        lastError: s.lastError,
        lastUsedAt: s.lastUsedAt,
        cooldownUntil: s.cooldownUntil,
      })
    );
    window.localStorage.setItem(
      localStorageKeyForAdmin(adminEmail),
      JSON.stringify({
        slots: safeSlots,
        activeSlotId: snapshot.activeSlotId,
        pendingEncryptedKeys: snapshot.pendingEncryptedKeys || '',
        pendingCount: snapshot.pendingCount || 0,
        updatedAt: snapshot.updatedAt || Date.now(),
      })
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function mergePendingRecordsIntoSummaries(
  existingSlots: ServerKeySlotSummary[],
  pendingRecords: ClientVaultKeyRecord[]
): ServerKeySlotSummary[] {
  const safeBase = Array.isArray(existingSlots) ? [...existingSlots] : [];
  const knownIds = new Set(safeBase.map((s) => s.id));
  for (const rec of pendingRecords) {
    if (knownIds.has(rec.id)) continue;
    safeBase.push({
      id: rec.id,
      label: rec.label,
      source: 'admin',
      maskedKey: maskApiKeyClient(rec.apiKey),
      enabled: rec.enabled !== false,
      isActive: safeBase.length === 0,
      priority: safeBase.length + 1,
      status: 'healthy',
      errorCount: 0,
      requestCount: 0,
      lastError: 'Queued in encrypted cloud/local fallback — awaiting server reconnect',
    });
    knownIds.add(rec.id);
  }
  return safeBase.map((s, idx) => ({ ...s, priority: idx + 1 }));
}
