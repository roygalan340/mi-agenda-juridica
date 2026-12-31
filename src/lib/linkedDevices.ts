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
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { generateSafeId, safeExternalUrl } from './utils';

// ------------------------------------------------------------------
// Persistent PC <-> phone device linking (WhatsApp Web style)
//
// The PC authenticates with Firebase Anonymous Auth (free, Spark plan).
// The phone (verified Google owner) approves a short-lived pairing
// request; Firestore rules then authorize the anonymous session through
// users/{ownerUid}/linkedDevices/{anonymousUid}.
// ------------------------------------------------------------------

export type PairingStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'consumed';
export type LinkedDeviceStatus = 'active' | 'revoked';

export interface PairingRequestRecord {
  id: string;
  requestUid: string;
  deviceHint: string;
  // Only the SHA-256 of the 6-digit code is stored. The raw code exists
  // solely on the PC screen, so reading this doc can never reveal it.
  codeHash?: string;
  status: PairingStatus;
  expiresAt?: Timestamp;
  approvedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LinkedDeviceRecord {
  id: string; // == anonymous uid of the linked PC
  ownerId: string;
  deviceLabel: string;
  pairingId: string;
  status: LinkedDeviceStatus;
  createdAt?: Timestamp;
  lastSeenAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ParsedLinkParams {
  requestId: string;
  code: string;
}

export interface LinkedDeviceMeta {
  ownerUid: string;
  deviceId: string;
}

const LINK_META_KEY = 'agenda_linked_device_v1';
const PUBLIC_WEB_URL_KEY = 'agenda_public_web_url';
const PAIRING_TTL_MS = 2 * 60 * 1000; // QR lifetime: 2 minutes

// ------------------------------------------------------------------
// Device hint & visual confirmation code
// ------------------------------------------------------------------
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

// SHA-256 hex of the pairing code. Firestore only ever stores this hash,
// so the raw 6-digit code cannot be recovered from the database.
export async function hashPairingCode(code: string): Promise<string> {
  const clean = code.replace(/\D/g, '').slice(0, 6);
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clean));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function formatCodeWithSpace(code: string): string {
  const clean = code.replace(/\D/g, '').slice(0, 6);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3)}`;
}

// ------------------------------------------------------------------
// Optional custom public web URL (used for QR links & meeting passes)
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

// ------------------------------------------------------------------
// Linked-device meta persisted on the PC (survives restarts because the
// anonymous Firebase session itself persists in IndexedDB)
// ------------------------------------------------------------------
export function getLinkedDeviceMeta(): LinkedDeviceMeta | null {
  try {
    const raw = localStorage.getItem(LINK_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LinkedDeviceMeta>;
    if (
      typeof parsed.ownerUid === 'string' &&
      parsed.ownerUid &&
      typeof parsed.deviceId === 'string' &&
      parsed.deviceId
    ) {
      return { ownerUid: parsed.ownerUid, deviceId: parsed.deviceId };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function saveLinkedDeviceMeta(meta: LinkedDeviceMeta): void {
  try {
    localStorage.setItem(LINK_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage errors
  }
}

export function clearLinkedDeviceMeta(): void {
  try {
    localStorage.removeItem(LINK_META_KEY);
  } catch {
    // Ignore storage errors
  }
}

// ------------------------------------------------------------------
// Pairing request URL (?vincular=1&r=<requestId>&c=<code>)
// The QR carries NO secrets or credentials: the request id only points to
// a pending, expiring pairing document.
// ------------------------------------------------------------------
export function buildLinkUrl(requestId: string): string {
  const configured = getPreferredPublicUrl();
  const baseOrigin =
    configured || (typeof window !== 'undefined' ? window.location.origin : 'https://mi-agenda-juridica.pages.dev');
  // The QR carries ONLY the request id. The 6-digit code exists solely on
  // the PC screen: whoever wants to approve must physically read it there.
  const params = new URLSearchParams({ vincular: '1', r: requestId });
  return `${baseOrigin}/?${params.toString()}`;
}

export function parseLinkParamsFromString(input: string): ParsedLinkParams | null {
  try {
    const trimmed = input.trim();
    if (!trimmed) return null;
    let search = trimmed;
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const parsed = new URL(trimmed);
      search = parsed.search;
    } else if (!trimmed.startsWith('?') && trimmed.includes('r=')) {
      search = `?${trimmed}`;
    }
    const params = new URLSearchParams(search);
    if (params.get('vincular') !== '1') return null;
    const requestId = (params.get('r') || '').trim();
    const code = (params.get('c') || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,128}$/.test(requestId)) return null;
    if (code && !/^\d{6}$/.test(code)) return null;
    return { requestId, code };
  } catch {
    return null;
  }
}

export function parseLinkParamsFromUrl(): ParsedLinkParams | null {
  if (typeof window === 'undefined') return null;
  return parseLinkParamsFromString(window.location.search);
}

export function clearLinkParamsFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = window.location.pathname || '/';
    window.history.replaceState({}, '', clean);
  } catch {
    // Ignore history errors
  }
}

// ------------------------------------------------------------------
// Pairing requests (top-level collection, tightly locked by rules)
// ------------------------------------------------------------------
export async function createPairingRequest(): Promise<{
  requestId: string;
  code: string;
  deviceHint: string;
  expiresAtMs: number;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('No hay sesión anónima activa.');
  const requestId = generateSafeId('lnk');
  const code = generateSixDigitCode();
  const codeHash = await hashPairingCode(code);
  const deviceHint = getDeviceHint();
  const expiresAtMs = Date.now() + PAIRING_TTL_MS;
  const ref = doc(collection(db, 'pairingRequests'));
  try {
    await setDoc(ref, {
      requestUid: currentUser.uid,
      deviceHint,
      codeHash,
      status: 'pending',
      expiresAt: Timestamp.fromMillis(expiresAtMs),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { requestId: ref.id, code, deviceHint, expiresAtMs };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'pairingRequests');
  }
}

export async function getPairingRequest(requestId: string): Promise<PairingRequestRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'pairingRequests', requestId));
    if (!snap.exists()) return null;
    return { ...(snap.data() as Omit<PairingRequestRecord, 'id'>), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `pairingRequests/${requestId}`);
  }
}

export function subscribePairingRequest(
  requestId: string,
  onData: (record: PairingRequestRecord | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'pairingRequests', requestId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({ ...(snap.data() as Omit<PairingRequestRecord, 'id'>), id: snap.id });
    },
    (err) => onError?.(err),
  );
}

// Phone (verified owner) approves or rejects a pending request.
// Approval requires the 6-digit code typed by the user from the PC screen:
// it is stored as confirmedCode and Firestore rules verify it equals the
// code generated for the request, proving the approver saw the real PC.
export async function approvePairingRequest(
  requestId: string,
  expectedCode: string,
): Promise<{ ok: boolean; error?: string; ownerUid?: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) return { ok: false, error: 'Sesión no válida.' };
  const record = await getPairingRequest(requestId);
  if (!record) return { ok: false, error: 'La solicitud ya no existe o fue eliminada.' };
  if (record.status !== 'pending') {
    return { ok: false, error: 'Esta solicitud ya fue utilizada, rechazada o cancelada.' };
  }
  const expMs = record.expiresAt?.toMillis?.() ?? 0;
  if (expMs <= Date.now()) {
    return { ok: false, error: 'El código QR ya venció. Genera uno nuevo en la PC.' };
  }
  const typedCode = expectedCode.replace(/\D/g, '');
  if (!/^\d{6}$/.test(typedCode)) {
    return { ok: false, error: 'Escribe el código de 6 dígitos que aparece en la pantalla de la PC.' };
  }
  // Client-side pre-check against the stored hash (the raw code is never
  // in Firestore). Firestore rules re-verify confirmedCodeHash == codeHash.
  const typedHash = await hashPairingCode(typedCode);
  if (record.codeHash && record.codeHash !== typedHash) {
    return { ok: false, error: 'El código no coincide con el de la PC. Verifica la pantalla.' };
  }
  const ref = doc(db, 'pairingRequests', requestId);
  try {
    await updateDoc(ref, {
      status: 'approved',
      approvedBy: currentUser.uid,
      confirmedCodeHash: typedHash,
      updatedAt: serverTimestamp(),
    });
    return { ok: true, ownerUid: currentUser.uid };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pairingRequests/${requestId}`);
  }
}

