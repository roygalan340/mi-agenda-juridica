import { Check, Copy, KeyRound, Laptop, LogOut, MonitorSmartphone, RefreshCw, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import {
  buildLinkUrl,
  createPairingRequest,
  deleteOwnPairingRequest,
  finalizeDeviceLink,
  getDeviceHint,
  LinkedDeviceMeta,
  subscribePairingRequest,
} from '../../lib/linkedDevices';

interface LinkDeviceWaitScreenProps {
  onLinked: (meta: LinkedDeviceMeta) => void;
  onCancelSignOut: () => void;
}

export function LinkDeviceWaitScreen({ onLinked, onCancelSignOut }: LinkDeviceWaitScreenProps) {
  const [requestId, setRequestId] = useState('');
  const [deviceHint, setDeviceHint] = useState(getDeviceHint());
  const [expiresAtMs, setExpiresAtMs] = useState(0);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // The linking credential is held ONLY in React state (memory) for the
  // duration of this screen — never localStorage, IndexedDB or disk.
  const [linkCredential, setLinkCredential] = useState('');
  const [credentialReady, setCredentialReady] = useState(false);

  const createFreshRequest = useCallback(async () => {
    setGenerating(true);
    setBlocked(false);
    setStatusMessage('');
    setQrDataUrl('');
    setRequestId('');
    try {
      const next = await createPairingRequest(linkCredential);
      const url = buildLinkUrl(next.requestId);
      const dataUrl = await QRCode.toDataURL(url, {
        width: 240,
        margin: 2,
        color: {
          dark: '#10233F',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'M',
      });
      setRequestId(next.requestId);
      setDeviceHint(next.deviceHint);
      setExpiresAtMs(next.expiresAtMs);
      setQrDataUrl(dataUrl);
      setNow(Date.now());
    } catch {
      setStatusMessage('No se pudo generar el código de vinculación. Verifica tu conexión.');
    } finally {
      setGenerating(false);
    }
  }, [linkCredential]);

  const handleStartLinking = () => {
    if (!linkCredential.trim()) {
      setStatusMessage('Escribe tu clave de vinculación para generar el código QR.');
      return;
    }
    setCredentialReady(true);
    void createFreshRequest();
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Watch the pairing request: when the phone approves, finalize the link.
  useEffect(() => {
    if (!requestId) return;
    const unsub = subscribePairingRequest(
      requestId,
      (record) => {
        if (!record) {
          setBlocked(true);
          setStatusMessage('La solicitud de vinculación ya no existe.');
          return;
        }
        if (record.status === 'rejected') {
          setBlocked(true);
          setStatusMessage('La vinculación fue rechazada desde tu celular.');
          // Atomically remove the rejected doc: it still holds the
          // approver's confirmedLinkHash, a credential-equivalent that
          // should not stay readable by this PC.
          void deleteOwnPairingRequest(requestId).catch(() => undefined);
          return;
        }
        if (record.status === 'cancelled' || record.status === 'consumed') {
          setBlocked(true);
          setStatusMessage('Esta solicitud de vinculación ya no está disponible.');
          return;
        }
        if (record.status === 'approved' && !finalizing) {
          setFinalizing(true);
          void finalizeDeviceLink(requestId)
            .then((meta) => onLinked(meta))
            .catch(() => {
              setFinalizing(false);
              setBlocked(true);
              setStatusMessage(
                'La computadora fue autorizada pero no se pudo completar la vinculación. Intenta de nuevo.',
              );
            });
        }
      },
      () => {
        setStatusMessage('Error al esperar la autorización del celular. Reintenta generando un nuevo QR.');
      },
    );
    return unsub;
  }, [requestId, finalizing, onLinked]);

  const remainingSeconds = expiresAtMs ? Math.max(0, Math.ceil((expiresAtMs - now) / 1000)) : 0;
  const expired = Boolean(expiresAtMs && remainingSeconds === 0);

  const handleCopyLink = async () => {
    if (!requestId) return;
    try {
      await navigator.clipboard.writeText(buildLinkUrl(requestId));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMessage('No se pudo copiar el enlace automáticamente.');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#10233F] p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-xl border border-white/10 bg-white p-6 shadow-2xl sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#E4D5B5] bg-[#FBF8F1] text-[#8D6E2E]">
              <MonitorSmartphone className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-editorial text-2xl font-semibold text-[#10233F] sm:text-3xl">
                Vincula esta computadora
              </h1>
              <p className="text-xs text-[#5A6779]">{deviceHint}</p>
            </div>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#5A6779]">
          Escribe tu <strong>clave de vinculación</strong> (la misma que configuraste en tu celular
          en Ajustes → Seguridad), genera el código QR y escanéalo con la cámara de tu celular para
          autorizar el acceso desde{' '}
          <strong>Mi Agenda Jurídica → Configuración → Dispositivos vinculados</strong>. Una vez
          autorizada, esta PC mostrará tu agenda completa y quedará vinculada de forma permanente.
        </p>

        {/* Linking credential: memory-only, required to create the request */}
        <div className="mt-4 rounded-xl border border-[#E2E7EE] bg-[#FBF8F1]/60 p-4">
          <label className="block text-xs font-medium text-[#2E3B4E]">
            Clave de vinculación de tu cuenta
          </label>
          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
            <input
              type="password"
              autoComplete="off"
              value={linkCredential}
              onChange={(e) => setLinkCredential(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && credentialReady) void createFreshRequest();
              }}
              placeholder="Tu clave de vinculación"
              disabled={generating || finalizing || (credentialReady && Boolean(requestId) && !expired && !blocked)}
              className="w-full rounded-lg border border-[#D8DFE8] px-3 py-2.5 text-sm focus:border-[#10233F] focus:outline-none disabled:bg-[#F3F5F9]"
            />
            {!credentialReady || expired || blocked ? (
              <button
                type="button"
                disabled={generating || finalizing || !linkCredential.trim()}
                onClick={handleStartLinking}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {generating ? 'Generando...' : 'Generar QR'}
              </button>
            ) : null}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-[#7B8797]">
            La clave se usa solo para crear esta solicitud y no se guarda en esta computadora. Si te
            equivocaste, la aprobación fallará en tu celular.
          </p>
        </div>

        {/* QR area */}
        <div className="mt-5 flex flex-col items-center rounded-xl border border-[#E2E7EE] bg-[#FBF8F1]/50 p-5">
          {!credentialReady ? (
            <div className="flex h-[200px] w-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-[#D8DFE8] bg-white p-4 text-center">
              <KeyRound className="h-6 w-6 text-[#B9C2CF]" />
              <p className="mt-2 text-xs text-[#7B8797]">
                Ingresa tu clave de vinculación para generar el código QR.
              </p>
            </div>
          ) : generating || finalizing ? (
            <div className="flex h-[200px] w-[200px] items-center justify-center rounded-lg border border-[#E2E7EE] bg-white text-xs text-[#7B8797]">
              {finalizing ? 'Finalizando vinculación...' : 'Generando código seguro...'}
            </div>
          ) : qrDataUrl && !expired && !blocked ? (
            <img
              src={qrDataUrl}
              alt="Código QR de vinculación de dispositivo"
              className="h-[200px] w-[200px] rounded-lg border border-[#E2E7EE] bg-white p-1.5 shadow-sm"
            />
          ) : (
            <div className="flex h-[200px] w-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-[#D8DFE8] bg-white p-4 text-center">
              <p className="text-xs font-medium text-[#991B1B]">
                {blocked ? 'Solicitud no disponible' : 'Código expirado'}
              </p>
              <button
                type="button"
                onClick={() => void createFreshRequest()}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#10233F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1A3358]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Generar nuevo QR
              </button>
            </div>
          )}

          {!blocked && (
            <div className="mt-4 text-center">
              {!expired && (
                <p className="text-xs text-[#5A6779]">
                  Vence en{' '}
                  <span className="font-mono font-medium tabular-nums">
                    {Math.floor(remainingSeconds / 60)}:
                    {String(remainingSeconds % 60).padStart(2, '0')}
                  </span>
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
            disabled={!requestId || expired || blocked}
            onClick={() => void handleCopyLink()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9] disabled:opacity-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Enlace copiado' : 'Copiar enlace de vinculación'}
          </button>

          <button
            type="button"
            disabled={generating || finalizing}
            onClick={() => void createFreshRequest()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#5A6779] hover:text-[#10233F] disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Renovar QR
          </button>
        </div>

        <div className="mt-5 flex items-start gap-2.5 border-t border-[#E2E7EE] pt-4 text-[11px] leading-relaxed text-[#5A6779]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8D6E2E]" />
          <span>
            Este QR caduca en 2 minutos y sirve una sola vez. No contiene tu contraseña ni datos de
            tu agenda. Puedes desvincular esta PC cuando quieras desde tu celular en{' '}
            <strong>Configuración → Dispositivos vinculados</strong>.
          </span>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={onCancelSignOut}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#5A6779] hover:text-[#B91C1C]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Cancelar
          </button>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#7B8797]">
            <Laptop className="h-3.5 w-3.5" />
            También funciona en la app de escritorio
          </span>
        </div>
      </div>
    </div>
  );
}
