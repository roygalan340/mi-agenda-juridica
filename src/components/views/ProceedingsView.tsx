import { Pencil, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import { formatShortDate, todayISO } from '../../lib/utils';
import {
  PROCEEDING_TYPES,
  ProceedingRecord,
  ProceedingType,
  WorkspaceData,
} from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

interface ProceedingsViewProps {
  workspace: WorkspaceData;
  onCreate: (input: Omit<ProceedingRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, input: Omit<ProceedingRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const emptyProceeding = (defaultCaseId = ''): Omit<ProceedingRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => ({
  caseId: defaultCaseId,
  date: todayISO(),
  actionType: 'Presentación de memorial',
  description: '',
  result: '',
  observations: '',
});

export function ProceedingsView({
  workspace,
  onCreate,
  onUpdate,
  onDelete,
}: ProceedingsViewProps) {
  const [caseFilter, setCaseFilter] = useState('Todos');
  const [typeFilter, setTypeFilter] = useState<'Todos' | ProceedingType>('Todos');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProceedingRecord | null>(null);
  const [form, setForm] = useState(emptyProceeding());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProceedingRecord | null>(null);

  const caseMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) map.set(c.id, c.title);
    return map;
  }, [workspace.cases]);

  const filtered = useMemo(() => {
    return workspace.proceedings.filter((p) => {
      if (caseFilter !== 'Todos' && p.caseId !== caseFilter) return false;
      if (typeFilter !== 'Todos' && p.actionType !== typeFilter) return false;
      return true;
    });
  }, [workspace.proceedings, caseFilter, typeFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyProceeding(workspace.cases[0]?.id || ''));
    setFormOpen(true);
  };

  const openEdit = (p: ProceedingRecord) => {
    setEditing(p);
    setForm({
      caseId: p.caseId,
      date: p.date,
      actionType: p.actionType,
      description: p.description,
      result: p.result || '',
      observations: p.observations || '',
    });
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.caseId || !form.description.trim()) return;
    setSaving(true);
    try {
      if (editing) await onUpdate(editing.id, form);
      else await onCreate(form);
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Actuaciones procesales
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Cronología ordenada de demandas, admisiones, notificaciones, resoluciones y sentencias.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          disabled={workspace.cases.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-50"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Registrar actuación
        </button>
      </div>

      {workspace.cases.length === 0 && (
        <div className="rounded-xl border border-[#E4D5B5] bg-[#FBF8F1] px-5 py-4 text-sm text-[#8D6E2E]">
          Para registrar actuaciones procesales, primero crea al menos un expediente en el módulo
          Expedientes.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2E7EE] bg-white p-4">
        <select
          value={caseFilter}
          onChange={(e) => setCaseFilter(e.target.value)}
          className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] focus:border-[#10233F] focus:outline-none"
        >
          <option value="Todos">Todos los expedientes</option>
          {workspace.cases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
          className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] focus:border-[#10233F] focus:outline-none"
        >
          <option value="Todos">Todos los tipos</option>
          {PROCEEDING_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-[#E2E7EE] bg-white">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5A6779]">
            No hay actuaciones procesales registradas con estos filtros.
          </div>
        ) : (
          <div className="divide-y divide-[#EEF1F5]">
            {filtered.map((p) => (
              <div key={p.id} className="flex flex-col justify-between gap-4 p-5 sm:flex-row">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-medium text-[#8D6E2E] tabular-nums">
                      {formatShortDate(p.date)}
                    </span>
                    <span aria-hidden="true" className="text-[#C5CEDB]">
                      ·
                    </span>
                    <span className="font-semibold text-[#10233F]">{p.actionType}</span>
                    <span aria-hidden="true" className="text-[#C5CEDB]">
                      ·
                    </span>
                    <span className="text-[#5A6779]">
                      {caseMap.get(p.caseId) || 'Expediente'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#0F1B2D]">{p.description}</p>
                  {p.result && (
                    <p className="mt-1 text-xs text-[#2E3B4E]">
                      <strong>Resultado:</strong> {p.result}
                    </p>
                  )}
                  {p.observations && (
                    <p className="mt-0.5 text-xs text-[#7B8797]">{p.observations}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-start gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    title="Editar"
                    className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(p)}
                    title="Eliminar"
                    className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar actuación' : 'Registrar actuación procesal'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Expediente *</label>
            <select
              required
              value={form.caseId}
              onChange={(e) => setForm({ ...form, caseId: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              <option value="">Selecciona un expediente</option>
              {workspace.cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Fecha *</label>
            <input
              required
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Tipo de actuación</label>
            <select
              value={form.actionType}
              onChange={(e) => setForm({ ...form, actionType: e.target.value as ProceedingType })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {PROCEEDING_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Descripción *</label>
            <textarea
              required
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Resultado</label>
            <input
              type="text"
              value={form.result}
              onChange={(e) => setForm({ ...form, result: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Observaciones</label>
            <textarea
              rows={2}
              value={form.observations}
              onChange={(e) => setForm({ ...form, observations: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-3 border-t border-[#E2E7EE] pt-4 sm:col-span-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-[#D8DFE8] px-4 py-2 text-sm font-medium text-[#2E3B4E] hover:bg-[#F3F5F9]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#10233F] px-5 py-2 text-sm font-medium text-white hover:bg-[#1A3358] disabled:opacity-50"
            >
              {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Registrar'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar actuación"
        message={`¿Seguro que deseas eliminar esta actuación (${deleteTarget?.actionType})?`}
        confirmLabel="Eliminar"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) await onDelete(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
