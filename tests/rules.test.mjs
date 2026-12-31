// Firestore Security Rules tests — run with:
//   firebase emulators:exec --only firestore,auth "node tests/rules.test.mjs"
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { createHash } from 'node:crypto';

const PROJECT_ID = 'demo-mi-agenda-juridica';
const OWNER = 'ownerUid1';
const OTHER_OWNER = 'ownerUid2';
const ATTACKER = 'attackerUid';
const PC_UID = 'pcAnonUid123';
const CODE = '483920';
const CODE_HASH = createHash('sha256').update(CODE).digest('hex');
const WRONG_HASH = createHash('sha256').update('000000').digest('hex');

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
    codeHash: CODE_HASH,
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

// Verificar que el doc NO contiene el código en claro
{
  const snap = await getDoc(doc(pcDb, 'pairingRequests', 'reqAAAA'));
  const data = snap.data();
  const leaked = 'code' in data && data.code === CODE;
  check('El doc NO contiene el código de 6 dígitos en claro', Promise.resolve(leaked ? Promise.reject(new Error('code expuesto')) : Promise.resolve()));
}

console.log('\n== B. Aprobación ==');
await no('Aprobación con hash incorrecto es rechazada',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, confirmedCodeHash: WRONG_HASH, updatedAt: serverTimestamp(),
  }));
await no('Atacante verificado NO puede aprobar (hash incorrecto)',
  updateDoc(doc(attackerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: ATTACKER, confirmedCodeHash: WRONG_HASH, updatedAt: serverTimestamp(),
  }));
await no('Aprobación sin confirmedCodeHash es rechazada',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, updatedAt: serverTimestamp(),
  }));
await ok('Propietario aprueba con el hash correcto',
  updateDoc(doc(ownerDb, 'pairingRequests', 'reqAAAA'), {
    status: 'approved', approvedBy: OWNER, confirmedCodeHash: CODE_HASH, updatedAt: serverTimestamp(),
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
await ok('PC consume su solicitud aprobada',
  updateDoc(doc(pcDb, 'pairingRequests', 'reqAAAA'), {
    status: 'consumed', updatedAt: serverTimestamp(),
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
    status: 'approved', approvedBy: OWNER, confirmedCodeHash: CODE_HASH, updatedAt: serverTimestamp(),
  }));

console.log('\n== D. Creación del dispositivo vinculado ==');
// reqB: pairing aprobado pero aún no consumido -> creación permitida
await setDoc(doc(pcDb, 'pairingRequests', 'reqBBBB'), pairingPayload());
await updateDoc(doc(ownerDb, 'pairingRequests', 'reqBBBB'), {
  status: 'approved', approvedBy: OWNER, confirmedCodeHash: CODE_HASH, updatedAt: serverTimestamp(),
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
  status: 'approved', approvedBy: OWNER, confirmedCodeHash: CODE_HASH, updatedAt: serverTimestamp(),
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

console.log(`\n========================================`);
console.log(`RESULTADO: ${passed} pasaron, ${failed} fallaron`);
await env.cleanup();
process.exit(failed === 0 ? 0 : 1);
