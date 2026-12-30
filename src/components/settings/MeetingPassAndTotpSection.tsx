import { Check, Copy, Download, KeyRound, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import QRCode from 'qrcode';
import { FormEvent, useState } from 'react';
import {
  createEncryptedMeetingPass,
  generateMeetingPin,
  PassDurationMinutes,
  PassSectionKey,
} from '../../lib/meetingPass';
import {
  buildOtpAuthUri,
  formatTotpSecretForDisplay,
  generateTotpSecret,
  getStoredTotpMeta,
  hasTotpConfigured,
  removeTotpSecret,
  saveTotpSecret,
  verifyTotpCode,
} from '../../lib/totp';
import { downloadJSON, todayISO } from '../../lib/utils';
import { WorkspaceData } from '../../types';

interface MeetingPassAndTotpSectionProps {
  uid: string;
  userEmail?: string | null;
  workspace: WorkspaceData;
  onNotify: (text: string, tone?: 'success' | 'error') => void;
}

const SECTION_OPTIONS: { key: PassSectionKey; label: string; defaultOn: boolean }[] = [
  { key: 'hearings', label: 'Agenda y audiencias', defaultOn: true },
  { key: 'deadlines', label: 'Plazos procesales', defaultOn: true },
  { key: 'cases', label: 'Expedientes', defaultOn: true },
  { key: 'proceedings', label: 'Actuaciones', defaultOn: false },
  { key: 'documents', label: 'Documentos (solo fichas)', defaultOn: false },
  { key: 'clients', label: 'Clientes', defaultOn: false },
  { key: 'notes', label: 'Notas y tareas', defaultOn: false },
  { key: 'fees', label: 'Honorarios', defaultOn: false },
];

export function MeetingPassAndTotpSection({
  uid,
  userEmail,
  workspace,
  onNotify,
}: MeetingPassAndTotpSectionProps) {
  // Google Authenticator (TOTP) setup
  const [totpConfigured, setTotpConfigured] = useState(() => hasTotpConfigured(uid));
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [setupQrUrl, setSetupQrUrl] = useState('');
  const [verifyInput, setVerifyInput] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Encrypted Meeting Pass generator
  const [passTitle, setPassTitle] = useState('Reunión de socios');
  const [duration, setDuration] = useState<PassDurationMinutes>(60);
  const [selectedSections, setSelectedSections] = useState<PassSectionKey[]>(() =>
    SECTION_OPTIONS.filter((s) => s.defaultOn).map((s) => s.key),
  );
  const [pin, setPin] = useState(() => generateMeetingPin());
  const [requireTotp, setRequireTotp] = useState(() => hasTotpConfigured(uid));
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<{
    shareUrl: string;
    canFitInQr: boolean;
    qrDataUrl: string;
    envelope: unknown;
    expiresAtMs: number;
    pinUsed: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleStartTotpSetup = async () => {
    const secret = generateTotpSecret();
    const label = userEmail || workspace.profile?.lawyerName || 'Despacho Personal';
    const uri = buildOtpAuthUri(secret, label);
    const dataUrl = await QRCode.toDataURL(uri, {
      width: 200,
      margin: 2,
      color: { dark: '#10233F', light: '#FFFFFF' },
    });
    setSetupSecret(secret);
    setSetupQrUrl(dataUrl);
    setVerifyInput('');
  };

  const handleConfirmTotpSetup = async (e: FormEvent) => {
    e.preventDefault();
    if (!setupSecret) return;
    const ok = await verifyTotpCode(setupSecret, verifyInput);
    if (!ok) {
      onNotify('El código de 6 dígitos no coincide. Verifica la hora de tu celular.', 'error');
      return;
    }
    saveTotpSecret(uid, setupSecret);
    setTotpConfigured(true);
    setRequireTotp(true);
    setSetupSecret(null);
    setSetupQrUrl('');
    setVerifyInput('');
    onNotify('Google Authenticator activado correctamente.');
  };

  const handleRemoveTotp = () => {
    removeTotpSecret(uid);
    setTotpConfigured(false);
    setRequireTotp(false);
    onNotify('Google Authenticator desactivado de este dispositivo.');
  };

  const handleCopySecret = async () => {
    if (!setupSecret) return;
    try {
      await navigator.clipboard.writeText(setupSecret);
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      onNotify('No se pudo copiar la clave automáticamente.', 'error');
    }
  };

  const toggleSection = (key: PassSectionKey) => {
    setSelectedSections((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleGeneratePass = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedSections.length === 0) {
      onNotify('Selecciona al menos una sección para incluir en el pase.', 'error');
      return;
    }
    if (pin.trim().length < 6) {
      onNotify('La clave del pase debe tener al menos 6 caracteres.', 'error');
      return;
    }
    const storedTotp = getStoredTotpMeta(uid);
    if (requireTotp && !storedTotp) {
      onNotify('Activa primero Google Authenticator para exigirlo en el pase.', 'error');
      return;
    }

    setGenerating(true);
    try {
      const res = await createEncryptedMeetingPass({
        workspace,
        includedSections: selectedSections,
        durationMinutes: duration,
        pin: pin.trim(),
        title: passTitle,
        totpSecret: requireTotp ? storedTotp?.secret : undefined,
      });
      let qrDataUrl = '';
      if (res.canFitInQr) {
        qrDataUrl = await QRCode.toDataURL(res.shareUrl, {
          width: 220,
          margin: 2,
          color: { dark: '#10233F', light: '#FFFFFF' },
          errorCorrectionLevel: 'L',
        });
      }
      setGenerated({
        shareUrl: res.shareUrl,
        canFitInQr: res.canFitInQr,
        qrDataUrl,
        envelope: res.envelope,
        expiresAtMs: res.expiresAtMs,
        pinUsed: pin.trim(),
      });
      onNotify('Pase de reunión cifrado creado correctamente.');
    } catch {
      onNotify('No se pudo crear el pase cifrado.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadPassFile = () => {
    if (!generated) return;
    downloadJSON(`pase_reunion_${todayISO()}.json`, generated.envelope);
    onNotify('Archivo del pase descargado.');
  };

  const handleCopyPassUrl = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onNotify('No se pudo copiar el enlace.', 'error');
    }
  };

  return (
    <section className="space-y-6 rounded-xl border border-[#E2E7EE] bg-white p-6">
      {/* Google Authenticator 2FA */}
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#8D6E2E]" />
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                Google Authenticator (código de 6 dígitos)
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[#5A6779]">
                Usa la app gratuita Google Authenticator en tu celular para desbloquear tu despacho
                o exigir un código temporal al abrir un pase de reunión.
              </p>
            </div>
          </div>
          {totpConfigured && (
            <span className="inline-flex shrink-0 items-center rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1 text-[11px] font-medium text-[#15803D]">
              Activo
            </span>
          )}
        </div>

        {!totpConfigured && !setupSecret && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => void handleStartTotpSetup()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D4BC8B] bg-[#FBF8F1] px-4 py-2 text-sm font-medium text-[#10233F] hover:bg-[#F4ECDC]"
            >
              <Smartphone className="h-4 w-4 text-[#8D6E2E]" />
              Activar Google Authenticator
            </button>
          </div>
        )}

        {setupSecret && (
          <form
            onSubmit={handleConfirmTotpSetup}
            className="mt-4 grid gap-4 rounded-xl border border-[#E2E7EE] bg-[#FBF8F1]/50 p-4 sm:grid-cols-12 sm:items-center"
          >
            <div className="flex justify-center sm:col-span-4">
              {setupQrUrl && (
                <img
                  src={setupQrUrl}
                  alt="Código QR para Google Authenticator"
                  className="h-40 w-40 rounded-lg border border-[#E2E7EE] bg-white p-1"
                />
              )}
            </div>
            <div className="space-y-3 sm:col-span-8">
              <p className="text-xs leading-relaxed text-[#2E3B4E]">
                1. Escanea este QR en <strong>Google Authenticator</strong> (o copia la clave
                manual).
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-md border border-[#D8DFE8] bg-white px-2.5 py-1.5 font-mono text-xs text-[#10233F]">
                  {formatTotpSecretForDisplay(setupSecret)}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopySecret()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#D8DFE8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
                >
                  {copiedSecret ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
              <p className="text-xs text-[#2E3B4E]">
                2. Escribe el código de 6 dígitos que aparece en tu celular para confirmar:
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={verifyInput}
                  onChange={(e) => setVerifyInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-36 rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-center font-mono text-sm tracking-widest text-[#10233F] focus:border-[#10233F] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#10233F] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3358]"
                >
                  Confirmar y activar
                </button>
                <button
                  type="button"
                  onClick={() => setSetupSecret(null)}
                  className="rounded-lg border border-[#D8DFE8] px-3 py-2 text-xs font-medium text-[#5A6779] hover:bg-[#F3F5F9]"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </form>
        )}

        {totpConfigured && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRemoveTotp}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] px-3.5 py-2 text-xs font-medium text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#B91C1C]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Desactivar Google Authenticator aquí
            </button>
          </div>
        )}
      </div>

      {/* Zero-Google-login Meeting Presentation Pass */}
      <div className="border-t border-[#E2E7EE] pt-6">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#8D6E2E]" />
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Crear pase de reunión (sin correo, solo lectura)
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[#5A6779]">
              Ideal para mostrar tu agenda en reuniones con socios desde cualquier PC sin iniciar
              sesión con Google y sin consumir servidor extra. Se cifra en este navegador con clave
              y vencimiento automático.
            </p>
          </div>
        </div>

        <form onSubmit={handleGeneratePass} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-[#2E3B4E]">
                Título de la presentación
              </label>
              <input
                type="text"
                value={passTitle}
                onChange={(e) => setPassTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-xs focus:border-[#10233F] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2E3B4E]">Duración válida</label>
              <select
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value) as PassDurationMinutes)}
                className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs focus:border-[#10233F] focus:outline-none"
              >
                <option value={15}>15 minutos</option>
                <option value={30}>30 minutos</option>
                <option value={60}>1 hora</option>
                <option value={120}>2 horas</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2E3B4E]">Clave del pase</label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className="flex-1 rounded-lg border border-[#D8DFE8] px-3 py-2 font-mono text-xs focus:border-[#10233F] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setPin(generateMeetingPin())}
                  className="rounded-lg border border-[#D8DFE8] px-2.5 py-2 text-[11px] font-medium text-[#5A6779] hover:bg-[#F3F5F9]"
                >
                  Nueva
                </button>
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#2E3B4E]">
              ¿Qué secciones quieres mostrar en la reunión?
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SECTION_OPTIONS.map((opt) => {
                const checked = selectedSections.includes(opt.key);
                return (
                  <label
                    key={opt.key}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      checked
                        ? 'border-[#10233F] bg-[#10233F]/5 font-medium text-[#10233F]'
                        : 'border-[#E2E7EE] bg-white text-[#5A6779] hover:bg-[#F8F9FB]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSection(opt.key)}
                      className="accent-[#10233F]"
                    />
                    <span className="truncate">{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#2E3B4E]">
            <input
              type="checkbox"
              checked={requireTotp}
              disabled={!totpConfigured}
              onChange={(e) => setRequireTotp(e.target.checked)}
              className="accent-[#10233F]"
            />
            <span>
              Exigir también código de <strong>Google Authenticator</strong> para abrir el pase{' '}
              {!totpConfigured && (
                <span className="text-[#7B8797]">(activa Google Authenticator arriba)</span>
              )}
            </span>
          </label>

          <button
            type="submit"
            disabled={generating}
            className="inline-flex items-center gap-2 rounded-lg bg-[#10233F] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4 text-[#E4D5B5]" />
            {generating ? 'Cifrando pase...' : 'Generar pase de reunión'}
          </button>
        </form>

        {generated && (
          <div className="mt-5 rounded-xl border border-[#E4D5B5] bg-[#FBF8F1]/60 p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              {generated.canFitInQr && generated.qrDataUrl && (
                <img
                  src={generated.qrDataUrl}
                  alt="Código QR del pase de reunión"
                  className="h-40 w-40 shrink-0 rounded-lg border border-[#E2E7EE] bg-white p-1"
                />
              )}
              <div className="min-w-0 flex-1 space-y-2.5">
                <p className="text-sm font-semibold text-[#10233F]">
                  Pase listo · Vence a las{' '}
                  {new Date(generated.expiresAtMs).toLocaleTimeString('es-ES', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
                <p className="text-xs text-[#2E3B4E]">
                  Clave para abrirlo:{' '}
                  <code className="rounded border border-[#D4BC8B] bg-white px-2 py-0.5 font-mono font-semibold text-[#10233F]">
                    {generated.pinUsed}
                  </code>
                </p>
                <p className="text-[11px] leading-relaxed text-[#5A6779]">
                  {generated.canFitInQr
                    ? 'Escanea el QR, copia el enlace o descarga el archivo cifrado. En la PC de reunión abre la pestaña “Reunión” sin escribir tu correo.'
                    : 'El resumen seleccionado es grande para un solo QR: usa el botón Descargar archivo del pase o Copia el enlace cifrado.'}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadPassFile}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#10233F] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1A3358]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#E4D5B5]" />
                    Descargar archivo del pase
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyPassUrl()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3.5 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
                  >
                    {copiedLink ? (
                      <Check className="h-3.5 w-3.5 text-[#15803D]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedLink ? 'Enlace copiado' : 'Copiar enlace cifrado'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
