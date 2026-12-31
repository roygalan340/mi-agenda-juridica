import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ACTIVITY_TYPES,
  CASE_STATUSES,
  CASE_SUBJECTS,
  ClientRecord,
  CURRENCIES,
  CurrencyCode,
  DEADLINE_RULES,
  DEADLINE_STATUSES,
  DeadlineRecord,
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
  FeePayment,
  FeeRecord,
  HEARING_STATUSES,
  HearingRecord,
  LegalCaseRecord,
  LegalDocumentRecord,
  NoteRecord,
  PRIORITIES,
  PROCEEDING_TYPES,
  ProceedingRecord,
  UserProfile,
  WorkspaceData,
} from '../types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { hashPersonalPassword, sha256Hex } from './crypto';
import { generateSafeId, safeExternalUrl, todayISO } from './utils';

const CURRENCY_SET = new Set<string>(CURRENCIES.map((c) => c.code));
const SUBJECT_SET = new Set<string>(CASE_SUBJECTS);
const CASE_STATUS_SET = new Set<string>(CASE_STATUSES);
const PRIORITY_SET = new Set<string>(PRIORITIES);
const ACTIVITY_SET = new Set<string>(ACTIVITY_TYPES);
const HEARING_STATUS_SET = new Set<string>(HEARING_STATUSES);
const DEADLINE_RULE_SET = new Set<string>(DEADLINE_RULES);
const DEADLINE_STATUS_SET = new Set<string>(DEADLINE_STATUSES);
const PROCEEDING_SET = new Set<string>(PROCEEDING_TYPES);
const DOC_CATEGORY_SET = new Set<string>(DOCUMENT_CATEGORIES);
const DOC_STATUS_SET = new Set<string>(DOCUMENT_STATUSES);

function clip(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function clampNum(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, 1_000_000_000);
}

function safeIdOrFallback(raw: unknown, prefix: string): string {
  if (typeof raw === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(raw)) {
    return raw;
  }
  return generateSafeId(prefix);
}

function pickCurrency(val: unknown, fallback: CurrencyCode = 'USD'): CurrencyCode {
  return typeof val === 'string' && CURRENCY_SET.has(val) ? (val as CurrencyCode) : fallback;
}

function sanitizePayments(raw: unknown): FeePayment[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 50).map((p) => {
    const obj = typeof p === 'object' && p !== null ? (p as Record<string, unknown>) : {};
    return {
      id: safeIdOrFallback(obj.id, 'pay'),
      date: clip(obj.date, 20) || todayISO(),
      amount: clampNum(obj.amount),
      method: clip(obj.method, 60),
      note: clip(obj.note, 200),
    };
  });
}

function cleanClientPayload(uid: string, input: Partial<ClientRecord>) {
  return {
    ownerId: uid,
    fullName: clip(input.fullName, 160) || 'Cliente sin nombre',
    idNumber: clip(input.idNumber, 60),
    phone: clip(input.phone, 40),
    whatsapp: clip(input.whatsapp, 40),
    email: clip(input.email, 160),
    address: clip(input.address, 240),
    occupation: clip(input.occupation, 120),
    notes: clip(input.notes, 2000),
  };
}

function cleanCasePayload(uid: string, input: Partial<LegalCaseRecord>) {
  return {
    ownerId: uid,
    caseNumber: clip(input.caseNumber, 80),
    internalCode: clip(input.internalCode, 60),
    title: clip(input.title, 240) || 'Expediente sin carátula',
    subject: SUBJECT_SET.has(input.subject || '') ? input.subject! : 'Civil',
    processType: clip(input.processType, 120),
    court: clip(input.court, 180),
    courtNumber: clip(input.courtNumber, 40),
    city: clip(input.city, 100),
    judge: clip(input.judge, 140),
    secretary: clip(input.secretary, 140),
    startDate: clip(input.startDate, 20),
    status: CASE_STATUS_SET.has(input.status || '') ? input.status! : 'Activo',
    priority: PRIORITY_SET.has(input.priority || '') ? input.priority! : 'Media',
    clientId: clip(input.clientId, 128),
    plaintiff: clip(input.plaintiff, 200),
    defendant: clip(input.defendant, 200),
    complainant: clip(input.complainant, 200),
    reported: clip(input.reported, 200),
    accused: clip(input.accused, 200),
    victim: clip(input.victim, 200),
    opposingCounsel: clip(input.opposingCounsel, 200),
    otherParties: clip(input.otherParties, 600),
    lastAction: clip(input.lastAction, 400),
    lastActionDate: clip(input.lastActionDate, 20),
    nextAction: clip(input.nextAction, 400),
    currentSituation: clip(input.currentSituation, 1000),
    observations: clip(input.observations, 2000),
    nextSteps: clip(input.nextSteps, 1000),
  };
}

function cleanHearingPayload(uid: string, input: Partial<HearingRecord>) {
  return {
    ownerId: uid,
    title: clip(input.title, 200) || 'Actividad programada',
    activityType: ACTIVITY_SET.has(input.activityType || '')
      ? input.activityType!
      : 'Audiencia judicial',
    date: clip(input.date, 20) || todayISO(),
    time: clip(input.time, 10),
    location: clip(input.location, 200),
    caseId: clip(input.caseId, 128),
    clientId: clip(input.clientId, 128),
    description: clip(input.description, 1500),
    importance: PRIORITY_SET.has(input.importance || '') ? input.importance! : 'Media',
    reminder: clip(input.reminder, 60) || '1 día antes',
    status: HEARING_STATUS_SET.has(input.status || '') ? input.status! : 'Programada',
  };
}