export async function rejectPairingRequest(requestId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'pairingRequests', requestId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pairingRequests/${requestId}`);
  }
}

// PC marks its own approved request as consumed (single use).
export async function consumePairingRequest(requestId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'pairingRequests', requestId), {
      status: 'consumed',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pairingRequests/${requestId}`);
  }
}

// ------------------------------------------------------------------
// Linked devices under users/{ownerUid}/linkedDevices/{anonymousUid}
// ------------------------------------------------------------------
export async function getLinkedDevice(
  ownerUid: string,
  deviceId: string,
): Promise<LinkedDeviceRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'users', ownerUid, 'linkedDevices', deviceId));
    if (!snap.exists()) return null;
    return { ...(snap.data() as Omit<LinkedDeviceRecord, 'id'>), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${ownerUid}/linkedDevices/${deviceId}`);
  }
}

export function subscribeLinkedDevice(
  ownerUid: string,
  deviceId: string,
  onData: (record: LinkedDeviceRecord | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', ownerUid, 'linkedDevices', deviceId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({ ...(snap.data() as Omit<LinkedDeviceRecord, 'id'>), id: snap.id });
    },
    (err) => onError?.(err),
  );
}

export async function listLinkedDevices(ownerUid: string): Promise<LinkedDeviceRecord[]> {
  try {
    const q = query(
      collection(db, 'users', ownerUid, 'linkedDevices'),
      where('ownerId', '==', ownerUid),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<LinkedDeviceRecord, 'id'>), id: d.id }) as LinkedDeviceRecord)
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${ownerUid}/linkedDevices`);
  }
}

