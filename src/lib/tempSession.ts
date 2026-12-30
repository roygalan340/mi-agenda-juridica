import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { generateSafeId, safeExternalUrl } from './utils';

export type TempSessionStatus = 'pending' | 'approved' | 'rejected' | 'revoked';
export type TempDurationMinutes = 15 | 30 | 60;

export interface TempSessionRecord {
  id: string;
  ownerId: string;
  code: string;
  deviceHint?: string;
  challengeHash: string;
  approvalProof?: string;
  status: TempSessionStatus;
  durationMinutes: TempDurationMinutes;
  expiresAt?: Timestamp;
  sessionExpiresAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PendingTempKeyMaterial {
  sessionId: string;
  rawKey: string;
  code: string;
  deviceHint: string;
  durationMinutes: TempDurationMinutes;
  expiresAtMs: number;
}

export interface ParsedApprovalParams {
  sessionId: string;
  rawKey: string;
  code: string;
}

const TEMP_MODE_STORAGE_KEY = 'agenda_temp_mode_active';
const TEMP_SESSION_ID_KEY = 'agenda_temp_session_id';
const TEMP_SESSION_EXP_KEY = 'agenda_temp_session_exp';
const PUBLIC_WEB_URL_KEY = 'agenda_public_web_url';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(new Uint8Array(hash));
}

export async function computeChallengeHash(sessionId: string, rawKey: string): Promise<string> {
  return sha256Hex(`req:${sessionId}:${rawKey}`);
}

export async function computeApprovalProof(sessionId: string, rawKey: string): Promise<string> {
  return sha256Hex(`ok:${sessionId}:${rawKey}`);
}

export function getDeviceHint(): string {
  if (typeof navigator === 'undefined') return 'Navegador web';
  const ua = navigator.userAgent || '';
  let browser = 'Navegador';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/OPR\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/OPR\//i.test(ua)) browser = 'Opera';

  let os = 'Equipo';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad/i.test(ua)) os = 'iOS';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} · ${os}`.slice(0, 120);
}

function generateSixDigitCode(): string {
  const arr = crypto.getRandomValues(new Uint32Array(1));
  return String(arr[0] % 1_000_000).padStart(6, '0');
}

export function formatCodeWithSpace(code: string): string {
  const clean = code.replace(/\D/g, '').slice(0, 6);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3)}`;
}