function cleanDeadlinePayload(uid: string, input: Partial<DeadlineRecord>) {
  return {
    ownerId: uid,
    deadlineType: clip(input.deadlineType, 160) || 'Plazo procesal',
    caseId: clip(input.caseId, 128),
    notificationDate: clip(input.notificationDate, 20),
    startDate: clip(input.startDate, 20),
    daysCount: clampNum(input.daysCount ?? 0),
    dayRule: DEADLINE_RULE_SET.has(input.dayRule || '') ? input.dayRule! : 'Manual',
    dueDate: clip(input.dueDate, 20) || todayISO(),
    status: DEADLINE_STATUS_SET.has(input.status || '') ? input.status! : 'Pendiente',
    observations: clip(input.observations, 1500),
  };
}

function cleanProceedingPayload(uid: string, input: Partial<ProceedingRecord>) {
  return {
    ownerId: uid,
    caseId: clip(input.caseId, 128),
    date: clip(input.date, 20) || todayISO(),
    actionType: PROCEEDING_SET.has(input.actionType || '')
      ? input.actionType!
      : 'Presentación de memorial',
    description: clip(input.description, 1500) || 'Actuación registrada',
    result: clip(input.result, 500),
    observations: clip(input.observations, 1500),
  };
}

function cleanFileName(raw: unknown): string {
  const cleaned = clip(raw, 240).replace(/\.\./g, '').replace(/[/\\]/g, '_');
  return cleaned;
}

function cleanDocumentPayload(uid: string, input: Partial<LegalDocumentRecord>) {
  const safeUrl = safeExternalUrl(input.externalUrl) || '';
  return {
    ownerId: uid,
    title: clip(input.title, 200) || 'Documento sin título',
    category: DOC_CATEGORY_SET.has(input.category || '') ? input.category! : 'Otro',
    caseId: clip(input.caseId, 128),
    status: DOC_STATUS_SET.has(input.status || '') ? input.status! : 'Pendiente',
    date: clip(input.date, 10) || todayISO(),
    fileName: cleanFileName(input.fileName),
    fileType: clip(input.fileType, 120),
    fileSize: clampNum(input.fileSize ?? 0),
    hasLocalBlob: Boolean(input.hasLocalBlob),
    externalUrl: safeUrl.slice(0, 500),
    observations: clip(input.observations, 1200),
  };
}

function cleanNotePayload(uid: string, input: Partial<NoteRecord>) {
  const kind = input.kind === 'Recordatorio' || input.kind === 'Tarea' ? input.kind : 'Nota';
  return {
    ownerId: uid,
    title: clip(input.title, 180),
    content: clip(input.content, 3000) || 'Sin contenido',
    kind,
    priority: PRIORITY_SET.has(input.priority || '') ? input.priority! : 'Media',
    dueDate: clip(input.dueDate, 20),
    completed: Boolean(input.completed),
    pinned: Boolean(input.pinned),
    caseId: clip(input.caseId, 128),
    clientId: clip(input.clientId, 128),
  };
}

function cleanFeePayload(uid: string, input: Partial<FeeRecord>) {
  return {
    ownerId: uid,
    concept: clip(input.concept, 200) || 'Honorarios profesionales',
    clientId: clip(input.clientId, 128),
    caseId: clip(input.caseId, 128),
    currency: pickCurrency(input.currency, 'USD'),
    agreedAmount: clampNum(input.agreedAmount),
    payments: sanitizePayments(input.payments),
    observations: clip(input.observations, 1200),
  };
}

// ------------------------------------------------------------------
// Profile
// ------------------------------------------------------------------
// ------------------------------------------------------------------
// Security settings live in users/{uid}/security/main — a separate doc
// that Firestore rules restrict to the verified owner, so linked PCs
// (anonymous sessions) can never read lockSalt/lockHash.
// ------------------------------------------------------------------
const SECURITY_DOC_PATH = (uid: string) => ['users', uid, 'security', 'main'] as const;

