/**
 * Pure Web Crypto RFC 6238 TOTP (Google Authenticator / Authy / Microsoft Authenticator) helper.
 * Uses HMAC-SHA1, 6 digits, 30-second period, and ±1 step drift tolerance.
 * Stored strictly per device/owner in localStorage so no backend or extra rules are required.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STORAGE_PREFIX = 'agenda_totp_';

export interface StoredTotpMeta {
  secret: string; // Base32
  enrolledAt: string;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function generateTotpSecret(): string {
  const raw = crypto.getRandomValues(new Uint8Array(20)); // 160-bit RFC 4226 recommended secret
  return base32Encode(raw);
}

export function formatTotpSecretForDisplay(secret: string): string {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  return clean.replace(/(.{4})/g, '$1 ').trim();
}

export function buildOtpAuthUri(secret: string, accountLabel: string): string {
  const issuer = 'Mi Agenda Juridica';
  const cleanLabel = (accountLabel || 'Despacho Personal').trim();
  const label = encodeURIComponent(`${issuer}:${cleanLabel}`);
  const params = new URLSearchParams({
    secret: secret.toUpperCase().replace(/[^A-Z2-7]/g, ''),
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

async function computeHotp(secretBase32: string, counter: number): Promise<string> {
  const keyBytes = base32Decode(secretBase32);
  const counterBytes = new Uint8Array(8);
  let c = Math.floor(counter);
  for (let i = 7; i >= 0; i -= 1) {
    counterBytes[i] = c & 0xff;
    c = Math.floor(c / 256);
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', cryptoKey, counterBytes.buffer as ArrayBuffer),
  );
  const offset = signature[signature.length - 1] & 0x0f;
  const binary =
    ((signature[offset] & 0x7f) << 24) |
    ((signature[offset + 1] & 0xff) << 16) |
    ((signature[offset + 2] & 0xff) << 8) |
    (signature[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}

export async function verifyTotpCode(
  secretBase32: string,
  userCode: string,
  driftSteps = 1,
): Promise<boolean> {
  const clean = userCode.replace(/\D/g, '');
  if (clean.length !== 6) return false;
  if (!secretBase32 || base32Decode(secretBase32).length < 10) return false;

  const currentStep = Math.floor(Date.now() / 1000 / 30);
  let matched = false;
  for (let delta = -driftSteps; delta <= driftSteps; delta += 1) {
    const candidate = await computeHotp(secretBase32, currentStep + delta);
    if (constantTimeEqual(candidate, clean)) {
      matched = true;
    }
  }
  return matched;
}

export function getStoredTotpMeta(ownerId: string): StoredTotpMeta | null {
  try {
    const raw = localStorage.getItem(`${TOTP_STORAGE_PREFIX}${ownerId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTotpMeta>;
    if (!parsed?.secret || typeof parsed.secret !== 'string') return null;
    return {
      secret: parsed.secret,
      enrolledAt: typeof parsed.enrolledAt === 'string' ? parsed.enrolledAt : '',
    };
  } catch {
    return null;
  }
}

export function hasTotpConfigured(ownerId: string): boolean {
  return Boolean(getStoredTotpMeta(ownerId));
}

export function saveTotpSecret(ownerId: string, secret: string): void {
  try {
    const meta: StoredTotpMeta = {
      secret: secret.toUpperCase().replace(/[^A-Z2-7]/g, ''),
      enrolledAt: new Date().toISOString(),
    };
    localStorage.setItem(`${TOTP_STORAGE_PREFIX}${ownerId}`, JSON.stringify(meta));
  } catch {
    // Ignore storage errors
  }
}

export function removeTotpSecret(ownerId: string): void {
  try {
    localStorage.removeItem(`${TOTP_STORAGE_PREFIX}${ownerId}`);
  } catch {
    // Ignore storage errors
  }
}
