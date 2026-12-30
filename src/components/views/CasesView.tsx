import {
  Archive,
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { formatShortDate, getDeadlineVisual, todayISO } from '../../lib/utils';
import {
  CASE_STATUSES,
  CASE_SUBJECTS,
  CaseStatus,
  CaseSubject,
  LegalCaseRecord,
  NavSection,
  PRIORITIES,
  PriorityLevel,
  WorkspaceData,
} from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

interface CasesViewProps {
  workspace: WorkspaceData;
  focusId?: string | null;
  onClearFocus?: () => void;
  onCreate: (input: Omit<LegalCaseRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, input: Omit<LegalCaseRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNavigate: (section: NavSection) => void;
}

const emptyCaseForm = (): Omit<LegalCaseRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => ({
  caseNumber: '',
  internalCode: '',
  title: '',
  subject: 'Civil',
  processType: '',
  court: '',
  courtNumber: '',
  city: '',
  judge: '',
  secretary: '',
  startDate: todayISO(),
  status: 'Activo',
  priority: 'Media',
  clientId: '',
  plaintiff: '',
  defendant: '',
  complainant: '',
  reported: '',
  accused: '',
  victim: '',
  opposingCounsel: '',
  otherParties: '',
  lastAction: '',
  lastActionDate: '',
  nextAction: '',
  currentSituation: '',
  observations: '',
  nextSteps: '',
});

export function CasesView({
  workspace,
  focusId,
  onClearFocus,
  onCreate,
  onUpdate,
  onDelete,
  onNavigate,
}: CasesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Todos' | CaseStatus>('Todos');
  const [subjectFilter, setSubjectFilter] = useState<'Todas' | CaseSubject>('Todas');

  const [formOpen, setFormOpen] = useState(false);
  const [formTab, setFormTab] = useState<'general' | 'partes' | 'seguimiento'>('general');
  const [editing, setEditing] = useState<LegalCaseRecord | null>(null);
  const [form, setForm] = useState(emptyCaseForm());
  const [saving, setSaving] = useState(false);

  const [detailCase, setDetailCase] = useState<LegalCaseRecord | null>(null);
  const [detailTab, setDetailTab] = useState<'resumen' | 'actuaciones' | 'audiencias' | 'plazos' | 'documentos'>('resumen');
  const [deleteTarget, setDeleteTarget] = useState<LegalCaseRecord | null>(null);

  useEffect(() => {
    if (focusId) {
      const match = workspace.cases.find((c) => c.id === focusId);
      if (match) {
        setDetailCase(match);
        setDetailTab('resumen');
      }
      onClearFocus?.();
    }
  }, [focusId, workspace.cases, onClearFocus]);

  const clientMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cl of workspace.clients) map.set(cl.id, cl.fullName);
    return map;
  }, [workspace.clients]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.cases.filter((c) => {
      if (statusFilter !== 'Todos' && c.status !== statusFilter) return false;
      if (subjectFilter !== 'Todas' && c.subject !== subjectFilter) return false;
      if (!q) return true;
      const clientName = c.clientId ? clientMap.get(c.clientId) || '' : '';
      return `${c.title} ${c.caseNumber || ''} ${c.internalCode || ''} ${c.court || ''} ${
        c.plaintiff || ''
      } ${c.defendant || ''} ${c.accused || ''} ${clientName}`.toLowerCase().includes(q);
    });
  }, [workspace.cases, search, statusFilter, subjectFilter, clientMap]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...emptyCaseForm(),
      city: workspace.profile?.defaultCity || '',
    });
    setFormTab('general');
    setFormOpen(true);
  };

  const openEdit = (c: LegalCaseRecord) => {
    setEditing(c);
    setForm({
      caseNumber: c.caseNumber || '',
      internalCode: c.internalCode || '',
      title: c.title,
      subject: c.subject,
      processType: c.processType || '',
      court: c.court || '',
      courtNumber: c.courtNumber || '',
      city: c.city || '',
      judge: c.judge || '',
      secretary: c.secretary || '',
      startDate: c.startDate || '',
      status: c.status,
      priority: c.priority,
      clientId: c.clientId || '',
      plaintiff: c.plaintiff || '',
      defendant: c.defendant || '',
      complainant: c.complainant || '',
      reported: c.reported || '',
      accused: c.accused || '',
      victim: c.victim || '',
      opposingCounsel: c.opposingCounsel || '',
      otherParties: c.otherParties || '',
      lastAction: c.lastAction || '',
      lastActionDate: c.lastActionDate || '',
      nextAction: c.nextAction || '',
      currentSituation: c.currentSituation || '',
      observations: c.observations || '',
      nextSteps: c.nextSteps || '',
    });
    setFormTab('general');
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await onUpdate(editing.id, form);
        if (detailCase?.id === editing.id) {
          setDetailCase({ ...editing, ...form });
        }
      } else {
        await onCreate(form);
      }
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async (c: LegalCaseRecord) => {
    const nextStatus: CaseStatus = c.status === 'Archivado' ? 'Activo' : 'Archivado';
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = c;
    void _o;
    void _c;
    void _u;
    await onUpdate(id, { ...rest, status: nextStatus });
    if (detailCase?.id === id) {
      setDetailCase({ ...c, status: nextStatus });
    }
  };

  const isPenal = form.subject === 'Penal';

  const caseProceedings = detailCase
    ? workspace.proceedings.filter((p) => p.caseId === detailCase.id)
    : [];
  const caseHearings = detailCase
    ? workspace.hearings.filter((h) => h.caseId === detailCase.id)
    : [];
  const caseDeadlines = detailCase
    ? workspace.deadlines.filter((d) => d.caseId === detailCase.id)
    : [];
  const caseDocs = detailCase
    ? workspace.documents.filter((d) => d.caseId === detailCase.id)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Expedientes
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Registro integral de procesos judiciales, partes involucradas y seguimiento.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1A3358]"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Registrar expediente
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E2E7EE] bg-white p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#7B8797]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por número, carátula, juzgado, cliente o parte..."
            className="w-full rounded-lg border border-[#D8DFE8] bg-[#F8F9FB] py-2 pr-3 pl-9 text-sm text-[#0F1B2D] focus:border-[#10233F] focus:bg-white focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] focus:border-[#10233F] focus:outline-none"
          >
            <option value="Todos">Todos los estados</option>
            {CASE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value as typeof subjectFilter)}
            className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] focus:border-[#10233F] focus:outline-none"
          >
            <option value="Todas">Todas las materias</option>
            {CASE_SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-[#5A6779]">
              {workspace.cases.length === 0
                ? 'Todavía no tienes expedientes registrados.'
                : 'Ningún expediente coincide con los filtros actuales.'}
            </p>
            {workspace.cases.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
              >
                <Plus className="h-4 w-4 text-[#E4D5B5]" />
                Crear primer expediente
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-[#E2E7EE] bg-[#F8F9FB] text-xs font-medium text-[#5A6779]">
                <tr>
                  <th className="px-5 py-3">Expediente</th>
                  <th className="px-4 py-3">Materia / Juzgado</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Inicio</th>
                  <th className="px-5 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F5]">
                {filtered.map((c) => (
                  <tr key={c.id} className="transition-colors hover:bg-[#F8F9FB]">
                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailCase(c);
                          setDetailTab('resumen');
                        }}
                        className="text-left"
                      >
                        <p className="font-medium text-[#0F1B2D] hover:text-[#10233F] hover:underline">
                          {c.title}
                        </p>
                        <p className="font-mono mt-0.5 text-xs text-[#7B8797]">
                          {c.caseNumber || 'Sin número'}
                          {c.internalCode ? ` · ${c.internalCode}` : ''}
                        </p>
                      </button>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#2E3B4E]">
                      <p className="font-medium">{c.subject}</p>
                      <p className="mt-0.5 text-[#7B8797]">
                        {[c.court, c.courtNumber].filter(Boolean).join(' ') || 'Juzgado por asignar'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#2E3B4E]">
                      {c.clientId ? clientMap.get(c.clientId) || '—' : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-medium">
                      <span
                        className={
                          c.status === 'Activo'
                            ? 'text-[#15803D]'
                            : c.status === 'En espera'
                            ? 'text-[#B45309]'
                            : c.status === 'Concluido'
                            ? 'text-[#10233F]'
                            : 'text-[#7B8797]'
                        }
                      >
                        {c.status}
                      </span>
                      {c.priority === 'Alta' && (
                        <span className="ml-1.5 text-[#B91C1C]">· Alta</span>
                      )}
                    </td>
                    <td className="font-mono px-4 py-3.5 text-xs text-[#5A6779] tabular-nums">
                      {formatShortDate(c.startDate)}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailCase(c);
                            setDetailTab('resumen');
                          }}
                          title="Ver detalle"
                          className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          title="Editar"
                          className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleArchive(c)}
                          title={c.status === 'Archivado' ? 'Restaurar' : 'Archivar'}
                          className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                        >
                          {c.status === 'Archivado' ? (
                            <RotateCcw className="h-4 w-4" />
                          ) : (
                            <Archive className="h-4 w-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          title="Eliminar"
                          className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar expediente' : 'Registrar nuevo expediente'}
        subtitle="Solo la carátula es obligatoria; el resto de los campos son opcionales."
        maxWidthClass="max-w-3xl"
      >
        <div className="mb-5 flex items-center gap-1 rounded-lg bg-[#F3F5F9] p-1">
          {[
            { id: 'general', label: 'Datos generales' },
            { id: 'partes', label: 'Partes involucradas' },
            { id: 'seguimiento', label: 'Seguimiento' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFormTab(tab.id as typeof formTab)}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                formTab === tab.id
                  ? 'bg-white text-[#10233F] shadow-sm'
                  : 'text-[#5A6779] hover:text-[#10233F]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {formTab === 'general' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Carátula del proceso *
                </label>
                <input
                  required
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Ej: Pérez c/ Constructora del Sur S.R.L."
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Número de expediente / NUREJ
                </label>
                <input
                  type="text"
                  value={form.caseNumber}
                  onChange={(e) => setForm({ ...form, caseNumber: e.target.value })}
                  className="font-mono mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Código interno de referencia
                </label>
                <input
                  type="text"
                  value={form.internalCode}
                  onChange={(e) => setForm({ ...form, internalCode: e.target.value })}
                  placeholder="Ej: CIV-2026-001"
                  className="font-mono mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">Materia jurídica</label>
                <select
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value as CaseSubject })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                >
                  {CASE_SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">Tipo de proceso</label>
                <input
                  type="text"
                  value={form.processType}
                  onChange={(e) => setForm({ ...form, processType: e.target.value })}
                  placeholder={isPenal ? 'Ej: Acción penal pública' : 'Ej: Ordinario / Ejecutivo'}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Cliente asociado
                </label>
                <select
                  value={form.clientId}
                  onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                >
                  <option value="">Sin vincular</option>
                  {workspace.clients.map((cl) => (
                    <option key={cl.id} value={cl.id}>
                      {cl.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">Fecha de inicio</label>
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Juzgado o tribunal
                </label>
                <input
                  type="text"
                  value={form.court}
                  onChange={(e) => setForm({ ...form, court: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#2E3B4E]">N° juzgado</label>
                  <input
                    type="text"
                    value={form.courtNumber}
                    onChange={(e) => setForm({ ...form, courtNumber: e.target.value })}
                    placeholder="Ej: 4°"
                    className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#2E3B4E]">Ciudad</label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">Nombre del juez</label>
                <input
                  type="text"
                  value={form.judge}
                  onChange={(e) => setForm({ ...form, judge: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">Secretaría</label>
                <input
                  type="text"
                  value={form.secretary}
                  onChange={(e) => setForm({ ...form, secretary: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Estado del proceso
                </label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as CaseStatus })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                >
                  {CASE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">Prioridad</label>
                <select
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value as PriorityLevel })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {formTab === 'partes' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {!isPenal ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#2E3B4E]">Demandante</label>
                    <input
                      type="text"
                      value={form.plaintiff}
                      onChange={(e) => setForm({ ...form, plaintiff: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#2E3B4E]">Demandado</label>
                    <input
                      type="text"
                      value={form.defendant}
                      onChange={(e) => setForm({ ...form, defendant: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#2E3B4E]">Denunciante</label>
                    <input
                      type="text"
                      value={form.complainant}
                      onChange={(e) => setForm({ ...form, complainant: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#2E3B4E]">Denunciado</label>
                    <input
                      type="text"
                      value={form.reported}
                      onChange={(e) => setForm({ ...form, reported: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#2E3B4E]">Imputado</label>
                    <input
                      type="text"
                      value={form.accused}
                      onChange={(e) => setForm({ ...form, accused: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#2E3B4E]">Víctima</label>
                    <input
                      type="text"
                      value={form.victim}
                      onChange={(e) => setForm({ ...form, victim: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#2E3B4E]">Abogado contrario</label>
                <input
                  type="text"
                  value={form.opposingCounsel}
                  onChange={(e) => setForm({ ...form, opposingCounsel: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Otros involucrados
                </label>
                <textarea
                  rows={3}
                  value={form.otherParties}
                  onChange={(e) => setForm({ ...form, otherParties: e.target.value })}
                  placeholder="Testigos, terceros interesados, peritos, co-partes..."
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>
            </div>
          )}

          {formTab === 'seguimiento' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Última actuación procesal
                </label>
                <input
                  type="text"
                  value={form.lastAction}
                  onChange={(e) => setForm({ ...form, lastAction: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Fecha de última actuación
                </label>
                <input
                  type="date"
                  value={form.lastActionDate}
                  onChange={(e) => setForm({ ...form, lastActionDate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2E3B4E]">
                  Próxima actuación
                </label>
                <input
                  type="text"
                  value={form.nextAction}
                  onChange={(e) => setForm({ ...form, nextAction: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#2E3B4E]">Situación actual</label>
                <textarea
                  rows={2}
                  value={form.currentSituation}
                  onChange={(e) => setForm({ ...form, currentSituation: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#2E3B4E]">Próximos pasos</label>
                <textarea
                  rows={2}
                  value={form.nextSteps}
                  onChange={(e) => setForm({ ...form, nextSteps: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#2E3B4E]">Observaciones</label>
                <textarea
                  rows={3}
                  value={form.observations}
                  onChange={(e) => setForm({ ...form, observations: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-[#E2E7EE] pt-4">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-[#D8DFE8] bg-white px-4 py-2 text-sm font-medium text-[#2E3B4E] hover:bg-[#F3F5F9]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#10233F] px-5 py-2 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-50"
            >
              {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Registrar expediente'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailCase)}
        onClose={() => setDetailCase(null)}
        title={detailCase?.title || ''}
        subtitle={
          detailCase
            ? [detailCase.caseNumber || detailCase.internalCode, detailCase.subject, detailCase.status]
                .filter(Boolean)
                .join(' · ')
            : ''
        }
        maxWidthClass="max-w-3xl"
      >
        {detailCase && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F3F5F9] p-1">
              {[
                { id: 'resumen', label: 'Resumen y partes' },
                { id: 'actuaciones', label: `Actuaciones (${caseProceedings.length})` },
                { id: 'audiencias', label: `Audiencias (${caseHearings.length})` },
                { id: 'plazos', label: `Plazos (${caseDeadlines.length})` },
                { id: 'documentos', label: `Documentos (${caseDocs.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id as typeof detailTab)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    detailTab === t.id
                      ? 'bg-white text-[#10233F] shadow-sm'
                      : 'text-[#5A6779] hover:text-[#10233F]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {detailTab === 'resumen' && (
              <div className="space-y-5 text-sm">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-b border-[#EEF1F5] pb-5 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-[#7B8797]">Juzgado / Tribunal</dt>
                    <dd className="mt-0.5 font-medium text-[#0F1B2D]">
                      {[detailCase.court, detailCase.courtNumber].filter(Boolean).join(' ') || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#7B8797]">Ciudad</dt>
                    <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.city || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#7B8797]">Juez / Secretaría</dt>
                    <dd className="mt-0.5 text-[#0F1B2D]">
                      {[detailCase.judge, detailCase.secretary].filter(Boolean).join(' · ') || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#7B8797]">Tipo de proceso</dt>
                    <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.processType || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#7B8797]">Cliente vinculado</dt>
                    <dd className="mt-0.5 text-[#0F1B2D]">
                      {detailCase.clientId ? clientMap.get(detailCase.clientId) || '—' : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#7B8797]">Fecha de inicio</dt>
                    <dd className="font-mono mt-0.5 text-[#0F1B2D] tabular-nums">
                      {formatShortDate(detailCase.startDate)}
                    </dd>
                  </div>
                </dl>

                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-b border-[#EEF1F5] pb-5 sm:grid-cols-2">
                  {detailCase.plaintiff && (
                    <div>
                      <dt className="text-xs text-[#7B8797]">Demandante</dt>
                      <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.plaintiff}</dd>
                    </div>
                  )}
                  {detailCase.defendant && (
                    <div>
                      <dt className="text-xs text-[#7B8797]">Demandado</dt>
                      <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.defendant}</dd>
                    </div>
                  )}
                  {detailCase.complainant && (
                    <div>
                      <dt className="text-xs text-[#7B8797]">Denunciante</dt>
                      <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.complainant}</dd>
                    </div>
                  )}
                  {detailCase.reported && (
                    <div>
                      <dt className="text-xs text-[#7B8797]">Denunciado</dt>
                      <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.reported}</dd>
                    </div>
                  )}
                  {detailCase.accused && (
                    <div>
                      <dt className="text-xs text-[#7B8797]">Imputado</dt>
                      <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.accused}</dd>
                    </div>
                  )}
                  {detailCase.victim && (
                    <div>
                      <dt className="text-xs text-[#7B8797]">Víctima</dt>
                      <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.victim}</dd>
                    </div>
                  )}
                  {detailCase.opposingCounsel && (
                    <div>
                      <dt className="text-xs text-[#7B8797]">Abogado contrario</dt>
                      <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.opposingCounsel}</dd>
                    </div>
                  )}
                  {detailCase.otherParties && (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-[#7B8797]">Otros involucrados</dt>
                      <dd className="mt-0.5 text-[#0F1B2D]">{detailCase.otherParties}</dd>
                    </div>
                  )}
                </dl>

                <div className="space-y-3">
                  {detailCase.currentSituation && (
                    <div>
                      <p className="text-xs text-[#7B8797]">Situación actual</p>
                      <p className="mt-0.5 text-[#0F1B2D]">{detailCase.currentSituation}</p>
                    </div>
                  )}
                  {detailCase.lastAction && (
                    <div>
                      <p className="text-xs text-[#7B8797]">
                        Última actuación ({formatShortDate(detailCase.lastActionDate)})
                      </p>
                      <p className="mt-0.5 text-[#0F1B2D]">{detailCase.lastAction}</p>
                    </div>
                  )}
                  {detailCase.nextSteps && (
                    <div>
                      <p className="text-xs text-[#7B8797]">Próximos pasos</p>
                      <p className="mt-0.5 text-[#0F1B2D]">{detailCase.nextSteps}</p>
                    </div>
                  )}
                  {detailCase.observations && (
                    <div>
                      <p className="text-xs text-[#7B8797]">Observaciones</p>
                      <p className="mt-0.5 whitespace-pre-wrap text-[#0F1B2D]">
                        {detailCase.observations}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 border-t border-[#EEF1F5] pt-4">
                  <button
                    type="button"
                    onClick={() => openEdit(detailCase)}
                    className="rounded-lg bg-[#10233F] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3358]"
                  >
                    Editar expediente
                  </button>
                </div>
              </div>
            )}

            {detailTab === 'actuaciones' && (
              <div className="space-y-3">
                {caseProceedings.length === 0 ? (
                  <p className="text-sm text-[#5A6779]">
                    No hay actuaciones registradas para este expediente.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setDetailCase(null);
                        onNavigate('actuaciones');
                      }}
                      className="font-medium text-[#10233F] underline"
                    >
                      Ir a Actuaciones
                    </button>
                  </p>
                ) : (
                  <div className="divide-y divide-[#EEF1F5]">
                    {caseProceedings.map((p) => (
                      <div key={p.id} className="py-3">
                        <p className="text-sm font-medium text-[#0F1B2D]">
                          {p.actionType}{' '}
                          <span className="font-mono text-xs font-normal text-[#7B8797]">
                            · {formatShortDate(p.date)}
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-[#2E3B4E]">{p.description}</p>
                        {p.result && (
                          <p className="mt-0.5 text-xs text-[#5A6779]">Resultado: {p.result}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {detailTab === 'audiencias' && (
              <div className="space-y-3">
                {caseHearings.length === 0 ? (
                  <p className="text-sm text-[#5A6779]">
                    Sin audiencias vinculadas.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setDetailCase(null);
                        onNavigate('audiencias');
                      }}
                      className="font-medium text-[#10233F] underline"
                    >
                      Ir a Audiencias
                    </button>
                  </p>
                ) : (
                  <div className="divide-y divide-[#EEF1F5]">
                    {caseHearings.map((h) => (
                      <div key={h.id} className="flex justify-between gap-4 py-3 text-sm">
                        <div>
                          <p className="font-medium text-[#0F1B2D]">{h.title}</p>
                          <p className="text-xs text-[#5A6779]">
                            {h.activityType} · {h.location || 'Lugar por confirmar'}
                          </p>
                        </div>
                        <span className="font-mono shrink-0 text-xs text-[#10233F]">
                          {formatShortDate(h.date)} {h.time || ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {detailTab === 'plazos' && (
              <div className="space-y-3">
                {caseDeadlines.length === 0 ? (
                  <p className="text-sm text-[#5A6779]">
                    No hay plazos procesales vinculados.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setDetailCase(null);
                        onNavigate('plazos');
                      }}
                      className="font-medium text-[#10233F] underline"
                    >
                      Ir a Plazos
                    </button>
                  </p>
                ) : (
                  <div className="divide-y divide-[#EEF1F5]">
                    {caseDeadlines.map((d) => {
                      const vis = getDeadlineVisual(d);
                      return (
                        <div key={d.id} className="flex justify-between gap-4 py-3 text-sm">
                          <div>
                            <p className="font-medium text-[#0F1B2D]">{d.deadlineType}</p>
                            <p className="font-mono text-xs text-[#5A6779]">
                              Vence: {formatShortDate(d.dueDate)}
                            </p>
                          </div>
                          <span className={`text-xs font-semibold ${vis.textClass}`}>
                            {vis.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {detailTab === 'documentos' && (
              <div className="space-y-3">
                {caseDocs.length === 0 ? (
                  <p className="text-sm text-[#5A6779]">
                    No hay documentos vinculados.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setDetailCase(null);
                        onNavigate('documentos');
                      }}
                      className="font-medium text-[#10233F] underline"
                    >
                      Ir a Documentos
                    </button>
                  </p>
                ) : (
                  <div className="divide-y divide-[#EEF1F5]">
                    {caseDocs.map((docItem) => (
                      <div key={docItem.id} className="flex justify-between gap-4 py-3 text-sm">
                        <div>
                          <p className="font-medium text-[#0F1B2D]">{docItem.title}</p>
                          <p className="text-xs text-[#5A6779]">
                            {docItem.category} · {docItem.status}
                          </p>
                        </div>
                        <span className="font-mono shrink-0 text-xs text-[#7B8797]">
                          {formatShortDate(docItem.date)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar expediente"
        message={`¿Seguro que deseas eliminar “${deleteTarget?.title}”? Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) {
            await onDelete(deleteTarget.id);
            if (detailCase?.id === deleteTarget.id) setDetailCase(null);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
