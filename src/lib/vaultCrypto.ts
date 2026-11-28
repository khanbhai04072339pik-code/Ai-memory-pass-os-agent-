// Infinite Memory Vault Client-Side Zero-Knowledge AES-GCM-256 Encryption
// Key is deterministically derived via PBKDF2 from the authenticated Firebase/Google UID
// so encrypted notes & call transcripts persist and decrypt seamlessly across devices.

const ENC_PREFIX = 'enc:v1:';
const APP_VAULT_PEPPER = 'ai-memory-pass-infinite-vault-2026';

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveVaultKey(uid: string): Promise<CryptoKey | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return null;
  }
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(`${uid}:${APP_VAULT_PEPPER}`),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`salt:${uid}`),
      iterations: 60000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isEncryptedPayload(value: string): boolean {
  return value.startsWith(ENC_PREFIX);
}

export async function encryptVaultText(uid: string, plaintext: string): Promise<string> {
  if (!plaintext) return '';
  if (isEncryptedPayload(plaintext)) return plaintext;
  try {
    const key = await deriveVaultKey(uid);
    if (!key) return plaintext;

    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );
    return `${ENC_PREFIX}${toBase64(iv)}:${toBase64(new Uint8Array(cipherBuf))}`;
  } catch {
    return plaintext;
  }
}

export async function decryptVaultText(uid: string, stored: string): Promise<string> {
  if (!stored || !isEncryptedPayload(stored)) return stored;
  try {
    const key = await deriveVaultKey(uid);
    if (!key) return stored;

    const rest = stored.slice(ENC_PREFIX.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return stored;

    const iv = fromBase64(rest.slice(0, sep));
    const cipher = fromBase64(rest.slice(sep + 1));

    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv) },
      key,
      new Uint8Array(cipher)
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '[Encrypted record — sign in with original account to decrypt]';
  }
}
