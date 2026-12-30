import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import { addDaysISO, formatShortDate, getDeadlineVisual, todayISO } from '../../lib/utils';
import {
  DEADLINE_RULES,
  DEADLINE_STATUSES,
  DeadlineRecord,
  DeadlineRule,
  DeadlineStatus,
  WorkspaceData,
} from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

interface DeadlinesViewProps {
  workspace: WorkspaceData;
  onCreate: (input: Omit<DeadlineRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, input: Omit<DeadlineRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const emptyDeadline = (): Omit<DeadlineRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => ({
  deadlineType: '',
  caseId: '',
  notificationDate: todayISO(),
  startDate: todayISO(),
  daysCount: 0,
  dayRule: 'Manual',
  dueDate: todayISO(),
  status: 'Pendiente',
  observations: '',
});

export function DeadlinesView({
  workspace,
  onCreate,
  onUpdate,
  onDelete,
}: DeadlinesViewProps) {
  const [filterAlert, setFilterAlert] = useState<'Todos' | 'red' | 'amber' | 'green' | 'Cumplido'>(
    'Todos',
  );
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DeadlineRecord | null>(null);
  const [form, setForm] = useState(emptyDeadline());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeadlineRecord | null>(null);

  const caseMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) map.set(c.id, c.title);
    return map;
  }, [workspace.cases]);

  const counts = useMemo(() => {
    let red = 0;
    let amber = 0;
    let green = 0;
    let done = 0;
    for (const d of workspace.deadlines) {
      if (d.status === 'Cumplido') {
        done += 1;
        continue;
      }
      const vis = getDeadlineVisual(d);
      if (vis.level === 'red') red += 1;
      else if (vis.level === 'amber') amber += 1;
      else if (vis.level === 'green') green += 1;
    }
    return { red, amber, green, done };
  }, [workspace.deadlines]);

  const filtered = useMemo(() => {
    return workspace.deadlines.filter((d) => {
      if (filterAlert === 'Todos') return true;
      if (filterAlert === 'Cumplido') return d.status === 'Cumplido';
      if (d.status === 'Cumplido') return false;
      return getDeadlineVisual(d).level === filterAlert;
    });
  }, [workspace.deadlines, filterAlert]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyDeadline());
    setFormOpen(true);
  };

  const openEdit = (d: DeadlineRecord) => {
    setEditing(d);
    setForm({
      deadlineType: d.deadlineType,
      caseId: d.caseId || '',
      notificationDate: d.notificationDate || '',
      startDate: d.startDate || '',
      daysCount: d.daysCount || 0,
      dayRule: d.dayRule,
      dueDate: d.dueDate,
      status: d.status,
      observations: d.observations || '',
    });
    setFormOpen(true);
  };

  const applySuggestedDate = () => {
    if (!form.startDate || !form.daysCount || form.dayRule === 'Manual') return;
    const suggested = addDaysISO(form.startDate, Number(form.daysCount), form.dayRule);
    setForm({ ...form, dueDate: suggested });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.deadlineType.trim() || !form.dueDate) return;
    setSaving(true);
    try {
      if (editing) await onUpdate(editing.id, form);
      else await onCreate(form);
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const toggleDone = async (d: DeadlineRecord) => {
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = d;
    void _o;
    void _c;
    void _u;
    await onUpdate(id, {
      ...rest,
      status: d.status === 'Cumplido' ? 'Pendiente' : 'Cumplido',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Control de plazos procesales
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Verifica y fija siempre manualmente la fecha límite para evitar errores por feriados o
            reglas locales.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Registrar plazo
        </button>
      </div>

      {/* Semaphore summary buttons */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setFilterAlert(filterAlert === 'red' ? 'Todos' : 'red')}
          className={`rounded-xl border p-4 text-left transition-colors ${
            filterAlert === 'red'
              ? 'border-[#B91C1C] bg-[#FEF2F2]'
              : 'border-[#E2E7EE] bg-white hover:border-[#FECACA]'
          }`}
        >
          <p className="text-xs font-semibold text-[#B91C1C]">Rojo · Urgente o vencido</p>
          <p className="font-mono mt-1.5 text-2xl font-semibold text-[#B91C1C] tabular-nums">
            {counts.red}
          </p>
          <p className="mt-0.5 text-[11px] text-[#7B8797]">Vence hoy, en ≤ 3 días o vencido</p>
        </button>

        <button
          type="button"
          onClick={() => setFilterAlert(filterAlert === 'amber' ? 'Todos' : 'amber')}
          className={`rounded-xl border p-4 text-left transition-colors ${
            filterAlert === 'amber'
              ? 'border-[#B45309] bg-[#FFFBEB]'
              : 'border-[#E2E7EE] bg-white hover:border-[#FDE68A]'
          }`}
        >
          <p className="text-xs font-semibold text-[#B45309]">Amarillo · Plazo próximo</p>
          <p className="font-mono mt-1.5 text-2xl font-semibold text-[#B45309] tabular-nums">
            {counts.amber}
          </p>
          <p className="mt-0.5 text-[11px] text-[#7B8797]">Vence entre 4 y 7 días</p>
        </button>

        <button
          type="button"
          onClick={() => setFilterAlert(filterAlert === 'green' ? 'Todos' : 'green')}
          className={`rounded-xl border p-4 text-left transition-colors ${
            filterAlert === 'green'
              ? 'border-[#15803D] bg-[#F0FDF4]'
              : 'border-[#E2E7EE] bg-white hover:border-[#BBF7D0]'
          }`}
        >
          <p className="text-xs font-semibold text-[#15803D]">Verde · Controlado</p>
          <p className="font-mono mt-1.5 text-2xl font-semibold text-[#15803D] tabular-nums">
            {counts.green}
          </p>
          <p className="mt-0.5 text-[11px] text-[#7B8797]">Más de 7 días disponibles</p>
        </button>

        <button
          type="button"
          onClick={() => setFilterAlert(filterAlert === 'Cumplido' ? 'Todos' : 'Cumplido')}
          className={`rounded-xl border p-4 text-left transition-colors ${
            filterAlert === 'Cumplido'
              ? 'border-[#10233F] bg-[#F3F5F9]'
              : 'border-[#E2E7EE] bg-white hover:border-[#B8C4D4]'
          }`}
        >
          <p className="text-xs font-semibold text-[#10233F]">Cumplidos</p>
          <p className="font-mono mt-1.5 text-2xl font-semibold text-[#10233F] tabular-nums">
            {counts.done}
          </p>
          <p className="mt-0.5 text-[11px] text-[#7B8797]">Plazos presentados y cerrados</p>
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5A6779]">
            No hay plazos procesales para mostrar en esta vista.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-[#E2E7EE] bg-[#F8F9FB] text-xs font-medium text-[#5A6779]">
                <tr>
                  <th className="px-5 py-3">Alerta</th>
                  <th className="px-4 py-3">Tipo de plazo / Expediente</th>
                  <th className="px-4 py-3">Notificación / Inicio</th>
                  <th className="px-4 py-3">Días / Regla</th>
                  <th className="px-4 py-3">Fecha límite</th>
                  <th className="px-5 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F5]">
                {filtered.map((d) => {
                  const vis = getDeadlineVisual(d);
                  return (
                    <tr key={d.id} className="hover:bg-[#F8F9FB]">
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-block rounded-md border px-2 py-1 text-xs font-semibold ${vis.bgClass} ${vis.textClass} ${vis.borderClass}`}
                        >
                          {vis.label}
                        </span>
                        <p className="mt-1 text-[11px] text-[#7B8797]">{vis.detail}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p
                          className={`font-medium text-[#0F1B2D] ${
                            d.status === 'Cumplido' ? 'line-through opacity-65' : ''
                          }`}
                        >
                          {d.deadlineType}
                        </p>
                        <p className="mt-0.5 text-xs text-[#7B8797]">
                          {d.caseId ? caseMap.get(d.caseId) || 'Expediente' : 'Sin expediente vinculado'}
                        </p>
                      </td>
                      <td className="font-mono px-4 py-3.5 text-xs text-[#5A6779] tabular-nums">
                        <p>Notif: {formatShortDate(d.notificationDate)}</p>
                        <p className="mt-0.5">Inicio: {formatShortDate(d.startDate)}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#2E3B4E]">
                        <p className="font-mono tabular-nums">
                          {d.daysCount ? `${d.daysCount} días` : '—'}
                        </p>
                        <p className="mt-0.5 text-[#7B8797]">{d.dayRule}</p>
                      </td>
                      <td className="font-mono px-4 py-3.5 text-xs font-semibold text-[#10233F] tabular-nums">
                        {formatShortDate(d.dueDate)}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => toggleDone(d)}
                            title={d.status === 'Cumplido' ? 'Reabrir plazo' : 'Marcar cumplido'}
                            className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#F0FDF4] hover:text-[#15803D]"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(d)}
                            title="Editar"
                            className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(d)}
                            title="Eliminar"
                            className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar plazo procesal' : 'Registrar plazo procesal'}
        subtitle="La aplicación nunca asume reglas procesales automáticas sin tu confirmación."
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Tipo de plazo *</label>
            <input
              required
              type="text"
              value={form.deadlineType}
              onChange={(e) => setForm({ ...form, deadlineType: e.target.value })}
              placeholder="Ej: Contestación de demanda / Apelación / Ofrecimiento de prueba"
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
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
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Fecha de notificación
            </label>
            <input
              type="date"
              value={form.notificationDate}
              onChange={(e) => setForm({ ...form, notificationDate: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Fecha de inicio del cómputo
            </label>
            <input
              type="date"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Cantidad de días</label>
            <input
              type="number"
              min={0}
              max={3650}
              value={form.daysCount ?? 0}
              onChange={(e) => setForm({ ...form, daysCount: Number(e.target.value) })}
              className="font-mono mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Criterio de cómputo</label>
            <select
              value={form.dayRule}
              onChange={(e) => setForm({ ...form, dayRule: e.target.value as DeadlineRule })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {DEADLINE_RULES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          {form.dayRule !== 'Manual' && Number(form.daysCount) > 0 && form.startDate && (
            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={applySuggestedDate}
                className="text-xs font-medium text-[#8D6E2E] underline underline-offset-4 hover:text-[#10233F]"
              >
                Calcular fecha orientativa (sin feriados locales) y copiar a Fecha límite
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Fecha límite confirmada *
            </label>
            <input
              required
              type="date"
              value={form.dueDate}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#10233F]/40 bg-[#FBF8F1]/40 px-3 py-2 text-sm font-medium focus:border-[#10233F] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Estado</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as DeadlineStatus })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {DEADLINE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Observaciones</label>
            <textarea
              rows={3}
              value={form.observations}
              onChange={(e) => setForm({ ...form, observations: e.target.value })}
              placeholder="Anotaciones sobre feriados, horario de vencimiento o cargo..."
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
              {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Guardar plazo'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar plazo"
        message={`¿Seguro que deseas eliminar el plazo “${deleteTarget?.deadlineType}”?`}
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
