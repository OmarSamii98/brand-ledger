/**
 * Password vault for the GitHub-hosted edition.
 *
 * The site is static, so the GitHub access key that reads/writes the private data
 * repository is stored ENCRYPTED, once per partner, with a key derived from that
 * partner's password (PBKDF2-SHA256, 600k iterations → AES-256-GCM). Signing in with
 * the right email + password decrypts it in the browser; nothing secret is stored in
 * plain text anywhere public. Works with WebCrypto in both browsers and Node 22.
 */

export interface VaultEntry {
  /** SHA-256 of the normalised email — the plain email is never published. */
  emailHash: string;
  slot: number;
  salt: string;
  iv: string;
  data: string;
  iterations: number;
}

export interface Vault {
  version: 1;
  brandName: string;
  owner: string;
  repo: string;
  branch: string;
  entries: VaultEntry[];
}

export interface VaultSecret {
  token: string;
  slot: number;
}

export const VAULT_ITERATIONS = 600_000;
export const MIN_VAULT_PASSWORD = 10;

const subtle = () => globalThis.crypto.subtle;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function hashEmail(email: string): Promise<string> {
  const digest = await subtle().digest('SHA-256', new TextEncoder().encode(`brand-ledger:${normalizeEmail(email)}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number) {
  const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function sealSecret(email: string, password: string, secret: VaultSecret, iterations = VAULT_ITERATIONS): Promise<VaultEntry> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const normalized = normalizeEmail(email);
  const plaintext = new TextEncoder().encode(JSON.stringify(secret));
  // The email is bound as additional data, so an entry cannot be moved to another email.
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(normalized) }, key, plaintext);
  return { emailHash: await hashEmail(normalized), slot: secret.slot, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(ct)), iterations };
}

/** Returns the secret, or null if the password is wrong. */
export async function openSecret(entry: VaultEntry, email: string, password: string): Promise<VaultSecret | null> {
  try {
    const key = await deriveKey(password, fromB64(entry.salt), entry.iterations);
    const pt = await subtle().decrypt(
      { name: 'AES-GCM', iv: fromB64(entry.iv) as BufferSource, additionalData: new TextEncoder().encode(normalizeEmail(email)) },
      key,
      fromB64(entry.data) as BufferSource,
    );
    return JSON.parse(new TextDecoder().decode(pt)) as VaultSecret;
  } catch {
    return null;
  }
}
