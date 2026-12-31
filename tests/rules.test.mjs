// Firestore Security Rules tests — run with:
//   firebase emulators:exec --only firestore,auth "node tests/rules.test.mjs"
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { createHash, pbkdf2Sync, randomBytes } from 'node:crypto';

const PROJECT_ID = 'demo-mi-agenda-juridica';
const OWNER = 'ownerUid1';
const OTHER_OWNER = 'ownerUid2';
const ATTACKER = 'attackerUid';
const PC_UID = 'pcAnonUid123';
// Independent linking credential (PBKDF2-SHA256, 310k iters — same KDF as
// the app's hashPersonalPassword, 'v2$' prefix stripped for rules).
const LINK_CREDENTIAL = 'clave-vinculacion-secreta-99';
const LINK_SALT = randomBytes(16).toString('hex');
const LINK_HASH = pbkdf2Sync(
  LINK_CREDENTIAL,
  Buffer.from(LINK_SALT, 'hex'),
  310000,
  32,
  'sha256',
).toString('hex');
// Deterministic bind tag (unsalted SHA-256) — same value the app computes
// as reqCredHash on the PC and confirmedBindHash on the phone.
const sha256hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const LINK_BIND = sha256hex(LINK_CREDENTIAL);
const ATTACKER_CREDENTIAL = 'credencial-atacante-12345';
const ATTACKER_BIND = sha256hex(ATTACKER_CREDENTIAL);
const WRONG_HASH = 'f'.repeat(64);

const env = await initializeTestEnvironment({ projectId: PROJECT_ID });

const ownerDb = env.authenticatedContext(OWNER, { email_verified: true }).firestore();
const otherDb = env.authenticatedContext(OTHER_OWNER, { email_verified: true }).firestore();
const attackerDb = env.authenticatedContext(ATTACKER, { email_verified: true }).firestore();
const pcDb = env
  .authenticatedContext(PC_UID, { firebase: { sign_in_provider: 'anonymous' } })
  .firestore();
const pc2Db = env
  .authenticatedContext('pcAnonUid456', { firebase: { sign_in_provider: 'anonymous' } })
  .firestore();