interface SecurityProfileData {
  ownerId?: string;
  lockEnabled?: boolean;
  lockSalt?: string;
  lockHash?: string;
  linkSalt?: string;
  linkHash?: string;
  linkBindHash?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function withSecurityFields(
  profile: UserProfile,
  sec: { lockEnabled: boolean; lockSalt: string; lockHash: string },
): UserProfile {
  return {
    ...profile,
    lockEnabled: sec.lockEnabled,
    lockSalt: sec.lockSalt,
    lockHash: sec.lockHash,
  };
}

const EMPTY_SECURITY = { lockEnabled: false, lockSalt: '', lockHash: '' };

// ------------------------------------------------------------------
// Public profile mirror: users/{uid}/publicProfile/main
// users/{uid} is owner-only in the rules (it may still contain legacy
// lock fields), so linked devices read this sanitized doc whose schema
// cannot hold security fields at all.
// ------------------------------------------------------------------
const PUBLIC_PROFILE_DOC_PATH = (uid: string) =>
  ['users', uid, 'publicProfile', 'main'] as const;

interface PublicProfileData {
  ownerId?: string;
  lawyerName?: string;
  title?: string;
  officeName?: string;
  defaultCity?: string;
  defaultCurrency?: string;
  seededDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function publicProfileToUserProfile(uid: string, data: PublicProfileData): UserProfile {
  return {
    ownerId: uid,
    lawyerName: data.lawyerName || 'Abogado/a',
    title: data.title || '',
    officeName: data.officeName || '',
    defaultCity: data.defaultCity || '',
    defaultCurrency: (data.defaultCurrency as CurrencyCode) || 'USD',
    lockEnabled: false,
    lockSalt: '',
    lockHash: '',
    seededDemo: Boolean(data.seededDemo),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

// Read path for linked devices and any non-owner session.
async function getPublicProfile(uid: string): Promise<UserProfile> {
  try {
    const snap = await getDoc(doc(db, ...PUBLIC_PROFILE_DOC_PATH(uid)));
    if (snap.exists()) {
      return publicProfileToUserProfile(uid, snap.data() as PublicProfileData);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}/publicProfile/main`);
  }
  return publicProfileToUserProfile(uid, {});
}

function desiredPublicProfile(uid: string, profile: UserProfile) {
  return {
    ownerId: uid,
    lawyerName: clip(profile.lawyerName || 'Abogado/a', 120),
    title: clip(profile.title || '', 40),
    officeName: clip(profile.officeName || '', 120),
    defaultCity: clip(profile.defaultCity || '', 100),
    defaultCurrency: pickCurrency(profile.defaultCurrency),
    seededDemo: Boolean(profile.seededDemo),
  };
}

// Keeps the sanitized mirror in sync. Best-effort: never breaks owner flows.
async function reconcilePublicProfile(uid: string, profile: UserProfile): Promise<void> {
  try {
    const pubRef = doc(db, ...PUBLIC_PROFILE_DOC_PATH(uid));
    const snap = await getDoc(pubRef);
    const prev = (snap.exists() ? snap.data() : {}) as PublicProfileData;
    const desired = desiredPublicProfile(uid, profile);
    const differs =
      !snap.exists() ||
      (prev.lawyerName || '') !== desired.lawyerName ||
      (prev.title || '') !== desired.title ||
      (prev.officeName || '') !== desired.officeName ||
      (prev.defaultCity || '') !== desired.defaultCity ||
      (prev.defaultCurrency || 'USD') !== desired.defaultCurrency ||
      Boolean(prev.seededDemo) !== desired.seededDemo;
    if (!differs) return;
    await setDoc(pubRef, {
      ...desired,
      createdAt: prev.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Mirror sync is best-effort.
  }
}

// Writes the sanitized mirror after a profile update. Best-effort.
async function syncPublicProfileUpdates(
  uid: string,
  safeUpdates: Partial<Omit<UserProfile, 'ownerId' | 'createdAt' | 'updatedAt'>>,
): Promise<void> {
  try {
    const pubRef = doc(db, ...PUBLIC_PROFILE_DOC_PATH(uid));
    const snap = await getDoc(pubRef);
    const prev = (snap.exists() ? snap.data() : {}) as PublicProfileData;
    const pick = <T,>(next: T | undefined, old: T | undefined, fallback: T): T =>
      next !== undefined ? next : old !== undefined ? old : fallback;
    await setDoc(pubRef, {
      ownerId: uid,
      lawyerName: clip(
        pick(safeUpdates.lawyerName, prev.lawyerName, 'Abogado/a'),
        120,
      ),
      title: clip(pick(safeUpdates.title, prev.title, ''), 40),
      officeName: clip(pick(safeUpdates.officeName, prev.officeName, ''), 120),
      defaultCity: clip(pick(safeUpdates.defaultCity, prev.defaultCity, ''), 100),
      defaultCurrency: pickCurrency(
        pick(safeUpdates.defaultCurrency, prev.defaultCurrency as CurrencyCode, 'USD'),
      ),
      seededDemo: pick(safeUpdates.seededDemo, prev.seededDemo, false),
      createdAt: prev.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Mirror sync is best-effort.
  }
}

// Merges security fields into the profile for the verified owner only.
// Linked (anonymous) devices get lock fields blanked so secrets never
// leave Firestore for them.
async function attachSecurityProfile(uid: string, profile: UserProfile): Promise<UserProfile> {
  const current = auth.currentUser;
  const isVerifiedOwnerSession =
    Boolean(current) && !current?.isAnonymous && current?.uid === uid;
  if (!isVerifiedOwnerSession) {
    return withSecurityFields(profile, EMPTY_SECURITY);
  }

  try {
    const secSnap = await getDoc(doc(db, ...SECURITY_DOC_PATH(uid)));
    if (secSnap.exists()) {
      const sec = secSnap.data() as SecurityProfileData;
      return withSecurityFields(profile, {
        lockEnabled: Boolean(sec.lockEnabled),
        lockSalt: sec.lockSalt || '',
        lockHash: sec.lockHash || '',
      });
    }
  } catch {
    // If the security doc cannot be read, fail closed (lock appears off
    // only for display; writes remain owner-only in the rules).
    return withSecurityFields(profile, EMPTY_SECURITY);
  }

  // Lazy, non-destructive migration: older profiles stored lock fields in
  // users/{uid}. Copy them into the security doc and strip them from the
  // public profile so linked devices stop seeing the secrets.
  const legacySalt = profile.lockSalt || '';
  const legacyHash = profile.lockHash || '';
  const hasLegacyFields =
    'lockEnabled' in profile || 'lockSalt' in profile || 'lockHash' in profile;
  if (hasLegacyFields) {
    const legacy = {
      lockEnabled: Boolean(profile.lockEnabled),
      lockSalt: legacySalt,
      lockHash: legacyHash,
    };
    try {
      await setDoc(doc(db, ...SECURITY_DOC_PATH(uid)), {
        ownerId: uid,
        lockEnabled: legacy.lockEnabled,
        lockSalt: legacy.lockSalt,
        lockHash: legacy.lockHash,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', uid), {
        lockEnabled: deleteField(),
        lockSalt: deleteField(),
        lockHash: deleteField(),
        updatedAt: serverTimestamp(),
      });
      const { lockEnabled: _le, lockSalt: _ls, lockHash: _lh, ...cleanProfile } = profile;
      void _le;
      void _ls;
      void _lh;
      return withSecurityFields(cleanProfile as UserProfile, legacy);
    } catch {
      // Migration is best-effort; still return merged view.
      return withSecurityFields(profile, legacy);
    }
  }

  return withSecurityFields(profile, EMPTY_SECURITY);
}

export async function ensureUserProfile(
  uid: string,
  displayName?: string | null,
): Promise<UserProfile> {
  const current = auth.currentUser;
  const isVerifiedOwnerSession =
    Boolean(current) && !current?.isAnonymous && current?.uid === uid;

  // Linked devices (anonymous) and any non-owner session read ONLY the
  // sanitized public profile — users/{uid} may still hold legacy lock
  // secrets and is denied to them by the rules anyway.
  if (!isVerifiedOwnerSession) {
    return getPublicProfile(uid);
  }

  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    let profile: UserProfile;
    if (snap.exists()) {
      profile = snap.data() as UserProfile;
    } else {
      const profilePayload = {
        ownerId: uid,
        lawyerName: clip(displayName || 'Abogado/a', 120),
        title: 'Abog.',
        officeName: 'Despacho Personal',
        defaultCity: '',
        defaultCurrency: 'USD' as CurrencyCode,
        seededDemo: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, profilePayload);
      profile = { ...profilePayload } as unknown as UserProfile;
    }
    const merged = await attachSecurityProfile(uid, profile);
    await reconcilePublicProfile(uid, merged);
    return merged;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

// Writes lock security fields to users/{uid}/security/main. Only callable
// by the verified owner (enforced by Firestore rules).
export async function saveSecuritySettings(
  uid: string,
  updates: {
    lockEnabled?: boolean;
    lockSalt?: string;
    lockHash?: string;
    linkSalt?: string;
    linkHash?: string;
    linkBindHash?: string;
  },
): Promise<void> {
  const secRef = doc(db, ...SECURITY_DOC_PATH(uid));
  try {
    const snap = await getDoc(secRef);
    const prev = (snap.exists() ? snap.data() : {}) as SecurityProfileData;
    await setDoc(secRef, {
      ownerId: uid,
      lockEnabled:
        updates.lockEnabled !== undefined ? Boolean(updates.lockEnabled) : Boolean(prev.lockEnabled),
      lockSalt:
        updates.lockSalt !== undefined ? clip(updates.lockSalt, 128) : prev.lockSalt || '',
      lockHash:
        updates.lockHash !== undefined ? clip(updates.lockHash, 256) : prev.lockHash || '',
      linkSalt:
        updates.linkSalt !== undefined ? clip(updates.linkSalt, 128) : prev.linkSalt || '',
      linkHash:
        updates.linkHash !== undefined ? clip(updates.linkHash, 256) : prev.linkHash || '',
      linkBindHash:
        updates.linkBindHash !== undefined
          ? clip(updates.linkBindHash, 256)
          : prev.linkBindHash || '',
      createdAt: prev.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/security/main`);
  }
}

// ------------------------------------------------------------------
// Independent device-linking credential.
// Stored ONLY inside users/{uid}/security/main (owner-read, rules-checked
// internally during pairing approval). It is intentionally NOT the lock
// password: a separate secret the owner configures for authorizing PCs.
// ------------------------------------------------------------------
const LINK_CREDENTIAL_MIN_LENGTH = 12;

// Common/predictable passwords rejected for the linking credential. The
// bind hash (SHA-256) is brute-forceable offline while a pairing request
// is pending, so weak human-chosen credentials are the real attack
// surface — keep this list focused on obvious cases.
const LINK_CREDENTIAL_DENYLIST = new Set([
  'password', 'password1', 'password12', 'password123', '123456789012',
  '1234567890123', '12345678901234', '123456789012345', 'qwertyuiop12',
  'qwerty123456', 'azertyuiop12', '1q2w3e4r5t6y', 'qazwsxedcrfvt',
  'iloveyou123', 'letmein12345', 'welcome1234', 'admin123456',
  'miagenda1234', 'agendajuridica', 'agendajurid123', 'juridica1234',
  'abogado12345', 'despacho1234', 'clave1234567', 'clavevinculacion',
  'vinculacion12', 'vincular1234', 'secreto12345', 'secreta12345',
  'computadora1', 'computadora12', 'micomputadora', 'misession1234',
  'hola12345678', 'buenosdias12', 'buenas tardes', 'feliznavidad',
  'navidad2024', 'navidad2025', 'verano2024', 'verano2025', 'invierno2024',
  'spring2024', 'summer2024', 'autumn2024', 'winter2024', 'enero2024',
  'febrero2024', 'marzo2024', 'abril2024', 'mayo2024', 'junio2024',
  'julio2024', 'agosto2024', 'septiembre', 'octubre2024', 'noviembre',
  'diciembre2024', 'enero2025', 'febrero2025', 'marzo2025', 'abril2025',
  'mayo2025', 'junio2025', 'julio2025', 'agosto2025', 'septiembre25',
  'octubre2025', 'noviembre25', 'diciembre2025', '2024password',
  '2025password', 'abc123456789', 'abcd12345678', 'aaaabbbbcccc',
  'qwer12345678', 'asdf12345678', 'zxcv12345678', '1234abcd5678',
  '112233445566', '102030405060', '111111111111', '222222222222',
  '000000000000', '999999999999', '876543210987', '987654321098',
]);

function isPredictableLinkCredential(clean: string): boolean {
  const lower = clean.toLowerCase();
  if (LINK_CREDENTIAL_DENYLIST.has(lower)) return true;
  // All digits, all same character, or simple keyboard/sequence walks.
  if (/^\d+$/.test(clean)) return true;
  if (/^(.)\1+$/.test(clean)) return true;
  const sequences = ['0123456789', '1234567890', 'abcdefghijklmnopqrstuvwxyz'];
  for (const seq of sequences) {
    for (let i = 0; i + clean.length <= seq.length; i += 1) {
      if (seq.slice(i, i + clean.length) === lower) return true;
    }
  }
  return false;
}

export interface LinkCredentialMaterial {
  salt: string;
  // Raw 64-char lowercase hex PBKDF2 output (the 'v2$' prefix is stripped
  // so Firestore rules can compare it with isValidSha256Hex).
  hash: string;
  // Unsalted SHA-256 of the credential: deterministic bind tag that the
  // PC embeds in pairing requests (reqCredHash) so rules can prove the
  // request was created with the same credential the approver owns.
  bindHash: string;
}

function stripHashPrefix(hash: string): string {
  return hash.startsWith('v2$') ? hash.slice(3) : hash;
}

// Reads the owner's own security doc. Returns null when no linking
// credential is configured. Only callable by the verified owner — the
// rules deny this read to linked devices and other accounts.
export async function getLinkCredentialMaterial(
  uid: string,
): Promise<LinkCredentialMaterial | null> {
  try {
    const snap = await getDoc(doc(db, ...SECURITY_DOC_PATH(uid)));
    if (!snap.exists()) return null;
    const sec = snap.data() as SecurityProfileData;
    const salt = sec.linkSalt || '';
    const hash = sec.linkHash || '';
    const bindHash = sec.linkBindHash || '';
    if (!salt || !hash || !bindHash) return null;
    return { salt, hash, bindHash };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}/security/main`);
  }
}

// Sets or clears the independent linking credential. Pass null/empty to
// remove it (device linking then becomes impossible until reconfigured).
export async function setLinkCredential(
  uid: string,
  credential: string | null,
): Promise<void> {
  const clean = (credential || '').trim();
  if (!clean) {
    await saveSecuritySettings(uid, { linkSalt: '', linkHash: '', linkBindHash: '' });
    return;
  }
  if (clean.length < LINK_CREDENTIAL_MIN_LENGTH) {
    throw new Error(`La clave de vinculación debe tener al menos ${LINK_CREDENTIAL_MIN_LENGTH} caracteres.`);
  }
  if (isPredictableLinkCredential(clean)) {
    throw new Error('Esa clave es demasiado común o predecible. Elige una combinación menos obvia.');
  }
  const { salt, hash } = await hashPersonalPassword(clean);
  const bindHash = await sha256Hex(clean);
  await saveSecuritySettings(uid, {
    linkSalt: salt,
    linkHash: stripHashPrefix(hash),
    linkBindHash: bindHash,
  });
}

// Computes the value the phone submits as confirmedLinkHash for a pairing
// approval/rejection. Returns null when the credential does not match the
// stored material (client-side pre-check; rules re-verify server-side).
export async function computeLinkCredentialHash(
  uid: string,
  credential: string,
): Promise<string | null> {
  const material = await getLinkCredentialMaterial(uid);
  if (!material) return null;
  const { hash } = await hashPersonalPassword(credential.trim(), material.salt);
  const candidate = stripHashPrefix(hash);
  return candidate === material.hash ? candidate : null;
}

// Deterministic bind tag (unsalted SHA-256) computed identically by the
// PC when creating a pairing request (reqCredHash) and by the approver
// when confirming (confirmedBindHash). Rules verify the three-way
// equality against users/{uid}/security/main.linkBindHash — this is what
// cryptographically binds a pairing request to the credential owner.
export async function computeLinkBindHash(credential: string): Promise<string> {
  return sha256Hex(credential.trim());
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Omit<UserProfile, 'ownerId' | 'createdAt' | 'updatedAt'>>,
): Promise<void> {
  // Lock/security fields are routed to users/{uid}/security/main so they
  // never live in the profile document readable by linked devices.
  const { lockEnabled, lockSalt, lockHash, ...safeUpdates } = updates;
  const hasSafeUpdates = Object.keys(safeUpdates).length > 0;
  const hasSecurityUpdates =
    lockEnabled !== undefined || lockSalt !== undefined || lockHash !== undefined;

  if (hasSecurityUpdates) {
    await saveSecuritySettings(uid, { lockEnabled, lockSalt, lockHash });
  }
  if (!hasSafeUpdates) return;

  const ref = doc(db, 'users', uid);
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (safeUpdates.lawyerName !== undefined) clean.lawyerName = clip(safeUpdates.lawyerName, 120);
  if (safeUpdates.title !== undefined) clean.title = clip(safeUpdates.title, 40);
  if (safeUpdates.officeName !== undefined) clean.officeName = clip(safeUpdates.officeName, 120);
  if (safeUpdates.defaultCity !== undefined) clean.defaultCity = clip(safeUpdates.defaultCity, 100);
  if (safeUpdates.defaultCurrency !== undefined)
    clean.defaultCurrency = pickCurrency(safeUpdates.defaultCurrency);
  if (safeUpdates.seededDemo !== undefined) clean.seededDemo = Boolean(safeUpdates.seededDemo);

  try {
    await updateDoc(ref, clean);
    await syncPublicProfileUpdates(uid, safeUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

// ------------------------------------------------------------------
// Full Workspace One-Time Fetch (Quota-Efficient)
// ------------------------------------------------------------------
async function fetchScopedCollection<T>(
  uid: string,
  subcollection: string,
  maxItems = 250,
): Promise<T[]> {
  const path = `users/${uid}/${subcollection}`;
  try {
    const q = query(
      collection(db, 'users', uid, subcollection),
      where('ownerId', '==', uid),
      limit(maxItems),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }) as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadWorkspaceData(
  uid: string,
  displayName?: string | null,
): Promise<WorkspaceData> {
  const [profile, clients, cases, hearings, deadlines, proceedings, documents, notes, fees] =
    await Promise.all([
      ensureUserProfile(uid, displayName),
      fetchScopedCollection<ClientRecord>(uid, 'clients', 300),
      fetchScopedCollection<LegalCaseRecord>(uid, 'cases', 300),
      fetchScopedCollection<HearingRecord>(uid, 'hearings', 400),
      fetchScopedCollection<DeadlineRecord>(uid, 'deadlines', 300),
      fetchScopedCollection<ProceedingRecord>(uid, 'proceedings', 500),
      fetchScopedCollection<LegalDocumentRecord>(uid, 'documents', 400),
      fetchScopedCollection<NoteRecord>(uid, 'notes', 400),
      fetchScopedCollection<FeeRecord>(uid, 'fees', 300),
    ]);

  return {
    profile,
    clients: clients.sort((a, b) => a.fullName.localeCompare(b.fullName, 'es')),
    cases: cases.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')),
    hearings: hearings.sort((a, b) =>
      `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`),
    ),
    deadlines: deadlines.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    proceedings: proceedings.sort((a, b) => b.date.localeCompare(a.date)),
    documents: documents.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    notes: notes.sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    fees: fees.sort((a, b) => a.concept.localeCompare(b.concept, 'es')),
  };
}

// ------------------------------------------------------------------
// Generic CRUD helpers
// ------------------------------------------------------------------
type CollectionKey =
  | 'clients'
  | 'cases'
  | 'hearings'
  | 'deadlines'
  | 'proceedings'
  | 'documents'
  | 'notes'
  | 'fees';

function sanitizeByCollection(
  key: CollectionKey,
  uid: string,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  switch (key) {
    case 'clients':
      return cleanClientPayload(uid, payload);
    case 'cases':
      return cleanCasePayload(uid, payload);
    case 'hearings':
      return cleanHearingPayload(uid, payload);
    case 'deadlines':
      return cleanDeadlinePayload(uid, payload);
    case 'proceedings':
      return cleanProceedingPayload(uid, payload);
    case 'documents':
      return cleanDocumentPayload(uid, payload);
    case 'notes':
      return cleanNotePayload(uid, payload);
    case 'fees':
      return cleanFeePayload(uid, payload);
  }
}

export async function createEntity<T extends { id: string }>(
  uid: string,
  key: CollectionKey,
  input: Omit<T, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  explicitId?: string,
): Promise<T> {
  const id = safeIdOrFallback(explicitId, key.slice(0, 3));
  const path = `users/${uid}/${key}/${id}`;
  const cleaned = sanitizeByCollection(key, uid, input as Record<string, unknown>);
  try {
    await setDoc(doc(db, 'users', uid, key, id), {
      ...cleaned,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...cleaned, id } as unknown as T;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEntity<T extends { id: string }>(
  uid: string,
  key: CollectionKey,
  id: string,
  input: Omit<T, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<T> {
  const path = `users/${uid}/${key}/${id}`;
  const cleaned = sanitizeByCollection(key, uid, input as Record<string, unknown>);
  const { ownerId: _ignored, ...mutableFields } = cleaned;
  void _ignored;
  try {
    await updateDoc(doc(db, 'users', uid, key, id), {
      ...mutableFields,
      updatedAt: serverTimestamp(),
    });
    return { ...cleaned, id } as unknown as T;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEntity(uid: string, key: CollectionKey, id: string): Promise<void> {
  const path = `users/${uid}/${key}/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, key, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ------------------------------------------------------------------
// Backup Export & Validated Restore
// ------------------------------------------------------------------
export interface BackupEnvelope {
  app: 'MI_AGENDA_JURIDICA';
  version: number;
  exportedAt: string;
  data: {
    profile: Partial<UserProfile> | null;
    clients: ClientRecord[];
    cases: LegalCaseRecord[];
    hearings: HearingRecord[];
    deadlines: DeadlineRecord[];
    proceedings: ProceedingRecord[];
    documents: LegalDocumentRecord[];
    notes: NoteRecord[];
    fees: FeeRecord[];
  };
}

export function buildBackupEnvelope(workspace: WorkspaceData): BackupEnvelope {
  const cleanProfile = workspace.profile
    ? {
        lawyerName: workspace.profile.lawyerName,
        title: workspace.profile.title || '',
        officeName: workspace.profile.officeName || '',
        defaultCity: workspace.profile.defaultCity || '',
        defaultCurrency: workspace.profile.defaultCurrency,
      }
    : null;

  return {
    app: 'MI_AGENDA_JURIDICA',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      profile: cleanProfile,
      clients: workspace.clients.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
      cases: workspace.cases.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
      hearings: workspace.hearings.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
      deadlines: workspace.deadlines.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
      proceedings: workspace.proceedings.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
      documents: workspace.documents.map(({ createdAt: _c, updatedAt: _u, ...rest }) => ({
        ...rest,
        hasLocalBlob: false,
      })),
      notes: workspace.notes.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
      fees: workspace.fees.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
    },
  };
}

export async function restoreBackupToFirestore(
  uid: string,
  backup: BackupEnvelope,
): Promise<{ imported: number }> {
  const collections: CollectionKey[] = [
    'clients',
    'cases',
    'hearings',
    'deadlines',
    'proceedings',
    'documents',
    'notes',
    'fees',
  ];

  const ops: { key: CollectionKey; id: string; payload: Record<string, unknown> }[] = [];
  for (const key of collections) {
    const items = backup.data[key];
    if (!Array.isArray(items)) continue;
    for (const rawItem of items.slice(0, 300)) {
      const obj = rawItem as unknown as Record<string, unknown>;
      const id = safeIdOrFallback(obj.id, key.slice(0, 3));
      const payload = sanitizeByCollection(key, uid, obj);
      if (key === 'documents') {
        payload.hasLocalBlob = false;
      }
      ops.push({ key, id, payload });
    }
  }

  // Commit in batches of 400 (Firestore limit is 500)
  for (let i = 0; i < ops.length; i += 400) {
    const slice = ops.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of slice) {
      batch.set(doc(db, 'users', uid, op.key, op.id), {
        ...op.payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/restore_batch`);
    }
  }

  if (backup.data.profile) {
    await updateUserProfile(uid, {
      lawyerName: backup.data.profile.lawyerName,
      title: backup.data.profile.title,
      officeName: backup.data.profile.officeName,
      defaultCity: backup.data.profile.defaultCity,
      defaultCurrency: backup.data.profile.defaultCurrency,
    });
  }

  return { imported: ops.length };
}

// ------------------------------------------------------------------
// Optional Explicit One-Time Sample Data (ONLY when user clicks button)
// ------------------------------------------------------------------
export async function seedSampleLegalData(uid: string): Promise<void> {
  const today = new Date();
  const shiftISO = (offsetDays: number) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offsetDays);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;
  };

  const c1 = 'cl_ejemplo_1';
  const c2 = 'cl_ejemplo_2';
  const exp1 = 'exp_ejemplo_1';
  const exp2 = 'exp_ejemplo_2';

  const batch = writeBatch(db);

  batch.set(doc(db, 'users', uid, 'clients', c1), {
    ...cleanClientPayload(uid, {
      fullName: 'María Elena Mendoza Quispe',
      idNumber: '4821930 LP',
      phone: '+591 2 2458190',
      whatsapp: '+591 71548290',
      email: 'maria.mendoza@ejemplo.local',
      address: 'Av. 6 de Agosto 2410, Sopocachi',
      occupation: 'Arquitecta independiente',
      notes: 'Prefiere recibir resúmenes breves por WhatsApp antes de las audiencias.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'clients', c2), {
    ...cleanClientPayload(uid, {
      fullName: 'Roberto Carlos Salgado Paredes',
      idNumber: '6104825 SC',
      phone: '+591 3 3412090',
      whatsapp: '+591 76012480',
      email: 'roberto.salgado@ejemplo.local',
      address: 'Calle Libertad 540, Of. 2B',
      occupation: 'Comerciante',
      notes: 'Traerá facturas originales en la próxima reunión.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'cases', exp1), {
    ...cleanCasePayload(uid, {
      caseNumber: 'NUREJ 201948210',
      internalCode: 'CIV-2026-014',
      title: 'Mendoza Quispe c/ Constructora del Valle S.R.L.',
      subject: 'Civil',
      processType: 'Ordinario — Resolución de contrato e indemnización',
      court: 'Juzgado Público Civil y Comercial',
      courtNumber: '4°',
      city: 'La Paz',
      judge: 'Dra. Patricia Morales',
      secretary: 'Dr. Álvaro Rojas',
      startDate: shiftISO(-42),
      status: 'Activo',
      priority: 'Alta',
      clientId: c1,
      plaintiff: 'María Elena Mendoza Quispe',
      defendant: 'Constructora del Valle S.R.L.',
      opposingCounsel: 'Dr. Fernando Chávez',
      lastAction: 'Admitida la demanda y dispuesta la citación mediante cédula.',
      lastActionDate: shiftISO(-6),
      nextAction: 'Controlar plazo de contestación y preparar prueba pericial.',
      currentSituation: 'En etapa de contestación de la parte demandada.',
      observations: 'Se adjuntó contrato original y peritaje fotográfico.',
      nextSteps: 'Solicitar desarchivo de informe técnico municipal antes de la audiencia preliminar.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'cases', exp2), {
    ...cleanCasePayload(uid, {
      caseNumber: 'EXP-412/2026',
      internalCode: 'LAB-2026-008',
      title: 'Salgado Paredes c/ Distribuidora Norte',
      subject: 'Laboral',
      processType: 'Reincorporación y cobro de beneficios sociales',
      court: 'Juzgado de Partido de Trabajo y Seguridad Social',
      courtNumber: '2°',
      city: 'Santa Cruz',
      judge: 'Dr. Javier Torrico',
      secretary: 'Dra. Lucía Ferrufino',
      startDate: shiftISO(-19),
      status: 'Activo',
      priority: 'Media',
      clientId: c2,
      plaintiff: 'Roberto Carlos Salgado Paredes',
      defendant: 'Distribuidora Norte S.A.',
      opposingCounsel: 'Dra. Andrea Gutiérrez',
      lastAction: 'Notificación con señalamiento de audiencia de conciliación.',
      lastActionDate: shiftISO(-3),
      nextAction: 'Preparar liquidación actualizada de beneficios sociales.',
      currentSituation: 'Audiencia de conciliación señalada.',
      observations: 'El cliente conserva boletas de pago de los últimos 24 meses.',
      nextSteps: 'Confirmar asistencia del cliente 24 horas antes.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'hearings', 'aud_ejemplo_1'), {
    ...cleanHearingPayload(uid, {
      title: 'Audiencia preliminar de conciliación',
      activityType: 'Audiencia judicial',
      date: shiftISO(0),
      time: '09:30',
      location: 'Juzgado de Trabajo 2° — Sala 3',
      caseId: exp2,
      clientId: c2,
      description: 'Llevar liquidación impresa en tres ejemplares y poder original.',
      importance: 'Alta',
      reminder: '1 hora antes',
      status: 'Programada',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'hearings', 'aud_ejemplo_2'), {
    ...cleanHearingPayload(uid, {
      title: 'Reunión de revisión probatoria con María Elena',
      activityType: 'Reunión con cliente',
      date: shiftISO(3),
      time: '16:00',
      location: 'Despacho personal',
      caseId: exp1,
      clientId: c1,
      description: 'Revisar presupuestos de reparación y testigos técnicos.',
      importance: 'Media',
      reminder: '1 día antes',
      status: 'Programada',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'deadlines', 'plz_ejemplo_1'), {
    ...cleanDeadlinePayload(uid, {
      deadlineType: 'Contestación de incidente de nulidad',
      caseId: exp1,
      notificationDate: shiftISO(-5),
      startDate: shiftISO(-4),
      daysCount: 6,
      dayRule: 'Manual',
      dueDate: shiftISO(2),
      status: 'Pendiente',
      observations: 'Fecha límite verificada manualmente según cédula judicial.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'deadlines', 'plz_ejemplo_2'), {
    ...cleanDeadlinePayload(uid, {
      deadlineType: 'Presentación de planilla de prueba documental',
      caseId: exp2,
      notificationDate: shiftISO(-2),
      startDate: shiftISO(-1),
      daysCount: 10,
      dayRule: 'Manual',
      dueDate: shiftISO(6),
      status: 'Pendiente',
      observations: 'Adjuntar certificaciones bancarias.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'deadlines', 'plz_ejemplo_3'), {
    ...cleanDeadlinePayload(uid, {
      deadlineType: 'Acompañar informe pericial complementario',
      caseId: exp1,
      notificationDate: shiftISO(0),
      startDate: shiftISO(0),
      daysCount: 15,
      dayRule: 'Manual',
      dueDate: shiftISO(15),
      status: 'Pendiente',
      observations: 'Confirmar feriados locales antes de la presentación.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'proceedings', 'act_ejemplo_1'), {
    ...cleanProceedingPayload(uid, {
      caseId: exp1,
      date: shiftISO(-6),
      actionType: 'Admisión',
      description: 'Auto de admisión de demanda ordinaria y traslado a la contraparte.',
      result: 'Admitida sin observaciones.',
      observations: 'Se libró comisión para citación.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'notes', 'not_ejemplo_1'), {
    ...cleanNotePayload(uid, {
      title: 'Revisar jurisprudencia sobre daño emergente',
      content: 'Verificar autos supremos recientes aplicables a incumplimiento de obra civil.',
      kind: 'Tarea',
      priority: 'Alta',
      dueDate: shiftISO(1),
      completed: false,
      pinned: true,
      caseId: exp1,
      clientId: c1,
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'fees', 'hon_ejemplo_1'), {
    ...cleanFeePayload(uid, {
      concept: 'Patrocinio integral primera instancia',
      clientId: c1,
      caseId: exp1,
      currency: 'USD',
      agreedAmount: 2500,
      payments: [
        {
          id: 'pay_ej_1',
          date: shiftISO(-40),
          amount: 1000,
          method: 'Transferencia bancaria',
          note: 'Anticipo inicial al firmar iguala',
        },
      ],
      observations: 'Saldo restante contra sentencia de primera instancia.',
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/seed`);
  }

  // The seededDemo flag lives on the profile doc, which only the verified
  // owner may write. On linked PCs this update is denied by design; the
  // flag is cosmetic, so keep it best-effort.
  try {
    await updateDoc(doc(db, 'users', uid), {
      seededDemo: true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore: linked devices cannot edit the owner profile.
  }
}
