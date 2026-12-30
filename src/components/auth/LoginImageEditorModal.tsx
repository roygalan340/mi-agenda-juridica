import { RotateCcw, Upload } from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  clearLoginImageBlob,
  DEFAULT_LOGIN_IMAGE_SRC,
  ImagePosition,
  LOGIN_POSITION_CLASS,
  LoginImagePrefs,
  saveLoginImageBlob,
  writeLoginImagePrefs,
} from '../../lib/loginImagePrefs';
import { safeExternalUrl } from '../../lib/utils';
import { Modal } from '../ui/Modal';

interface LoginImageEditorModalProps {
  open: boolean;
  prefs: LoginImagePrefs;
  currentResolvedSrc: string;
  onClose: () => void;
  onSaved: (nextPrefs: LoginImagePrefs, nextLocalObjectUrl?: string | null) => void;
  onError?: (msg: string) => void;
}

export function LoginImageEditorModal({
  open,
  prefs,
  currentResolvedSrc,
  onClose,
  onSaved,
  onError,
}: LoginImageEditorModalProps) {
  const [draftPosition, setDraftPosition] = useState<ImagePosition>(prefs.position);
  const [draftUrl, setDraftUrl] = useState(prefs.mode === 'url' ? prefs.url || '' : '');
  const [draftFile, setDraftFile] = useState<File | null>(null);
  const [draftPreviewUrl, setDraftPreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setDraftPosition(prefs.position);
      setDraftUrl(prefs.mode === 'url' ? prefs.url || '' : '');
      setDraftFile(null);
      setInlineError('');
    }
  }, [open, prefs]);

  useEffect(() => {
    if (!draftFile) {
      setDraftPreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(draftFile);
    setDraftPreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [draftFile]);

  const reportError = (msg: string) => {
    setInlineError(msg);
    onError?.(msg);
  };

  const handleSelectFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      reportError('Selecciona un archivo de imagen válido (JPG, PNG o WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reportError('La imagen no debe superar los 10 MB.');
      return;
    }
    setInlineError('');
    setDraftFile(file);
    setDraftUrl('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setInlineError('');
    try {
      if (draftFile) {
        await saveLoginImageBlob(draftFile);
        const nextUrl = URL.createObjectURL(draftFile);
        const nextPrefs: LoginImagePrefs = { mode: 'local', position: draftPosition };
        writeLoginImagePrefs(nextPrefs);
        onSaved(nextPrefs, nextUrl);
        onClose();
        return;
      }

      if (draftUrl.trim()) {
        const safe = safeExternalUrl(draftUrl);
        if (!safe) {
          reportError('Ingresa un enlace válido que comience con https:// o http://.');
          return;
        }
        await clearLoginImageBlob();
        const nextPrefs: LoginImagePrefs = { mode: 'url', url: safe, position: draftPosition };
        writeLoginImagePrefs(nextPrefs);
        onSaved(nextPrefs, null);
        onClose();
        return;
      }

      const nextPrefs: LoginImagePrefs = { ...prefs, position: draftPosition };
      writeLoginImagePrefs(nextPrefs);
      onSaved(nextPrefs, undefined);
      onClose();
    } catch {
      reportError('No se pudo guardar la imagen. Intenta nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setInlineError('');
    try {
      await clearLoginImageBlob();
      const nextPrefs: LoginImagePrefs = { mode: 'default', position: 'center' };
      writeLoginImagePrefs(nextPrefs);
      onSaved(nextPrefs, null);
      onClose();
    } catch {
      reportError('No se pudo restaurar la imagen original.');
    } finally {
      setSaving(false);
    }
  };

  const previewSrc =
    draftPreviewUrl ||
    (draftUrl.trim() && safeExternalUrl(draftUrl) ? safeExternalUrl(draftUrl)! : null) ||
    currentResolvedSrc ||
    DEFAULT_LOGIN_IMAGE_SRC;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cambiar imagen de pantalla de ingreso"
      subtitle="Se guarda localmente en este navegador (JPG, PNG o WebP hasta 10 MB, o enlace HTTPS)."
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="relative h-52 w-full overflow-hidden rounded-xl border border-[#E2E7EE] bg-[#10233F]">
          <img
            src={previewSrc}
            alt="Vista previa de la imagen de ingreso"
            referrerPolicy="no-referrer"
            className={`h-full w-full object-cover ${LOGIN_POSITION_CLASS[draftPosition]}`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0A1628]/70 via-[#0A1628]/20 to-transparent" />
        </div>

        {/* Upload from device */}
        <div>
          <label className="block text-xs font-medium text-[#2E3B4E]">
            Subir imagen desde tu equipo
          </label>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D8DFE8] bg-white px-3.5 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
            >
              <Upload className="h-3.5 w-3.5 text-[#8D6E2E]" />
              Elegir imagen
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleSelectFile}
              className="hidden"
            />
            <span className="truncate text-xs text-[#5A6779]">
              {draftFile ? draftFile.name : 'Ningún archivo nuevo seleccionado'}
            </span>
          </div>
        </div>

        {/* Or external URL */}
        <div>
          <label className="block text-xs font-medium text-[#2E3B4E]">
            O usar enlace de imagen (opcional)
          </label>
          <input
            type="url"
            value={draftUrl}
            onChange={(e) => {
              setDraftUrl(e.target.value);
              if (e.target.value.trim()) setDraftFile(null);
            }}
            placeholder="https://ejemplo.com/mi-imagen.jpg"
            className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-xs focus:border-[#10233F] focus:outline-none"
          />
        </div>

        {/* Framing position */}
        <div>
          <label className="block text-xs font-medium text-[#2E3B4E]">Encuadre vertical</label>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-lg border border-[#E2E7EE] bg-[#F3F5F9] p-1">
            {(
              [
                { value: 'top', label: 'Arriba' },
                { value: 'center', label: 'Centro' },
                { value: 'bottom', label: 'Abajo' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDraftPosition(opt.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  draftPosition === opt.value
                    ? 'bg-white text-[#10233F] shadow-sm'
                    : 'text-[#5A6779] hover:text-[#10233F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {inlineError && (
          <p className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
            {inlineError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E7EE] pt-4">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#10233F] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar original
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#D8DFE8] px-3.5 py-2 text-xs font-medium text-[#5A6779] hover:bg-[#F3F5F9]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#10233F] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3358] disabled:opacity-60"
            >
              {saving ? 'Guardando...' : 'Guardar imagen'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
