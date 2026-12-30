import { Check, Copy, LogOut, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import {
  buildApprovalUrl,
  computeApprovalProof,
  constantTimeEqual,
  createTempSessionRequest,
  formatCodeWithSpace,
  PendingTempKeyMaterial,
  subscribeTempSession,
  TempDurationMinutes,
} from '../../lib/tempSession';

interface TempKeyWaitScreenProps {
  uid: string;
  userEmail?: string | null;
  onApproved: (sessionId: string, sessionExpiresAtMs: number) => void;
  onCancelSignOut: () => void;
}

export function TempKeyWaitScreen({
  uid,
  userEmail,
  onApproved,
  onCancelSignOut,
}: TempKeyWaitScreenProps) {
  const [durationMinutes, setDurationMinutes] = useState<TempDurationMinutes>(30);
  const [material, setMaterial] = useState<PendingTempKeyMaterial | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [rejected, setRejected] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const createFreshKey = useCallback(
    async (minutes: TempDurationMinutes) => {
      setGenerating(true);
      setRejected(false);
      setStatusMessage('');
      setQrDataUrl('');
      try {
        const next = await createTempSessionRequest(uid, minutes);
        const url = buildApprovalUrl(next);
        const dataUrl = await QRCode.toDataURL(url, {
          width: 240,
          margin: 2,
          color: {
            dark: '#10233F',
            light: '#FFFFFF',
          },
          errorCorrectionLevel: 'M',
        });
        setMaterial(next);
        setQrDataUrl(dataUrl);
        setNow(Date.now());
      } catch {
        setStatusMessage('No se pudo generar la llave temporal. Verifica tu conexión.');
      } finally {
        setGenerating(false);
      }
    },
    [uid],
  );

  useEffect(() => {
    void createFreshKey(30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Listen to this single temporary session document for mobile approval
  useEffect(() => {
    if (!material) return;
    const unsub = subscribeTempSession(
      uid,
      material.sessionId,
      (record) => {
        if (!record) return;
        if (record.status === 'rejected' || record.status === 'revoked') {
          setRejected(true);
          setStatusMessage(
            record.status === 'rejected'
              ? 'La solicitud fue rechazada desde tu celular.'
              : 'Esta llave fue revocada.',
          );
          return;
        }
        if (record.status === 'approved' && record.approvalProof) {
          void computeApprovalProof(material.sessionId, material.rawKey).then((expected) => {
            if (!constantTimeEqual(expected, record.approvalProof || '')) {
              setRejected(true);
              setStatusMessage('La firma de la llave no coincide. Acceso bloqueado por seguridad.');
              return;
            }
            const expMs =
              record.sessionExpiresAt?.toMillis?.() ??
              Date.now() + material.durationMinutes * 60 * 1000;
            if (expMs <= Date.now()) {
              setRejected(true);
              setStatusMessage('La sesión temporal ya venció. Genera una nueva llave.');
              return;
            }
            onApproved(material.sessionId, expMs);
          });
        }
      },
      () => {
        setStatusMessage('Error al esperar autorización. Reintenta generando una nueva llave.');
      },
    );
    return unsub;
  }, [uid, material, onApproved]);

  const remainingSeconds = material
    ? Math.max(0, Math.ceil((material.expiresAtMs - now) / 1000))
    : 0;
  const expired = Boolean(material && remainingSeconds === 0);

  const handleCopyLink = async () => {
    if (!material) return;
    try {
      await navigator.clipboard.writeText(buildApprovalUrl(material));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMessage('No se pudo copiar el enlace automáticamente.');
    }
  };

  const handleDurationChange = (minutes: TempDurationMinutes) => {
    setDurationMinutes(minutes);
    void createFreshKey(minutes);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#10233F] p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-xl border border-white/10 bg-white p-6 shadow-2xl sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#E4D5B5] bg-[#FBF8F1] text-[#8D6E2E]">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-editorial text-2xl font-semibold text-[#10233F] sm:text-3xl">
                Llave del celular requerida
              </h1>
              <p className="text-xs text-[#5A6779]">{userEmail || 'Cuenta verificada'}</p>
            </div>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#5A6779]">
          Tus expedientes aún no se han cargado en esta computadora. Escanea este código QR desde tu
          celular para autorizar el ingreso temporal.
        </p>

        {/* Session duration selector */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E7EE] bg-[#F6F7F9] px-3 py-2">
          <span className="text-xs font-medium text-[#2E3B4E]">Duración del acceso:</span>
          <div className="inline-flex rounded-md border border-[#D8DFE8] bg-white p-0.5">
            {([15, 30, 60] as TempDurationMinutes[]).map((min) => (
              <button
                key={min}
                type="button"
                disabled={generating}
                onClick={() => handleDurationChange(min)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  durationMinutes === min
                    ? 'bg-[#10233F] text-white'
                    : 'text-[#5A6779] hover:text-[#10233F]'
                }`}
              >
                {min} min
              </button>
            ))}
          </div>
        </div>

        {/* QR & Code area */}
        <div className="mt-5 flex flex-col items-center rounded-xl border border-[#E2E7EE] bg-[#FBF8F1]/50 p-5">
          {generating ? (
            <div className="flex h-[200px] w-[200px] items-center justify-center rounded-lg border border-[#E2E7EE] bg-white text-xs text-[#7B8797]">
              Generando llave segura...
            </div>
          ) : qrDataUrl && !expired && !rejected ? (
            <img
              src={qrDataUrl}
              alt="Código QR de autorización temporal"
              className="h-[200px] w-[200px] rounded-lg border border-[#E2E7EE] bg-white p-1.5 shadow-sm"
            />
          ) : (
            <div className="flex h-[200px] w-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-[#D8DFE8] bg-white p-4 text-center">
              <p className="text-xs font-medium text-[#991B1B]">
                {rejected ? 'Solicitud bloqueada' : 'Llave expirada'}
              </p>
              <button
                type="button"
                onClick={() => void createFreshKey(durationMinutes)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#10233F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1A3358]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Generar nueva
              </button>
            </div>
          )}

          {material && (
            <div className="mt-4 text-center">
              <p className="text-[11px] font-medium text-[#7B8797]">
                Código de verificación para confirmar en tu celular
              </p>
              <p className="mt-0.5 font-mono text-2xl font-semibold tracking-widest text-[#10233F] tabular-nums">
                {formatCodeWithSpace(material.code)}
              </p>
              {!expired && !rejected && (
                <p className="mt-1 text-xs text-[#5A6779]">
                  Vence en{' '}
                  <span className="font-mono font-medium tabular-nums">
                    {Math.floor(remainingSeconds / 60)}:
                    {String(remainingSeconds % 60).padStart(2, '0')}
                  </span>{' '}
                  · {material.deviceHint}
                </p>
              )}
            </div>
          )}

          {statusMessage && (
            <p className="mt-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-center text-xs font-medium text-[#991B1B]">
              {statusMessage}
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={!material || expired || rejected}
            onClick={() => void handleCopyLink()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9] disabled:opacity-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Enlace copiado' : 'Copiar enlace de llave'}
          </button>

          <button
            type="button"
            disabled={generating}
            onClick={() => void createFreshKey(durationMinutes)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#5A6779] hover:text-[#10233F] disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Renovar QR
          </button>
        </div>

        <div className="mt-5 flex items-start gap-2.5 border-t border-[#E2E7EE] pt-4 text-[11px] leading-relaxed text-[#5A6779]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8D6E2E]" />
          <span>
            Al cerrar esta pestaña la sesión temporal desaparece por completo. También puedes
            revocarla en cualquier momento desde tu celular en <strong>Configuración</strong>.
          </span>
        </div>

        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={onCancelSignOut}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#5A6779] hover:text-[#B91C1C]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Cancelar y cerrar sesión en esta PC
          </button>
        </div>
      </div>
    </div>
  );
}