// ------------------------------------------------------------------
// sessionStorage flags (destroyed automatically when closing tab)
// ------------------------------------------------------------------
export function isTempModeFlagged(): boolean {
  try {
    return sessionStorage.getItem(TEMP_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setTempModeFlagged(active: boolean): void {
  try {
    if (active) {
      sessionStorage.setItem(TEMP_MODE_STORAGE_KEY, '1');
    } else {
      sessionStorage.removeItem(TEMP_MODE_STORAGE_KEY);
      sessionStorage.removeItem(TEMP_SESSION_ID_KEY);
      sessionStorage.removeItem(TEMP_SESSION_EXP_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function saveActiveTempSessionMeta(sessionId: string, expiresAtMs: number): void {
  try {
    sessionStorage.setItem(TEMP_MODE_STORAGE_KEY, '1');
    sessionStorage.setItem(TEMP_SESSION_ID_KEY, sessionId);
    sessionStorage.setItem(TEMP_SESSION_EXP_KEY, String(expiresAtMs));
  } catch {
    // Ignore storage errors
  }
}

export function getActiveTempSessionMeta(): { sessionId: string; expiresAtMs: number } | null {
  try {
    if (sessionStorage.getItem(TEMP_MODE_STORAGE_KEY) !== '1') return null;
    const sessionId = sessionStorage.getItem(TEMP_SESSION_ID_KEY);
    const expRaw = sessionStorage.getItem(TEMP_SESSION_EXP_KEY);
    if (!sessionId || !expRaw) return null;
    const expiresAtMs = Number(expRaw);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) return null;
    return { sessionId, expiresAtMs };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------
// Optional custom public web URL (e.g., https://tu-agenda.pages.dev)
// ------------------------------------------------------------------
export function getPreferredPublicUrl(): string {
  try {
    const raw = localStorage.getItem(PUBLIC_WEB_URL_KEY) || '';
    const safe = safeExternalUrl(raw);
    if (safe) return safe.replace(/\/+$/, '');
  } catch {
    // Ignore storage errors
  }
  return '';
}

export function setPreferredPublicUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    try {
      localStorage.removeItem(PUBLIC_WEB_URL_KEY);
    } catch {
      // Ignore
    }
    return true;
  }
  const safe = safeExternalUrl(trimmed);
  if (!safe || !safe.startsWith('https://')) {
    return false;
  }
  try {
    const parsed = new URL(safe);
    localStorage.setItem(PUBLIC_WEB_URL_KEY, parsed.origin);
    return true;
  } catch {
    return false;
  }
}

export function buildApprovalUrl(material: PendingTempKeyMaterial): string {
  const configured = getPreferredPublicUrl();
  const baseOrigin =
    configured || (typeof window !== 'undefined' ? window.location.origin : 'https://tu-agenda.pages.dev');
  const params = new URLSearchParams({
    llave: '1',
    s: material.sessionId,
    k: material.rawKey,
    c: material.code,
  });
  return `${baseOrigin}/?${params.toString()}`;
}

export function parseApprovalParamsFromString(input: string): ParsedApprovalParams | null {
  try {
    const trimmed = input.trim();
    if (!trimmed) return null;
    let search = trimmed;
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const parsed = new URL(trimmed);
      search = parsed.search;
    } else if (!trimmed.startsWith('?') && trimmed.includes('s=')) {
      search = `?${trimmed}`;
    }
    const params = new URLSearchParams(search);
    if (params.get('llave') !== '1') return null;
    const sessionId = (params.get('s') || '').trim();
    const rawKey = (params.get('k') || '').trim();
    const code = (params.get('c') || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,128}$/.test(sessionId)) return null;
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(rawKey)) return null;
    if (code && !/^\d{6}$/.test(code)) return null;
    return { sessionId, rawKey, code };
  } catch {
    return null;
  }
}

export function parseApprovalParamsFromUrl(): ParsedApprovalParams | null {
  if (typeof window === 'undefined') return null;
  return parseApprovalParamsFromString(window.location.search);
}

export function clearApprovalParamsFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = window.location.pathname || '/';
    window.history.replaceState({}, '', clean);
  } catch {
    // Ignore history errors
  }
}

// ------------------------------------------------------------------
// Firestore CRUD & Real-time Watcher
// ------------------------------------------------------------------
export async function createTempSessionRequest(
  uid: string,
  durationMinutes: TempDurationMinutes = 30,
): Promise<PendingTempKeyMaterial> {
  const sessionId = generateSafeId('tmp');
  const rawKey = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const code = generateSixDigitCode();
  const deviceHint = getDeviceHint();
  const challengeHash = await computeChallengeHash(sessionId, rawKey);
  const expiresAtMs = Date.now() + 2 * 60 * 1000; // 2-minute QR lifetime

  const ref = doc(db, 'users', uid, 'tempSessions', sessionId);
  try {
    await setDoc(ref, {
      ownerId: uid,
      code,
      deviceHint,
      challengeHash,
      approvalProof: '',
      status: 'pending',
      durationMinutes,
      expiresAt: Timestamp.fromMillis(expiresAtMs),
      sessionExpiresAt: Timestamp.fromMillis(expiresAtMs),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      sessionId,
      rawKey,
      code,
      deviceHint,
      durationMinutes,
      expiresAtMs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/tempSessions/${sessionId}`);
  }
}

export function subscribeTempSession(
  uid: string,
  sessionId: string,
  onData: (record: TempSessionRecord | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const ref = doc(db, 'users', uid, 'tempSessions', sessionId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({ ...(snap.data() as Omit<TempSessionRecord, 'id'>), id: snap.id });
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function getTempSessionById(
  uid: string,
  sessionId: string,
): Promise<TempSessionRecord | null> {
  const ref = doc(db, 'users', uid, 'tempSessions', sessionId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return { ...(snap.data() as Omit<TempSessionRecord, 'id'>), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}/tempSessions/${sessionId}`);
  }
}

export async function approveTempSession(
  uid: string,
  sessionId: string,
  rawKey: string,
): Promise<{ ok: boolean; error?: string; durationMinutes?: TempDurationMinutes }> {
  const record = await getTempSessionById(uid, sessionId);
  if (!record) {
    return { ok: false, error: 'La solicitud ya no existe o fue eliminada.' };
  }
  if (record.status !== 'pending') {
    return { ok: false, error: 'Esta llave ya fue usada, rechazada o revocada.' };
  }
  const expiresMs = record.expiresAt?.toMillis?.() ?? 0;
  if (expiresMs <= Date.now()) {
    return { ok: false, error: 'El código QR ya venció. Genera uno nuevo en la PC.' };
  }

  const expectedHash = await computeChallengeHash(sessionId, rawKey);
  if (!constantTimeEqual(expectedHash, record.challengeHash)) {
    return { ok: false, error: 'La llave criptográfica no coincide con la solicitud.' };
  }

  const approvalProof = await computeApprovalProof(sessionId, rawKey);
  const sessionExpiresAtMs = Date.now() + record.durationMinutes * 60 * 1000;
  const ref = doc(db, 'users', uid, 'tempSessions', sessionId);
  try {
    await updateDoc(ref, {
      status: 'approved',
      approvalProof,
      sessionExpiresAt: Timestamp.fromMillis(sessionExpiresAtMs),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, durationMinutes: record.durationMinutes };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/tempSessions/${sessionId}`);
  }
}

export async function rejectTempSession(uid: string, sessionId: string): Promise<void> {
  const ref = doc(db, 'users', uid, 'tempSessions', sessionId);
  try {
    await updateDoc(ref, {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/tempSessions/${sessionId}`);
  }
}

export async function revokeTempSession(uid: string, sessionId: string): Promise<void> {
  const ref = doc(db, 'users', uid, 'tempSessions', sessionId);
  try {
    await updateDoc(ref, {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/tempSessions/${sessionId}`);
  }
}

export async function deleteTempSession(uid: string, sessionId: string): Promise<void> {
  const ref = doc(db, 'users', uid, 'tempSessions', sessionId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/tempSessions/${sessionId}`);
  }
}

export async function listTempSessions(uid: string): Promise<TempSessionRecord[]> {
  try {
    const q = query(
      collection(db, 'users', uid, 'tempSessions'),
      where('ownerId', '==', uid),
      limit(15),
    );
    const snap = await getDocs(q);
    const list = snap.docs.map(
      (d) => ({ ...(d.data() as Omit<TempSessionRecord, 'id'>), id: d.id }) as TempSessionRecord,
    );
    return list.sort(
      (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/tempSessions`);
  }
}
