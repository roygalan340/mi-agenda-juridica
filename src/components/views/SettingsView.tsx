import { Download, Fingerprint, Globe, ImagePlus, KeyRound, Lock, LogOut, RefreshCw, Smartphone, Trash2, Upload } from 'lucide-react';
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  loadLoginImageBlob,
  LOGIN_POSITION_CLASS,
  LoginImagePrefs,
  readLoginImagePrefs,
  resolveLoginImageSrc,
} from '../../lib/loginImagePrefs';
import { LoginImageEditorModal } from '../auth/LoginImageEditorModal';
import { MeetingPassAndTotpSection } from '../settings/MeetingPassAndTotpSection';
import {
  getPreferredUnlockMethod,
  hasBiometricCredential,
  isBiometricAvailable,
  registerBiometricCredential,
  removeBiometricCredential,
  setPreferredUnlockMethod,
  UnlockMethod,
  verifyBiometricUnlock,
} from '../../lib/biometrics';
import { hashPersonalPassword, verifyPersonalPassword } from '../../lib/crypto';
import {
  BackupEnvelope,
  buildBackupEnvelope,
  getLinkCredentialMaterial,
  restoreBackupToFirestore,
  setLinkCredential,
  updateUserProfile,
} from '../../lib/firestoreService';
import {
  deleteLinkedDevice,
  getPreferredPublicUrl,
  LinkedDeviceRecord,
  listLinkedDevices,
  parseLinkParamsFromString,
  ParsedLinkParams,
  revokeLinkedDevice,
  setPreferredPublicUrl,
} from '../../lib/linkedDevices';
import { downloadCSV, downloadJSON, todayISO } from '../../lib/utils';
import { CURRENCIES, CurrencyCode, WorkspaceData } from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface SettingsViewProps {
  uid: string;
  userEmail?: string | null;
  workspace: WorkspaceData;
  onRefreshWorkspace: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotify: (text: string, tone?: 'success' | 'error') => void;
  isLinkedDevice?: boolean;
  onUnlinkThisDevice?: () => void;
  onOpenManualLink?: (params: ParsedLinkParams) => void;
}

