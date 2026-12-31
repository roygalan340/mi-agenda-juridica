import {
  collection,
  deleteDoc,
  deleteField,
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
import { sha256Hex } from './crypto';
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
  // Deterministic bind tag (SHA-256 of the linking credential typed on
  // this PC). Committed at creation so rules can prove — via three-way
  // equality — that the approver owns the same credential. Never a
  // secret by itself: useless without the owner's verified session.
  reqCredHash?: string;
  status: PairingStatus;
  expiresAt?: Timestamp;
  approvedBy?: string;
  confirmedLinkHash?: string;
  confirmedBindHash?: string;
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

// The pairing document stores NO directly-approvable material: no code,
// no credential hash. It does store reqCredHash — a deterministic
// SHA-256 bind tag that only proves "the PC knew the same credential the
// approver owns"; by itself it cannot approve anything, because rules
// compare it against the approver's PRIVATE linkBindHash in
// users/{uid}/security/main (readable only by that verified owner).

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
  // The QR carries ONLY the request id. There is no code or secret in the
  // link at all: approval requires the account's link credential, which
  // lives exclusively inside users/{uid}/security/main.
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
    if (!/^[a-zA-Z0-9_-]{6,128}$/.test(requestId)) return null;
    return { requestId };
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
// The PC must know the account's linking credential to create a request:
// reqCredHash = SHA-256(credential) is committed into the pairing doc so
// Firestore rules can verify the approver's credential produces the same
// bind tag (three-way equality with security/main.linkBindHash). The
// credential lives only in memory for the duration of this call — it is
// never persisted on the PC.
export async function createPairingRequest(linkCredential: string): Promise<{
  requestId: string;
  deviceHint: string;
  expiresAtMs: number;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('No hay sesión anónima activa.');
  const credential = (linkCredential || '').trim();
  if (!credential) throw new Error('Escribe tu clave de vinculación para generar el QR.');
  const reqCredHash = await sha256Hex(credential);
  const requestId = generateSafeId('lnk');
  const deviceHint = getDeviceHint();
  const expiresAtMs = Date.now() + PAIRING_TTL_MS;
  const ref = doc(collection(db, 'pairingRequests'));
  try {
    await setDoc(ref, {
      requestUid: currentUser.uid,
      deviceHint,
      reqCredHash,
      status: 'pending',
      expiresAt: Timestamp.fromMillis(expiresAtMs),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { requestId: ref.id, deviceHint, expiresAtMs };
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

const LINK_HASH_PATTERN = /^[a-f0-9]{64}$/;

// Phone (verified owner) approves or rejects a pending request.
// confirmedLinkHash must equal the link credential hash stored in the
// approver's users/{uid}/security/main doc; confirmedBindHash (approval
// only) must equal BOTH that doc's linkBindHash AND the request's
// reqCredHash — the three-way equality that binds this specific pairing
// request to the credential owner and blocks cross-account hijacking.
export async function approvePairingRequest(
  requestId: string,
  confirmedLinkHash: string,
  confirmedBindHash: string,
): Promise<{ ok: boolean; error?: string; ownerUid?: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) return { ok: false, error: 'Sesión no válida.' };
  if (!LINK_HASH_PATTERN.test(confirmedLinkHash) || !LINK_HASH_PATTERN.test(confirmedBindHash)) {
    return { ok: false, error: 'La clave de vinculación no es válida.' };
  }
  const record = await getPairingRequest(requestId);
  if (!record) return { ok: false, error: 'La solicitud ya no existe o fue eliminada.' };
  if (record.status !== 'pending') {
    return { ok: false, error: 'Esta solicitud ya fue utilizada, rechazada o cancelada.' };
  }
  const expMs = record.expiresAt?.toMillis?.() ?? 0;
  if (expMs <= Date.now()) {
    return { ok: false, error: 'El código QR ya venció. Genera uno nuevo en la PC.' };
  }
  const ref = doc(db, 'pairingRequests', requestId);
  try {
    await updateDoc(ref, {
      status: 'approved',
      approvedBy: currentUser.uid,
      confirmedLinkHash,
      confirmedBindHash,
      reqCredHash: deleteField(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, ownerUid: currentUser.uid };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pairingRequests/${requestId}`);
  }
}

export async function rejectPairingRequest(
  requestId: string,
  confirmedLinkHash: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'pairingRequests', requestId), {
      status: 'rejected',
      confirmedLinkHash,
      reqCredHash: deleteField(),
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
    confirmedLinkHash: deleteField(),
    confirmedBindHash: deleteField(),
    reqCredHash: deleteField(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  const meta: LinkedDeviceMeta = { ownerUid, deviceId };
  saveLinkedDeviceMeta(meta);
  return meta;
}

// PC deletes its own pending or rejected pairing request. For rejected
// requests this atomically removes the persisted confirmedLinkHash — a
// credential-equivalent that would otherwise stay readable forever.
export async function deleteOwnPairingRequest(requestId: string): Promise<void> {
  await deleteDoc(doc(db, 'pairingRequests', requestId));
}

// PC unlinks itself: deletes its own linkedDevices doc (allowed by rules
// for the anonymous session whose uid matches deviceId) and forgets the
// local meta. The owner's device list updates immediately.
export async function selfUnlinkDevice(ownerUid: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('No hay sesión anónima activa.');
  await deleteDoc(doc(db, 'users', ownerUid, 'linkedDevices', currentUser.uid));
  clearLinkedDeviceMeta();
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
