/**
 * Zero-server, end-to-end encrypted read-only Meeting Presentation Pass.
 * Uses AES-256-GCM with a key derived via PBKDF2-SHA256 (150,000 iterations) from a
 * temporary PIN shared by the owner. External PCs need NO Google login and touch NO
 * Firestore documents. Everything lives strictly in memory and expires automatically.
 */

import {
  ClientRecord,
  DeadlineRecord,
  FeeRecord,
  HearingRecord,
  LegalCaseRecord,
  LegalDocumentRecord,
  NoteRecord,
  ProceedingRecord,
  WorkspaceData,
} from '../types';
import { verifyTotpCode } from './totp';

export type PassSectionKey =
  | 'hearings'
  | 'deadlines'
  | 'cases'
  | 'clients'
  | 'proceedings'
  | 'documents'
  | 'notes'
  | 'fees';

export type PassDurationMinutes = 15 | 30 | 60 | 120;

export interface MeetingPassPayload {
  title: string;
  officeName: string;
  lawyerName: string;
  createdAtMs: number;
  expiresAtMs: number;
  includedSections: PassSectionKey[];
  requireTotp: boolean;
  totpSecret?: string;
  data: {
    clients?: ClientRecord[];
    cases?: LegalCaseRecord[];
    hearings?: HearingRecord[];
    deadlines?: DeadlineRecord[];
    proceedings?: ProceedingRecord[];
    documents?: LegalDocumentRecord[];
    notes?: NoteRecord[];
    fees?: FeeRecord[];
  };
}

export interface EncryptedPassEnvelope {
  app: 'MI_AGENDA_JURIDICA_PASS';
  v: 1;
  alg: 'AES-GCM-256';
  kdf: 'PBKDF2-SHA256';
  iter: number;
  gz: boolean;
  salt: string; // base64url
  iv: string; // base64url
  ct: string; // base64url
}

const PASS_PBKDF2_ITERS = 150000;
const HASH_PREFIX = '#pase=';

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

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function maybeCompress(raw: Uint8Array): Promise<{ bytes: Uint8Array; compressed: boolean }> {
  if (typeof CompressionStream === 'undefined') {
    return { bytes: raw, compressed: false };
  }
  try {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    await writer.write(toArrayBuffer(raw));
    await writer.close();
    const outBuf = await new Response(cs.readable).arrayBuffer();
    return { bytes: new Uint8Array(outBuf), compressed: true };
  } catch {
    return { bytes: raw, compressed: false };
  }
}

async function maybeDecompress(bytes: Uint8Array, compressed: boolean): Promise<Uint8Array> {
  if (!compressed) return bytes;
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Tu navegador no admite descomprimir este pase.');
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  await writer.write(toArrayBuffer(bytes));
  await writer.close();
  const outBuf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(outBuf);
}

