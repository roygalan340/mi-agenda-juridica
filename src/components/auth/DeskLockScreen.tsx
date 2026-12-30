import { Fingerprint, Lock, LogOut, Smartphone } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import {
  getPreferredUnlockMethod,
  hasBiometricCredential,
  isBiometricAvailable,
  setPreferredUnlockMethod,
  UnlockMethod,
  verifyBiometricUnlock,
} from '../../lib/biometrics';
import { verifyPersonalPassword } from '../../lib/crypto';
import { getStoredTotpMeta, hasTotpConfigured, verifyTotpCode } from '../../lib/totp';
import { UserProfile } from '../../types';

interface DeskLockScreenProps {
  profile: UserProfile;
  onUnlock: () => void;
  onSignOut: () => void;
}

type LockTab = UnlockMethod | 'totp';

interface LockoutState {
  attempts: number;
  lockedUntil: number;
}

function readLockout(ownerId: string): LockoutState {
  try {
    const raw = localStorage.getItem(`agenda_lockout_${ownerId}`);
    if (!raw) return { attempts: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<LockoutState>;
    return {
      attempts: Number.isFinite(parsed.attempts) ? Number(parsed.attempts) : 0,
      lockedUntil: Number.isFinite(parsed.lockedUntil) ? Number(parsed.lockedUntil) : 0,
    };
  } catch {
    return { attempts: 0, lockedUntil: 0 };
  }
}

function writeLockout(ownerId: string, state: LockoutState): void {
  try {
    localStorage.setItem(`agenda_lockout_${ownerId}`, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

function clearLockout(ownerId: string): void {
  try {
    localStorage.removeItem(`agenda_lockout_${ownerId}`);
  } catch {
    // Ignore storage errors
  }
}

function getLockoutDurationMs(attempts: number): number {
  if (attempts >= 11) return 15 * 60 * 1000;
  if (attempts >= 8) return 5 * 60 * 1000;
  if (attempts >= 5) return 60 * 1000;
  return 0;
}

export function DeskLockScreen({ profile, onUnlock, onSignOut }: DeskLockScreenProps) {
  const [method, setMethod] = useState<LockTab>(() =>
    getPreferredUnlockMethod(profile.ownerId),
  );
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [bioAvailable, setBioAvailable] = useState<boolean | null>(null);
  const [bioEnrolled, setBioEnrolled] = useState(() => hasBiometricCredential(profile.ownerId));
  const [totpEnrolled, setTotpEnrolled] = useState(() => hasTotpConfigured(profile.ownerId));
  const [now, setNow] = useState(() => Date.now());
  const [lockout, setLockout] = useState<LockoutState>(() => readLockout(profile.ownerId));

  const remainingSeconds = Math.max(0, Math.ceil((lockout.lockedUntil - now) / 1000));
  const isTemporarilyLocked = remainingSeconds > 0;

  useEffect(() => {
    let active = true;
    void isBiometricAvailable().then((ok) => {
      if (active) setBioAvailable(ok);
    });
    setBioEnrolled(hasBiometricCredential(profile.ownerId));
    setTotpEnrolled(hasTotpConfigured(profile.ownerId));
    return () => {
      active = false;
    };
  }, [profile.ownerId]);

  useEffect(() => {
    if (!isTemporarilyLocked) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isTemporarilyLocked]);

  const registerFailedAttempt = (fallbackMessage: string) => {
    const nextAttempts = lockout.attempts + 1;
    const duration = getLockoutDurationMs(nextAttempts);
    const nextState: LockoutState = {
      attempts: nextAttempts,
      lockedUntil: duration > 0 ? Date.now() + duration : 0,
    };
    writeLockout(profile.ownerId, nextState);
    setLockout(nextState);
    setNow(Date.now());
    if (duration > 0) {
      setError(
        `Demasiados intentos fallidos. Espera ${Math.ceil(duration / 60000)} ${
          duration >= 120000 ? 'minutos' : 'minuto'
        } para volver a intentar.`,
      );
    } else {
      const left = Math.max(0, 5 - nextAttempts);
      setError(
        `${fallbackMessage} Te ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`} antes del bloqueo temporal.`,
      );
    }
  };

  const handleSwitchMethod = (next: LockTab) => {
    setMethod(next);
    setError('');
  };

  const handleSubmitPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (isTemporarilyLocked) return;
    if (!password.trim()) {
      setError('Ingresa tu contraseña personal.');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const ok = await verifyPersonalPassword(
        password,
        profile.lockSalt || '',
        profile.lockHash || '',
      );
      if (ok) {
        clearLockout(profile.ownerId);
        setPreferredUnlockMethod(profile.ownerId, 'password');
        setPassword('');
        onUnlock();
      } else {
        setPassword('');
        registerFailedAttempt('La contraseña no coincide.');
      }
    } finally {
      setChecking(false);
    }
  };

  const handleSubmitTotp = async (e: FormEvent) => {
    e.preventDefault();
    if (isTemporarilyLocked) return;
    const meta = getStoredTotpMeta(profile.ownerId);
    if (!meta) {
      setError('Google Authenticator no está activado en este dispositivo.');
      return;
    }
    if (totpCode.length !== 6) {
      setError('Ingresa los 6 dígitos de Google Authenticator.');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const ok = await verifyTotpCode(meta.secret, totpCode);
      if (ok) {
        clearLockout(profile.ownerId);
        setTotpCode('');
        onUnlock();
      } else {
        setTotpCode('');
        registerFailedAttempt('El código de Google Authenticator no coincide.');
      }
    } finally {
      setChecking(false);
    }
  };

  const handleBiometricUnlock = async () => {
    if (isTemporarilyLocked || checking) return;
    setChecking(true);
    setError('');
    try {
      const res = await verifyBiometricUnlock(profile.ownerId);
      if (res.ok) {
        clearLockout(profile.ownerId);
        setPreferredUnlockMethod(profile.ownerId, 'biometric');
        onUnlock();
      } else if (res.cancelled) {
        setError(res.error || 'Verificación cancelada. Puedes usar tu contraseña personal.');
      } else {
        registerFailedAttempt(res.error || 'No se pudo verificar la huella dactilar.');
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#10233F] p-6">
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-white p-8 shadow-2xl">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#E4D5B5] bg-[#FBF8F1] text-[#8D6E2E]">
          {method === 'biometric' ? (
            <Fingerprint className="h-5 w-5" />
          ) : method === 'totp' ? (
            <Smartphone className="h-5 w-5" />
          ) : (
            <Lock className="h-5 w-5" />
          )}
        </div>
        <h1 className="font-editorial mt-5 text-3xl font-semibold text-[#10233F]">
          Despacho bloqueado
        </h1>
        <p className="mt-2 text-sm text-[#5A6779]">
          {profile.title ? `${profile.title} ` : ''}
          {profile.lawyerName}, elige cómo deseas ingresar a tu agenda.
        </p>

        {/* Method switcher: password / fingerprint / optional Google Authenticator */}
        <div
          role="tablist"
          aria-label="Método de desbloqueo"
          className={`mt-5 grid gap-1 rounded-lg border border-[#E2E7EE] bg-[#F3F5F9] p-1 ${
            totpEnrolled ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={method === 'password'}
            onClick={() => handleSwitchMethod('password')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-[11px] font-medium transition-colors sm:text-xs ${
              method === 'password'
                ? 'bg-white text-[#10233F] shadow-sm'
                : 'text-[#5A6779] hover:text-[#10233F]'
            }`}
          >
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Contraseña</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={method === 'biometric'}
            onClick={() => handleSwitchMethod('biometric')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-[11px] font-medium transition-colors sm:text-xs ${
              method === 'biometric'
                ? 'bg-white text-[#10233F] shadow-sm'
                : 'text-[#5A6779] hover:text-[#10233F]'
            }`}
          >
            <Fingerprint className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Huella</span>
          </button>
          {totpEnrolled && (
            <button
              type="button"
              role="tab"
              aria-selected={method === 'totp'}
              onClick={() => handleSwitchMethod('totp')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-[11px] font-medium transition-colors sm:text-xs ${
                method === 'totp'
                  ? 'bg-white text-[#10233F] shadow-sm'
                  : 'text-[#5A6779] hover:text-[#10233F]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Google Auth</span>
            </button>
          )}
        </div>

        {method === 'password' ? (
          <form onSubmit={handleSubmitPassword} className="mt-5 space-y-4">
            <div>
              <label htmlFor="desk-password" className="block text-xs font-medium text-[#2E3B4E]">
                Contraseña personal
              </label>
              <input
                id="desk-password"
                type="password"
                autoFocus
                disabled={isTemporarilyLocked || checking}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Escribe tu contraseña"
                className="mt-1.5 w-full rounded-lg border border-[#D8DFE8] bg-white px-3.5 py-2.5 text-sm text-[#0F1B2D] focus:border-[#10233F] focus:outline-none focus:ring-2 focus:ring-[#10233F]/15 disabled:bg-[#F3F5F9] disabled:text-[#7B8797]"
              />
            </div>

            {isTemporarilyLocked && (
              <p className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                Acceso pausado por seguridad. Vuelve a intentar en{' '}
                <span className="font-mono tabular-nums">{remainingSeconds}</span> segundos.
              </p>
            )}

            {!isTemporarilyLocked && error && (
              <p className="text-xs font-medium text-[#B91C1C]">{error}</p>
            )}

            <button
              type="submit"
              disabled={checking || isTemporarilyLocked}
              className="w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3358] disabled:opacity-60"
            >
              {checking ? 'Verificando...' : 'Desbloquear agenda'}
            </button>
          </form>
        ) : method === 'totp' ? (
          <form onSubmit={handleSubmitTotp} className="mt-5 space-y-4">
            <div>
              <label htmlFor="desk-totp" className="block text-xs font-medium text-[#2E3B4E]">
                Código de 6 dígitos (Google Authenticator)
              </label>
              <input
                id="desk-totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                disabled={isTemporarilyLocked || checking}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="mt-1.5 w-full rounded-lg border border-[#D8DFE8] bg-white px-3.5 py-2.5 text-center font-mono text-2xl font-semibold tracking-[0.35em] text-[#10233F] tabular-nums focus:border-[#10233F] focus:outline-none disabled:bg-[#F3F5F9] disabled:text-[#7B8797]"
              />
            </div>

            {isTemporarilyLocked && (
              <p className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                Acceso pausado por seguridad. Vuelve a intentar en{' '}
                <span className="font-mono tabular-nums">{remainingSeconds}</span> segundos.
              </p>
            )}

            {!isTemporarilyLocked && error && (
              <p className="text-xs font-medium text-[#B91C1C]">{error}</p>
            )}

            <button
              type="submit"
              disabled={checking || isTemporarilyLocked || totpCode.length !== 6}
              className="w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3358] disabled:opacity-60"
            >
              {checking ? 'Verificando...' : 'Desbloquear con código'}
            </button>
          </form>
        ) : (
          <div className="mt-5 space-y-4">
            {isTemporarilyLocked && (
              <p className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                Acceso pausado por seguridad. Vuelve a intentar en{' '}
                <span className="font-mono tabular-nums">{remainingSeconds}</span> segundos.
              </p>
            )}

            {bioEnrolled && bioAvailable !== false ? (
              <div className="rounded-xl border border-[#E2E7EE] bg-[#FBF8F1]/60 p-5 text-center">
                <button
                  type="button"
                  onClick={handleBiometricUnlock}
                  disabled={checking || isTemporarilyLocked}
                  className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#D4BC8B] bg-white text-[#8D6E2E] shadow-sm transition-transform hover:scale-105 hover:bg-[#FBF8F1] disabled:opacity-50"
                  aria-label="Desbloquear con huella dactilar"
                >
                  <Fingerprint className="h-8 w-8" />
                </button>
                <p className="mt-3 text-sm font-medium text-[#10233F]">
                  {checking ? 'Esperando tu huella...' : 'Toca para verificar tu huella'}
                </p>
                <p className="mt-1 text-xs text-[#5A6779]">
                  Se usará el lector biométrico de este dispositivo.
                </p>
                <button
                  type="button"
                  onClick={handleBiometricUnlock}
                  disabled={checking || isTemporarilyLocked}
                  className="mt-4 w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3358] disabled:opacity-60"
                >
                  {checking ? 'Verificando...' : 'Desbloquear con huella'}
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-[#E2E7EE] bg-[#F6F7F9] p-5 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#D8DFE8] bg-white text-[#7B8797]">
                  <Fingerprint className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-medium text-[#10233F]">
                  {bioAvailable === false
                    ? 'Huella no disponible en este navegador'
                    : 'Huella aún no activada en este dispositivo'}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5A6779]">
                  {bioAvailable === false
                    ? 'Este equipo o navegador no ofrece lector biométrico. Ingresa con tu contraseña personal.'
                    : 'Ingresa primero con tu contraseña y activa la huella dactilar desde Configuración y seguridad.'}
                </p>
                <button
                  type="button"
                  onClick={() => handleSwitchMethod('password')}
                  className="mt-4 w-full rounded-lg border border-[#D8DFE8] bg-white px-4 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
                >
                  Usar contraseña personal
                </button>
              </div>
            )}

            {!isTemporarilyLocked && error && (
              <p className="text-xs font-medium text-[#B91C1C]">{error}</p>
            )}
          </div>
        )}

        <div className="mt-6 border-t border-[#E2E7EE] pt-4 text-center">
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#5A6779] transition-colors hover:text-[#10233F]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Cerrar sesión de esta cuenta
          </button>
        </div>
      </div>
    </div>
  );
}