let passed = 0;
let failed = 0;
async function check(name, promise) {
  try {
    await promise;
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL  ${name} -> ${e.message}`);
  }
}
const ok = (name, p) => check(name, assertSucceeds(p));
const no = (name, p) => check(name, assertFails(p));

const future = () => Timestamp.fromMillis(Date.now() + 120_000);
const past = () => Timestamp.fromMillis(Date.now() - 1_000);

function pairingPayload(overrides = {}) {
  return {
    requestUid: PC_UID,
    deviceHint: 'Chrome · Windows',
    reqCredHash: LINK_BIND,
    status: 'pending',
    expiresAt: future(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

// Seed data bypassing rules (represents pre-existing production data).
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const t = Timestamp.fromMillis(Date.now() - 60_000);
  await setDoc(doc(db, 'users', OWNER), {
    ownerId: OWNER,
    lawyerName: 'Abogada Propietaria',
    defaultCurrency: 'BOB',
    lockEnabled: true,
    lockSalt: 'legacy-salt-16chars!',
    lockHash: 'a'.repeat(64),
    createdAt: t,
    updatedAt: t,
  });
  await setDoc(doc(db, 'users', OWNER, 'security', 'main'), {
    ownerId: OWNER,
    lockEnabled: true,
    lockSalt: 'real-salt-0123456789',
    lockHash: 'b'.repeat(64),
    linkSalt: LINK_SALT,
    linkHash: LINK_HASH,
    linkBindHash: LINK_BIND,
    createdAt: t,
    updatedAt: t,
  });
  await setDoc(doc(db, 'users', OWNER, 'publicProfile', 'main'), {
    ownerId: OWNER,
    lawyerName: 'Abogada Propietaria',
    defaultCurrency: 'BOB',
    createdAt: t,
    updatedAt: t,
  });
  await setDoc(doc(db, 'users', OWNER, 'tempSessions', 'ts1'), {
    ownerId: OWNER,
    code: '123456',
    challengeHash: 'c'.repeat(64),
    status: 'pending',
    durationMinutes: 30,
    expiresAt: future(),
    sessionExpiresAt: future(),
    createdAt: t,
    updatedAt: t,
  });
  await setDoc(doc(db, 'users', OWNER, 'clients', 'client1'), {
    ownerId: OWNER,
    fullName: 'Cliente Secreto',
    createdAt: t,
    updatedAt: t,
  });
  await setDoc(doc(db, 'users', OTHER_OWNER, 'clients', 'otherClient'), {
    ownerId: OTHER_OWNER,
    fullName: 'Cliente Ajeno',
    createdAt: t,
    updatedAt: t,
  });
});

console.log('\n== A. Creación y lectura de solicitudes ==');
await ok('PC anónima crea pairingRequest válido',
  setDoc(doc(pcDb, 'pairingRequests', 'reqAAAA'), pairingPayload()));
await no('Usuario verificado NO puede crear pairingRequest',
  setDoc(doc(ownerDb, 'pairingRequests', 'reqBBBB'), pairingPayload({ requestUid: OWNER })));
await ok('PC lee su propia solicitud', getDoc(doc(pcDb, 'pairingRequests', 'reqAAAA')));
await ok('Verificado lee solicitud pendiente (para confirmar)',
  getDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA')));
await no('Verificado NO puede listar pairingRequests',
  getDocs(collection(ownerDb, 'pairingRequests')));
await no('Usuario anónimo ajeno NO lee solicitud de otra PC',
  getDoc(doc(pc2Db, 'pairingRequests', 'reqAAAA')));

// El doc NO debe contener material aprobable. reqCredHash SÍ está
// presente pero no es copiables-aprobable: las reglas lo comparan contra
// el linkBindHash PRIVADO del aprobador, no contra nada del doc.
{
  const snap = await getDoc(doc(pcDb, 'pairingRequests', 'reqAAAA'));
  const data = snap.data();
  const approvable = ['code', 'codeHash', 'confirmedCode', 'confirmedCodeHash', 'confirmedLinkHash', 'linkHash', 'secret']
    .filter((k) => k in data);
  check('El doc NO contiene código, hash de credencial ni secretos',
    Promise.resolve(approvable.length ? Promise.reject(new Error(`campos: ${approvable}`)) : Promise.resolve()));
  check('reqCredHash está presente (bind tag comprometido por la PC)',
    Promise.resolve(data.reqCredHash === LINK_BIND ? Promise.resolve() : Promise.reject(new Error('reqCredHash incorrecto'))));
}

console.log('\n== B. Aprobación ==');
await no('Aprobación con linkHash incorrecto es rechazada',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: WRONG_HASH,
    confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('Aprobación con bindHash incorrecto es rechazada',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
    confirmedBindHash: WRONG_HASH, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('Atacante verificado NO puede aprobar (hashes incorrectos)',
  updateDoc(doc(attackerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: ATTACKER, confirmedLinkHash: WRONG_HASH,
    confirmedBindHash: ATTACKER_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('Aprobación sin confirmedLinkHash es rechazada',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('Aprobación sin confirmedBindHash es rechazada',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
    reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('Aprobación SIN eliminar reqCredHash es rechazada',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
    confirmedBindHash: LINK_BIND, updatedAt: serverTimestamp(),
  }));
await ok('Propietario aprueba con ambos hashes correctos',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
    confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('No se puede aprobar dos veces (ya no está pending)',
  updateDoc(doc(otherDb, 'pairingRequests', 'reqAAAA'), {
    status: 'rejected', updatedAt: serverTimestamp(),
  }));
await no('Verificado NO puede leer solicitud ya aprobada',
  getDoc(doc(otherDb, 'pairingRequests', 'reqAAAA')));
await ok('PC sigue leyendo su solicitud aprobada',
  getDoc(doc(pcDb, 'pairingRequests', 'reqAAAA')));
await no('Nadie puede modificar approvedBy después de aprobar',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    approvedBy: ATTACKER, updatedAt: serverTimestamp(),
  }));

console.log('\n== C. Consumo y expiración ==');
await no('Usuario verificado NO puede consumir la solicitud',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'consumed', updatedAt: serverTimestamp(),
  }));
await ok('PC consume su solicitud aprobada (elimina todos los hashes)',
  updateDoc(doc(pcDb, 'pairingRequests', 'reqAAAA'), {
    status: 'consumed', confirmedLinkHash: deleteField(),
    confirmedBindHash: deleteField(), reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
{
  const after = await getDoc(doc(pcDb, 'pairingRequests', 'reqAAAA'));
  const ad = after.data() || {};
  check('Ningún hash persiste tras consumir',
    Promise.resolve(
      ['confirmedLinkHash', 'confirmedBindHash', 'reqCredHash'].some((k) => k in ad)
        ? Promise.reject(new Error(`campos: ${Object.keys(ad)}`))
        : Promise.resolve()));
}
// Consume que NO elimina los hashes debe ser rechazado
await setDoc(doc(pcDb, 'pairingRequests', 'reqStrip'), pairingPayload());
await updateDoc(doc(ownerDb, 'pairingRequests', 'reqStrip'), {
  status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
  confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
});
await no('Consume SIN eliminar confirmedLinkHash es rechazado',
  updateDoc(doc(pcDb, 'pairingRequests', 'reqStrip'), {
    status: 'consumed', updatedAt: serverTimestamp(),
  }));
await ok('Consume eliminando todos los hashes funciona',
  updateDoc(doc(pcDb, 'pairingRequests', 'reqStrip'), {
    status: 'consumed', confirmedLinkHash: deleteField(),
    confirmedBindHash: deleteField(), reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('Solicitud consumida NO puede reutilizarse (approved->consume)',
  updateDoc(doc(pcDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, updatedAt: serverTimestamp(),
  }));
await no('PC ajena NO puede consumir solicitud de otra PC',
  updateDoc(doc(pc2Db, 'pairingRequests', 'reqAAAA'), {
    status: 'cancelled', updatedAt: serverTimestamp(),
  }));

// Solicitud expirada (sembrada directamente)
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'pairingRequests', 'reqExpired'), pairingPayload({
    expiresAt: past(), createdAt: Timestamp.fromMillis(Date.now() - 300_000), updatedAt: Timestamp.fromMillis(Date.now() - 300_000),
  }));
});
await no('Solicitud expirada NO puede aprobarse',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqExpired'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
    confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));

console.log('\n== D. Creación del dispositivo vinculado ==');
// reqB: pairing aprobado pero aún no consumido -> creación permitida
await setDoc(doc(pcDb, 'pairingRequests', 'reqBBBB'), pairingPayload());
await updateDoc(doc(ownerDb, 'pairingRequests', 'reqBBBB'), {
  status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
  confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
});
await ok('PC crea su linkedDevice con pairing aprobado',
  setDoc(doc(pcDb, 'users', OWNER, 'linkedDevices', PC_UID), {
    ownerId: OWNER, deviceLabel: 'Chrome · Windows', pairingId: 'reqBBBB',
    status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await no('linkedDevice con pairing consumido NO puede crearse',
  setDoc(doc(pcDb, 'users', OWNER, 'linkedDevices', 'otroDevice'), {
    ownerId: OWNER, deviceLabel: 'X', pairingId: 'reqAAAA',
    status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await no('linkedDevice con pairingId ajeno (approvedBy != owner) NO puede crearse',
  setDoc(doc(pcDb, 'users', OTHER_OWNER, 'linkedDevices', PC_UID), {
    ownerId: OTHER_OWNER, deviceLabel: 'X', pairingId: 'reqBBBB',
    status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await no('Verificado NO puede crear linkedDevices en nombre del anónimo',
  setDoc(doc(ownerDb, 'users', OWNER, 'linkedDevices', 'fakePc'), {
    ownerId: OWNER, deviceLabel: 'X', pairingId: 'reqBBBB',
    status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await no('Propietario NO puede crear un dispositivo activo directamente',
  setDoc(doc(ownerDb, 'users', OWNER, 'linkedDevices', 'ownerMade'), {
    ownerId: OWNER, deviceLabel: 'X', pairingId: 'reqBBBB',
    status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));

console.log('\n== E. Privacidad: la PC vinculada NO lee secretos ==');
await no('PC NO lee users/{uid} (perfil completo)',
  getDoc(doc(pcDb, 'users', OWNER)));
await no('PC NO lee security/main (lockSalt/lockHash)',
  getDoc(doc(pcDb, 'users', OWNER, 'security', 'main')));
await ok('PC SÍ lee publicProfile/main',
  getDoc(doc(pcDb, 'users', OWNER, 'publicProfile', 'main')));
const pubSnap = await getDoc(doc(pcDb, 'users', OWNER, 'publicProfile', 'main'));
check('publicProfile no contiene campos de seguridad',
  Promise.resolve(
    Object.keys(pubSnap.data() || {}).some((k) => /lock|salt|hash|secret/i.test(k))
      ? Promise.reject(new Error('campo sensible en publicProfile'))
      : Promise.resolve(),
  ));
await no('PC NO escribe publicProfile',
  updateDoc(doc(pcDb, 'users', OWNER, 'publicProfile', 'main'), {
    lawyerName: 'Hackeado', updatedAt: serverTimestamp(),
  }));
await no('PC NO escribe security/main',
  updateDoc(doc(pcDb, 'users', OWNER, 'security', 'main'), {
    lockEnabled: false, lockSalt: '', lockHash: '', updatedAt: serverTimestamp(),
  }));
await no('PC NO modifica el perfil users/{uid}',
  updateDoc(doc(pcDb, 'users', OWNER), {
    lawyerName: 'Hackeado', updatedAt: serverTimestamp(),
  }));

console.log('\n== F. tempSessions: solo el propietario ==');
await no('PC NO lee tempSessions', getDoc(doc(pcDb, 'users', OWNER, 'tempSessions', 'ts1')));
await no('PC NO lista tempSessions', getDocs(collection(pcDb, 'users', OWNER, 'tempSessions')));
await no('PC NO crea tempSessions',
  setDoc(doc(pcDb, 'users', OWNER, 'tempSessions', 'tsX'), {
    ownerId: OWNER, code: '654321',
    challengeHash: 'd'.repeat(64), status: 'pending', durationMinutes: 30,
    expiresAt: future(), sessionExpiresAt: future(),
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await no('PC NO modifica tempSessions',
  updateDoc(doc(pcDb, 'users', OWNER, 'tempSessions', 'ts1'), { status: 'approved', updatedAt: serverTimestamp() }));
await no('PC NO elimina tempSessions',
  deleteDoc(doc(pcDb, 'users', OWNER, 'tempSessions', 'ts1')));
await ok('Propietario SÍ lee tempSessions', getDoc(doc(ownerDb, 'users', OWNER, 'tempSessions', 'ts1')));

console.log('\n== G. Datos de la agenda ==');
await ok('PC lee clientes del propietario', getDoc(doc(pcDb, 'users', OWNER, 'clients', 'client1')));
await ok('PC crea cliente',
  setDoc(doc(pcDb, 'users', OWNER, 'clients', 'clientPC'), {
    ownerId: OWNER, fullName: 'Cliente PC', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await ok('PC actualiza cliente',
  updateDoc(doc(pcDb, 'users', OWNER, 'clients', 'client1'), {
    fullName: 'Cliente Editado PC', updatedAt: serverTimestamp(),
  }));
await ok('PC elimina cliente', deleteDoc(doc(pcDb, 'users', OWNER, 'clients', 'clientPC')));
await no('PC NO lee clientes de OTRA cuenta', getDoc(doc(pcDb, 'users', OTHER_OWNER, 'clients', 'otherClient')));
await no('PC NO escribe en otra cuenta',
  setDoc(doc(pcDb, 'users', OTHER_OWNER, 'clients', 'hack'), {
    ownerId: OTHER_OWNER, fullName: 'Hack', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await no('PC NO lista devices del propietario', getDocs(collection(pcDb, 'users', OWNER, 'linkedDevices')));
await ok('PC lee su propio device doc', getDoc(doc(pcDb, 'users', OWNER, 'linkedDevices', PC_UID)));
await ok('PC heartbeat lastSeenAt',
  updateDoc(doc(pcDb, 'users', OWNER, 'linkedDevices', PC_UID), { lastSeenAt: serverTimestamp() }));
await no('PC NO cambia su status a active/revoked',
  updateDoc(doc(pcDb, 'users', OWNER, 'linkedDevices', PC_UID), {
    status: 'revoked', updatedAt: serverTimestamp(),
  }));
await no('Atacante anónimo NO late en device ajeno',
  updateDoc(doc(pc2Db, 'users', OWNER, 'linkedDevices', PC_UID), { lastSeenAt: serverTimestamp() }));

console.log('\n== H. Revocación ==');
await ok('Propietario revoca la PC',
  updateDoc(doc(ownerDb, 'users', OWNER, 'linkedDevices', PC_UID), {
    status: 'revoked', updatedAt: serverTimestamp(),
  }));
await no('PC revocada NO lee clientes tras revocar',
  getDoc(doc(pcDb, 'users', OWNER, 'clients', 'client1')));
await no('PC revocada NO lee publicProfile tras revocar',
  getDoc(doc(pcDb, 'users', OWNER, 'publicProfile', 'main')));
await no('PC revocada NO hace heartbeat',
  updateDoc(doc(pcDb, 'users', OWNER, 'linkedDevices', PC_UID), { lastSeenAt: serverTimestamp() }));
await no('Propietario NO puede reactivar a active directamente',
  updateDoc(doc(ownerDb, 'users', OWNER, 'linkedDevices', PC_UID), {
    status: 'active', updatedAt: serverTimestamp(),
  }));
// Nueva vinculación con pairing fresco
await setDoc(doc(pcDb, 'pairingRequests', 'reqCCCC'), pairingPayload());
await updateDoc(doc(ownerDb, 'pairingRequests', 'reqCCCC'), {
  status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
  confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
});
await ok('PC se reactiva con pairing nuevo aprobado',
  updateDoc(doc(pcDb, 'users', OWNER, 'linkedDevices', PC_UID), {
    status: 'active', pairingId: 'reqCCCC', deviceLabel: 'Chrome · Windows',
    lastSeenAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await ok('PC reactiva recupera acceso a datos',
  getDoc(doc(pcDb, 'users', OWNER, 'clients', 'client1')));

console.log('\n== I. Propietario conserva acceso total ==');
await ok('Propietario lee su perfil', getDoc(doc(ownerDb, 'users', OWNER)));
await ok('Propietario lee security/main', getDoc(doc(ownerDb, 'users', OWNER, 'security', 'main')));
await ok('Propietario escribe perfil',
  updateDoc(doc(ownerDb, 'users', OWNER), { lawyerName: 'Nuevo Nombre', updatedAt: serverTimestamp() }));
await ok('Propietario lista sus devices', getDocs(collection(ownerDb, 'users', OWNER, 'linkedDevices')));
await no('Propietario NO lee datos de otra cuenta', getDoc(doc(ownerDb, 'users', OTHER_OWNER, 'clients', 'otherClient')));
await no('Atacante verificado NO lee clientes del propietario',
  getDoc(doc(attackerDb, 'users', OWNER, 'clients', 'client1')));

const pcAdvDb = env
  .authenticatedContext('pcAdvUid999', { firebase: { sign_in_provider: 'anonymous' } })
  .firestore();

console.log('\n== J. PRUEBAS ADVERSARIALES (intento de bypass de credencial) ==');
// Escenario: la PC de la víctima (pcAdvUid999) genera una solicitud. Un
// atacante verificado (ATTACKER) conoce el requestId (p.ej. foto del QR).
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqADV1'),
  pairingPayload({ requestUid: 'pcAdvUid999' }));

// J1: el atacante LEE el doc pendiente — reqCredHash está presente pero
// NO es aprobable por copia: las reglas lo comparan contra el
// linkBindHash PRIVADO del aprobador (security/main, ilegible).
const stolen = await getDoc(doc(attackerDb, 'pairingRequests', 'reqADV1'));
const stolenData = stolen.data() || {};
const approvable = Object.keys(stolenData).filter((k) =>
  /^(code|codeHash|confirmedCode|confirmedCodeHash|confirmedLinkHash|confirmedBindHash|linkHash|linkBindHash|secret)/i.test(k));
check('J1: el doc pendiente NO contiene material aprobable copiable',
  Promise.resolve(approvable.length ? Promise.reject(new Error(`campos: ${approvable}`)) : Promise.resolve()));

// J2: el atacante NO puede leer security/main del OWNER (ni de nadie ajeno)
await no('J2: atacante NO lee security/main del propietario',
  getDoc(doc(attackerDb, 'users', OWNER, 'security', 'main')));
await no('J2b: otra cuenta verificada NO lee security/main del propietario',
  getDoc(doc(otherDb, 'users', OWNER, 'security', 'main')));

// J3: el atacante intenta aprobar con hashes arbitrarios / sin credencial
await no('J3: aprobación con hash arbitrario es rechazada',
  updateDoc(doc(attackerDb, 'pairingRequests', 'reqADV1'), {
    status: 'approved', approvedBy: ATTACKER, confirmedLinkHash: WRONG_HASH,
    confirmedBindHash: ATTACKER_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('J3b: aprobación sin confirmedLinkHash es rechazada',
  updateDoc(doc(attackerDb, 'pairingRequests', 'reqADV1'), {
    status: 'approved', approvedBy: ATTACKER, confirmedBindHash: ATTACKER_BIND,
    reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
// J3c: copia de reqCredHash como confirmedBindHash — falla porque debe
// igualar TAMBIÉN el linkBindHash del aprobador (atacante), no el del doc.
await no('J3c: copiar reqCredHash como confirmedBindHash es rechazado',
  updateDoc(doc(attackerDb, 'pairingRequests', 'reqADV1'), {
    status: 'approved', approvedBy: ATTACKER, confirmedLinkHash: WRONG_HASH,
    confirmedBindHash: stolenData.reqCredHash, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));

// J4: fuerza bruta — el atacante no puede derivar el hash sin el salt,
// que vive solo en security/main (ilegible). Simulamos intentos con
// sales adivinados y credenciales comunes: todos deben fallar.
{
  const guesses = ['12345678', 'password', 'vincular', 'agenda2024', LINK_CREDENTIAL];
  let anySucceeded = false;
  for (const guess of guesses) {
    for (const fakeSalt of [LINK_SALT.slice(0, 30) + 'ff', '0'.repeat(32)]) {
      const candidate = pbkdf2Sync(guess, Buffer.from(fakeSalt, 'hex'), 310000, 32, 'sha256').toString('hex');
      try {
        await updateDoc(doc(attackerDb, 'pairingRequests', 'reqADV1'), {
          status: 'approved', approvedBy: ATTACKER, confirmedLinkHash: candidate, updatedAt: serverTimestamp(),
        });
        anySucceeded = true;
      } catch { /* denegado: esperado */ }
    }
  }
  check('J4: ningún intento de fuerza bruta/credencial adivinada aprobó',
    Promise.resolve(anySucceeded ? Promise.reject(new Error('un intento aprobó')) : Promise.resolve()));
}

// J5: ELIMINADO — el atacante controla SU cuenta con SU credencial, pero
// la solicitud de la PC víctima lleva reqCredHash=SHA256(credencial de la
// víctima). Las reglas exigen confirmedBindHash == linkBindHash DEL
// APROBADOR **y** == reqCredHash del doc: el atacante no puede satisfacer
// ambas igualdades sin conocer la credencial de la víctima.
await env.withSecurityRulesDisabled(async (ctx) => {
  const t = Timestamp.fromMillis(Date.now() - 60_000);
  await setDoc(doc(ctx.firestore(), 'users', ATTACKER, 'security', 'main'), {
    ownerId: ATTACKER, lockEnabled: false, lockSalt: '', lockHash: '',
    linkSalt: 'aa'.repeat(16), linkHash: WRONG_HASH,
    linkBindHash: ATTACKER_BIND,
    createdAt: t, updatedAt: t,
  });
});
await no('J5: atacante con SU propia clave NO puede aprobar PC ajena (J5 eliminado)',
  updateDoc(doc(attackerDb, 'pairingRequests', 'reqADV1'), {
    status: 'approved', approvedBy: ATTACKER, confirmedLinkHash: WRONG_HASH,
    confirmedBindHash: ATTACKER_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await no('J5b: el dispositivo de la víctima NO se crea bajo la cuenta del atacante',
  setDoc(doc(pcAdvDb, 'users', ATTACKER, 'linkedDevices', 'pcAdvUid999'), {
    ownerId: ATTACKER, deviceLabel: 'PC víctima', pairingId: 'reqADV1',
    status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
// Control: el atacante SÍ puede vincular SU propia PC con SU credencial
// (flujo legítimo de su cuenta — inofensivo, queda en SU cuenta).
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqADVown'),
  pairingPayload({ requestUid: 'pcAdvUid999', reqCredHash: ATTACKER_BIND }));
await ok('J5c: control - atacante aprueba SU propia PC con SU credencial',
  updateDoc(doc(attackerDb, 'pairingRequests', 'reqADVown'), {
    status: 'approved', approvedBy: ATTACKER, confirmedLinkHash: WRONG_HASH,
    confirmedBindHash: ATTACKER_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await ok('J5d: control - device creado bajo la cuenta del PROPIO atacante',
  setDoc(doc(pcAdvDb, 'users', ATTACKER, 'linkedDevices', 'pcAdvUid999'), {
    ownerId: ATTACKER, deviceLabel: 'PC del atacante', pairingId: 'reqADVown',
    status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await no('J5e: ese device NO lee datos del OWNER',
  getDoc(doc(pcAdvDb, 'users', OWNER, 'clients', 'client1')));

// J6: rechazar también exige la credencial
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqADV2'),
  pairingPayload({ requestUid: 'pcAdvUid999' }));
await no('J6: rechazo sin credencial es rechazado por las reglas',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqADV2'), {
    status: 'rejected', updatedAt: serverTimestamp(),
  }));
await ok('J6b: rechazo con la credencial correcta funciona',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqADV2'), {
    status: 'rejected', confirmedLinkHash: LINK_HASH,
    reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));

console.log('\n== K. Reutilización de confirmedLinkHash y fuerza bruta online ==');

// K1: el mismo confirmedLinkHash aprueba OTRA solicitud — es el mismo
// "equivalente de credencial" mientras la clave no cambie. Las reglas no
// pueden hacer binding criptográfico por solicitud (no hay concat/hash en
// el lenguaje de reglas); el valor queda invalidado al rotar/eliminar la
// clave y es inútil sin la sesión verificada del dueño.
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqK1'),
  pairingPayload({ requestUid: 'pcAdvUid999' }));
await ok('K1: mismo hash reutiliza en otra solicitud DEL MISMO DUEÑO (equivalente de credencial)',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqK1'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
    confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));

// K2: rotación de credencial -> el hash antiguo queda invalidado
const NEW_SALT = randomBytes(16).toString('hex');
const NEW_HASH = pbkdf2Sync(LINK_CREDENTIAL, Buffer.from(NEW_SALT, 'hex'), 310000, 32, 'sha256').toString('hex');
// Misma credencial -> mismo linkBindHash; solo cambia linkHash (nuevo salt).
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'users', OWNER, 'security', 'main'), {
    ownerId: OWNER, lockEnabled: true, lockSalt: 'real-salt-0123456789', lockHash: 'b'.repeat(64),
    linkSalt: NEW_SALT, linkHash: NEW_HASH, linkBindHash: LINK_BIND,
    createdAt: Timestamp.fromMillis(Date.now() - 60_000), updatedAt: serverTimestamp(),
  });
});
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqK2'),
  pairingPayload({ requestUid: 'pcAdvUid999' }));
await no('K2: linkHash de credencial ROTADA es rechazado',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqK2'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: LINK_HASH,
    confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
await ok('K2b: linkHash de la credencial NUEVA funciona',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqK2'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: NEW_HASH,
    confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));

// K3: eliminación de credencial -> ningún hash sirve
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'users', OWNER, 'security', 'main'), {
    ownerId: OWNER, lockEnabled: true, lockSalt: 'real-salt-0123456789', lockHash: 'b'.repeat(64),
    linkSalt: '', linkHash: '', linkBindHash: '',
    createdAt: Timestamp.fromMillis(Date.now() - 60_000), updatedAt: serverTimestamp(),
  });
});
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqK3'),
  pairingPayload({ requestUid: 'pcAdvUid999' }));
await no('K3: credencial eliminada -> hash antiguo rechazado',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqK3'), {
    status: 'approved', approvedBy: OWNER, confirmedLinkHash: NEW_HASH,
    confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
// restaurar credencial para tests posteriores
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'users', OWNER, 'security', 'main'), {
    ownerId: OWNER, lockEnabled: true, lockSalt: 'real-salt-0123456789', lockHash: 'b'.repeat(64),
    linkSalt: LINK_SALT, linkHash: LINK_HASH, linkBindHash: LINK_BIND,
    createdAt: Timestamp.fromMillis(Date.now() - 60_000), updatedAt: serverTimestamp(),
  });
});

// K4: rate limiting HONESTO — 50 intentos consecutivos fallidos.
// Todos son denegados, pero las reglas NO tienen contador ni bloqueo:
// cada intento es simplemente una escritura rechazada. No se declara
// rate limiting; la defensa real es que el atacante no puede derivar
// candidatos válidos sin el salt (fuera de su alcance).
{
  await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqK4'),
    pairingPayload({ requestUid: 'pcAdvUid999' }));
  let denied = 0;
  for (let i = 0; i < 50; i++) {
    const candidate = pbkdf2Sync(`intento-${i}`, Buffer.from(LINK_SALT, 'hex'), 310000, 32, 'sha256').toString('hex');
    try {
      await updateDoc(doc(attackerDb, 'pairingRequests', 'reqK4'), {
        status: 'approved', approvedBy: ATTACKER, confirmedLinkHash: candidate,
        confirmedBindHash: ATTACKER_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
      });
    } catch { denied++; }
  }
  check('K4: 50/50 intentos online consecutivos denegados (sin contador: cada uno es una escritura fallida)',
    Promise.resolve(denied === 50 ? Promise.resolve() : Promise.reject(new Error(`${denied}/50`))));
}

console.log('\n== L. Binding PC-credencial: pruebas adversariales ==');

// L1: la PC NO puede alterar reqCredHash después de crear la solicitud
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqL1'),
  pairingPayload({ requestUid: 'pcAdvUid999' }));
await no('L1: PC no puede modificar reqCredHash',
  updateDoc(doc(pcAdvDb, 'pairingRequests', 'reqL1'), {
    reqCredHash: ATTACKER_BIND, updatedAt: serverTimestamp(),
  }));

// L2: create exige reqCredHash válido
await no('L2: create sin reqCredHash es rechazado',
  setDoc(doc(pcAdvDb, 'pairingRequests', 'reqL2'), {
    requestUid: 'pcAdvUid999', deviceHint: 'X', status: 'pending',
    expiresAt: future(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
await no('L2b: create con reqCredHash malformado es rechazado',
  setDoc(doc(pcAdvDb, 'pairingRequests', 'reqL2b'),
    pairingPayload({ requestUid: 'pcAdvUid999', reqCredHash: 'no-es-hex' })));

// L3: reqCredHash se elimina al aprobar (no queda expuesto en doc aprobado)
{
  const snap = await getDoc(doc(pcAdvDb, 'pairingRequests', 'reqK1'));
  const d = snap.data() || {};
  check('L3: reqCredHash ausente tras aprobación',
    Promise.resolve('reqCredHash' in d ? Promise.reject(new Error('sigue presente')) : Promise.resolve()));
}

// L4: RESIDUAL DOCUMENTADO — dos cuentas con la MISMA credencial son
// criptográficamente indistinguibles: la aprobación cruzada es posible.
// Requiere que el atacante YA conozca la credencial de la víctima (el
// secreto raíz). No existe distinción posible en reglas puras; la
// mitigación real (unicidad global) requiere Cloud Functions.
const SAME_CRED_OWNER = 'ownerUidMismaCred';
const SAME_CRED_SALT = randomBytes(16).toString('hex');
const SAME_CRED_HASH = pbkdf2Sync(
  LINK_CREDENTIAL, Buffer.from(SAME_CRED_SALT, 'hex'), 310000, 32, 'sha256').toString('hex');
await env.withSecurityRulesDisabled(async (ctx) => {
  const t = Timestamp.fromMillis(Date.now() - 60_000);
  await setDoc(doc(ctx.firestore(), 'users', SAME_CRED_OWNER, 'security', 'main'), {
    ownerId: SAME_CRED_OWNER, lockEnabled: false, lockSalt: '', lockHash: '',
    linkSalt: SAME_CRED_SALT, linkHash: SAME_CRED_HASH, linkBindHash: LINK_BIND,
    createdAt: t, updatedAt: t,
  });
});
const sameCredDb = env.authenticatedContext(SAME_CRED_OWNER, { email_verified: true }).firestore();
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqL4'),
  pairingPayload({ requestUid: 'pcAdvUid999' })); // reqCredHash = LINK_BIND
await ok('L4: RESIDUAL - cuenta con credencial IDÉNTICA puede aprobar (documentado)',
  updateDoc(doc(sameCredDb, 'pairingRequests', 'reqL4'), {
    status: 'approved', approvedBy: SAME_CRED_OWNER, confirmedLinkHash: SAME_CRED_HASH,
    confirmedBindHash: LINK_BIND, reqCredHash: deleteField(), updatedAt: serverTimestamp(),
  }));
{
  const snap = await getDoc(doc(pcAdvDb, 'pairingRequests', 'reqL4'));
  check('L4b: la PC quedó ligada a la cuenta de credencial idéntica (no al OWNER)',
    Promise.resolve(snap.data()?.approvedBy === SAME_CRED_OWNER
      ? Promise.resolve()
      : Promise.reject(new Error(`approvedBy=${snap.data()?.approvedBy}`))));
}

// L5: self-unlink desde la PC — solo su PROPIO device doc
await ok('L5: PC elimina su propio linkedDevice (self-unlink)',
  deleteDoc(doc(pcDb, 'users', OWNER, 'linkedDevices', PC_UID)));
await no('L5b: PC ajena NO puede eliminar el device de otra PC',
  deleteDoc(doc(pc2Db, 'users', ATTACKER, 'linkedDevices', 'pcAdvUid999')));
await no('L5c: PC ya desvinculada NO lee datos del OWNER',
  getDoc(doc(pcDb, 'users', OWNER, 'clients', 'client1')));

// L6: limpieza de solicitudes rechazadas — la PC borra su propio doc
// 'rejected' (eliminando confirmedLinkHash del doc terminal). Las
// aprobadas/consumidas NO pueden borrarse (protege finalizeDeviceLink).
await setDoc(doc(pcAdvDb, 'pairingRequests', 'reqL6'),
  pairingPayload({ requestUid: 'pcAdvUid999' }));
await updateDoc(doc(ownerDb, 'pairingRequests', 'reqL6'), {
  status: 'rejected', confirmedLinkHash: LINK_HASH,
  reqCredHash: deleteField(), updatedAt: serverTimestamp(),
});
await no('L6: PC ajena NO puede borrar rejected ajena',
  deleteDoc(doc(pc2Db, 'pairingRequests', 'reqL6')));
await ok('L6b: PC dueña SÍ borra su rejected (limpieza de confirmedLinkHash)',
  deleteDoc(doc(pcAdvDb, 'pairingRequests', 'reqL6')));
await no('L6c: doc rejected ya no existe',
  getDoc(doc(pcAdvDb, 'pairingRequests', 'reqL6')));
await no('L6d: PC NO puede borrar solicitud approved (protege el finalize)',
  deleteDoc(doc(pcAdvDb, 'pairingRequests', 'reqK1'))); // approved, no consumida
await no('L6e: PC NO puede borrar solicitud consumed',
  deleteDoc(doc(pcDb, 'pairingRequests', 'reqAAAA'))); // consumed en sección C

console.log(`\n========================================`);
console.log(`RESULTADO: ${passed} pasaron, ${failed} fallaron`);
await env.cleanup();
process.exit(failed === 0 ? 0 : 1);
