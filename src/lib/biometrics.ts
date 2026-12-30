/**
 * Device-bound WebAuthn biometric helper (fingerprint / Touch ID / Windows Hello).
 * Keeps credentials strictly local to the current browser/device, paired with the
 * owner's personal password as a mandatory backup.
 *
 * Security checks performed on verification:
 *  - Fresh 32-byte random challenge verified in clientDataJSON
 *  - Exact origin and type ("webauthn.get") checks
 *  - User Present (UP) and User Verified (UV) authenticator flags
 *  - Web Crypto signature verification against the stored SPKI public key (when exposed by browser)
 */

export type UnlockMethod = 'password' | 'biometric';

export interface StoredBiometricMeta {
  credentialId: string; // base64url
  publicKeySpki?: string; // base64url SPKI
  publicKeyAlg?: number; // COSE alg (-7 ES256, -257 RS256)
  enrolledAt: string;
}

export interface BiometricActionResult {
  ok: boolean;
  cancelled?: boolean;
  error?: string;
}

const CRED_KEY_PREFIX = 'agenda_bio_cred_';
const METHOD_KEY_PREFIX = 'agenda_unlock_method_';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/**
 * Converts an ASN.1 DER ECDSA signature (returned by WebAuthn for ES256)
 * into raw IEEE P1363 64-byte (r || s) format expected by Web Crypto.
 */
