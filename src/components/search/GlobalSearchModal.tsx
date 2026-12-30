import {
  Briefcase,
  CalendarClock,
  Clock,
  FileText,
  Gavel,
  Search,
  StickyNote,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatShortDate } from '../../lib/utils';
import { NavSection, WorkspaceData } from '../../types';
import { Modal } from '../ui/Modal';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  workspace: WorkspaceData;
  onSelectResult: (section: NavSection, itemId?: string) => void;
}

interface SearchHit {
  id: string;
  section: NavSection;
  group: string;
  title: string;
  meta: string;
  icon: typeof Briefcase;
}

export function GlobalSearchModal({
  open,
  onClose,
  workspace,
  onSelectResult,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const caseTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) {
      map.set(c.id, c.caseNumber ? `${c.caseNumber} · ${c.title}` : c.title);
    }
    return map;
  }, [workspace.cases]);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    const hits: SearchHit[] = [];

    for (const c of workspace.cases) {
      const hay = `${c.title} ${c.caseNumber || ''} ${c.internalCode || ''} ${c.subject} ${
        c.court || ''
      } ${c.plaintiff || ''} ${c.defendant || ''} ${c.accused || ''}`.toLowerCase();
      if (!q || hay.includes(q)) {
        hits.push({
          id: c.id,
          section: 'expedientes',
          group: 'Expedientes',
          title: c.title,
          meta: [c.caseNumber || c.internalCode, c.subject, c.status].filter(Boolean).join(' · '),
          icon: Briefcase,
        });
      }
    }

    for (const cl of workspace.clients) {
      const hay = `${cl.fullName} ${cl.idNumber || ''} ${cl.phone || ''} ${cl.email || ''} ${
        cl.notes || ''
      }`.toLowerCase();
      if (!q || hay.includes(q)) {
        hits.push({
          id: cl.id,
          section: 'clientes',
          group: 'Clientes',
          title: cl.fullName,
          meta: [cl.idNumber && `CI ${cl.idNumber}`, cl.phone || cl.whatsapp].filter(Boolean).join(' · '),
          icon: Users,
        });
      }
    }

    for (const h of workspace.hearings) {
      const hay = `${h.title} ${h.activityType} ${h.date} ${h.location || ''} ${
        h.description || ''
      }`.toLowerCase();
      if (!q || hay.includes(q)) {
        hits.push({
          id: h.id,
          section: 'audiencias',
          group: 'Audiencias y actividades',
          title: h.title,
          meta: [formatShortDate(h.date), h.time, h.activityType].filter(Boolean).join(' · '),
          icon: Gavel,
        });
      }
    }

    for (const d of workspace.deadlines) {
      const caseLabel = d.caseId ? caseTitleMap.get(d.caseId) : '';
      const hay = `${d.deadlineType} ${d.dueDate} ${d.observations || ''} ${caseLabel || ''}`.toLowerCase();
      if (!q || hay.includes(q)) {
        hits.push({
          id: d.id,
          section: 'plazos',
          group: 'Plazos procesales',
          title: d.deadlineType,
          meta: [`Vence ${formatShortDate(d.dueDate)}`, d.status].join(' · '),
          icon: Clock,
        });
      }
    }

    for (const p of workspace.proceedings) {
      const caseLabel = caseTitleMap.get(p.caseId) || '';
      const hay = `${p.actionType} ${p.description} ${p.result || ''} ${p.date} ${caseLabel}`.toLowerCase();
      if (q && hay.includes(q)) {
        hits.push({
          id: p.id,
          section: 'actuaciones',
          group: 'Actuaciones',
          title: `${p.actionType}: ${p.description.slice(0, 80)}`,
          meta: [formatShortDate(p.date), caseLabel].filter(Boolean).join(' · '),
          icon: CalendarClock,
        });
      }
    }

    for (const docItem of workspace.documents) {
      const hay = `${docItem.title} ${docItem.category} ${docItem.fileName || ''} ${
        docItem.observations || ''
      }`.toLowerCase();
      if (q && hay.includes(q)) {
        hits.push({
          id: docItem.id,
          section: 'documentos',
          group: 'Documentos',
          title: docItem.title,
          meta: [docItem.category, docItem.status, docItem.fileName].filter(Boolean).join(' · '),
          icon: FileText,
        });
      }
    }

    for (const n of workspace.notes) {
      const hay = `${n.title || ''} ${n.content} ${n.kind}`.toLowerCase();
      if (q && hay.includes(q)) {
        hits.push({
          id: n.id,
          section: 'notas',
          group: n.kind === 'Tarea' ? 'Tareas pendientes' : 'Notas y recordatorios',
          title: n.title || n.content.slice(0, 75),
          meta: [n.kind, n.completed ? 'Completada' : 'Pendiente'].join(' · '),
          icon: StickyNote,
        });
      }
    }

    return hits.slice(0, 24);
  }, [query, workspace, caseTitleMap]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Buscador general"
      subtitle="Localiza expedientes, clientes, audiencias, plazos, actuaciones, documentos o notas."
      maxWidthClass="max-w-2xl"
    >
      <div className="relative">
        <Search className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-[#7B8797]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por número, carátula, nombre, CI, fecha o palabra clave..."
          className="w-full rounded-lg border border-[#D8DFE8] bg-[#F8F9FB] py-3 pr-4 pl-10 text-sm text-[#0F1B2D] focus:border-[#10233F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#10233F]/15"
        />
      </div>

      <div className="mt-4 divide-y divide-[#EEF1F5]">
        {results.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#5A6779]">
            No se encontraron registros que coincidan con “{query}”.
          </p>
        ) : (
          results.map((hit) => {
            const Icon = hit.icon;
            return (
              <button
                key={`${hit.section}-${hit.id}`}
                type="button"
                onClick={() => {
                  onSelectResult(hit.section, hit.id);
                  onClose();
                }}
                className="flex w-full items-center gap-3.5 rounded-lg px-2 py-3 text-left transition-colors hover:bg-[#F3F5F9]"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F3F5F9] text-[#10233F]">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[#0F1B2D]">{hit.title}</p>
                  <p className="mt-0.5 truncate text-xs text-[#5A6779]">
                    {hit.group}
                    {hit.meta ? ` · ${hit.meta}` : ''}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </Modal>
  );
}
