import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInAnonymously,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { MonitorSmartphone } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DeskLockScreen } from './components/auth/DeskLockScreen';
import { DeviceApproveScreen } from './components/auth/DeviceApproveScreen';
import { LinkDeviceWaitScreen } from './components/auth/LinkDeviceWaitScreen';
import { LoginScreen } from './components/auth/LoginScreen';
import { MeetingPassUnlockScreen } from './components/auth/MeetingPassUnlockScreen';
import { MeetingPassViewer } from './components/auth/MeetingPassViewer';
import { AppShell } from './components/layout/AppShell';
import { GlobalSearchModal } from './components/search/GlobalSearchModal';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Toast, ToastMessage } from './components/ui/Toast';
import { AgendaView } from './components/views/AgendaView';
import { CasesView } from './components/views/CasesView';
import { ClientsView } from './components/views/ClientsView';
import { DashboardView } from './components/views/DashboardView';
import { DeadlinesView } from './components/views/DeadlinesView';
import { DocumentsView } from './components/views/DocumentsView';
import { FeesView } from './components/views/FeesView';
import { HearingsView } from './components/views/HearingsView';
import { NotesView } from './components/views/NotesView';
import { ProceedingsView } from './components/views/ProceedingsView';
import { ReportsView } from './components/views/ReportsView';
import { SettingsView } from './components/views/SettingsView';
import { auth, googleProvider } from './lib/firebase';
import {
  createEntity,
  deleteEntity,
  ensureUserProfile,
  loadWorkspaceData,
  seedSampleLegalData,
  updateEntity,
} from './lib/firestoreService';
import {
  clearPassFromLocationHash,
  EncryptedPassEnvelope,
  extractPassFromLocationHash,
  MeetingPassPayload,
} from './lib/meetingPass';
import {
  clearLinkParamsFromUrl,
  clearLinkedDeviceMeta,
  getDeviceHint,
  getLinkedDevice,
  getLinkedDeviceMeta,
  LinkedDeviceMeta,
  parseLinkParamsFromUrl,
  ParsedLinkParams,
  selfUnlinkDevice,
  subscribeLinkedDevice,
  touchLinkedDevice,
} from './lib/linkedDevices';
import { getDeadlineVisual } from './lib/utils';
import {
  ClientRecord,
  DeadlineRecord,
  FeeRecord,
  HearingRecord,
  LegalCaseRecord,
  LegalDocumentRecord,
  NavSection,
  NoteRecord,
  ProceedingRecord,
  WorkspaceData,
} from './types';

const EMPTY_WORKSPACE: WorkspaceData = {
  profile: null,
  clients: [],
  cases: [],
  hearings: [],
  deadlines: [],
  proceedings: [],
  documents: [],
  notes: [],
  fees: [],
};

function AgendaApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceData>(EMPTY_WORKSPACE);
  const [loadingData, setLoadingData] = useState(false);
  const [deskUnlocked, setDeskUnlocked] = useState(false);

  const [activeSection, setActiveSection] = useState<NavSection>('inicio');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // PC <-> phone persistent device linking state
  const [pendingLinkApproval, setPendingLinkApproval] = useState<ParsedLinkParams | null>(() => {
    const parsed = parseLinkParamsFromUrl();
    if (parsed) clearLinkParamsFromUrl();
    return parsed;
  });
  const [awaitingLinkDevice, setAwaitingLinkDevice] = useState(false);
  const [linkSession, setLinkSession] = useState<LinkedDeviceMeta | null>(() =>
    getLinkedDeviceMeta(),
  );
  // One-time post-link identity confirmation on the PC: shows WHICH account
  // was linked so a hijacked pairing is detected immediately.
  const [linkConfirmOwner, setLinkConfirmOwner] = useState<string | null>(null);

  // Zero-Google-login encrypted read-only Meeting Pass state
  const [passModeOpen, setPassModeOpen] = useState(false);
  const [initialPassEnvelope, setInitialPassEnvelope] = useState<EncryptedPassEnvelope | null>(
    () => {
      const extracted = extractPassFromLocationHash();
      if (extracted) clearPassFromLocationHash();
      return extracted;
    },
  );
  const [activeMeetingPass, setActiveMeetingPass] = useState<MeetingPassPayload | null>(null);

  const notify = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3600);
  }, []);

  const lockDesk = useCallback(() => {
    setDeskUnlocked(false);
    // Purge sensitive records from React memory while locked (keep only minimal profile)
    setWorkspace((prev) => ({
      ...EMPTY_WORKSPACE,
      profile: prev.profile,
    }));
  }, []);

  const effectiveUid = useCallback(
    (target?: User | null) => (linkSession?.ownerUid ?? target?.uid ?? user?.uid ?? ''),
    [linkSession, user],
  );

  const refreshWorkspace = useCallback(
    async (targetUser?: User | null) => {
      const current = targetUser ?? user;
      if (!current) return;
      const uid = linkSession?.ownerUid ?? current.uid;
      setLoadingData(true);
      try {
        const data = await loadWorkspaceData(uid, current.displayName);
        setWorkspace(data);
        setDeskUnlocked(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('Quota exceeded')) {
          notify('Se alcanzó el límite diario gratuito de la base de datos.', 'error');
        } else {
          notify('No se pudo cargar la información del despacho.', 'error');
        }
      } finally {
        setLoadingData(false);
      }
    },
    [user, linkSession, notify],
  );

  const bootstrapSession = useCallback(
    async (firebaseUser: User, skipPendingCheck = false) => {
      setLoadingData(true);
      try {
        // Gate 1: If the verified owner opened a ?vincular= link (scanned QR),
        // show the device approval screen before loading anything.
        if (!skipPendingCheck && pendingLinkApproval) {
          const profile = await ensureUserProfile(firebaseUser.uid, firebaseUser.displayName);
          setWorkspace({ ...EMPTY_WORKSPACE, profile });
          setDeskUnlocked(false);
          return;
        }

        // Gate 2: Load only the lightweight profile first so sensitive records never reach memory before unlock
        const profile = await ensureUserProfile(firebaseUser.uid, firebaseUser.displayName);
        if (profile.lockEnabled && profile.lockHash && profile.lockSalt) {
          setWorkspace({ ...EMPTY_WORKSPACE, profile });
          setDeskUnlocked(false);
        } else {
          const data = await loadWorkspaceData(firebaseUser.uid, firebaseUser.displayName);
          setWorkspace(data);
          setDeskUnlocked(true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('Quota exceeded')) {
          notify('Se alcanzó el límite diario gratuito de la base de datos.', 'error');
        } else {
          notify('No se pudo verificar tu sesión privada.', 'error');
        }
      } finally {
        setLoadingData(false);
      }
    },
    [notify, pendingLinkApproval],
  );

  // Linked PC (anonymous Firebase session) bootstrap: verify the stored
  // device link is still active, then load the owner's workspace.
  const enterLinkedWorkspace = useCallback(
    async (meta: LinkedDeviceMeta) => {
      setLoadingData(true);
      try {
        const device = await getLinkedDevice(meta.ownerUid, meta.deviceId);
        if (!device || device.status !== 'active') {
          clearLinkedDeviceMeta();
          setLinkSession(null);
          setAwaitingLinkDevice(true);
          setWorkspace(EMPTY_WORKSPACE);
          setDeskUnlocked(false);
          return;
        }
        setLinkSession(meta);
        void touchLinkedDevice(meta.ownerUid, meta.deviceId);
        const profile = await ensureUserProfile(meta.ownerUid);
        if (profile.lockEnabled && profile.lockHash && profile.lockSalt) {
          setWorkspace({ ...EMPTY_WORKSPACE, profile });
          setDeskUnlocked(false);
        } else {
          const data = await loadWorkspaceData(meta.ownerUid);
          setWorkspace(data);
          setDeskUnlocked(true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('Quota exceeded')) {
          notify('Se alcanzó el límite diario gratuito de la base de datos.', 'error');
        } else {
          notify('No se pudo verificar la vinculación de esta computadora.', 'error');
        }
        clearLinkedDeviceMeta();
        setLinkSession(null);
        setAwaitingLinkDevice(true);
      } finally {
        setLoadingData(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      // Anonymous sessions belong to linked PCs only: they never count as
      // "signed in" owners and must not pass the email-verified gate.
      if (firebaseUser?.isAnonymous) {
        setUser(firebaseUser);
        setAuthReady(true);
        setAwaitingLinkDevice(false);
        void (async () => {
          const meta = getLinkedDeviceMeta();
          if (meta && meta.deviceId === firebaseUser.uid) {
            await enterLinkedWorkspace(meta);
          } else {
            clearLinkedDeviceMeta();
            setLinkSession(null);
            setWorkspace(EMPTY_WORKSPACE);
            setDeskUnlocked(false);
            setAwaitingLinkDevice(true);
          }
        })();
        return;
      }
      if (firebaseUser && !firebaseUser.emailVerified) {
        setAuthError('Tu cuenta necesita correo electrónico verificado para ingresar.');
        void signOut(auth);
        setUser(null);
        setAuthReady(true);
        setWorkspace(EMPTY_WORKSPACE);
        setDeskUnlocked(false);
        setAwaitingLinkDevice(false);
        setLinkSession(null);
        return;
      }
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setDeskUnlocked(false);
        setAwaitingLinkDevice(false);
        setLinkSession(null);
        void bootstrapSession(firebaseUser);
      } else {
        setWorkspace(EMPTY_WORKSPACE);
        setDeskUnlocked(false);
        setAwaitingLinkDevice(false);
        setLinkSession(null);
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts: Ctrl+K (search) and Ctrl+Shift+L (instant lock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!deskUnlocked) return;
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === 'l' &&
        workspace.profile?.lockEnabled
      ) {
        e.preventDefault();
        lockDesk();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deskUnlocked, workspace.profile?.lockEnabled, lockDesk]);

  // Automatic inactivity lock: 10 min idle on devices with the personal lock enabled
  useEffect(() => {
    if (!user || !deskUnlocked) return;
    if (!workspace.profile?.lockEnabled) return;
    const IDLE_MS = 10 * 60 * 1000;
    let timer = window.setTimeout(() => {
      lockDesk();
    }, IDLE_MS);
    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        lockDesk();
      }, IDLE_MS);
    };
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    for (const ev of events) window.addEventListener(ev, resetTimer, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, resetTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspace.profile?.lockEnabled, deskUnlocked, lockDesk]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await setPersistence(auth, browserLocalPersistence);
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'Este dominio no está autorizado en Firebase. Agrégalo en Authentication → Settings → Authorized domains.',
        );
        return;
      }
      if (code === 'auth/operation-not-allowed') {
        setAuthError('El proveedor de Google no está habilitado en Firebase Authentication.');
        return;
      }
      setAuthError('No se pudo completar el inicio de sesión. Intenta nuevamente.');
    }
  };

  // Starts an anonymous Firebase session on this PC so it can create a
  // pairing request. onAuthStateChanged then routes to the QR screen.
  const handleStartLinkDevice = async () => {
    setAuthError(null);
    try {
      await setPersistence(auth, browserLocalPersistence);
      await signInAnonymously(auth);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'El acceso anónimo no está habilitado. Actívalo en Firebase → Authentication → Sign-in method → Anónimo.',
        );
        return;
      }
      setAuthError('No se pudo iniciar la vinculación de este dispositivo.');
    }
  };

  const handleSignOut = async () => {
    clearLinkedDeviceMeta();
    setLinkSession(null);
    setAwaitingLinkDevice(false);
    await signOut(auth);
    setWorkspace(EMPTY_WORKSPACE);
    setDeskUnlocked(false);
    setActiveSection('inicio');
  };

  // Forgets the stored link and shows the QR screen again (revoked or
  // manually unlinked from this PC). The anonymous session is kept.
  const handleUnlinkThisDevice = useCallback(() => {
    clearLinkedDeviceMeta();
    setLinkSession(null);
    setAwaitingLinkDevice(true);
    setWorkspace(EMPTY_WORKSPACE);
    setDeskUnlocked(false);
    setActiveSection('inicio');
    notify('Esta computadora fue desvinculada de tu agenda.');
  }, [notify]);

  // Real-time revocation watcher: if the phone disconnects this PC (or the
  // device doc disappears), the anonymous session loses access instantly.
  useEffect(() => {
    if (!user?.isAnonymous || !linkSession) return;
    const unsub = subscribeLinkedDevice(
      linkSession.ownerUid,
      linkSession.deviceId,
      (record) => {
        if (!record || record.status !== 'active') {
          handleUnlinkThisDevice();
          notify('Este dispositivo fue desvinculado desde tu celular.', 'error');
        }
      },
      () => {
        // Listener errors are handled by the next read/write; do nothing.
      },
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, linkSession]);

  const handleNavigate = useCallback((section: NavSection, itemId?: string) => {
    setActiveSection(section);
    setFocusId(itemId || null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const urgentDeadlinesCount = useMemo(
    () =>
      workspace.deadlines.filter(
        (d) => d.status === 'Pendiente' && getDeadlineVisual(d).level === 'red',
      ).length,
    [workspace.deadlines],
  );

  // Zero-Google-login encrypted read-only Meeting Pass viewer
  if (activeMeetingPass) {
    return (
      <MeetingPassViewer
        payload={activeMeetingPass}
        onExit={(reason) => {
          setActiveMeetingPass(null);
          setPassModeOpen(false);
          setInitialPassEnvelope(null);
          if (reason) setAuthError(reason);
        }}
      />
    );
  }

  // Zero-Google-login Meeting Pass unlock screen (when opening #pase= link or choosing Reunión tab)
  if (initialPassEnvelope || passModeOpen) {
    return (
      <MeetingPassUnlockScreen
        initialEnvelope={initialPassEnvelope}
        onUnlocked={(payload) => {
          setInitialPassEnvelope(null);
          setPassModeOpen(false);
          setActiveMeetingPass(payload);
        }}
        onBack={() => {
          setInitialPassEnvelope(null);
          setPassModeOpen(false);
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9]">
        <div className="text-center">
          <p className="font-editorial text-2xl font-semibold text-[#10233F]">
            Mi Agenda Jurídica
          </p>
          <p className="mt-2 text-xs text-[#7B8797]">Preparando tu escritorio privado...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginScreen
        onSignIn={handleSignIn}
        onStartLinkDevice={handleStartLinkDevice}
        onOpenMeetingPass={() => setPassModeOpen(true)}
        error={authError}
        pendingMobileKey={Boolean(pendingLinkApproval)}
      />
    );
  }

  if (loadingData && !workspace.profile && !awaitingLinkDevice) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9]">
        <div className="text-center">
          <p className="font-editorial text-2xl font-semibold text-[#10233F]">
            Cargando tu despacho...
          </p>
          <p className="mt-2 text-xs text-[#7B8797]">Sincronizando expedientes y agenda</p>
        </div>
      </div>
    );
  }

  // Owner's phone approves a scanned PC pairing QR (?vincular= link)
  if (pendingLinkApproval && !user.isAnonymous) {
    return (
      <DeviceApproveScreen
        uid={user.uid}
        userEmail={user.email}
        profile={workspace.profile}
        params={pendingLinkApproval}
        onDone={() => {
          setPendingLinkApproval(null);
          // Identity was already verified inside DeviceApproveScreen
          // (password or biometric when the desk lock is enabled), so load
          // the full workspace directly instead of asking for the lock again.
          setLoadingData(true);
          void loadWorkspaceData(user.uid, user.displayName)
            .then((data) => {
              setWorkspace(data);
              setDeskUnlocked(true);
            })
            .catch(() => {
              notify('La computadora fue autorizada. Toca para cargar tu agenda.', 'error');
              void bootstrapSession(user, true);
            })
            .finally(() => setLoadingData(false));
        }}
      />
    );
  }

  // Anonymous PC session without a valid link: show the pairing QR screen.
  // ZERO workspace data is loaded until the phone approves the request.
  if (user.isAnonymous && (!linkSession || awaitingLinkDevice)) {
    return (
      <LinkDeviceWaitScreen
        onLinked={(meta) => {
          setAwaitingLinkDevice(false);
          setLinkConfirmOwner(meta.ownerUid);
          void enterLinkedWorkspace(meta);
        }}
        onCancelSignOut={() => {
          void handleSignOut();
        }}
      />
    );
  }

  // Post-link identity confirmation (shown once per fresh link): the PC
  // displays the OWNER ACCOUNT identity so the user can detect a wrong
  // account before trusting the agenda. "Desvincular" deletes this PC's
  // own linkedDevices doc server-side and returns to the QR screen.
  if (linkConfirmOwner && linkSession && workspace.profile) {
    const ownerName =
      workspace.profile.lawyerName || workspace.profile.officeName || 'Tu cuenta';
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#10233F] p-4 sm:p-6">
        <div className="w-full max-w-md rounded-xl border border-white/10 bg-white p-7 shadow-2xl">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#E4D5B5] bg-[#FBF8F1] text-[#8D6E2E]">
            <MonitorSmartphone className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-editorial text-2xl font-semibold text-[#10233F]">
            Computadora vinculada
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5A6779]">
            Esta PC quedó conectada a la siguiente cuenta. Verifica que sea la tuya antes de
            continuar:
          </p>
          <dl className="mt-4 space-y-2 rounded-xl border border-[#E2E7EE] bg-[#FBF8F1]/60 p-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="font-medium text-[#7B8797]">Cuenta propietaria</dt>
              <dd className="truncate font-semibold text-[#10233F]">{ownerName}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="font-medium text-[#7B8797]">Este dispositivo</dt>
              <dd className="truncate font-semibold text-[#10233F]">{getDeviceHint()}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="font-medium text-[#7B8797]">Estado</dt>
              <dd className="font-semibold text-[#15803D]">Vinculada y activa</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-[#7B8797]">
            Si la cuenta mostrada NO es la tuya, desvincula esta PC de inmediato: no se guardará
            ningún dato en la cuenta equivocada.
          </p>
          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={() => setLinkConfirmOwner(null)}
              className="w-full rounded-lg bg-[#10233F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3358]"
            >
              Es mi cuenta · Entrar a mi agenda
            </button>
            <button
              type="button"
              onClick={() => {
                const owner = linkConfirmOwner;
                setLinkConfirmOwner(null);
                setAwaitingLinkDevice(true);
                void selfUnlinkDevice(owner)
                  .catch(() => undefined)
                  .finally(() => {
                    setLinkSession(null);
                    setWorkspace(EMPTY_WORKSPACE);
                    setDeskUnlocked(false);
                  });
              }}
              className="w-full rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2]"
            >
              No es mi cuenta · Desvincular esta PC
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (workspace.profile?.lockEnabled && !deskUnlocked) {
    return (
      <DeskLockScreen
        profile={workspace.profile}
        onUnlock={() => {
          void refreshWorkspace(user);
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  const uid = effectiveUid();

  return (
    <>
      <AppShell
        active={activeSection}
        onNavigate={(sec) => handleNavigate(sec)}
        profile={workspace.profile}
        urgentDeadlinesCount={urgentDeadlinesCount}
        onOpenSearch={() => setSearchOpen(true)}
        onLockDesk={lockDesk}
        linkedDevice={Boolean(linkSession)}
      >
        {activeSection === 'inicio' && (
          <DashboardView
            uid={uid}
            workspace={workspace}
            onNavigate={handleNavigate}
            onNotify={notify}
            onQuickAddNote={async (content) => {
              const created = await createEntity<NoteRecord>(uid, 'notes', {
                title: '',
                content,
                kind: 'Nota',
                priority: 'Media',
                dueDate: '',
                completed: false,
                pinned: false,
                caseId: '',
                clientId: '',
              });
              setWorkspace((prev) => ({ ...prev, notes: [created, ...prev.notes] }));
              notify('Nota rápida guardada.');
            }}
            onToggleTask={async (note) => {
              const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = note;
              void _o;
              void _c;
              void _u;
              const updated = await updateEntity<NoteRecord>(uid, 'notes', id, {
                ...rest,
                completed: !note.completed,
              });
              setWorkspace((prev) => ({
                ...prev,
                notes: prev.notes.map((n) => (n.id === id ? updated : n)),
              }));
              notify(updated.completed ? 'Tarea completada.' : 'Tarea reabierta.');
            }}
            onSeedSampleData={async () => {
              await seedSampleLegalData(uid);
              await refreshWorkspace(user);
              notify('Datos de ejemplo cargados.');
            }}
          />
        )}

        {activeSection === 'agenda' && (
          <AgendaView workspace={workspace} onNavigate={(sec) => handleNavigate(sec)} />
        )}

        {activeSection === 'expedientes' && (
          <CasesView
            workspace={workspace}
            focusId={focusId}
            onClearFocus={() => setFocusId(null)}
            onNavigate={(sec) => handleNavigate(sec)}
            onCreate={async (input) => {
              const created = await createEntity<LegalCaseRecord>(uid, 'cases', input);
              setWorkspace((prev) => ({ ...prev, cases: [created, ...prev.cases] }));
              notify('Expediente registrado.');
            }}
            onUpdate={async (id, input) => {
              const updated = await updateEntity<LegalCaseRecord>(uid, 'cases', id, input);
              setWorkspace((prev) => ({
                ...prev,
                cases: prev.cases.map((c) => (c.id === id ? updated : c)),
              }));
              notify('Expediente actualizado.');
            }}
            onDelete={async (id) => {
              await deleteEntity(uid, 'cases', id);
              setWorkspace((prev) => ({
                ...prev,
                cases: prev.cases.filter((c) => c.id !== id),
              }));
              notify('Expediente eliminado.');
            }}
          />
        )}

        {activeSection === 'clientes' && (
          <ClientsView
            workspace={workspace}
            focusId={focusId}
            onClearFocus={() => setFocusId(null)}
            onNavigate={handleNavigate}
            onCreate={async (input) => {
              const created = await createEntity<ClientRecord>(uid, 'clients', input);
              setWorkspace((prev) => ({
                ...prev,
                clients: [...prev.clients, created].sort((a, b) =>
                  a.fullName.localeCompare(b.fullName, 'es'),
                ),
              }));
              notify('Cliente registrado.');
            }}
            onUpdate={async (id, input) => {
              const updated = await updateEntity<ClientRecord>(uid, 'clients', id, input);
              setWorkspace((prev) => ({
                ...prev,
                clients: prev.clients
                  .map((cl) => (cl.id === id ? updated : cl))
                  .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es')),
              }));
              notify('Ficha de cliente actualizada.');
            }}
            onDelete={async (id) => {
              await deleteEntity(uid, 'clients', id);
              setWorkspace((prev) => ({
                ...prev,
                clients: prev.clients.filter((cl) => cl.id !== id),
              }));
              notify('Cliente eliminado.');
            }}
          />
        )}

        {activeSection === 'audiencias' && (
          <HearingsView
            workspace={workspace}
            onCreate={async (input) => {
              const created = await createEntity<HearingRecord>(uid, 'hearings', input);
              setWorkspace((prev) => ({
                ...prev,
                hearings: [...prev.hearings, created].sort((a, b) =>
                  `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`),
                ),
              }));
              notify('Actividad registrada en tu agenda.');
            }}
            onUpdate={async (id, input) => {
              const updated = await updateEntity<HearingRecord>(uid, 'hearings', id, input);
              setWorkspace((prev) => ({
                ...prev,
                hearings: prev.hearings
                  .map((h) => (h.id === id ? updated : h))
                  .sort((a, b) =>
                    `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`),
                  ),
              }));
              notify('Actividad actualizada.');
            }}
            onDelete={async (id) => {
              await deleteEntity(uid, 'hearings', id);
              setWorkspace((prev) => ({
                ...prev,
                hearings: prev.hearings.filter((h) => h.id !== id),
              }));
              notify('Actividad eliminada.');
            }}
          />
        )}

        {activeSection === 'plazos' && (
          <DeadlinesView
            workspace={workspace}
            onCreate={async (input) => {
              const created = await createEntity<DeadlineRecord>(uid, 'deadlines', input);
              setWorkspace((prev) => ({
                ...prev,
                deadlines: [...prev.deadlines, created].sort((a, b) =>
                  a.dueDate.localeCompare(b.dueDate),
                ),
              }));
              notify('Plazo procesal registrado.');
            }}
            onUpdate={async (id, input) => {
              const updated = await updateEntity<DeadlineRecord>(uid, 'deadlines', id, input);
              setWorkspace((prev) => ({
                ...prev,
                deadlines: prev.deadlines
                  .map((d) => (d.id === id ? updated : d))
                  .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
              }));
              notify('Plazo procesal actualizado.');
            }}
            onDelete={async (id) => {
              await deleteEntity(uid, 'deadlines', id);
              setWorkspace((prev) => ({
                ...prev,
                deadlines: prev.deadlines.filter((d) => d.id !== id),
              }));
              notify('Plazo eliminado.');
            }}
          />
        )}

        {activeSection === 'actuaciones' && (
          <ProceedingsView
            workspace={workspace}
            onCreate={async (input) => {
              const created = await createEntity<ProceedingRecord>(uid, 'proceedings', input);
              setWorkspace((prev) => ({
                ...prev,
                proceedings: [created, ...prev.proceedings].sort((a, b) =>
                  b.date.localeCompare(a.date),
                ),
              }));
              notify('Actuación registrada.');
            }}
            onUpdate={async (id, input) => {
              const updated = await updateEntity<ProceedingRecord>(uid, 'proceedings', id, input);
              setWorkspace((prev) => ({
                ...prev,
                proceedings: prev.proceedings
                  .map((p) => (p.id === id ? updated : p))
                  .sort((a, b) => b.date.localeCompare(a.date)),
              }));
              notify('Actuación actualizada.');
            }}
            onDelete={async (id) => {
              await deleteEntity(uid, 'proceedings', id);
              setWorkspace((prev) => ({
                ...prev,
                proceedings: prev.proceedings.filter((p) => p.id !== id),
              }));
              notify('Actuación eliminada.');
            }}
          />
        )}

        {activeSection === 'documentos' && (
          <DocumentsView
            workspace={workspace}
            onNotify={notify}
            onCreate={async (input, explicitId) => {
              const created = await createEntity<LegalDocumentRecord>(
                uid,
                'documents',
                input,
                explicitId,
              );
              setWorkspace((prev) => ({ ...prev, documents: [created, ...prev.documents] }));
              notify('Documento registrado.');
            }}
            onUpdate={async (id, input) => {
              const updated = await updateEntity<LegalDocumentRecord>(uid, 'documents', id, input);
              setWorkspace((prev) => ({
                ...prev,
                documents: prev.documents.map((d) => (d.id === id ? updated : d)),
              }));
              notify('Documento actualizado.');
            }}
            onDelete={async (id) => {
              await deleteEntity(uid, 'documents', id);
              setWorkspace((prev) => ({
                ...prev,
                documents: prev.documents.filter((d) => d.id !== id),
              }));
              notify('Documento eliminado.');
            }}
          />
        )}

        {activeSection === 'notas' && (
          <NotesView
            workspace={workspace}
            onCreate={async (input) => {
              const created = await createEntity<NoteRecord>(uid, 'notes', input);
              setWorkspace((prev) => ({ ...prev, notes: [created, ...prev.notes] }));
              notify('Nota guardada.');
            }}
            onUpdate={async (id, input) => {
              const updated = await updateEntity<NoteRecord>(uid, 'notes', id, input);
              setWorkspace((prev) => ({
                ...prev,
                notes: prev.notes.map((n) => (n.id === id ? updated : n)),
              }));
              notify('Nota actualizada.');
            }}
            onDelete={async (id) => {
              await deleteEntity(uid, 'notes', id);
              setWorkspace((prev) => ({
                ...prev,
                notes: prev.notes.filter((n) => n.id !== id),
              }));
              notify('Nota eliminada.');
            }}
          />
        )}

        {activeSection === 'honorarios' && (
          <FeesView
            workspace={workspace}
            onCreate={async (input) => {
              const created = await createEntity<FeeRecord>(uid, 'fees', input);
              setWorkspace((prev) => ({ ...prev, fees: [created, ...prev.fees] }));
              notify('Acuerdo de honorarios registrado.');
            }}
            onUpdate={async (id, input) => {
              const updated = await updateEntity<FeeRecord>(uid, 'fees', id, input);
              setWorkspace((prev) => ({
                ...prev,
                fees: prev.fees.map((f) => (f.id === id ? updated : f)),
              }));
              notify('Registro de honorarios actualizado.');
            }}
            onDelete={async (id) => {
              await deleteEntity(uid, 'fees', id);
              setWorkspace((prev) => ({
                ...prev,
                fees: prev.fees.filter((f) => f.id !== id),
              }));
              notify('Registro de honorarios eliminado.');
            }}
          />
        )}

        {activeSection === 'informes' && <ReportsView workspace={workspace} />}

        {activeSection === 'configuracion' && (
          <SettingsView
            uid={uid}
            userEmail={user.email}
            workspace={workspace}
            onRefreshWorkspace={() => refreshWorkspace(user)}
            onSignOut={handleSignOut}
            onNotify={notify}
            isLinkedDevice={Boolean(linkSession)}
            onUnlinkThisDevice={handleUnlinkThisDevice}
            onOpenManualLink={(params) => setPendingLinkApproval(params)}
          />
        )}
      </AppShell>

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        workspace={workspace}
        onSelectResult={handleNavigate}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AgendaApp />
    </ErrorBoundary>
  );
}