// PC finalizes the link once the phone approved the pairing request.
// Creates (or reactivates) users/{ownerUid}/linkedDevices/{anonUid} and
// consumes the pairing request so the QR cannot be reused.
export async function finalizeDeviceLink(requestId: string): Promise<LinkedDeviceMeta> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('No hay sesión anónima activa.');
  const pairing = await getPairingRequest(requestId);
  if (!pairing) throw new Error('La solicitud de vinculación ya no existe.');
  if (pairing.status !== 'approved' || !pairing.approvedBy) {
    throw new Error('La computadora aún no fue autorizada por el celular.');
  }
  const ownerUid = pairing.approvedBy;
  const deviceId = currentUser.uid;
  const deviceRef = doc(db, 'users', ownerUid, 'linkedDevices', deviceId);
  const existingSnap = await getDoc(deviceRef);

  const devicePayload = {
    ownerId: ownerUid,
    deviceLabel: getDeviceHint(),
    pairingId: requestId,
    status: 'active',
    lastSeenAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  if (existingSnap.exists()) {
    // Reactivation after a previous revoke: only allowed by rules when a
    // fresh approved pairing exists for this device.
    batch.update(deviceRef, devicePayload);
  } else {
    batch.set(deviceRef, {
      ...devicePayload,
      createdAt: serverTimestamp(),
    });
  }
  batch.update(doc(db, 'pairingRequests', requestId), {
    status: 'consumed',
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  const meta: LinkedDeviceMeta = { ownerUid, deviceId };
  saveLinkedDeviceMeta(meta);
  return meta;
}

// Phone revokes a linked PC: the device loses Firestore access on its next request.
export async function revokeLinkedDevice(ownerUid: string, deviceId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'linkedDevices', deviceId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${ownerUid}/linkedDevices/${deviceId}`);
  }
}

export async function deleteLinkedDevice(ownerUid: string, deviceId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', ownerUid, 'linkedDevices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${ownerUid}/linkedDevices/${deviceId}`);
  }
}

// PC heartbeat: only lastSeenAt may be written by the anonymous session.
export async function touchLinkedDevice(ownerUid: string, deviceId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'linkedDevices', deviceId), {
      lastSeenAt: serverTimestamp(),
    });
  } catch {
    // Heartbeat is best-effort; ignore failures.
  }
}
