import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatShortDate,
  getDeadlineVisual,
  getMonthGridDays,
  getWeekDatesISO,
  todayISO,
} from '../../lib/utils';
import { NavSection, WorkspaceData } from '../../types';

interface AgendaViewProps {
  workspace: WorkspaceData;
  onNavigate: (section: NavSection) => void;
}

type AgendaMode = 'diaria' | 'semanal' | 'mensual';

interface UnifiedEvent {
  id: string;
  date: string;
  time?: string;
  title: string;
  category: 'Audiencia' | 'Plazo' | 'Recordatorio';
  meta: string;
  toneClass: string;
  target: NavSection;
}

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function AgendaView({ workspace, onNavigate }: AgendaViewProps) {
  const [mode, setMode] = useState<AgendaMode>('mensual');
  const [anchorISO, setAnchorISO] = useState(todayISO());
  const [filterCat, setFilterCat] = useState<'Todos' | 'Audiencia' | 'Plazo' | 'Recordatorio'>(
    'Todos',
  );

  const caseNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) map.set(c.id, c.title);
    return map;
  }, [workspace.cases]);

  const events = useMemo<UnifiedEvent[]>(() => {
    const list: UnifiedEvent[] = [];

    for (const h of workspace.hearings) {
      if (h.status === 'Cancelada') continue;
      list.push({
        id: `h_${h.id}`,
        date: h.date,
        time: h.time,
        title: h.title,
        category: 'Audiencia',
        meta: [h.activityType, h.location, h.caseId ? caseNameMap.get(h.caseId) : '']
          .filter(Boolean)
          .join(' · '),
        toneClass: 'text-[#10233F] bg-[#EEF2F7]',
        target: 'audiencias',
      });
    }

    for (const d of workspace.deadlines) {
      if (d.status === 'Cumplido') continue;
      const vis = getDeadlineVisual(d);
      list.push({
        id: `d_${d.id}`,
        date: d.dueDate,
        title: d.deadlineType,
        category: 'Plazo',
        meta: [vis.label, d.caseId ? caseNameMap.get(d.caseId) : ''].filter(Boolean).join(' · '),
        toneClass:
          vis.level === 'red'
            ? 'text-[#B91C1C] bg-[#FEF2F2]'
            : vis.level === 'amber'
            ? 'text-[#B45309] bg-[#FFFBEB]'
            : 'text-[#15803D] bg-[#F0FDF4]',
        target: 'plazos',
      });
    }

    for (const n of workspace.notes) {
      if (n.completed || !n.dueDate) continue;
      list.push({
        id: `n_${n.id}`,
        date: n.dueDate,
        title: n.title || n.content.slice(0, 70),
        category: 'Recordatorio',
        meta: `${n.kind} · Prioridad ${n.priority}`,
        toneClass: 'text-[#8D6E2E] bg-[#FBF8F1]',
        target: 'notas',
      });
    }

    return list
      .filter((e) => filterCat === 'Todos' || e.category === filterCat)
      .sort((a, b) => `${a.date} ${a.time || '23:59'}`.localeCompare(`${b.date} ${b.time || '23:59'}`));
  }, [workspace, filterCat, caseNameMap]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, UnifiedEvent[]>();
    for (const ev of events) {
      const arr = map.get(ev.date) || [];
      arr.push(ev);
      map.set(ev.date, arr);
    }
    return map;
  }, [events]);

  const [y, m, d] = anchorISO.split('-').map(Number);
  const anchorDate = new Date(y, (m || 1) - 1, d || 1);

  const shiftAnchor = (direction: number) => {
    const next = new Date(anchorDate);
    if (mode === 'diaria') next.setDate(next.getDate() + direction);
    else if (mode === 'semanal') next.setDate(next.getDate() + direction * 7);
    else next.setMonth(next.getMonth() + direction);
    setAnchorISO(
      `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(
        next.getDate(),
      ).padStart(2, '0')}`,
    );
  };

  const monthTitle = new Intl.DateTimeFormat('es-ES', {
    month: 'long',
    year: 'numeric',
  }).format(anchorDate);

  const weekDates = useMemo(() => getWeekDatesISO(anchorISO), [anchorISO]);
  const monthCells = useMemo(
    () => getMonthGridDays(anchorDate.getFullYear(), anchorDate.getMonth()),
    [anchorDate],
  );

  const dayList = eventsByDate.get(anchorISO) || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Mi agenda
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Vista unificada de audiencias, vencimientos de plazos y recordatorios.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('audiencias')}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1A3358]"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Nueva actividad
        </button>
      </div>

      {/* Controls */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2E7EE] bg-white p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftAnchor(-1)}
            aria-label="Periodo anterior"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E7EE] text-[#10233F] hover:bg-[#F3F5F9]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setAnchorISO(todayISO())}
            className="rounded-lg border border-[#E2E7EE] px-3 py-1.5 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
          >
            Hoy
          </button>
          <button
            type="button"
            onClick={() => shiftAnchor(1)}
            aria-label="Periodo siguiente"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E7EE] text-[#10233F] hover:bg-[#F3F5F9]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="ml-2 font-editorial text-xl font-semibold capitalize text-[#10233F]">
            {mode === 'diaria' ? formatShortDate(anchorISO) : monthTitle}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg bg-[#F3F5F9] p-1">
            {(['diaria', 'semanal', 'mensual'] as AgendaMode[]).map((mKey) => (
              <button
                key={mKey}
                type="button"
                onClick={() => setMode(mKey)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  mode === mKey
                    ? 'bg-white text-[#10233F] shadow-sm'
                    : 'text-[#5A6779] hover:text-[#10233F]'
                }`}
              >
                {mKey}
              </button>
            ))}
          </div>

          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value as typeof filterCat)}
            aria-label="Filtrar eventos"
            className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-1.5 text-xs font-medium text-[#10233F] focus:border-[#10233F] focus:outline-none"
          >
            <option value="Todos">Todos los eventos</option>
            <option value="Audiencia">Audiencias</option>
            <option value="Plazo">Plazos procesales</option>
            <option value="Recordatorio">Recordatorios</option>
          </select>
        </div>
      </div>

      {/* Views */}
      {mode === 'mensual' && (
        <div className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white">
          <div className="grid grid-cols-7 border-b border-[#E2E7EE] bg-[#F8F9FB] text-center text-xs font-medium text-[#5A6779]">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="py-2.5">
                {wd}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-[#EEF1F5]">
            {monthCells.map((cell) => {
              const items = eventsByDate.get(cell.dateISO) || [];
              const isToday = cell.dateISO === todayISO();
              return (
                <div
                  key={cell.dateISO}
                  onClick={() => {
                    setAnchorISO(cell.dateISO);
                    setMode('diaria');
                  }}
                  className={`min-h-[104px] cursor-pointer p-2 transition-colors hover:bg-[#F8F9FB] ${
                    cell.inMonth ? 'bg-white' : 'bg-[#FAFBFD]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        isToday
                          ? 'flex h-6 w-6 items-center justify-center rounded-md bg-[#10233F] font-semibold text-white'
                          : cell.inMonth
                          ? 'text-[#0F1B2D]'
                          : 'text-[#B2BCC9]'
                      }`}
                    >
                      {cell.day}
                    </span>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {items.slice(0, 3).map((ev) => (
                      <div
                        key={ev.id}
                        className={`truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${ev.toneClass}`}
                      >
                        {ev.time ? `${ev.time} ` : ''}
                        {ev.title}
                      </div>
                    ))}
                    {items.length > 3 && (
                      <p className="px-1 text-[10px] font-medium text-[#7B8797]">
                        +{items.length - 3} más
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {mode === 'semanal' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
          {weekDates.map((dateISO, idx) => {
            const items = eventsByDate.get(dateISO) || [];
            const isToday = dateISO === todayISO();
            return (
              <div
                key={dateISO}
                className={`rounded-xl border bg-white p-3.5 ${
                  isToday ? 'border-[#B89448]' : 'border-[#E2E7EE]'
                }`}
              >
                <div className="border-b border-[#EEF1F5] pb-2">
                  <p className="text-[11px] font-medium text-[#7B8797]">{WEEKDAYS[idx]}</p>
                  <p className="font-mono text-sm font-semibold text-[#10233F] tabular-nums">
                    {dateISO.slice(8, 10)}/{dateISO.slice(5, 7)}
                  </p>
                </div>
                <div className="mt-2.5 space-y-2">
                  {items.length === 0 ? (
                    <p className="text-[11px] text-[#9AA6B5]">Sin eventos</p>
                  ) : (
                    items.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => onNavigate(ev.target)}
                        className={`w-full rounded-lg p-2 text-left text-xs ${ev.toneClass}`}
                      >
                        <p className="font-medium leading-snug">{ev.title}</p>
                        {ev.time && (
                          <p className="font-mono mt-0.5 text-[10px] opacity-80">{ev.time}</p>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === 'diaria' && (
        <div className="rounded-xl border border-[#E2E7EE] bg-white p-6">
          <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
            Compromisos del {formatShortDate(anchorISO)}
          </h2>
          {dayList.length === 0 ? (
            <p className="mt-4 text-sm text-[#5A6779]">
              No hay audiencias, plazos ni recordatorios programados para este día.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-[#EEF1F5]">
              {dayList.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onNavigate(ev.target)}
                  className="flex w-full items-center justify-between gap-4 py-4 text-left transition-colors hover:bg-[#F8F9FB]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F1B2D]">{ev.title}</p>
                    <p className="mt-0.5 truncate text-xs text-[#5A6779]">
                      {ev.category}
                      {ev.meta ? ` · ${ev.meta}` : ''}
                    </p>
                  </div>
                  <span className="font-mono shrink-0 text-xs font-medium text-[#10233F] tabular-nums">
                    {ev.time || 'Todo el día'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
