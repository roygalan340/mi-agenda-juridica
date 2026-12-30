import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { deleteLocalFile, getLocalFile, saveLocalFile } from '../../lib/fileStore';
import {
  formatGreeting,
  formatLongDateES,
  formatShortDate,
  getDeadlineVisual,
  getMonthGridDays,
  safeExternalUrl,
  todayISO,
} from '../../lib/utils';
import { NavSection, NoteRecord, WorkspaceData } from '../../types';
import { Modal } from '../ui/Modal';

const DEFAULT_BANNER_SRC = '/src/assets/images/legal_office_banner_1798603699575.jpg';

type BannerPosition = 'top' | 'center' | 'bottom';

interface BannerPrefs {
  mode: 'default' | 'local' | 'url';
  url?: string;
  position: BannerPosition;
}

const POSITION_CLASS: Record<BannerPosition, string> = {
  top: 'object-top',
  center: 'object-center',
  bottom: 'object-bottom',
};

function readBannerPrefs(uid: string): BannerPrefs {
  try {
    const raw = localStorage.getItem(`agenda_hero_banner_${uid}`);
    if (!raw) return { mode: 'default', position: 'center' };
    const parsed = JSON.parse(raw) as Partial<BannerPrefs>;
    const mode = parsed.mode === 'local' || parsed.mode === 'url' ? parsed.mode : 'default';
    const position =
      parsed.position === 'top' || parsed.position === 'bottom' ? parsed.position : 'center';
    const url = typeof parsed.url === 'string' ? parsed.url : '';
    return { mode, url, position };
  } catch {
    return { mode: 'default', position: 'center' };
  }
}

