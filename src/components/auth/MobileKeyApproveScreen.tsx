import { CheckCircle2, Fingerprint, Lock, ShieldAlert, Smartphone, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { hasBiometricCredential, verifyBiometricUnlock } from '../../lib/biometrics';
import { verifyPersonalPassword } from '../../lib/crypto';
import {
  approveTempSession,
  computeChallengeHash,
  constantTimeEqual,
  formatCodeWithSpace,
  getTempSessionById,
  ParsedApprovalParams,
  rejectTempSession,
  TempSessionRecord,
} from '../../lib/tempSession';
import { UserProfile } from '../../types';

interface MobileKeyApproveScreenProps {
  uid: string;
  profile: UserProfile | null;
  params: ParsedApprovalParams;
  onDone: () => void;
}

export function MobileKeyApproveScreen({
  uid,
  profile,
  params,
  onDone,
}: MobileKeyApproveScreenProps) {
  const [record, setRecord] = useState<TempSessionRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [validKey, setValidKey] = useState(false);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<'approved' | 'rejected' | null>(null);
  const [password, setPassword] = useState('');

  const bioEnrolled = hasBiometricCredential(uid);
  const lockEnabled = Boolean(profile?.lockEnabled && profile?.lockHash && profile?.lockSalt);

  useEffect(() => {
    let active = true;
    const inspect = async () => {
      setLoading(true);
      setError('');
      try {
        const fetched = await getTempSessionById(uid, params.sessionId);
        if (!active) return;
        if (!fetched) {
          setError('No se encontró la solicitud o ya fue eliminada.');
          return;
        }
        setRecord(fetched);
        if (fetched.status !== 'pending') {
          setError('Esta llave ya fue utilizada, rechazada o revocada.');
          return;
        }
        const expMs = fetched.expiresAt?.toMillis?.() ?? 0;
        if (expMs <= Date.now()) {
          setError('El código QR ya venció. Genera uno nuevo en la PC.');
          return;
        }
        const expectedHash = await computeChallengeHash(params.sessionId, params.rawKey);
        if (!constantTimeEqual(expectedHash, fetched.challengeHash)) {
          setError('La llave escaneada no coincide con la solicitud original.');
          return;
        }
        setValidKey(true);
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
  }, [uid, params.sessionId, params.rawKey]);

  const handleApprove = async (useBiometric: boolean) => {
    setWorking(true);
    setError('');
    try {
      // Confirm owner identity on this phone before approving the remote PC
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

      const res = await approveTempSession(uid, params.sessionId, params.rawKey);
      if (!res.ok) {
        setError(res.error || 'No se pudo autorizar el acceso.');
        return;
      }
      setPassword('');
      setResult('approved');
    } finally {
      setWorking(false);
    }
  };

  const handleReject = async () => {
    setWorking(true);
    setError('');
    try {
      await rejectTempSession(uid, params.sessionId);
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
            <Smartphone className="h-5 w-5" />
          )}
        </div>

        {loading ? (
          <div className="mt-5">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Verificando llave...
            </h1>
            <p className="mt-2 text-sm text-[#5A6779]">
              Comprobando la autenticidad de la solicitud de la PC.
            </p>
          </div>
        ) : result === 'approved' ? (
          <div className="mt-5 space-y-4">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              PC autorizada correctamente
            </h1>
            <p className="text-sm leading-relaxed text-[#5A6779]">
              La computadora ya puede acceder temporalmente por{' '}
              <strong>{record?.durationMinutes || 30} minutos</strong>. Puedes cerrar esa sesión en
              cualquier momento desde <strong>Configuración</strong>.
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
              La computadora quedó bloqueada y no recibió ningún dato de tu agenda.
            </p>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358]"
            >
              Volver a mi agenda
            </button>
          </div>
        ) : !validKey ? (
          <div className="mt-5 space-y-4">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Llave no válida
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
              Autorizar acceso temporal
            </h1>
            <p className="text-sm leading-relaxed text-[#5A6779]">
              Confirma que estás frente a esta computadora y que el código coincide antes de dar
              acceso por <strong>{record?.durationMinutes} minutos</strong>.
            </p>

            <div className="rounded-xl border border-[#E2E7EE] bg-[#FBF8F1]/60 p-4 text-center">
              <p className="text-[11px] font-medium text-[#7B8797]">Código de verificación</p>
              <p className="mt-1 font-mono text-3xl font-semibold tracking-widest text-[#10233F] tabular-nums">
                {formatCodeWithSpace(record?.code || params.code)}
              </p>
              <p className="mt-1.5 text-xs font-medium text-[#2E3B4E]">
                {record?.deviceHint || 'Computadora externa'}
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
                  disabled={working}
                  onClick={() => void handleApprove(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-60"
                >
                  <Fingerprint className="h-4 w-4 text-[#E4D5B5]" />
                  {working ? 'Autorizando...' : 'Autorizar con huella dactilar'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={working}
                  onClick={() => void handleApprove(false)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-60"
                >
                  <Lock className="h-4 w-4 text-[#E4D5B5]" />
                  {working ? 'Autorizando...' : 'Autorizar acceso temporal'}
                </button>
              )}

              <button
                type="button"
                disabled={working}
                onClick={() => void handleReject()}
                className="w-full rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50"
              >
                No fui yo · Rechazar solicitud
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
