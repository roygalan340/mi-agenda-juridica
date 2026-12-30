import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import { formatShortDate, todayISO } from '../../lib/utils';
import {
  ACTIVITY_TYPES,
  ActivityType,
  HEARING_STATUSES,
  HearingRecord,
  HearingStatus,
  PRIORITIES,
  PriorityLevel,
  REMINDER_OPTIONS,
  WorkspaceData,
} from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

interface HearingsViewProps {
  workspace: WorkspaceData;
  onCreate: (input: Omit<HearingRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, input: Omit<HearingRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const emptyHearing = (): Omit<HearingRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => ({
  title: '',
  activityType: 'Audiencia judicial',
  date: todayISO(),
  time: '09:30',
  location: '',
  caseId: '',
  clientId: '',
  description: '',
  importance: 'Media',
  reminder: '1 día antes',
  status: 'Programada',
});

export function HearingsView({
  workspace,
  onCreate,
  onUpdate,
  onDelete,
}: HearingsViewProps) {
  const [typeFilter, setTypeFilter] = useState<'Todas' | ActivityType>('Todas');
  const [statusFilter, setStatusFilter] = useState<'Todos' | HearingStatus>('Todos');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HearingRecord | null>(null);
  const [form, setForm] = useState(emptyHearing());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<HearingRecord | null>(null);

  const caseMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) map.set(c.id, c.title);
    return map;
  }, [workspace.cases]);

  const filtered = useMemo(
    () =>
      workspace.hearings.filter((h) => {
        if (typeFilter !== 'Todas' && h.activityType !== typeFilter) return false;
        if (statusFilter !== 'Todos' && h.status !== statusFilter) return false;
        return true;
      }),
    [workspace.hearings, typeFilter, statusFilter],
  );

  const openCreate = () => {
    setEditing(null);
    setForm(emptyHearing());
    setFormOpen(true);
  };

  const openEdit = (h: HearingRecord) => {
    setEditing(h);
    setForm({
      title: h.title,
      activityType: h.activityType,
      date: h.date,
      time: h.time || '',
      location: h.location || '',
      caseId: h.caseId || '',
      clientId: h.clientId || '',
      description: h.description || '',
      importance: h.importance,
      reminder: h.reminder || '1 día antes',
      status: h.status,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.date) return;
    setSaving(true);
    try {
      if (editing) {
        await onUpdate(editing.id, form);
      } else {
        await onCreate(form);
      }
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const markDone = async (h: HearingRecord) => {
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = h;
    void _o;
    void _c;
    void _u;
    await onUpdate(id, { ...rest, status: h.status === 'Realizada' ? 'Programada' : 'Realizada' });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Audiencias y actividades
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Audiencias judiciales, declaraciones, inspecciones, reuniones y diligencias.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Registrar actividad
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2E7EE] bg-white p-4">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
          className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] focus:border-[#10233F] focus:outline-none"
        >
          <option value="Todas">Todos los tipos</option>
          {ACTIVITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] focus:border-[#10233F] focus:outline-none"
        >
          <option value="Todos">Todos los estados</option>
          {HEARING_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5A6779]">
            No hay audiencias ni actividades que coincidan con este filtro.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-[#E2E7EE] bg-[#F8F9FB] text-xs font-medium text-[#5A6779]">
                <tr>
                  <th className="px-5 py-3">Fecha y hora</th>
                  <th className="px-4 py-3">Actividad</th>
                  <th className="px-4 py-3">Lugar / Expediente</th>
                  <th className="px-4 py-3">Importancia</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-5 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F5]">
                {filtered.map((h) => (
                  <tr key={h.id} className="hover:bg-[#F8F9FB]">
                    <td className="font-mono px-5 py-3.5 text-xs tabular-nums text-[#10233F]">
                      <p className="font-medium">{formatShortDate(h.date)}</p>
                      <p className="mt-0.5 text-[#7B8797]">{h.time || '—'}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p
                        className={`font-medium text-[#0F1B2D] ${
                          h.status === 'Realizada' || h.status === 'Cancelada'
                            ? 'line-through opacity-60'
                            : ''
                        }`}
                      >
                        {h.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#7B8797]">
                        {h.activityType}
                        {h.reminder && h.reminder !== 'Sin recordatorio'
                          ? ` · Aviso: ${h.reminder}`
                          : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#2E3B4E]">
                      <p>{h.location || '—'}</p>
                      {h.caseId && (
                        <p className="mt-0.5 text-[#7B8797]">{caseMap.get(h.caseId) || ''}</p>
                      )}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-xs font-medium ${
                        h.importance === 'Alta'
                          ? 'text-[#B91C1C]'
                          : h.importance === 'Media'
                          ? 'text-[#B45309]'
                          : 'text-[#5A6779]'
                      }`}
                    >
                      {h.importance}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-medium text-[#2E3B4E]">{h.status}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => markDone(h)}
                          title={h.status === 'Realizada' ? 'Reabrir' : 'Marcar realizada'}
                          className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#F0FDF4] hover:text-[#15803D]"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(h)}
                          title="Editar"
                          className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(h)}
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

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar actividad' : 'Registrar audiencia o actividad'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Título *</label>
            <input
              required
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Ej: Audiencia de juicio oral"
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Tipo de actividad</label>
            <select
              value={form.activityType}
              onChange={(e) => setForm({ ...form, activityType: e.target.value as ActivityType })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {ACTIVITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Estado</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as HearingStatus })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {HEARING_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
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
            <label className="block text-xs font-medium text-[#2E3B4E]">Hora</label>
            <input
              type="time"
              value={form.time}
              onChange={(e) => setForm({ ...form, time: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Lugar / Sala / Enlace</label>
            <input
              type="text"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Expediente relacionado
            </label>
            <select
              value={form.caseId}
              onChange={(e) => setForm({ ...form, caseId: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              <option value="">Sin vincular</option>
              {workspace.cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Importancia</label>
            <select
              value={form.importance}
              onChange={(e) => setForm({ ...form, importance: e.target.value as PriorityLevel })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Recordatorio</label>
            <select
              value={form.reminder}
              onChange={(e) => setForm({ ...form, reminder: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {REMINDER_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Descripción</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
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
        title="Eliminar actividad"
        message={`¿Seguro que deseas eliminar “${deleteTarget?.title}”?`}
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