function writeBannerPrefs(uid: string, prefs: BannerPrefs): void {
  try {
    localStorage.setItem(`agenda_hero_banner_${uid}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

interface DashboardViewProps {
  uid: string;
  workspace: WorkspaceData;
  onNavigate: (section: NavSection, focusId?: string) => void;
  onQuickAddNote: (content: string) => Promise<void>;
  onToggleTask: (note: NoteRecord) => Promise<void>;
  onSeedSampleData: () => Promise<void>;
  onNotify: (text: string, tone?: 'success' | 'error') => void;
}

const WEEKDAYS_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function DashboardView({
  uid,
  workspace,
  onNavigate,
  onQuickAddNote,
  onToggleTask,
  onSeedSampleData,
  onNotify,
}: DashboardViewProps) {
  const today = todayISO();
  const [calCursor, setCalCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDay, setSelectedDay] = useState(today);
  const [quickNote, setQuickNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Editable Inicio banner image state
  const bannerBlobKey = `hero_banner_${uid}`;
  const [bannerPrefs, setBannerPrefs] = useState<BannerPrefs>(() => readBannerPrefs(uid));
  const [localBannerUrl, setLocalBannerUrl] = useState<string | null>(null);
  const [bannerLoadError, setBannerLoadError] = useState(false);

  const [bannerModalOpen, setBannerModalOpen] = useState(false);
  const [draftPosition, setDraftPosition] = useState<BannerPosition>('center');
  const [draftUrl, setDraftUrl] = useState('');
  const [draftFile, setDraftFile] = useState<File | null>(null);
  const [draftPreviewUrl, setDraftPreviewUrl] = useState<string | null>(null);
  const [savingBanner, setSavingBanner] = useState(false);
  const bannerFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const prefs = readBannerPrefs(uid);
    setBannerPrefs(prefs);
    setBannerLoadError(false);
    let activeUrl: string | null = null;
    let cancelled = false;

    if (prefs.mode === 'local') {
      void getLocalFile(bannerBlobKey)
        .then((blob) => {
          if (cancelled) return;
          if (blob) {
            activeUrl = URL.createObjectURL(blob);
            setLocalBannerUrl(activeUrl);
          } else {
            setLocalBannerUrl(null);
          }
        })
        .catch(() => {
          if (!cancelled) setLocalBannerUrl(null);
        });
    } else {
      setLocalBannerUrl(null);
    }

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [uid, bannerBlobKey]);

  useEffect(() => {
    if (!draftFile) {
      setDraftPreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(draftFile);
    setDraftPreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [draftFile]);

  const resolvedBannerSrc = useMemo(() => {
    if (bannerLoadError) return DEFAULT_BANNER_SRC;
    if (bannerPrefs.mode === 'local' && localBannerUrl) return localBannerUrl;
    if (bannerPrefs.mode === 'url') {
      const safe = safeExternalUrl(bannerPrefs.url);
      if (safe) return safe;
    }
    return DEFAULT_BANNER_SRC;
  }, [bannerPrefs, localBannerUrl, bannerLoadError]);

  const openBannerEditor = () => {
    setDraftPosition(bannerPrefs.position);
    setDraftUrl(bannerPrefs.mode === 'url' ? bannerPrefs.url || '' : '');
    setDraftFile(null);
    setBannerModalOpen(true);
  };

  const handleSelectBannerFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('Selecciona un archivo de imagen válido (JPG, PNG o WebP).', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onNotify('La imagen no debe superar los 10 MB.', 'error');
      return;
    }
    setDraftFile(file);
    setDraftUrl('');
  };

  const handleSaveBanner = async (e: FormEvent) => {
    e.preventDefault();
    setSavingBanner(true);
    try {
      if (draftFile) {
        await saveLocalFile(bannerBlobKey, draftFile);
        const nextUrl = URL.createObjectURL(draftFile);
        setLocalBannerUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });
        const nextPrefs: BannerPrefs = { mode: 'local', position: draftPosition };
        writeBannerPrefs(uid, nextPrefs);
        setBannerPrefs(nextPrefs);
        setBannerLoadError(false);
        setBannerModalOpen(false);
        onNotify('Imagen de inicio actualizada.');
        return;
      }

      if (draftUrl.trim()) {
        const safe = safeExternalUrl(draftUrl);
        if (!safe) {
          onNotify('Ingresa un enlace válido que comience con https:// o http://.', 'error');
          return;
        }
        await deleteLocalFile(bannerBlobKey).catch(() => undefined);
        setLocalBannerUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        const nextPrefs: BannerPrefs = { mode: 'url', url: safe, position: draftPosition };
        writeBannerPrefs(uid, nextPrefs);
        setBannerPrefs(nextPrefs);
        setBannerLoadError(false);
        setBannerModalOpen(false);
        onNotify('Imagen de inicio actualizada.');
        return;
      }

      // Update only framing position for current image
      const nextPrefs: BannerPrefs = { ...bannerPrefs, position: draftPosition };
      writeBannerPrefs(uid, nextPrefs);
      setBannerPrefs(nextPrefs);
      setBannerModalOpen(false);
      onNotify('Encuadre de la imagen actualizado.');
    } catch {
      onNotify('No se pudo guardar la imagen. Intenta nuevamente.', 'error');
    } finally {
      setSavingBanner(false);
    }
  };

  const handleResetBanner = async () => {
    setSavingBanner(true);
    try {
      await deleteLocalFile(bannerBlobKey).catch(() => undefined);
      setLocalBannerUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      const nextPrefs: BannerPrefs = { mode: 'default', position: 'center' };
      writeBannerPrefs(uid, nextPrefs);
      setBannerPrefs(nextPrefs);
      setBannerLoadError(false);
      setDraftFile(null);
      setDraftUrl('');
      setDraftPosition('center');
      setBannerModalOpen(false);
      onNotify('Imagen predeterminada restaurada.');
    } finally {
      setSavingBanner(false);
    }
  };

  const modalPreviewSrc = useMemo(() => {
    if (draftPreviewUrl) return draftPreviewUrl;
    if (draftUrl.trim()) {
      const safe = safeExternalUrl(draftUrl);
      if (safe) return safe;
    }
    return resolvedBannerSrc;
  }, [draftPreviewUrl, draftUrl, resolvedBannerSrc]);

  const monthLabel = useMemo(() => {
    const raw = new Intl.DateTimeFormat('es-ES', {
      month: 'long',
      year: 'numeric',
    }).format(new Date(calCursor.year, calCursor.month, 1));
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [calCursor]);

  const monthCells = useMemo(
    () => getMonthGridDays(calCursor.year, calCursor.month),
    [calCursor],
  );

  const activeCases = useMemo(
    () => workspace.cases.filter((c) => c.status === 'Activo'),
    [workspace.cases],
  );

  const todayHearings = useMemo(
    () => workspace.hearings.filter((h) => h.date === today && h.status !== 'Cancelada'),
    [workspace.hearings, today],
  );

  const upcomingHearings = useMemo(
    () =>
      workspace.hearings
        .filter((h) => h.date >= today && h.status !== 'Cancelada' && h.status !== 'Realizada')
        .slice(0, 5),
    [workspace.hearings, today],
  );

  const activeDeadlines = useMemo(
    () =>
      workspace.deadlines
        .filter((d) => d.status === 'Pendiente')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [workspace.deadlines],
  );

  const urgentDeadlinesCount = useMemo(
    () => activeDeadlines.filter((d) => getDeadlineVisual(d).level === 'red').length,
    [activeDeadlines],
  );

  const pendingTasks = useMemo(
    () => workspace.notes.filter((n) => n.kind === 'Tarea' && !n.completed),
    [workspace.notes],
  );

  const reminders = useMemo(
    () =>
      workspace.notes
        .filter((n) => (n.kind === 'Recordatorio' || n.pinned) && !n.completed)
        .slice(0, 4),
    [workspace.notes],
  );

  const latestCases = useMemo(() => workspace.cases.slice(0, 5), [workspace.cases]);

  const dayEventsMap = useMemo(() => {
    const map = new Map<string, { hearings: number; deadlines: number; reminders: number }>();
    const bump = (date: string, key: 'hearings' | 'deadlines' | 'reminders') => {
      const cur = map.get(date) || { hearings: 0, deadlines: 0, reminders: 0 };
      cur[key] += 1;
      map.set(date, cur);
    };
    for (const h of workspace.hearings) {
      if (h.status !== 'Cancelada') bump(h.date, 'hearings');
    }
    for (const d of workspace.deadlines) {
      if (d.status === 'Pendiente') bump(d.dueDate, 'deadlines');
    }
    for (const n of workspace.notes) {
      if (!n.completed && n.dueDate) bump(n.dueDate, 'reminders');
    }
    return map;
  }, [workspace.hearings, workspace.deadlines, workspace.notes]);

  const selectedDayItems = useMemo(() => {
    const h = workspace.hearings.filter(
      (item) => item.date === selectedDay && item.status !== 'Cancelada',
    );
    const d = workspace.deadlines.filter(
      (item) => item.dueDate === selectedDay && item.status === 'Pendiente',
    );
    const n = workspace.notes.filter((item) => item.dueDate === selectedDay && !item.completed);
    return { hearings: h, deadlines: d, notes: n };
  }, [workspace.hearings, workspace.deadlines, workspace.notes, selectedDay]);

  const caseNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) map.set(c.id, c.title);
    return map;
  }, [workspace.cases]);

  const isEmpty =
    workspace.cases.length === 0 &&
    workspace.clients.length === 0 &&
    workspace.hearings.length === 0 &&
    workspace.deadlines.length === 0;

  const handleQuickNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickNote.trim()) return;
    setSavingNote(true);
    try {
      await onQuickAddNote(quickNote.trim());
      setQuickNote('');
    } finally {
      setSavingNote(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedSampleData();
    } finally {
      setSeeding(false);
    }
  };

  const shiftMonth = (delta: number) => {
    setCalCursor((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const greetingName = [workspace.profile?.title, workspace.profile?.lawyerName]
    .filter(Boolean)
    .join(' ')
    .trim();

  return (
    <div className="space-y-8">
      {/* Greeting Header with refined study accent image */}
      <section className="relative overflow-hidden rounded-xl border border-[#E2E7EE] bg-white">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-8">
            <div>
              <p className="text-xs font-medium text-[#8D6E2E]">{formatLongDateES()}</p>
              <h1 className="font-editorial mt-2 text-3xl font-semibold tracking-tight text-[#10233F] sm:text-4xl">
                {formatGreeting()}
                {greetingName ? `, ${greetingName}` : ''}
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#5A6779]">
                {todayHearings.length > 0
                  ? `Tienes ${todayHearings.length} ${
                      todayHearings.length === 1 ? 'actividad programada' : 'actividades programadas'
                    } para hoy`
                  : 'No tienes audiencias registradas para hoy'}
                {urgentDeadlinesCount > 0
                  ? ` y ${urgentDeadlinesCount} ${
                      urgentDeadlinesCount === 1 ? 'plazo urgente por atender.' : 'plazos urgentes por atender.'
                    }`
                  : '. Tus plazos procesales están bajo control.'}
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('expedientes')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1A3358]"
              >
                <Plus className="h-4 w-4 text-[#E4D5B5]" />
                Nuevo expediente
              </button>
              <button
                type="button"
                onClick={() => onNavigate('plazos')}
                className="inline-flex items-center gap-2 rounded-lg border border-[#D8DFE8] bg-white px-4 py-2 text-sm font-medium text-[#10233F] transition-colors hover:bg-[#F3F5F9]"
              >
                Controlar plazos
              </button>
              {isEmpty && !workspace.profile?.seededDemo && (
                <button
                  type="button"
                  onClick={handleSeed}
                  disabled={seeding}
                  className="text-xs font-medium text-[#8D6E2E] underline underline-offset-4 transition-colors hover:text-[#10233F] disabled:opacity-50"
                >
                  {seeding ? 'Cargando ejemplos...' : 'Cargar datos de ejemplo para probar'}
                </button>
              )}
            </div>
          </div>

          <div className="group relative min-h-[200px] overflow-hidden bg-[#10233F] lg:col-span-4 lg:min-h-full">
            <img
              src={resolvedBannerSrc}
              alt="Imagen personalizada del escritorio jurídico"
              referrerPolicy="no-referrer"
              onError={() => setBannerLoadError(true)}
              className={`h-full w-full object-cover transition-transform duration-200 ${
                POSITION_CLASS[bannerPrefs.position]
              }`}
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0A1628]/60 to-transparent" />
            <button
              type="button"
              onClick={openBannerEditor}
              aria-label="Cambiar imagen de inicio"
              className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-[#0A1628]/75 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-[#0A1628] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E4D5B5]"
            >
              <ImagePlus className="h-3.5 w-3.5 text-[#E4D5B5]" />
              <span>Cambiar imagen</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4-column summary KPI strip */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('expedientes')}
          className="rounded-xl border border-[#E2E7EE] bg-white p-5 text-left transition-colors hover:border-[#B8C4D4]"
        >
          <p className="text-xs font-medium text-[#5A6779]">Expedientes activos</p>
          <p className="font-mono mt-2 text-3xl font-semibold text-[#10233F] tabular-nums">
            {activeCases.length}
          </p>
          <p className="mt-1 text-xs text-[#7B8797]">
            {workspace.cases.length} registrados en total
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('audiencias')}
          className="rounded-xl border border-[#E2E7EE] bg-white p-5 text-left transition-colors hover:border-[#B8C4D4]"
        >
          <p className="text-xs font-medium text-[#5A6779]">Próximas audiencias</p>
          <p className="font-mono mt-2 text-3xl font-semibold text-[#10233F] tabular-nums">
            {upcomingHearings.length}
          </p>
          <p className="mt-1 text-xs text-[#7B8797]">
            {todayHearings.length} para el día de hoy
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('plazos')}
          className="rounded-xl border border-[#E2E7EE] bg-white p-5 text-left transition-colors hover:border-[#B8C4D4]"
        >
          <p className="text-xs font-medium text-[#5A6779]">Plazos urgentes</p>
          <p
            className={`font-mono mt-2 text-3xl font-semibold tabular-nums ${
              urgentDeadlinesCount > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
            }`}
          >
            {urgentDeadlinesCount}
          </p>
          <p className="mt-1 text-xs text-[#7B8797]">
            {activeDeadlines.length} plazos pendientes
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('notas')}
          className="rounded-xl border border-[#E2E7EE] bg-white p-5 text-left transition-colors hover:border-[#B8C4D4]"
        >
          <p className="text-xs font-medium text-[#5A6779]">Tareas pendientes</p>
          <p className="font-mono mt-2 text-3xl font-semibold text-[#10233F] tabular-nums">
            {pendingTasks.length}
          </p>
          <p className="mt-1 text-xs text-[#7B8797]">
            {workspace.clients.length} clientes en ficha
          </p>
        </button>
      </section>

      {/* Main 2-column working grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left column: Deadlines + Hearings + Latest Cases */}
        <div className="space-y-6 xl:col-span-7">
          {/* Deadlines control */}
          <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
            <div className="flex items-center justify-between gap-4 border-b border-[#EEF1F5] pb-4">
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                Vencimientos de plazos procesales
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('plazos')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#10233F] hover:text-[#8D6E2E] whitespace-nowrap"
              >
                Ver todos
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {activeDeadlines.length === 0 ? (
              <p className="py-6 text-sm text-[#5A6779]">
                No tienes plazos pendientes registrados.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF1F5]">
                {activeDeadlines.slice(0, 5).map((d) => {
                  const vis = getDeadlineVisual(d);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onNavigate('plazos')}
                      className="flex w-full items-center justify-between gap-4 py-3.5 text-left transition-colors hover:bg-[#F8F9FB]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#0F1B2D]">
                          {d.deadlineType}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#5A6779]">
                          {d.caseId ? caseNameById.get(d.caseId) || 'Expediente' : 'Sin expediente'}
                          {' · '}
                          <span className="font-mono tabular-nums">
                            {formatShortDate(d.dueDate)}
                          </span>
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`text-xs font-semibold ${vis.textClass}`}>{vis.label}</p>
                        <p className="text-[11px] text-[#7B8797]">{vis.detail}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Upcoming hearings & Today */}
          <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
            <div className="flex items-center justify-between gap-4 border-b border-[#EEF1F5] pb-4">
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                Próximas audiencias y actividades
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('audiencias')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#10233F] hover:text-[#8D6E2E] whitespace-nowrap"
              >
                Abrir agenda
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {upcomingHearings.length === 0 ? (
              <p className="py-6 text-sm text-[#5A6779]">
                No hay audiencias próximas programadas.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF1F5]">
                {upcomingHearings.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onNavigate('audiencias')}
                    className="flex w-full items-center justify-between gap-4 py-3.5 text-left transition-colors hover:bg-[#F8F9FB]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#0F1B2D]">{h.title}</p>
                      <p className="mt-0.5 truncate text-xs text-[#5A6779]">
                        {h.activityType}
                        {h.location ? ` · ${h.location}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-xs font-medium text-[#10233F] tabular-nums">
                        {h.date === today ? 'Hoy' : formatShortDate(h.date)}
                      </p>
                      <p className="font-mono text-[11px] text-[#7B8797] tabular-nums">
                        {h.time || 'Hora por definir'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Latest Cases */}
          <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
            <div className="flex items-center justify-between gap-4 border-b border-[#EEF1F5] pb-4">
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                Últimos expedientes registrados
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('expedientes')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#10233F] hover:text-[#8D6E2E] whitespace-nowrap"
              >
                Ver expedientes
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {latestCases.length === 0 ? (
              <p className="py-6 text-sm text-[#5A6779]">
                Aún no registraste expedientes. Crea el primero desde el botón superior.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF1F5]">
                {latestCases.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onNavigate('expedientes', c.id)}
                    className="flex w-full items-center justify-between gap-4 py-3.5 text-left transition-colors hover:bg-[#F8F9FB]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#0F1B2D]">{c.title}</p>
                      <p className="mt-0.5 truncate text-xs text-[#5A6779]">
                        <span className="font-mono">{c.caseNumber || c.internalCode || 'S/N'}</span>
                        {' · '}
                        {c.subject}
                        {c.court ? ` · ${c.court}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-medium ${
                        c.status === 'Activo'
                          ? 'text-[#15803D]'
                          : c.status === 'En espera'
                          ? 'text-[#B45309]'
                          : 'text-[#5A6779]'
                      }`}
                    >
                      {c.status}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right column: Interactive monthly calendar + Tasks/Reminders + Quick Note */}
        <div className="space-y-6 xl:col-span-5">
          {/* Monthly calendar */}
          <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                {monthLabel}
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Mes anterior"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#10233F]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setCalCursor({ year: now.getFullYear(), month: now.getMonth() });
                    setSelectedDay(today);
                  }}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Mes siguiente"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#10233F]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[#7B8797]">
              {WEEKDAYS_SHORT.map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {monthCells.map((cell) => {
                const counts = dayEventsMap.get(cell.dateISO);
                const isSelected = cell.dateISO === selectedDay;
                const isToday = cell.dateISO === today;
                return (
                  <button
                    key={cell.dateISO}
                    type="button"
                    onClick={() => setSelectedDay(cell.dateISO)}
                    className={`flex h-10 flex-col items-center justify-center rounded-lg font-mono text-xs tabular-nums transition-colors ${
                      isSelected
                        ? 'bg-[#10233F] font-semibold text-white'
                        : isToday
                        ? 'border border-[#B89448] bg-[#FBF8F1] font-semibold text-[#10233F]'
                        : cell.inMonth
                        ? 'text-[#0F1B2D] hover:bg-[#F3F5F9]'
                        : 'text-[#B2BCC9] hover:bg-[#F8F9FB]'
                    }`}
                  >
                    <span>{cell.day}</span>
                    {counts && (
                      <span className="mt-0.5 flex items-center gap-0.5">
                        {counts.deadlines > 0 && (
                          <span className="h-1 w-1 rounded-full bg-[#DC2626]" />
                        )}
                        {counts.hearings > 0 && (
                          <span
                            className={`h-1 w-1 rounded-full ${
                              isSelected ? 'bg-[#E4D5B5]' : 'bg-[#10233F]'
                            }`}
                          />
                        )}
                        {counts.reminders > 0 && (
                          <span className="h-1 w-1 rounded-full bg-[#D97706]" />
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 border-t border-[#EEF1F5] pt-4">
              <p className="text-xs font-medium text-[#5A6779]">
                Agenda del {formatShortDate(selectedDay)}
              </p>
              {selectedDayItems.hearings.length === 0 &&
              selectedDayItems.deadlines.length === 0 &&
              selectedDayItems.notes.length === 0 ? (
                <p className="mt-2 text-xs text-[#7B8797]">Sin eventos registrados este día.</p>
              ) : (
                <ul className="mt-2 space-y-2 text-xs">
                  {selectedDayItems.hearings.map((h) => (
                    <li key={h.id} className="flex items-start justify-between gap-2 text-[#0F1B2D]">
                      <span className="truncate font-medium">{h.title}</span>
                      <span className="shrink-0 font-mono text-[#7B8797]">
                        {h.time || h.activityType}
                      </span>
                    </li>
                  ))}
                  {selectedDayItems.deadlines.map((d) => (
                    <li key={d.id} className="flex items-start justify-between gap-2 text-[#B91C1C]">
                      <span className="truncate font-medium">{d.deadlineType}</span>
                      <span className="shrink-0">Vence</span>
                    </li>
                  ))}
                  {selectedDayItems.notes.map((n) => (
                    <li key={n.id} className="flex items-start justify-between gap-2 text-[#B45309]">
                      <span className="truncate">{n.title || n.content}</span>
                      <span className="shrink-0">{n.kind}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Pending Tasks & Important Reminders */}
          <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
            <div className="flex items-center justify-between gap-4 border-b border-[#EEF1F5] pb-4">
              <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
                Tareas y recordatorios
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('notas')}
                className="text-xs font-medium text-[#10233F] hover:text-[#8D6E2E]"
              >
                Administrar
              </button>
            </div>

            {pendingTasks.length === 0 && reminders.length === 0 ? (
              <p className="py-5 text-sm text-[#5A6779]">
                Todo al día. No hay tareas ni recordatorios pendientes.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF1F5]">
                {[...pendingTasks.slice(0, 4), ...reminders.filter((r) => r.kind !== 'Tarea').slice(0, 2)].map(
                  (item) => (
                    <div key={item.id} className="flex items-start gap-3 py-3">
                      <button
                        type="button"
                        onClick={() => onToggleTask(item)}
                        aria-label="Marcar como completada"
                        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-[#C5CEDB] text-white transition-colors hover:border-[#10233F]"
                      >
                        {item.completed && <Check className="h-3.5 w-3.5 text-[#10233F]" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#0F1B2D]">
                          {item.title || item.content}
                        </p>
                        <p className="mt-0.5 text-xs text-[#7B8797]">
                          {item.kind}
                          {item.dueDate ? ` · ${formatShortDate(item.dueDate)}` : ''}
                          {item.priority === 'Alta' ? ' · Prioridad alta' : ''}
                        </p>
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}
          </section>

          {/* Quick notes */}
          <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Notas rápidas
            </h2>
            <p className="mt-1 text-xs text-[#5A6779]">
              Anota una instrucción, llamada o idea para no olvidarla.
            </p>
            <form onSubmit={handleQuickNote} className="mt-4 space-y-3">
              <textarea
                rows={3}
                value={quickNote}
                onChange={(e) => setQuickNote(e.target.value)}
                placeholder="Ej: Llamar a Secretaría del Juzgado 4° para confirmar desarchivo..."
                className="w-full rounded-lg border border-[#D8DFE8] bg-[#F8F9FB] px-3.5 py-2.5 text-sm text-[#0F1B2D] focus:border-[#10233F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#10233F]/15"
              />
              <button
                type="submit"
                disabled={savingNote || !quickNote.trim()}
                className="w-full rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1A3358] disabled:opacity-50"
              >
                {savingNote ? 'Guardando...' : 'Guardar nota rápida'}
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* Edit Inicio Banner Image Modal */}
      <Modal
        open={bannerModalOpen}
        onClose={() => setBannerModalOpen(false)}
        title="Editar imagen de inicio"
        subtitle="Sube una foto desde tu equipo, pega un enlace o ajusta el encuadre."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveBanner} className="space-y-5">
          <div className="relative h-44 w-full overflow-hidden rounded-lg border border-[#E2E7EE] bg-[#10233F]">
            <img
              src={modalPreviewSrc}
              alt="Vista previa de la imagen de inicio"
              referrerPolicy="no-referrer"
              className={`h-full w-full object-cover ${POSITION_CLASS[draftPosition]}`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Subir imagen desde tu dispositivo
            </label>
            <input
              ref={bannerFileRef}
              type="file"
              accept="image/*"
              onChange={handleSelectBannerFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => bannerFileRef.current?.click()}
              className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#B8C4D4] bg-[#F8F9FB] px-4 py-3 text-sm font-medium text-[#10233F] transition-colors hover:border-[#10233F] hover:bg-[#F3F5F9]"
            >
              <Upload className="h-4 w-4 text-[#8D6E2E]" />
              <span>{draftFile ? draftFile.name : 'Seleccionar imagen (JPG, PNG o WebP)'}</span>
            </button>
            <p className="mt-1 text-[11px] text-[#7B8797]">
              Las imágenes subidas se guardan de forma persistente en este navegador (máx. 10 MB).
            </p>
          </div>

          <div>
            <label htmlFor="banner-url-input" className="block text-xs font-medium text-[#2E3B4E]">
              O usar enlace directo (https://...)
            </label>
            <input
              id="banner-url-input"
              type="url"
              value={draftUrl}
              onChange={(e) => {
                setDraftUrl(e.target.value);
                if (e.target.value.trim()) setDraftFile(null);
              }}
              placeholder="https://ejemplo.com/mi-estudio.jpg"
              className="mt-1.5 w-full rounded-lg border border-[#D8DFE8] bg-white px-3.5 py-2 text-sm text-[#0F1B2D] focus:border-[#10233F] focus:outline-none focus:ring-2 focus:ring-[#10233F]/15"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-[#2E3B4E]">Encuadre</span>
            <div className="mt-1.5 grid grid-cols-3 gap-2 rounded-lg bg-[#F3F5F9] p-1">
              {(
                [
                  { id: 'top', label: 'Superior' },
                  { id: 'center', label: 'Centro' },
                  { id: 'bottom', label: 'Inferior' },
                ] as { id: BannerPosition; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraftPosition(opt.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    draftPosition === opt.id
                      ? 'bg-white text-[#10233F] shadow-sm'
                      : 'text-[#5A6779] hover:text-[#10233F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E7EE] pt-4">
            <button
              type="button"
              onClick={handleResetBanner}
              disabled={savingBanner || (bannerPrefs.mode === 'default' && !draftFile && !draftUrl)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A6779] transition-colors hover:text-[#10233F] disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar predeterminada
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setBannerModalOpen(false)}
                disabled={savingBanner}
                className="rounded-lg border border-[#D8DFE8] bg-white px-4 py-2 text-sm font-medium text-[#2E3B4E] hover:bg-[#F3F5F9]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingBanner}
                className="rounded-lg bg-[#10233F] px-5 py-2 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-50"
              >
                {savingBanner ? 'Guardando...' : 'Guardar imagen'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
