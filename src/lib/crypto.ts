/**
 * Password hashing helper for the personal desk-lock screen.
 * Uses Web Crypto PBKDF2-SHA256 with a random 16-byte salt and 310,000 iterations (OWASP baseline)
 * so the password is never stored in plain text. Backward-compatible with legacy 120,000-iteration hashes.
 */

const V2_PREFIX = 'v2$';
const V2_ITERATIONS = 310000;
const LEGACY_ITERATIONS = 120000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function derivePBKDF2(
  password: string,
  saltHex: string,
  iterations: number,
): Promise<string> {
  const encoder = new TextEncoder();
  const saltBytes = hexToBytes(saltHex);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );

  return bytesToHex(new Uint8Array(derivedBits));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Unsalted SHA-256 used ONLY for the device-linking bind tag
// (reqCredHash / linkBindHash): Firestore rules can verify equality but
// cannot hash, so the PC and the approver must produce the identical
// deterministic value. This is NOT the credential storage hash — that
// remains salted PBKDF2-SHA256.
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPersonalPassword(
  password: string,
  existingSaltHex?: string,
): Promise<{ salt: string; hash: string }> {
  const saltHex = existingSaltHex
    ? existingSaltHex.trim()
    : bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const derived = await derivePBKDF2(password, saltHex, V2_ITERATIONS);
  return {
    salt: saltHex,
    hash: `${V2_PREFIX}${derived}`,
  };
}

export async function verifyPersonalPassword(
  password: string,
  saltHex: string,
  storedHash: string,
): Promise<boolean> {
  if (!saltHex || !storedHash) return false;
  if (storedHash.startsWith(V2_PREFIX)) {
    const expectedHex = storedHash.slice(V2_PREFIX.length);
    const actualHex = await derivePBKDF2(password, saltHex, V2_ITERATIONS);
    return constantTimeEqual(actualHex, expectedHex);
  }
  const actualHex = await derivePBKDF2(password, saltHex, LEGACY_ITERATIONS);
  return constantTimeEqual(actualHex, storedHash);
}
