import { ArrowRight, KeyRound, Laptop, Scale, ShieldCheck, Smartphone } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  loadLoginImageBlob,
  LOGIN_POSITION_CLASS,
  LoginImagePrefs,
  readLoginImagePrefs,
  resolveLoginImageSrc,
} from '../../lib/loginImagePrefs';
import { LoginImageEditorModal } from './LoginImageEditorModal';

interface LoginScreenProps {
  onSignIn: () => Promise<void>;
  onStartLinkDevice?: () => Promise<void>;
  onOpenMeetingPass?: () => void;
  error?: string | null;
  pendingMobileKey?: boolean;
}

type LoginMode = 'personal' | 'link' | 'pass';

export function LoginScreen({
  onSignIn,
  onStartLinkDevice,
  onOpenMeetingPass,
  error,
  pendingMobileKey,
}: LoginScreenProps) {
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<LoginMode>('personal');

  // Editable login image state
  const [imgPrefs, setImgPrefs] = useState<LoginImagePrefs>(() => readLoginImagePrefs());
  const [localImgUrl, setLocalImgUrl] = useState<string | null>(null);
  const [imgLoadError, setImgLoadError] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;
    setImgLoadError(false);

    if (imgPrefs.mode === 'local') {
      void loadLoginImageBlob().then((blob) => {
        if (cancelled) return;
        if (blob) {
          activeUrl = URL.createObjectURL(blob);
          setLocalImgUrl(activeUrl);
        } else {
          setLocalImgUrl(null);
        }
      });
    } else {
      setLocalImgUrl(null);
    }

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [imgPrefs.mode]);

  const resolvedImgSrc = useMemo(
    () => resolveLoginImageSrc(imgPrefs, localImgUrl, imgLoadError),
    [imgPrefs, localImgUrl, imgLoadError],
  );

  const handleSavedImage = (nextPrefs: LoginImagePrefs, nextLocalUrl?: string | null) => {
    setImgPrefs(nextPrefs);
    setImgLoadError(false);
    if (nextLocalUrl !== undefined) {
      setLocalImgUrl((prev) => {
        if (prev && prev !== nextLocalUrl) URL.revokeObjectURL(prev);
        return nextLocalUrl;
      });
    }
  };

  const handleClick = async () => {
    if (!pendingMobileKey && mode === 'pass') {
      onOpenMeetingPass?.();
      return;
    }
    if (!pendingMobileKey && mode === 'link') {
      setLoading(true);
      try {
        await onStartLinkDevice?.();
      } finally {
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    try {
      await onSignIn();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#F6F7F9] lg:grid-cols-12">
      {/* Left editorial photography column */}
      <div className="relative hidden overflow-hidden bg-[#10233F] lg:col-span-6 lg:block">
        <img
          src={resolvedImgSrc}
          alt="Imagen de bienvenida de Mi Agenda Jurídica"
          referrerPolicy="no-referrer"
          onError={() => setImgLoadError(true)}
          className={`h-full w-full object-cover opacity-90 transition-all duration-300 ${LOGIN_POSITION_CLASS[imgPrefs.position]}`}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A1628]/85 via-[#0A1628]/35 to-transparent" />

        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          aria-label="Configurar imagen"
          className="font-editorial absolute top-5 right-5 flex h-7 w-7 items-center justify-center rounded text-base leading-none text-white/30 transition-colors hover:text-white/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
        >
          π
        </button>

        <div className="absolute right-12 bottom-12 left-12 text-white">
          <div className="mb-4 h-px w-12 bg-[#B89448]" />
          <p className="font-editorial text-3xl leading-tight font-medium tracking-tight text-balance">
            Expedientes, audiencias, plazos y clientes reunidos en un solo escritorio privado.
          </p>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-white/75">
            Diseñado exclusivamente para el ejercicio individual del derecho: sin roles complejos,
            sin terceros y con respaldo persistente de tu información.
          </p>
        </div>
      </div>

      {/* Right sign-in panel */}
      <div className="flex flex-col justify-between p-8 sm:p-12 lg:col-span-6 lg:p-16">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E4D5B5] bg-[#10233F] text-[#E4D5B5]">
              <Scale className="h-5 w-5" />
            </div>
            <span className="font-editorial text-xl font-semibold tracking-tight text-[#10233F]">
              Mi Agenda Jurídica
            </span>
          </div>
          <button
            type="button"
            onClick={() => setEditorOpen(true)}
            aria-label="Configurar imagen"
            className="font-editorial flex h-7 w-7 items-center justify-center rounded text-base leading-none text-[#7B8797]/40 transition-colors hover:text-[#10233F] focus-visible:outline-none lg:hidden"
          >
            π
          </button>
        </div>

        <div className="mx-auto my-12 w-full max-w-md">
          <p className="text-xs font-medium tracking-wide text-[#8D6E2E]">
            Despacho personal · Uso privado
          </p>
          <h1 className="font-editorial mt-2 text-4xl font-semibold tracking-tight text-[#10233F] text-balance sm:text-[42px]">
            {pendingMobileKey
              ? 'Autoriza la vinculación desde tu cuenta'
              : 'Tu agenda jurídica, siempre ordenada y segura'}
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-[#5A6779]">
            {pendingMobileKey
              ? 'Escaneaste una solicitud de vinculación. Inicia sesión con tu cuenta verificada para revisar el código y autorizar o rechazar la computadora.'
              : 'Ingresa con tu cuenta personal, vincula una PC con tu celular o abre un pase de reunión cifrado en solo lectura sin escribir tu correo en PCs externas.'}
          </p>

          {!pendingMobileKey && (
            <div className="mt-6 space-y-2">
              <div
                role="tablist"
                aria-label="Modalidad de ingreso"
                className="grid grid-cols-3 gap-1 rounded-lg border border-[#E2E7EE] bg-white p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'personal'}
                  onClick={() => setMode('personal')}
                  className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-2 text-[11px] font-medium transition-colors sm:text-xs ${
                    mode === 'personal'
                      ? 'bg-[#10233F] text-white'
                      : 'text-[#5A6779] hover:text-[#10233F]'
                  }`}
                >
                  <Laptop className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Personal</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'link'}
                  onClick={() => setMode('link')}
                  className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-2 text-[11px] font-medium transition-colors sm:text-xs ${
                    mode === 'link'
                      ? 'bg-[#10233F] text-white'
                      : 'text-[#5A6779] hover:text-[#10233F]'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Vincular</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'pass'}
                  onClick={() => setMode('pass')}
                  className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-2 text-[11px] font-medium transition-colors sm:text-xs ${
                    mode === 'pass'
                      ? 'bg-[#10233F] text-white'
                      : 'text-[#5A6779] hover:text-[#10233F]'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Reunión</span>
                </button>
              </div>
              {mode === 'link' && (
                <p className="rounded-lg border border-[#E4D5B5] bg-[#FBF8F1] px-3.5 py-2.5 text-xs leading-relaxed text-[#6B5320]">
                  <strong>Vinculación permanente:</strong> tu celular autoriza esta PC con un
                  código QR único. La agenda queda sincronizada como en WhatsApp Web, sin usar tu
                  cuenta de Google en esta computadora.
                </p>
              )}
              {mode === 'pass' && (
                <p className="rounded-lg border border-[#E4D5B5] bg-[#FBF8F1] px-3.5 py-2.5 text-xs leading-relaxed text-[#6B5320]">
                  <strong>Sin correo de Google:</strong> ideal para mostrar tu agenda en reuniones
                  usando el archivo o enlace cifrado, su clave y{' '}
                  <strong>Google Authenticator</strong> (solo lectura).
                </p>
              )}
            </div>
          )}

          <div className="mt-6 space-y-4">
            <button
              type="button"
              onClick={handleClick}
              disabled={loading}
              className="flex w-full items-center justify-between rounded-lg bg-[#10233F] px-5 py-3.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3358] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10233F] focus-visible:ring-offset-2 disabled:opacity-60"
            >
              <span>
                {loading
                  ? 'Abriendo acceso...'
                  : pendingMobileKey
                    ? 'Continuar para autorizar vinculación'
                    : mode === 'pass'
                      ? 'Abrir pase de reunión (sin correo)'
                      : mode === 'link'
                        ? 'Vincular con mi celular'
                        : 'Ingresar a mi despacho'}
              </span>
              <ArrowRight className="h-4 w-4 text-[#E4D5B5]" />
            </button>

            {error && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
                {error}
              </div>
            )}

            <div className="flex items-start gap-3 border-t border-[#E2E7EE] pt-5 text-xs leading-relaxed text-[#5A6779]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8D6E2E]" />
              <span>
                Toda tu información jurídica permanece estrictamente privada bajo tu cuenta
                individual. Además puedes usar contraseña, huella dactilar, Google Authenticator y
                pases cifrados de reunión.
              </span>
            </div>
          </div>
        </div>

        <div className="text-xs text-[#7B8797]">
          Mi Agenda Jurídica · Espacio de trabajo individual
        </div>
      </div>

      <LoginImageEditorModal
        open={editorOpen}
        prefs={imgPrefs}
        currentResolvedSrc={resolvedImgSrc}
        onClose={() => setEditorOpen(false)}
        onSaved={handleSavedImage}
      />
    </div>
  );
}
