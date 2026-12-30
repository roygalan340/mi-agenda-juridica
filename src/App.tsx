import {
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DeskLockScreen } from './components/auth/DeskLockScreen';
import { LoginScreen } from './components/auth/LoginScreen';
import { MeetingPassUnlockScreen } from './components/auth/MeetingPassUnlockScreen';
import { MeetingPassViewer } from './components/auth/MeetingPassViewer';
import { MobileKeyApproveScreen } from './components/auth/MobileKeyApproveScreen';
import { TempKeyWaitScreen } from './components/auth/TempKeyWaitScreen';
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
  clearApprovalParamsFromUrl,
  getActiveTempSessionMeta,
  isTempModeFlagged,
  parseApprovalParamsFromUrl,
  ParsedApprovalParams,
  revokeTempSession,
  saveActiveTempSessionMeta,
  setTempModeFlagged,
  subscribeTempSession,
} from './lib/tempSession';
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

  // Temporary PC / Mobile QR key approval state
  const [pendingApproval, setPendingApproval] = useState<ParsedApprovalParams | null>(() => {
    const parsed = parseApprovalParamsFromUrl();
    if (parsed) clearApprovalParamsFromUrl();
    return parsed;
  });
  const [awaitingTempKey, setAwaitingTempKey] = useState(false);
  const [activeTempSession, setActiveTempSession] = useState<{
    sessionId: string;
    expiresAtMs: number;
  } | null>(() => getActiveTempSessionMeta());
  const [nowTick, setNowTick] = useState(() => Date.now());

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

  const refreshWorkspace = useCallback(
    async (targetUser?: User | null) => {
      const current = targetUser ?? user;
      if (!current) return;
      setLoadingData(true);
      try {
        const data = await loadWorkspaceData(current.uid, current.displayName);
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
    [user, notify],
  );

  const bootstrapSession = useCallback(
    async (firebaseUser: User, skipPendingCheck = false) => {
      setLoadingData(true);
      try {
        // Gate 1: If user arrived via a scanned QR key link on their phone, wait for MobileKeyApproveScreen
        if (!skipPendingCheck && pendingApproval) {
          const profile = await ensureUserProfile(firebaseUser.uid, firebaseUser.displayName);
          setWorkspace({ ...EMPTY_WORKSPACE, profile });
          setDeskUnlocked(false);
          setAwaitingTempKey(false);
          return;
        }

        // Gate 2: If this tab requested temporary PC mode, require a cryptographically approved mobile key
        if (isTempModeFlagged()) {
          const existingTemp = getActiveTempSessionMeta();
          if (!existingTemp) {
            setWorkspace(EMPTY_WORKSPACE);
            setDeskUnlocked(false);
            setActiveTempSession(null);
            setAwaitingTempKey(true);
            return;
          }
          setActiveTempSession(existingTemp);
          setAwaitingTempKey(false);
        } else {
          setAwaitingTempKey(false);
          setActiveTempSession(null);
        }

        // Gate 3: Load only the lightweight profile first so sensitive records never reach memory before unlock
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
    [notify, pendingApproval],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser && !firebaseUser.emailVerified) {
        setAuthError('Tu cuenta necesita correo electrónico verificado para ingresar.');
        void signOut(auth);
        setUser(null);
        setAuthReady(true);
        setWorkspace(EMPTY_WORKSPACE);
        setDeskUnlocked(false);
        setAwaitingTempKey(false);
        setActiveTempSession(null);
        return;
      }
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setDeskUnlocked(false);
        void bootstrapSession(firebaseUser);
      } else {
        setWorkspace(EMPTY_WORKSPACE);
        setDeskUnlocked(false);
        setAwaitingTempKey(false);
        setActiveTempSession(null);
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

  // Automatic inactivity lock: 2 min on temporary PCs, 10 min on personal device with lock enabled
  useEffect(() => {
    if (!user || !deskUnlocked) return;
    if (!workspace.profile?.lockEnabled && !activeTempSession) return;
    const IDLE_MS = activeTempSession ? 2 * 60 * 1000 : 10 * 60 * 1000;
    let timer = window.setTimeout(() => {
      if (activeTempSession && !workspace.profile?.lockEnabled) {
        void handleEndTempSession('Sesión temporal cerrada por inactividad.');
      } else {
        lockDesk();
      }
    }, IDLE_MS);
    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (activeTempSession && !workspace.profile?.lockEnabled) {
          void handleEndTempSession('Sesión temporal cerrada por inactividad.');
        } else {
          lockDesk();
        }
      }, IDLE_MS);
    };
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    for (const ev of events) window.addEventListener(ev, resetTimer, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, resetTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspace.profile?.lockEnabled, deskUnlocked, activeTempSession, lockDesk]);

  const handleSignIn = async (tempMode = false) => {
    setAuthError(null);
    try {
      await setPersistence(auth, tempMode ? browserSessionPersistence : browserLocalPersistence);
      setTempModeFlagged(tempMode);
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setTempModeFlagged(false);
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

  const handleSignOut = async () => {
    const tempId = activeTempSession?.sessionId;
    if (tempId && user) {
      try {
        await revokeTempSession(user.uid, tempId);
      } catch {
        // Ignore if already revoked/deleted
      }
    }
    setTempModeFlagged(false);
    setAwaitingTempKey(false);
    setActiveTempSession(null);
    await signOut(auth);
    setWorkspace(EMPTY_WORKSPACE);
    setDeskUnlocked(false);
    setActiveSection('inicio');
  };

  const handleEndTempSession = useCallback(
    async (reason?: string) => {
      const tempId = activeTempSession?.sessionId;
      if (tempId && user) {
        try {
          await revokeTempSession(user.uid, tempId);
        } catch {
          // Ignore network error on forced logout
        }
      }
      setTempModeFlagged(false);
      setAwaitingTempKey(false);
      setActiveTempSession(null);
      setWorkspace(EMPTY_WORKSPACE);
      setDeskUnlocked(false);
      await signOut(auth);
      if (reason) setAuthError(reason);
    },
    [activeTempSession?.sessionId, user],
  );

  // Real-time remote revocation & expiration watcher for active temporary PC session (1 doc)
  useEffect(() => {
    if (!user || !activeTempSession) return;
    const tick = window.setInterval(() => {
      setNowTick(Date.now());
      if (activeTempSession.expiresAtMs <= Date.now()) {
        void handleEndTempSession('El tiempo del acceso temporal terminó. Vuelve a escanear la llave.');
      }
    }, 15000);
    const unsub = subscribeTempSession(user.uid, activeTempSession.sessionId, (record) => {
      if (!record || record.status !== 'approved') {
        void handleEndTempSession('Esta sesión temporal fue cerrada desde tu celular.');
      }
    });
    return () => {
      window.clearInterval(tick);
      unsub();
    };
  }, [user, activeTempSession, handleEndTempSession]);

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
        onOpenMeetingPass={() => setPassModeOpen(true)}
        error={authError}
        pendingMobileKey={Boolean(pendingApproval)}
      />
    );
  }

  if (loadingData && !workspace.profile && !awaitingTempKey) {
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

  // Mobile approval screen when QR key link is opened on the owner's phone
  if (pendingApproval) {
    return (
      <MobileKeyApproveScreen
        uid={user.uid}
        profile={workspace.profile}
        params={pendingApproval}
        onDone={() => {
          setPendingApproval(null);
          void bootstrapSession(user, true);
        }}
      />
    );
  }

  // Temporary PC waits here with ZERO workspace data until approved by the owner's phone
  if (awaitingTempKey) {
    return (
      <TempKeyWaitScreen
        uid={user.uid}
        userEmail={user.email}
        onApproved={(sessionId, sessionExpiresAtMs) => {
          saveActiveTempSessionMeta(sessionId, sessionExpiresAtMs);
          setActiveTempSession({ sessionId, expiresAtMs: sessionExpiresAtMs });
          setAwaitingTempKey(false);
          setNowTick(Date.now());
          void refreshWorkspace(user);
        }}
        onCancelSignOut={() => {
          void handleSignOut();
        }}
      />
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

  const uid = user.uid;
  const tempMinutesLeft = activeTempSession
    ? Math.max(1, Math.ceil((activeTempSession.expiresAtMs - nowTick) / 60000))
    : null;

  return (
    <>
      <AppShell
        active={activeSection}
        onNavigate={(sec) => handleNavigate(sec)}
        profile={workspace.profile}
        urgentDeadlinesCount={urgentDeadlinesCount}
        onOpenSearch={() => setSearchOpen(true)}
        onLockDesk={lockDesk}
        tempSessionMinutesLeft={tempMinutesLeft}
        onEndTempSession={() => {
          void handleEndTempSession();
        }}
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
            onOpenManualApproval={(params) => setPendingApproval(params)}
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
