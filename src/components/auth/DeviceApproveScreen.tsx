import { CheckCircle2, Fingerprint, Lock, MonitorSmartphone, ShieldAlert, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { hasBiometricCredential, verifyBiometricUnlock } from '../../lib/biometrics';
import { verifyPersonalPassword } from '../../lib/crypto';
import { computeLinkBindHash, computeLinkCredentialHash } from '../../lib/firestoreService';
import {
  approvePairingRequest,
  getPairingRequest,
  ParsedLinkParams,
  PairingRequestRecord,
  rejectPairingRequest,
} from '../../lib/linkedDevices';
import { UserProfile } from '../../types';

interface DeviceApproveScreenProps {
  uid: string;
  userEmail?: string | null;
  profile: UserProfile | null;
  params: ParsedLinkParams;
  onDone: () => void;
}

export function DeviceApproveScreen({
  uid,
  userEmail,
  profile,
  params,
  onDone,
}: DeviceApproveScreenProps) {
  const [record, setRecord] = useState<PairingRequestRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [validRequest, setValidRequest] = useState(false);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<'approved' | 'rejected' | null>(null);
  const [password, setPassword] = useState('');
  const [linkCredential, setLinkCredential] = useState('');

  const bioEnrolled = hasBiometricCredential(uid);
  const lockEnabled = Boolean(profile?.lockEnabled && profile?.lockHash && profile?.lockSalt);

  useEffect(() => {
    let active = true;
    const inspect = async () => {
      setLoading(true);
      setError('');
      try {
        const fetched = await getPairingRequest(params.requestId);
        if (!active) return;
        if (!fetched) {
          setError('No se encontró la solicitud o ya fue eliminada.');
          return;
        }
        setRecord(fetched);
        if (fetched.status !== 'pending') {
          setError('Esta solicitud ya fue utilizada, rechazada o cancelada.');
          return;
        }
        const expMs = fetched.expiresAt?.toMillis?.() ?? 0;
        if (expMs <= Date.now()) {
          setError('El código QR ya venció. Genera uno nuevo en la PC.');
          return;
        }
        setValidRequest(true);
      } catch {
        if (active) setError('No se pudo verificar la solicitud en la nube.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void inspect();
    return () => {
      active = false;
    };
  }, [params.requestId]);

  // Computes the confirmedLinkHash submitted to Firestore after checking
  // the typed credential against the owner's own security doc locally.
  const resolveLinkHash = async (): Promise<string | null> => {
    if (!linkCredential.trim()) {
      setError('Escribe tu clave de vinculación para autorizar.');
      return null;
    }
    const hash = await computeLinkCredentialHash(uid, linkCredential);
    if (!hash) {
      setError(
        'La clave de vinculación no coincide. Si no la recuerdas, configúrala en Ajustes → Seguridad.',
      );
      return null;
    }
    return hash;
  };

  const handleApprove = async (useBiometric: boolean) => {
    setWorking(true);
    setError('');
    try {
      // Confirm owner identity on this phone before linking the remote PC
      if (useBiometric && bioEnrolled) {
        const bioRes = await verifyBiometricUnlock(uid);
        if (!bioRes.ok) {
          setError(bioRes.error || 'No se pudo confirmar tu huella dactilar.');
          return;
        }
      } else if (lockEnabled && profile?.lockSalt && profile?.lockHash) {
        if (!password.trim()) {
          setError('Escribe tu contraseña personal para autorizar la PC.');
          return;
        }
        const ok = await verifyPersonalPassword(password, profile.lockSalt, profile.lockHash);
        if (!ok) {
          setPassword('');
          setError('La contraseña personal no coincide.');
          return;
        }
      }

      const linkHash = await resolveLinkHash();
      if (!linkHash) return;
      // Deterministic bind tag: must equal the reqCredHash the PC committed
      // when creating this request — Firestore rules verify the three-way
      // equality, so a mismatched credential can never approve this PC.
      const bindHash = await computeLinkBindHash(linkCredential);

      const res = await approvePairingRequest(params.requestId, linkHash, bindHash);
      if (!res.ok) {
        setError(res.error || 'No se pudo autorizar la computadora.');
        return;
      }
      setPassword('');
      setLinkCredential('');
      setResult('approved');
    } catch {
      setError('No se pudo completar la autorización. Verifica tu conexión e intenta de nuevo.');
    } finally {
      setWorking(false);
    }
  };

  const handleReject = async () => {
    setWorking(true);
    setError('');
    try {
      const linkHash = await resolveLinkHash();
      if (!linkHash) return;
      await rejectPairingRequest(params.requestId, linkHash);
      setResult('rejected');
    } catch {
      setError('No se pudo rechazar la solicitud.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#10233F] p-5">
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-white p-7 shadow-2xl">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#E4D5B5] bg-[#FBF8F1] text-[#8D6E2E]">
          {result === 'approved' ? (
            <CheckCircle2 className="h-5 w-5 text-[#15803D]" />
          ) : result === 'rejected' ? (
            <XCircle className="h-5 w-5 text-[#B91C1C]" />
          ) : (
            <MonitorSmartphone className="h-5 w-5" />
          )}
        </div>

        {loading ? (
          <div className="mt-5">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Verificando solicitud...
            </h1>
            <p className="mt-2 text-sm text-[#5A6779]">
              Comprobando la autenticidad de la vinculación desde la computadora.
            </p>
          </div>
        ) : result === 'approved' ? (
          <div className="mt-5 space-y-4">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Computadora vinculada
            </h1>
            <p className="text-sm leading-relaxed text-[#5A6779]">
              La PC ya puede abrir tu agenda completa y queda registrada en{' '}
              <strong>Configuración → Dispositivos vinculados</strong>, donde podrás desconectarla
              cuando quieras.
            </p>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358]"
            >
              Volver a mi agenda
            </button>
          </div>
        ) : result === 'rejected' ? (
          <div className="mt-5 space-y-4">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Solicitud rechazada
            </h1>
            <p className="text-sm leading-relaxed text-[#5A6779]">
              La computadora quedó bloqueada y no recibirá acceso a tu agenda.
            </p>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358]"
            >
              Volver a mi agenda
            </button>
          </div>
        ) : !validRequest ? (
          <div className="mt-5 space-y-4">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Solicitud no válida
            </h1>
            <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error || 'No se pudo validar esta solicitud.'}</span>
            </div>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358]"
            >
              Ir a mi agenda
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Autorizar esta computadora
            </h1>
            <p className="text-sm leading-relaxed text-[#5A6779]">
              Se vinculará una computadora a tu cuenta de Mi Agenda Jurídica. La PC podrá ver y
              editar tu agenda completa hasta que la desconectes.
            </p>

            <div className="rounded-xl border border-[#E2E7EE] bg-[#FBF8F1]/60 p-4">
              <dl className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="font-medium text-[#7B8797]">Cuenta que autorizará</dt>
                  <dd className="truncate font-semibold text-[#10233F]">
                    {userEmail || profile?.lawyerName || 'Tu cuenta verificada'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="font-medium text-[#7B8797]">Dispositivo que solicita acceso</dt>
                  <dd className="truncate font-semibold text-[#10233F]">
                    {record?.deviceHint || 'Computadora'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#92400E]">
              <strong>Verifica antes de autorizar:</strong> autoriza únicamente si reconoces esta
              computadora y estás en tu propio celular. Se pedirá tu clave de vinculación — nunca la
              compartas ni la escribas en una PC que no sea la tuya.
            </div>

            <div>
              <label className="block text-xs font-medium text-[#2E3B4E]">
                Clave de vinculación de tu cuenta
              </label>
              <input
                type="password"
                autoComplete="off"
                value={linkCredential}
                onChange={(e) => setLinkCredential(e.target.value)}
                placeholder="Tu clave de vinculación"
                className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2.5 text-sm focus:border-[#10233F] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-[#7B8797]">
                Es la clave independiente que configuraste en Ajustes → Seguridad para autorizar
                computadoras. No es tu contraseña personal de bloqueo.
              </p>
            </div>

            {lockEnabled && !bioEnrolled && (
              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Confirma con tu contraseña personal
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Tu contraseña personal"
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>
            )}

            {error && <p className="text-xs font-medium text-[#B91C1C]">{error}</p>}

            <div className="space-y-2.5 pt-1">
              {bioEnrolled ? (
                <button
                  type="button"
                  disabled={working || !linkCredential.trim()}
                  onClick={() => void handleApprove(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-60"
                >
                  <Fingerprint className="h-4 w-4 text-[#E4D5B5]" />
                  {working ? 'Autorizando...' : 'Autorizar con huella dactilar'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={working || !linkCredential.trim()}
                  onClick={() => void handleApprove(false)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-60"
                >
                  <Lock className="h-4 w-4 text-[#E4D5B5]" />
                  {working ? 'Autorizando...' : 'Autorizar esta computadora'}
                </button>
              )}

              <button
                type="button"
                disabled={working}
                onClick={() => void handleReject()}
                className="w-full rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50"
              >
                No fui yo · Rechazar vinculación
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