async function deriveAesKey(
  pin: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export function generateMeetingPin(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = crypto.getRandomValues(new Uint8Array(8));
  let pin = '';
  for (let i = 0; i < rand.length; i += 1) {
    pin += chars[rand[i] % chars.length];
  }
  return `${pin.slice(0, 4)}-${pin.slice(4)}`;
}

function stripTimestamps<T extends { createdAt?: unknown; updatedAt?: unknown; ownerId?: unknown }>(
  items: T[],
): T[] {
  return items.map(({ createdAt: _c, updatedAt: _u, ownerId: _o, ...rest }) => {
    void _c;
    void _u;
    void _o;
    return rest as T;
  });
}

export async function createEncryptedMeetingPass(opts: {
  workspace: WorkspaceData;
  includedSections: PassSectionKey[];
  durationMinutes: PassDurationMinutes;
  pin: string;
  title?: string;
  totpSecret?: string;
}): Promise<{
  envelope: EncryptedPassEnvelope;
  encodedEnvelope: string;
  shareUrl: string;
  canFitInQr: boolean;
  expiresAtMs: number;
}> {
  const { workspace, includedSections, durationMinutes, pin, title, totpSecret } = opts;
  const set = new Set<PassSectionKey>(includedSections);
  const now = Date.now();
  const expiresAtMs = now + durationMinutes * 60 * 1000;

  const data: MeetingPassPayload['data'] = {};
  if (set.has('clients')) data.clients = stripTimestamps(workspace.clients);
  if (set.has('cases')) data.cases = stripTimestamps(workspace.cases);
  if (set.has('hearings')) data.hearings = stripTimestamps(workspace.hearings);
  if (set.has('deadlines')) data.deadlines = stripTimestamps(workspace.deadlines);
  if (set.has('proceedings')) data.proceedings = stripTimestamps(workspace.proceedings);
  if (set.has('documents')) {
    data.documents = stripTimestamps(workspace.documents).map((d) => ({
      ...d,
      hasLocalBlob: false,
    }));
  }
  if (set.has('notes')) data.notes = stripTimestamps(workspace.notes);
  if (set.has('fees')) data.fees = stripTimestamps(workspace.fees);

  const payload: MeetingPassPayload = {
    title: (title || 'Presentación de agenda').trim().slice(0, 100),
    officeName: workspace.profile?.officeName || 'Despacho Personal',
    lawyerName: workspace.profile?.lawyerName || 'Propietario',
    createdAtMs: now,
    expiresAtMs,
    includedSections,
    requireTotp: Boolean(totpSecret),
    totpSecret: totpSecret || undefined,
    data,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const { bytes: packed, compressed } = await maybeCompress(jsonBytes);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(pin, salt, PASS_PBKDF2_ITERS, ['encrypt']);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(packed),
  );

  const envelope: EncryptedPassEnvelope = {
    app: 'MI_AGENDA_JURIDICA_PASS',
    v: 1,
    alg: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
    iter: PASS_PBKDF2_ITERS,
    gz: compressed,
    salt: toBase64Url(salt),
    iv: toBase64Url(iv),
    ct: toBase64Url(new Uint8Array(cipherBuf)),
  };

  const encodedEnvelope = toBase64Url(new TextEncoder().encode(JSON.stringify(envelope)));
  const configuredOrigin = (() => {
    try {
      const saved = localStorage.getItem('agenda_public_web_url') || '';
      if (saved.startsWith('https://')) return saved.replace(/\/+$/, '');
    } catch {
      // Ignore
    }
    return typeof window !== 'undefined' ? window.location.origin : 'https://tu-agenda.pages.dev';
  })();

  const shareUrl = `${configuredOrigin}/${HASH_PREFIX}${encodedEnvelope}`;
  // Standard QR codes comfortably hold ~1.8 KB at medium error correction
  const canFitInQr = shareUrl.length <= 1800;

  return { envelope, encodedEnvelope, shareUrl, canFitInQr, expiresAtMs };
}

export function parseEnvelopeFromString(input: string): EncryptedPassEnvelope | null {
  try {
    const trimmed = input.trim();
    if (!trimmed) return null;

    let rawJson = '';
    if (trimmed.startsWith('{')) {
      rawJson = trimmed;
    } else {
      let token = trimmed;
      const hashIdx = trimmed.indexOf(HASH_PREFIX);
      if (hashIdx !== -1) {
        token = trimmed.slice(hashIdx + HASH_PREFIX.length);
      }
      rawJson = new TextDecoder().decode(fromBase64Url(token));
    }

    const parsed = JSON.parse(rawJson) as Partial<EncryptedPassEnvelope>;
    if (
      parsed?.app !== 'MI_AGENDA_JURIDICA_PASS' ||
      parsed?.v !== 1 ||
      parsed?.alg !== 'AES-GCM-256' ||
      typeof parsed.salt !== 'string' ||
      typeof parsed.iv !== 'string' ||
      typeof parsed.ct !== 'string' ||
      typeof parsed.iter !== 'number'
    ) {
      return null;
    }
    return parsed as EncryptedPassEnvelope;
  } catch {
    return null;
  }
}

export function extractPassFromLocationHash(): EncryptedPassEnvelope | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (!hash.startsWith(HASH_PREFIX)) return null;
  return parseEnvelopeFromString(hash);
}

export function clearPassFromLocationHash(): void {
  if (typeof window === 'undefined') return;
  try {
    window.history.replaceState({}, '', window.location.pathname + window.location.search);
  } catch {
    // Ignore history errors
  }
}

export async function decryptMeetingPass(
  envelope: EncryptedPassEnvelope,
  pin: string,
): Promise<{ ok: boolean; payload?: MeetingPassPayload; error?: string }> {
  if (!pin.trim()) {
    return { ok: false, error: 'Escribe la clave del pase.' };
  }
  try {
    const salt = fromBase64Url(envelope.salt);
    const iv = fromBase64Url(envelope.iv);
    const ct = fromBase64Url(envelope.ct);
    const safeIters = Math.min(Math.max(envelope.iter, 50000), 500000);
    const key = await deriveAesKey(pin, salt, safeIters, ['decrypt']);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ct),
    );
    const unzipped = await maybeDecompress(new Uint8Array(plainBuf), Boolean(envelope.gz));
    const payload = JSON.parse(new TextDecoder().decode(unzipped)) as MeetingPassPayload;

    if (!payload?.expiresAtMs || !Array.isArray(payload.includedSections)) {
      return { ok: false, error: 'El contenido del pase no es válido.' };
    }
    if (payload.expiresAtMs <= Date.now()) {
      return { ok: false, error: 'Este pase de reunión ya venció. Genera uno nuevo en tu celular.' };
    }
    return { ok: true, payload };
  } catch {
    return { ok: false, error: 'La clave no coincide o el pase está dañado.' };
  }
}

export async function verifyMeetingPassTotp(
  payload: MeetingPassPayload,
  code: string,
): Promise<boolean> {
  if (!payload.requireTotp || !payload.totpSecret) return true;
  return verifyTotpCode(payload.totpSecret, code);
}
