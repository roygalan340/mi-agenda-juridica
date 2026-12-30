import { ArrowLeft, KeyRound, Lock, ShieldCheck, Smartphone, Upload } from 'lucide-react';
import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  decryptMeetingPass,
  EncryptedPassEnvelope,
  MeetingPassPayload,
  parseEnvelopeFromString,
  verifyMeetingPassTotp,
} from '../../lib/meetingPass';

interface MeetingPassUnlockScreenProps {
  initialEnvelope?: EncryptedPassEnvelope | null;
  onUnlocked: (payload: MeetingPassPayload) => void;
  onBack: () => void;
}

export function MeetingPassUnlockScreen({
  initialEnvelope,
  onUnlocked,
  onBack,
}: MeetingPassUnlockScreenProps) {
  const [envelope, setEnvelope] = useState<EncryptedPassEnvelope | null>(initialEnvelope || null);
  const [linkInput, setLinkInput] = useState('');
  const [pin, setPin] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [pendingPayload, setPendingPayload] = useState<MeetingPassPayload | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleLoadFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('El archivo de pase supera el límite de 5 MB.');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseEnvelopeFromString(text);
      if (!parsed) {
        setError('El archivo no corresponde a un pase de reunión válido.');
        return;
      }
      setError('');
      setEnvelope(parsed);
      setLinkInput('');
      setPendingPayload(null);
    } catch {
      setError('No se pudo leer el archivo seleccionado.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleLoadLink = (raw: string) => {
    setLinkInput(raw);
    if (!raw.trim()) return;
    const parsed = parseEnvelopeFromString(raw);
    if (parsed) {
      setError('');
      setEnvelope(parsed);
      setPendingPayload(null);
    }
  };

  const handleDecryptSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    let targetEnvelope = envelope;
    if (!targetEnvelope && linkInput.trim()) {
      targetEnvelope = parseEnvelopeFromString(linkInput);
      if (targetEnvelope) setEnvelope(targetEnvelope);
    }
    if (!targetEnvelope) {
      setError('Carga primero el archivo del pase o pega el enlace cifrado.');
      return;
    }

    setChecking(true);
    try {
      const res = await decryptMeetingPass(targetEnvelope, pin);
      if (!res.ok || !res.payload) {
        setError(res.error || 'No se pudo abrir el pase.');
        return;
      }
      if (res.payload.requireTotp) {
        // Second step: require live 6-digit Google Authenticator code before displaying anything
        setPendingPayload(res.payload);
        setPin('');
        return;
      }
      setPin('');
      onUnlocked(res.payload);
    } finally {
      setChecking(false);
    }
  };

  const handleVerifyTotp = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingPayload) return;
    if (pendingPayload.expiresAtMs <= Date.now()) {
      setPendingPayload(null);
      setError('Este pase de reunión ya venció. Genera uno nuevo en tu celular.');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const ok = await verifyMeetingPassTotp(pendingPayload, totpCode);
      if (!ok) {
        setTotpCode('');
        setError('El código de Google Authenticator no coincide o ya venció.');
        return;
      }
      setTotpCode('');
      onUnlocked(pendingPayload);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#10233F] p-4 sm:p-6">
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-white p-7 shadow-2xl sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#E4D5B5] bg-[#FBF8F1] text-[#8D6E2E]">
            {pendingPayload ? <Smartphone className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
          </div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A6779] hover:text-[#10233F]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver
          </button>
        </div>

        {!pendingPayload ? (
          <>
            <h1 className="font-editorial mt-5 text-3xl font-semibold text-[#10233F]">
              Pase de reunión
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5A6779]">
              Abre tu agenda en modo <strong>solo lectura</strong> sin iniciar sesión con Google ni
              dejar rastro en esta computadora.
            </p>

            <form onSubmit={handleDecryptSubmit} className="mt-6 space-y-4">
              {!envelope ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#2E3B4E]">
                      Cargar archivo del pase cifrado
                    </label>
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#B8C4D4] bg-[#F8F9FB] px-4 py-3 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
                    >
                      <Upload className="h-4 w-4 text-[#8D6E2E]" />
                      Seleccionar archivo .json del pase
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleLoadFile}
                      className="hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#2E3B4E]">
                      O pega el enlace cifrado del pase
                    </label>
                    <input
                      type="text"
                      value={linkInput}
                      onChange={(e) => handleLoadLink(e.target.value)}
                      placeholder="https://.../#pase=..."
                      className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-xs focus:border-[#10233F] focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-xs text-[#15803D]">
                  <span className="font-medium">Pase cifrado listo para abrir</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEnvelope(null);
                      setLinkInput('');
                      setError('');
                    }}
                    className="text-[11px] font-semibold underline hover:no-underline"
                  >
                    Cambiar
                  </button>
                </div>
              )}

              <div>
                <label htmlFor="pass-pin" className="block text-xs font-medium text-[#2E3B4E]">
                  Clave del pase
                </label>
                <input
                  id="pass-pin"
                  type="password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Ej: ABCD-2345"
                  className="mt-1.5 w-full rounded-lg border border-[#D8DFE8] px-3.5 py-2.5 font-mono text-sm tracking-wider text-[#0F1B2D] focus:border-[#10233F] focus:outline-none"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={checking || (!envelope && !linkInput.trim())}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-60"
              >
                <Lock className="h-4 w-4 text-[#E4D5B5]" />
                {checking ? 'Descifrando...' : 'Abrir presentación temporal'}
              </button>
            </form>
          </>
        ) : (
          <>
            <h1 className="font-editorial mt-5 text-3xl font-semibold text-[#10233F]">
              Código de Google Authenticator
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5A6779]">
              Este pase está protegido con doble verificación. Ingresa el código de 6 dígitos que
              muestra <strong>Google Authenticator</strong> en tu celular.
            </p>

            <form onSubmit={handleVerifyTotp} className="mt-6 space-y-4">
              <div>
                <label htmlFor="pass-totp" className="block text-xs font-medium text-[#2E3B4E]">
                  Código de 6 dígitos
                </label>
                <input
                  id="pass-totp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="mt-1.5 w-full rounded-lg border border-[#D8DFE8] px-3.5 py-2.5 text-center font-mono text-2xl font-semibold tracking-[0.35em] text-[#10233F] tabular-nums focus:border-[#10233F] focus:outline-none"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={checking || totpCode.length !== 6}
                className="w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-60"
              >
                {checking ? 'Verificando...' : 'Confirmar y mostrar agenda'}
              </button>
            </form>
          </>
        )}

        <div className="mt-5 flex items-start gap-2.5 border-t border-[#E2E7EE] pt-4 text-[11px] leading-relaxed text-[#5A6779]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8D6E2E]" />
          <span>
            Este pase se descifra solo en la memoria de esta pestaña. Al cerrar o vencer el tiempo,
            no queda ningún dato guardado en esta PC.
          </span>
        </div>
      </div>
    </div>
  );
}