export function SettingsView({
  uid,
  userEmail,
  workspace,
  onRefreshWorkspace,
  onSignOut,
  onNotify,
  isLinkedDevice = false,
  onUnlinkThisDevice,
  onOpenManualLink,
}: SettingsViewProps) {
  const [lawyerName, setLawyerName] = useState(workspace.profile?.lawyerName || '');
  const [title, setTitle] = useState(workspace.profile?.title || 'Abog.');
  const [officeName, setOfficeName] = useState(workspace.profile?.officeName || '');
  const [defaultCity, setDefaultCity] = useState(workspace.profile?.defaultCity || '');
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    workspace.profile?.defaultCurrency || 'USD',
  );
  const [savingProfile, setSavingProfile] = useState(false);

  // Personal password controls
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingLock, setSavingLock] = useState(false);

  // Fingerprint / biometric controls (device-bound)
  const [bioAvailable, setBioAvailable] = useState<boolean | null>(null);
  const [bioEnrolled, setBioEnrolled] = useState(() => hasBiometricCredential(uid));
  const [preferredMethod, setPreferredMethod] = useState<UnlockMethod>(() =>
    getPreferredUnlockMethod(uid),
  );
  const [workingBio, setWorkingBio] = useState(false);

  // Linked devices (PCs authorized from this phone) & public web URL
  const [linkedDevices, setLinkedDevices] = useState<LinkedDeviceRecord[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const [publicUrlInput, setPublicUrlInput] = useState(() => getPreferredPublicUrl());

  // Independent device-linking credential (owner phone only)
  const [linkCredentialSet, setLinkCredentialSet] = useState(false);
  const [linkCredentialInput, setLinkCredentialInput] = useState('');
  const [linkCredentialConfirm, setLinkCredentialConfirm] = useState('');
  const [savingLinkCredential, setSavingLinkCredential] = useState(false);

  // Editable login screen image preview
  const [loginImgPrefs, setLoginImgPrefs] = useState<LoginImagePrefs>(() => readLoginImagePrefs());
  const [loginImgLocalUrl, setLoginImgLocalUrl] = useState<string | null>(null);
  const [loginImgError, setLoginImgError] = useState(false);
  const [loginImgModalOpen, setLoginImgModalOpen] = useState(false);

  // Backup restore
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingBackup, setPendingBackup] = useState<BackupEnvelope | null>(null);
  const [restoring, setRestoring] = useState(false);

  const lockEnabled = Boolean(workspace.profile?.lockEnabled);

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;
    setLoginImgError(false);
    if (loginImgPrefs.mode === 'local') {
      void loadLoginImageBlob().then((blob) => {
        if (cancelled) return;
        if (blob) {
          activeUrl = URL.createObjectURL(blob);
          setLoginImgLocalUrl(activeUrl);
        } else {
          setLoginImgLocalUrl(null);
        }
      });
    } else {
      setLoginImgLocalUrl(null);
    }
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [loginImgPrefs.mode]);

  const resolvedLoginImgSrc = useMemo(
    () => resolveLoginImageSrc(loginImgPrefs, loginImgLocalUrl, loginImgError),
    [loginImgPrefs, loginImgLocalUrl, loginImgError],
  );

  const loadLinkedDevices = useCallback(async () => {
    if (isLinkedDevice) return;
    setLoadingDevices(true);
    try {
      const items = await listLinkedDevices(uid);
      setLinkedDevices(items);
    } catch {
      // Ignore silently on settings mount
    } finally {
      setLoadingDevices(false);
    }
  }, [uid, isLinkedDevice]);

  useEffect(() => {
    let active = true;
    void isBiometricAvailable().then((ok) => {
      if (active) setBioAvailable(ok);
    });
    setBioEnrolled(hasBiometricCredential(uid));
    setPreferredMethod(getPreferredUnlockMethod(uid));
    void loadLinkedDevices();
    if (!isLinkedDevice) {
      void getLinkCredentialMaterial(uid).then((m) => setLinkCredentialSet(Boolean(m)));
    }
    return () => {
      active = false;
    };
  }, [uid, loadLinkedDevices]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateUserProfile(uid, {
        lawyerName: lawyerName.trim() || 'Abogado/a',
        title: title.trim(),
        officeName: officeName.trim(),
        defaultCity: defaultCity.trim(),
        defaultCurrency,
      });
      await onRefreshWorkspace();
      onNotify('Perfil personal actualizado.');
    } catch {
      onNotify(
        isLinkedDevice
          ? 'Los dispositivos vinculados no pueden modificar el perfil del propietario.'
          : 'No se pudo guardar el perfil.',
        'error',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      onNotify('Por seguridad, la contraseña debe tener al menos 8 caracteres.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('Las contraseñas nuevas no coinciden.', 'error');
      return;
    }
    setSavingLock(true);
    try {
      if (lockEnabled && workspace.profile?.lockHash && workspace.profile?.lockSalt) {
        const ok = await verifyPersonalPassword(
          currentPassword,
          workspace.profile.lockSalt,
          workspace.profile.lockHash,
        );
        if (!ok) {
          onNotify('La contraseña actual es incorrecta.', 'error');
          return;
        }
      }
      const { salt, hash } = await hashPersonalPassword(newPassword);
      await updateUserProfile(uid, {
        lockEnabled: true,
        lockSalt: salt,
        lockHash: hash,
      });
      await onRefreshWorkspace();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify(
        lockEnabled
          ? 'Contraseña personal actualizada.'
          : 'Bloqueo con contraseña personal activado.',
      );
    } catch {
      onNotify(
        isLinkedDevice
          ? 'Los dispositivos vinculados no pueden cambiar la seguridad de la cuenta.'
          : 'No se pudo actualizar la contraseña personal.',
        'error',
      );
    } finally {
      setSavingLock(false);
    }
  };

  const handleDisableLock = async () => {
    if (!currentPassword) {
      onNotify('Escribe tu contraseña actual para desactivar el bloqueo.', 'error');
      return;
    }
    setSavingLock(true);
    try {
      const ok = await verifyPersonalPassword(
        currentPassword,
        workspace.profile?.lockSalt || '',
        workspace.profile?.lockHash || '',
      );
      if (!ok) {
        onNotify('La contraseña actual es incorrecta.', 'error');
        return;
      }
      await updateUserProfile(uid, {
        lockEnabled: false,
        lockSalt: '',
        lockHash: '',
      });
      removeBiometricCredential(uid);
      setBioEnrolled(false);
      setPreferredMethod('password');
      await onRefreshWorkspace();
      setCurrentPassword('');
      onNotify('Bloqueo de escritorio desactivado.');
    } catch {
      onNotify(
        isLinkedDevice
          ? 'Los dispositivos vinculados no pueden cambiar la seguridad de la cuenta.'
          : 'No se pudo desactivar el bloqueo.',
        'error',
      );
    } finally {
      setSavingLock(false);
    }
  };

  const handleSaveLinkCredential = async (e: FormEvent) => {
    e.preventDefault();
    if (linkCredentialInput.trim().length < 12) {
      onNotify('La clave de vinculación debe tener al menos 12 caracteres.', 'error');
      return;
    }
    if (linkCredentialInput !== linkCredentialConfirm) {
      onNotify('Las claves de vinculación no coinciden.', 'error');
      return;
    }
    setSavingLinkCredential(true);
    try {
      await setLinkCredential(uid, linkCredentialInput);
      setLinkCredentialSet(true);
      setLinkCredentialInput('');
      setLinkCredentialConfirm('');
      onNotify('Clave de vinculación guardada. Solo se usa para autorizar nuevas computadoras.');
    } catch {
      onNotify(
        isLinkedDevice
          ? 'Los dispositivos vinculados no pueden cambiar la seguridad de la cuenta.'
          : 'No se pudo guardar la clave de vinculación.',
        'error',
      );
    } finally {
      setSavingLinkCredential(false);
    }
  };

  const handleRemoveLinkCredential = async () => {
    setSavingLinkCredential(true);
    try {
      await setLinkCredential(uid, null);
      setLinkCredentialSet(false);
      onNotify('Clave de vinculación eliminada. No podrás vincular nuevas computadoras hasta configurarla de nuevo.');
    } catch {
      onNotify('No se pudo eliminar la clave de vinculación.', 'error');
    } finally {
      setSavingLinkCredential(false);
    }
  };

  const handleEnableBiometric = async () => {
    if (!lockEnabled) {
      onNotify('Primero activa tu contraseña personal de respaldo.', 'error');
      return;
    }
    if (!currentPassword) {
      onNotify('Escribe tu contraseña actual arriba para activar la huella dactilar.', 'error');
      return;
    }
    setWorkingBio(true);
    try {
      const ok = await verifyPersonalPassword(
        currentPassword,
        workspace.profile?.lockSalt || '',
        workspace.profile?.lockHash || '',
      );
      if (!ok) {
        onNotify('La contraseña actual es incorrecta.', 'error');
        return;
      }
      const label = userEmail || workspace.profile?.lawyerName || 'Despacho Personal';
      const res = await registerBiometricCredential(uid, label);
      if (res.ok) {
        setBioEnrolled(true);
        setPreferredMethod('biometric');
        setCurrentPassword('');
        onNotify('Huella dactilar activada en este dispositivo.');
      } else {
        onNotify(res.error || 'No se pudo activar la huella dactilar.', 'error');
      }
    } finally {
      setWorkingBio(false);
    }
  };

  const handleTestBiometric = async () => {
    setWorkingBio(true);
    try {
      const res = await verifyBiometricUnlock(uid);
      if (res.ok) {
        setPreferredMethod('biometric');
        onNotify('Huella verificada correctamente.');
      } else {
        onNotify(res.error || 'No se pudo verificar la huella dactilar.', 'error');
      }
    } finally {
      setWorkingBio(false);
    }
  };

  const handleRemoveBiometric = async () => {
    if (!currentPassword) {
      onNotify('Escribe tu contraseña actual arriba para quitar la huella dactilar.', 'error');
      return;
    }
    setWorkingBio(true);
    try {
      const ok = await verifyPersonalPassword(
        currentPassword,
        workspace.profile?.lockSalt || '',
        workspace.profile?.lockHash || '',
      );
      if (!ok) {
        onNotify('La contraseña actual es incorrecta.', 'error');
        return;
      }
      removeBiometricCredential(uid);
      setBioEnrolled(false);
      setPreferredMethod('password');
      setCurrentPassword('');
      onNotify('Huella dactilar eliminada de este dispositivo.');
    } finally {
      setWorkingBio(false);
    }
  };

  const handleChangePreferredMethod = (next: UnlockMethod) => {
    if (next === 'biometric' && !bioEnrolled) return;
    setPreferredUnlockMethod(uid, next);
    setPreferredMethod(next);
    onNotify(
      next === 'biometric'
        ? 'Huella dactilar establecida como método inicial.'
        : 'Contraseña establecida como método inicial.',
    );
  };

  const handleRevokeDevice = async (deviceId: string) => {
    await revokeLinkedDevice(uid, deviceId);
    await loadLinkedDevices();
    onNotify('Computadora desvinculada. Perderá el acceso a tu agenda.');
  };

  const handleDeleteDevice = async (deviceId: string) => {
    await deleteLinkedDevice(uid, deviceId);
    await loadLinkedDevices();
    onNotify('Registro de dispositivo eliminado.');
  };

  const handleSubmitManualLink = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseLinkParamsFromString(manualLink);
    if (!parsed) {
      onNotify('Pega un enlace de vinculación válido copiado desde la PC (?vincular=1...).', 'error');
      return;
    }
    setManualLink('');
    onOpenManualLink?.(parsed);
  };

  const handleSavePublicUrl = (e: FormEvent) => {
    e.preventDefault();
    const ok = setPreferredPublicUrl(publicUrlInput);
    if (!ok) {
      onNotify('Ingresa una dirección HTTPS válida (ej: https://tu-agenda.pages.dev).', 'error');
      return;
    }
    setPublicUrlInput(getPreferredPublicUrl());
    onNotify(
      publicUrlInput.trim()
        ? 'Dirección web publicada guardada para generar códigos QR.'
        : 'Se usará automáticamente la dirección actual.',
    );
  };

  const handleDownloadBackup = () => {
    const envelope = buildBackupEnvelope(workspace);
    downloadJSON(`respaldo_mi_agenda_juridica_${todayISO()}.json`, envelope);
    onNotify('Copia de seguridad descargada.');
  };

  const handleSelectBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onNotify('El archivo de respaldo supera el tamaño máximo permitido (5 MB).', 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupEnvelope;
      if (
        parsed?.app !== 'MI_AGENDA_JURIDICA' ||
        parsed?.version !== 1 ||
        !parsed?.data ||
        typeof parsed.data !== 'object'
      ) {
        onNotify('El archivo no corresponde a una copia de seguridad válida.', 'error');
        return;
      }
      setPendingBackup(parsed);
    } catch {
      onNotify('No se pudo leer el archivo JSON seleccionado.', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const confirmRestore = async () => {
    if (!pendingBackup) return;
    setRestoring(true);
    try {
      const { imported } = await restoreBackupToFirestore(uid, pendingBackup);
      await onRefreshWorkspace();
      onNotify(`Respaldo restaurado correctamente (${imported} registros).`);
    } finally {
      setRestoring(false);
      setPendingBackup(null);
    }
  };

  const exportClientsCSV = () => {
    downloadCSV(
      'clientes_mi_agenda_juridica.csv',
      ['Nombre', 'CI', 'Teléfono', 'WhatsApp', 'Correo', 'Dirección', 'Ocupación', 'Observaciones'],
      workspace.clients.map((cl) => [
        cl.fullName,
        cl.idNumber || '',
        cl.phone || '',
        cl.whatsapp || '',
        cl.email || '',
        cl.address || '',
        cl.occupation || '',
        cl.notes || '',
      ]),
    );
  };

  const backupCountSummary = pendingBackup
    ? [
        `${pendingBackup.data.cases?.length || 0} expedientes`,
        `${pendingBackup.data.clients?.length || 0} clientes`,
        `${pendingBackup.data.hearings?.length || 0} audiencias`,
        `${pendingBackup.data.deadlines?.length || 0} plazos`,
      ].join(', ')
    : '';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
          Configuración y seguridad
        </h1>
        <p className="mt-1 text-sm text-[#5A6779]">
          Personaliza tu escritorio, administra tu contraseña personal y descarga respaldos.
        </p>
      </div>

      {/* Profile */}
      <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
        <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
          Perfil personal del despacho
        </h2>
        <form onSubmit={handleSaveProfile} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Tratamiento</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej: Dr., Dra., Abog."
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Nombre para saludo</label>
            <input
              type="text"
              value={lawyerName}
              onChange={(e) => setLawyerName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Nombre del despacho personal
            </label>
            <input
              type="text"
              value={officeName}
              onChange={(e) => setOfficeName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Ciudad habitual</label>
            <input
              type="text"
              value={defaultCity}
              onChange={(e) => setDefaultCity(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Moneda predeterminada
            </label>
            <select
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="rounded-lg bg-[#10233F] px-5 py-2 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-50"
            >
              {savingProfile ? 'Guardando...' : 'Guardar perfil'}
            </button>
          </div>
        </form>

        {/* Login screen image preview & editor */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#E2E7EE] pt-5">
          <div className="flex items-center gap-3.5">
            <img
              src={resolvedLoginImgSrc}
              alt="Imagen actual de la pantalla de ingreso"
              referrerPolicy="no-referrer"
              onError={() => setLoginImgError(true)}
              className={`h-14 w-20 rounded-lg border border-[#E2E7EE] object-cover ${LOGIN_POSITION_CLASS[loginImgPrefs.position]}`}
            />
            <div>
              <p className="text-sm font-medium text-[#10233F]">
                Imagen de la pantalla de ingreso
              </p>
              <p className="text-xs text-[#5A6779]">
                Personaliza la foto que aparece donde eliges el tipo de ingreso en este navegador.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLoginImgModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D8DFE8] bg-white px-3.5 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
          >
            <ImagePlus className="h-3.5 w-3.5 text-[#8D6E2E]" />
            Cambiar imagen
          </button>
        </div>
      </section>

      {/* Personal Password Lock */}
      <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Lock className="h-5 w-5 text-[#8D6E2E]" />
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                Contraseña personal de bloqueo
              </h2>
              <p className="text-xs text-[#5A6779]">
                {lockEnabled
                  ? 'Activa: se bloquea automáticamente tras 10 minutos sin actividad o con Ctrl+Shift+L.'
                  : 'Opcional: agrega una contraseña de al menos 8 caracteres para proteger tu pantalla.'}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSavePassword} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {lockEnabled && (
            <div>
              <label className="block text-xs font-medium text-[#2E3B4E]">Contraseña actual</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              {lockEnabled ? 'Nueva contraseña' : 'Contraseña personal'}
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mínimo 8 caracteres"
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Confirmar contraseña</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
            <button
              type="submit"
              disabled={savingLock}
              className="rounded-lg bg-[#10233F] px-5 py-2 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-50"
            >
              {lockEnabled ? 'Cambiar contraseña' : 'Activar bloqueo'}
            </button>
            {lockEnabled && (
              <button
                type="button"
                onClick={handleDisableLock}
                disabled={savingLock}
                className="rounded-lg border border-[#D8DFE8] px-4 py-2 text-sm font-medium text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#B91C1C]"
              >
                Desactivar bloqueo
              </button>
            )}
          </div>
        </form>

        {/* Biometric / Fingerprint unlock subsection */}
        <div className="mt-6 border-t border-[#E2E7EE] pt-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="flex items-start gap-3">
              <Fingerprint className="mt-0.5 h-5 w-5 shrink-0 text-[#8D6E2E]" />
              <div>
                <h3 className="text-sm font-semibold text-[#10233F]">
                  Acceso con huella dactilar (este dispositivo)
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[#5A6779]">
                  {bioAvailable === false
                    ? 'Este navegador o equipo no ofrece lector biométrico. Seguirá funcionando tu contraseña personal.'
                    : !lockEnabled
                      ? 'Activa primero tu contraseña personal arriba para poder alternar con huella dactilar como acceso rápido.'
                      : bioEnrolled
                        ? 'Activada en este dispositivo. Al desbloquear puedes alternar libremente entre contraseña y huella dactilar.'
                        : 'Puedes registrar tu huella (o desbloqueo biométrico del equipo) usando tu contraseña actual arriba para confirmar.'}
                </p>
              </div>
            </div>

            {bioEnrolled && (
              <span className="inline-flex shrink-0 items-center rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1 text-[11px] font-medium text-[#15803D]">
                Activa aquí
              </span>
            )}
          </div>

          {lockEnabled && bioAvailable !== false && (
            <div className="mt-4 space-y-3">
              {bioEnrolled && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-[#2E3B4E]">
                    Método que aparece primero:
                  </span>
                  <div className="inline-flex rounded-lg border border-[#E2E7EE] bg-[#F3F5F9] p-0.5">
                    <button
                      type="button"
                      onClick={() => handleChangePreferredMethod('password')}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        preferredMethod === 'password'
                          ? 'bg-white text-[#10233F] shadow-sm'
                          : 'text-[#5A6779] hover:text-[#10233F]'
                      }`}
                    >
                      Contraseña
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangePreferredMethod('biometric')}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        preferredMethod === 'biometric'
                          ? 'bg-white text-[#10233F] shadow-sm'
                          : 'text-[#5A6779] hover:text-[#10233F]'
                      }`}
                    >
                      Huella dactilar
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                {!bioEnrolled ? (
                  <button
                    type="button"
                    onClick={handleEnableBiometric}
                    disabled={workingBio}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#D4BC8B] bg-[#FBF8F1] px-4 py-2 text-sm font-medium text-[#10233F] hover:bg-[#F4ECDC] disabled:opacity-50"
                  >
                    <Fingerprint className="h-4 w-4 text-[#8D6E2E]" />
                    {workingBio ? 'Registrando...' : 'Activar huella dactilar'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleTestBiometric}
                      disabled={workingBio}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#D8DFE8] bg-white px-4 py-2 text-sm font-medium text-[#10233F] hover:bg-[#F3F5F9] disabled:opacity-50"
                    >
                      <Fingerprint className="h-4 w-4 text-[#8D6E2E]" />
                      {workingBio ? 'Verificando...' : 'Probar huella'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveBiometric}
                      disabled={workingBio}
                      className="rounded-lg border border-[#D8DFE8] px-4 py-2 text-sm font-medium text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#B91C1C] disabled:opacity-50"
                    >
                      Quitar huella de este equipo
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Independent device-linking credential (owner phone only) */}
      {!isLinkedDevice && (
        <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
          <div className="flex items-center gap-3">
            <KeyRound className="h-5 w-5 text-[#8D6E2E]" />
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                Clave de vinculación
              </h2>
              <p className="text-xs text-[#5A6779]">
                {linkCredentialSet
                  ? 'Activa: se exige para autorizar cualquier computadora nueva desde este celular.'
                  : 'Necesaria para autorizar computadoras. Es independiente de tu contraseña personal de bloqueo: elige una clave distinta y memorable.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveLinkCredential} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#2E3B4E]">
                {linkCredentialSet ? 'Nueva clave de vinculación' : 'Clave de vinculación'}
              </label>
              <input
                type="password"
                value={linkCredentialInput}
                onChange={(e) => setLinkCredentialInput(e.target.value)}
                placeholder="Mínimo 12 caracteres"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2E3B4E]">Confirmar clave</label>
              <input
                type="password"
                value={linkCredentialConfirm}
                onChange={(e) => setLinkCredentialConfirm(e.target.value)}
                placeholder="Repite la clave"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <button
                type="submit"
                disabled={savingLinkCredential}
                className="rounded-lg bg-[#10233F] px-5 py-2 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-50"
              >
                {linkCredentialSet ? 'Cambiar clave de vinculación' : 'Guardar clave de vinculación'}
              </button>
              {linkCredentialSet && (
                <button
                  type="button"
                  onClick={() => void handleRemoveLinkCredential()}
                  disabled={savingLinkCredential}
                  className="rounded-lg border border-[#D8DFE8] px-4 py-2 text-sm font-medium text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#B91C1C]"
                >
                  Eliminar clave
                </button>
              )}
            </div>
          </form>
          <p className="mt-3 text-[11px] leading-relaxed text-[#7B8797]">
            Esta clave nunca se guarda en la computadora ni viaja por el QR: solo tu celular la usa
            para demostrar que eres el propietario al autorizar un dispositivo. Si la eliminas, las
            computadoras ya vinculadas siguen funcionando, pero no podrás vincular nuevas hasta
            configurarla otra vez.
          </p>
        </section>
      )}

      {/* Linked devices (PC <-> phone) & pages.dev deployment */}
      <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#8D6E2E]" />
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                Dispositivos vinculados
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[#5A6779]">
                {isLinkedDevice
                  ? 'Esta computadora está vinculada a tu cuenta y sincronizada con tu agenda.'
                  : 'Vincula tu computadora o tablet con un código QR. La PC mostrará tu agenda completa, como en WhatsApp Web, y podrás desconectarla cuando quieras.'}
              </p>
            </div>
          </div>
          {!isLinkedDevice && (
            <button
              type="button"
              onClick={() => void loadLinkedDevices()}
              disabled={loadingDevices}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3 py-1.5 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingDevices ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          )}
        </div>

        {isLinkedDevice ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3">
            <p className="text-xs text-[#1E40AF]">
              Esta sesión es un <strong>dispositivo vinculado</strong>: no usa tu cuenta de Google.
              Si la desvinculas desde aquí, esta PC perderá el acceso a tu agenda.
            </p>
            <button
              type="button"
              onClick={onUnlinkThisDevice}
              className="rounded-lg border border-[#FECACA] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2]"
            >
              Desvincular esta PC
            </button>
          </div>
        ) : (
          <>
            {/* Manual link approval (alternative to scanning the QR) */}
            {onOpenManualLink && (
              <form onSubmit={handleSubmitManualLink} className="mt-4 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={manualLink}
                  onChange={(e) => setManualLink(e.target.value)}
                  placeholder="Si no usas cámara, pega aquí el enlace de vinculación copiado de la PC"
                  className="flex-1 rounded-lg border border-[#D8DFE8] px-3 py-2 text-xs focus:border-[#10233F] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#10233F] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3358] whitespace-nowrap"
                >
                  Revisar vinculación
                </button>
              </form>
            )}

            {/* Linked devices list */}
            <div className="mt-4 space-y-2">
              {linkedDevices.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#D8DFE8] bg-[#F8F9FB] px-4 py-3 text-xs text-[#7B8797]">
                  No hay computadoras vinculadas. En la PC, pulsa «Vincular con mi celular» y
                  escanea el código QR con la cámara de este dispositivo.
                </p>
              ) : (
                linkedDevices.slice(0, 12).map((dev) => {
                  const isActive = dev.status === 'active';
                  const seenMs = dev.lastSeenAt?.toMillis?.() ?? dev.createdAt?.toMillis?.() ?? 0;
                  return (
                    <div
                      key={dev.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E7EE] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-medium text-[#10233F]">
                            {dev.deviceLabel || 'Computadora'}
                          </span>
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                              isActive
                                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                                : 'border-[#E2E7EE] bg-[#F3F5F9] text-[#5A6779]'
                            }`}
                          >
                            {isActive ? 'Activa' : 'Desconectada'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#7B8797]">
                          {seenMs > 0
                            ? `Vinculada el ${new Date(seenMs).toLocaleDateString('es')} · última señal ${new Date(seenMs).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}`
                            : 'Dispositivo vinculado'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {isActive ? (
                          <button
                            type="button"
                            onClick={() => void handleRevokeDevice(dev.id)}
                            className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2]"
                          >
                            Desconectar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleDeleteDevice(dev.id)}
                            aria-label="Eliminar registro"
                            className="rounded-lg border border-[#E2E7EE] p-1.5 text-[#7B8797] hover:bg-[#F3F5F9] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* Cloudflare Pages URL config */}
        <div className="mt-5 border-t border-[#E2E7EE] pt-5">
          <div className="flex items-start gap-2.5">
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-[#8D6E2E]" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#10233F]">
                Dirección web publicada para Cloudflare Pages (opcional)
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#5A6779]">
                La app ya incluye la configuración lista para publicar en un dominio como{' '}
                <span className="font-mono text-[#10233F]">tu-agenda.pages.dev</span> (carpeta{' '}
                <span className="font-mono text-[#10233F]">dist</span> tras compilar). Agrega ese
                dominio en la lista de dominios autorizados de Firebase para habilitar el acceso con
                Google.
              </p>
              <form
                onSubmit={handleSavePublicUrl}
                className="mt-2.5 flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="url"
                  value={publicUrlInput}
                  onChange={(e) => setPublicUrlInput(e.target.value)}
                  placeholder="https://tu-agenda.pages.dev"
                  className="flex-1 rounded-lg border border-[#D8DFE8] px-3 py-2 text-xs focus:border-[#10233F] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-[#D8DFE8] bg-white px-4 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9] whitespace-nowrap"
                >
                  Guardar dominio
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Google Authenticator & Read-Only Meeting Pass */}
      <MeetingPassAndTotpSection
        uid={uid}
        userEmail={userEmail}
        workspace={workspace}
        onNotify={onNotify}
      />

      {/* Backups & Export */}
      <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
        <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
          Copias de seguridad y exportación
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#5A6779]">
          Tus registros se conservan automáticamente de forma persistente. Además puedes descargar
          una copia completa en JSON o restaurarla en cualquier momento.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-2 rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358]"
          >
            <Download className="h-4 w-4 text-[#E4D5B5]" />
            Descargar copia de seguridad (JSON)
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D8DFE8] bg-white px-4 py-2.5 text-sm font-medium text-[#10233F] hover:bg-[#F3F5F9]"
          >
            <Upload className="h-4 w-4" />
            Restaurar copia de seguridad
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleSelectBackupFile}
            className="hidden"
          />

          <button
            type="button"
            onClick={exportClientsCSV}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D8DFE8] bg-white px-4 py-2.5 text-sm font-medium text-[#10233F] hover:bg-[#F3F5F9]"
          >
            <Download className="h-4 w-4" />
            Exportar clientes (CSV)
          </button>
        </div>
      </section>

      {/* Account session */}
      <section className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2E7EE] bg-white p-6 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-medium text-[#0F1B2D]">Sesión privada activa</p>
          <p className="text-xs text-[#5A6779]">{userEmail || 'Cuenta personal verificada'}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-sm font-medium text-[#991B1B] hover:bg-[#FEE2E2]"
        >
          <LogOut className="h-4 w-4" />
          Cerrar sesión
        </button>
      </section>

      <ConfirmDialog
        open={Boolean(pendingBackup)}
        title="Restaurar copia de seguridad"
        message={`Se importarán ${backupCountSummary} desde el respaldo seleccionado. Los registros con el mismo identificador se actualizarán. ¿Deseas continuar?`}
        confirmLabel="Restaurar respaldo"
        danger={false}
        loading={restoring}
        onCancel={() => setPendingBackup(null)}
        onConfirm={confirmRestore}
      />

      <LoginImageEditorModal
        open={loginImgModalOpen}
        prefs={loginImgPrefs}
        currentResolvedSrc={resolvedLoginImgSrc}
        onClose={() => setLoginImgModalOpen(false)}
        onError={(msg) => onNotify(msg, 'error')}
        onSaved={(nextPrefs, nextLocalUrl) => {
          setLoginImgPrefs(nextPrefs);
          setLoginImgError(false);
          if (nextLocalUrl !== undefined) {
            setLoginImgLocalUrl((prev) => {
              if (prev && prev !== nextLocalUrl) URL.revokeObjectURL(prev);
              return nextLocalUrl;
            });
          }
          onNotify(
            nextPrefs.mode === 'default'
              ? 'Imagen de ingreso restaurada.'
              : 'Imagen de ingreso actualizada.',
          );
        }}
      />
    </div>
  );
}