function derToRawEcdsaP256(der: Uint8Array): Uint8Array | null {
  if (der.length < 8 || der[0] !== 0x30) return null;
  let offset = 2;
  if (der[1] & 0x80) {
    const lenBytes = der[1] & 0x7f;
    offset = 2 + lenBytes;
  }
  if (der[offset] !== 0x02) return null;
  const rLen = der[offset + 1];
  const rStart = offset + 2;
  const rEnd = rStart + rLen;
  if (rEnd >= der.length) return null;
  const r = der.slice(rStart, rEnd);

  offset = rEnd;
  if (der[offset] !== 0x02) return null;
  const sLen = der[offset + 1];
  const sStart = offset + 2;
  const sEnd = sStart + sLen;
  if (sEnd > der.length) return null;
  const s = der.slice(sStart, sEnd);

  const raw = new Uint8Array(64);
  const rTrim = r.length > 32 ? r.slice(r.length - 32) : r;
  const sTrim = s.length > 32 ? s.slice(s.length - 32) : s;
  raw.set(rTrim, 32 - rTrim.length);
  raw.set(sTrim, 64 - sTrim.length);
  return raw;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function isBiometricAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.isSecureContext) return false;
  if (!('PublicKeyCredential' in window) || !navigator.credentials) return false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
      return false;
    }
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function getStoredBiometricMeta(ownerId: string): StoredBiometricMeta | null {
  try {
    const raw = localStorage.getItem(`${CRED_KEY_PREFIX}${ownerId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredBiometricMeta>;
    if (!parsed?.credentialId || typeof parsed.credentialId !== 'string') return null;
    return {
      credentialId: parsed.credentialId,
      publicKeySpki: typeof parsed.publicKeySpki === 'string' ? parsed.publicKeySpki : undefined,
      publicKeyAlg: typeof parsed.publicKeyAlg === 'number' ? parsed.publicKeyAlg : undefined,
      enrolledAt: typeof parsed.enrolledAt === 'string' ? parsed.enrolledAt : '',
    };
  } catch {
    return null;
  }
}

export function hasBiometricCredential(ownerId: string): boolean {
  return Boolean(getStoredBiometricMeta(ownerId));
}

export function removeBiometricCredential(ownerId: string): void {
  try {
    localStorage.removeItem(`${CRED_KEY_PREFIX}${ownerId}`);
    setPreferredUnlockMethod(ownerId, 'password');
  } catch {
    // Ignore storage errors
  }
}

export function getPreferredUnlockMethod(ownerId: string): UnlockMethod {
  try {
    const val = localStorage.getItem(`${METHOD_KEY_PREFIX}${ownerId}`);
    if (val === 'biometric' && hasBiometricCredential(ownerId)) {
      return 'biometric';
    }
  } catch {
    // Ignore storage errors
  }
  return 'password';
}

export function setPreferredUnlockMethod(ownerId: string, method: UnlockMethod): void {
  try {
    localStorage.setItem(`${METHOD_KEY_PREFIX}${ownerId}`, method);
  } catch {
    // Ignore storage errors
  }
}

function mapWebAuthnError(err: unknown): BiometricActionResult {
  const domErr = err as { name?: string };
  const name = domErr?.name || '';
  if (name === 'AbortError' || name === 'NotAllowedError') {
    return {
      ok: false,
      cancelled: true,
      error:
        'Verificación cancelada o bloqueada por el navegador. Si estás en una vista incrustada, abre la app en una pestaña propia o usa tu contraseña.',
    };
  }
  if (name === 'SecurityError') {
    return {
      ok: false,
      cancelled: true,
      error:
        'El navegador no permite usar huella dactilar en este contexto. Usa tu contraseña o abre la app directamente.',
    };
  }
  if (name === 'InvalidStateError') {
    return {
      ok: false,
      error: 'Este dispositivo ya tiene una huella registrada para esta agenda.',
    };
  }
  return {
    ok: false,
    error: 'No se pudo completar la verificación biométrica. Usa tu contraseña personal.',
  };
}

export async function registerBiometricCredential(
  ownerId: string,
  displayLabel: string,
): Promise<BiometricActionResult> {
  const available = await isBiometricAvailable();
  if (!available) {
    return {
      ok: false,
      error: 'Este dispositivo o navegador no tiene lector de huella / biometría disponible.',
    };
  }

  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userIdBytes = new TextEncoder().encode(ownerId.slice(0, 64));
    const label = displayLabel.trim() || 'Despacho Personal';

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: toArrayBuffer(challenge),
        rp: {
          name: 'Mi Agenda Jurídica',
        },
        user: {
          id: toArrayBuffer(userIdBytes),
          name: label,
          displayName: label,
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' }, // ES256
          { alg: -257, type: 'public-key' }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      return { ok: false, cancelled: true, error: 'No se completó el registro biométrico.' };
    }

    const attResponse = credential.response as AuthenticatorAttestationResponse;
    const rawIdB64 = toBase64Url(new Uint8Array(credential.rawId));
    let publicKeySpki: string | undefined;
    let publicKeyAlg: number | undefined;

    if (typeof attResponse.getPublicKey === 'function') {
      const spki = attResponse.getPublicKey();
      if (spki) {
        publicKeySpki = toBase64Url(new Uint8Array(spki));
      }
    }
    if (typeof attResponse.getPublicKeyAlgorithm === 'function') {
      publicKeyAlg = attResponse.getPublicKeyAlgorithm();
    }

    const meta: StoredBiometricMeta = {
      credentialId: rawIdB64,
      publicKeySpki,
      publicKeyAlg,
      enrolledAt: new Date().toISOString(),
    };
    localStorage.setItem(`${CRED_KEY_PREFIX}${ownerId}`, JSON.stringify(meta));
    setPreferredUnlockMethod(ownerId, 'biometric');

    return { ok: true };
  } catch (err) {
    return mapWebAuthnError(err);
  }
}

export async function verifyBiometricUnlock(ownerId: string): Promise<BiometricActionResult> {
  const meta = getStoredBiometricMeta(ownerId);
  if (!meta) {
    return {
      ok: false,
      cancelled: true,
      error: 'Aún no has activado la huella dactilar en este dispositivo.',
    };
  }

  const available = await isBiometricAvailable();
  if (!available) {
    return {
      ok: false,
      cancelled: true,
      error: 'Este navegador no tiene biometría disponible. Ingresa con tu contraseña.',
    };
  }

  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const expectedChallengeB64 = toBase64Url(challenge);
    const credIdBytes = fromBase64Url(meta.credentialId);

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: toArrayBuffer(challenge),
        allowCredentials: [
          {
            id: toArrayBuffer(credIdBytes),
            type: 'public-key',
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { ok: false, cancelled: true, error: 'No se recibió confirmación de la huella.' };
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const clientDataBytes = new Uint8Array(response.clientDataJSON);
    const clientDataText = new TextDecoder().decode(clientDataBytes);
    const clientData = JSON.parse(clientDataText) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };

    if (clientData.type !== 'webauthn.get') {
      return { ok: false, error: 'Respuesta biométrica no válida.' };
    }
    if (!clientData.challenge || !constantTimeEqual(clientData.challenge, expectedChallengeB64)) {
      return { ok: false, error: 'El desafío de seguridad biométrico no coincide.' };
    }
    if (clientData.origin !== window.location.origin) {
      return { ok: false, error: 'Origen biométrico no autorizado.' };
    }

    const authData = new Uint8Array(response.authenticatorData);
    if (authData.length < 37) {
      return { ok: false, error: 'Datos del autenticador incompletos.' };
    }
    const flags = authData[32];
    const userPresent = (flags & 0x01) !== 0;
    const userVerified = (flags & 0x04) !== 0;
    if (!userPresent || !userVerified) {
      return { ok: false, error: 'La verificación de identidad biométrica no fue confirmada.' };
    }

    // Verify cryptographic signature if SPKI public key was stored during enrollment
    if (meta.publicKeySpki && meta.publicKeyAlg !== undefined) {
      const spkiBytes = fromBase64Url(meta.publicKeySpki);
      const clientDataHash = new Uint8Array(
        await crypto.subtle.digest('SHA-256', toArrayBuffer(clientDataBytes)),
      );
      const signedPayload = concatBytes(authData, clientDataHash);
      const sigBytes = new Uint8Array(response.signature);

      if (meta.publicKeyAlg === -7) {
        const key = await crypto.subtle.importKey(
          'spki',
          toArrayBuffer(spkiBytes),
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify'],
        );
        const rawSig = derToRawEcdsaP256(sigBytes);
        if (!rawSig) {
          return { ok: false, error: 'Firma biométrica inválida.' };
        }
        const valid = await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          key,
          toArrayBuffer(rawSig),
          toArrayBuffer(signedPayload),
        );
        if (!valid) {
          return { ok: false, error: 'La firma de tu huella no coincide.' };
        }
      } else if (meta.publicKeyAlg === -257) {
        const key = await crypto.subtle.importKey(
          'spki',
          toArrayBuffer(spkiBytes),
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify'],
        );
        const valid = await crypto.subtle.verify(
          'RSASSA-PKCS1-v1_5',
          key,
          toArrayBuffer(sigBytes),
          toArrayBuffer(signedPayload),
        );
        if (!valid) {
          return { ok: false, error: 'La firma de tu huella no coincide.' };
        }
      }
    }

    setPreferredUnlockMethod(ownerId, 'biometric');
    return { ok: true };
  } catch (err) {
    return mapWebAuthnError(err);
  }
}
