/**
 * Chiffrement local AES-GCM-256 via Web Crypto API (compatible navigateur, Electron et Node 20+).
 * Aucune clé ni mot de passe n'est jamais écrit en clair sur le disque.
 */

export const ENCRYPTED_ENVELOPE_MARKER = 'atelier_encrypted_v1' as const;
const PBKDF2_ITERATIONS = 210_000;

export interface EncryptedEnvelope {
  format: typeof ENCRYPTED_ENVELOPE_MARKER;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ciphertext: string; // base64
  updatedAt: string;
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.format === ENCRYPTED_ENVELOPE_MARKER &&
    typeof v.salt === 'string' &&
    typeof v.iv === 'string' &&
    typeof v.ciphertext === 'string'
  );
}

function getCrypto(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API non disponible dans cet environnement.');
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    const out = new Uint8Array(buf.byteLength);
    out.set(buf);
    return out;
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  const subtle = getCrypto().subtle;
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJsonPayload(
  payload: unknown,
  passphrase: string
): Promise<EncryptedEnvelope> {
  const pwd = passphrase.trim();
  if (pwd.length < 4) {
    throw new Error('Le mot de passe doit contenir au moins 4 caractères.');
  }
  const cryptoApi = getCrypto();
  const salt = new Uint8Array(new ArrayBuffer(16));
  cryptoApi.getRandomValues(salt);
  const iv = new Uint8Array(new ArrayBuffer(12));
  cryptoApi.getRandomValues(iv);
  const key = await deriveKey(pwd, salt, PBKDF2_ITERATIONS);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return {
    format: ENCRYPTED_ENVELOPE_MARKER,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: new Date().toISOString(),
  };
}

export async function decryptJsonPayload<T = unknown>(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<T> {
  const cryptoApi = getCrypto();
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const iterations =
    typeof envelope.iterations === 'number' && envelope.iterations >= 50_000
      ? Math.min(envelope.iterations, 2_000_000)
      : PBKDF2_ITERATIONS;
  const key = await deriveKey(passphrase.trim(), salt, iterations);
  try {
    const plainBuffer = await cryptoApi.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const json = new TextDecoder().decode(plainBuffer);
    return JSON.parse(json) as T;
  } catch {
    throw new Error('Mot de passe incorrect ou coffre corrompu.');
  }
}
