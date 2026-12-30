import { Check, Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import { formatShortDate } from '../../lib/utils';
import { NoteKind, NoteRecord, PRIORITIES, PriorityLevel, WorkspaceData } from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

interface NotesViewProps {
  workspace: WorkspaceData;
  onCreate: (input: Omit<NoteRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, input: Omit<NoteRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const emptyNote = (): Omit<NoteRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => ({
  title: '',
  content: '',
  kind: 'Nota',
  priority: 'Media',
  dueDate: '',
  completed: false,
  pinned: false,
  caseId: '',
  clientId: '',
});

export function NotesView({ workspace, onCreate, onUpdate, onDelete }: NotesViewProps) {
  const [filter, setFilter] = useState<'Todas' | 'Nota' | 'Recordatorio' | 'Tarea' | 'Completadas'>(
    'Todas',
  );
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<NoteRecord | null>(null);
  const [form, setForm] = useState(emptyNote());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<NoteRecord | null>(null);

  const caseMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) map.set(c.id, c.title);
    return map;
  }, [workspace.cases]);

  const filtered = useMemo(() => {
    return workspace.notes
      .filter((n) => {
        if (filter === 'Completadas') return n.completed;
        if (filter === 'Todas') return !n.completed;
        return n.kind === filter && !n.completed;
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [workspace.notes, filter]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyNote());
    setFormOpen(true);
  };

  const openEdit = (n: NoteRecord) => {
    setEditing(n);
    setForm({
      title: n.title || '',
      content: n.content,
      kind: n.kind,
      priority: n.priority,
      dueDate: n.dueDate || '',
      completed: n.completed,
      pinned: n.pinned,
      caseId: n.caseId || '',
      clientId: n.clientId || '',
    });
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.content.trim()) return;
    setSaving(true);
    try {
      if (editing) await onUpdate(editing.id, form);
      else await onCreate(form);
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const patchNote = async (n: NoteRecord, patch: Partial<NoteRecord>) => {
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = n;
    void _o;
    void _c;
    void _u;
    await onUpdate(id, { ...rest, ...patch });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Notas y recordatorios
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Apuntes rápidos, instrucciones de clientes, ideas y tareas personales.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Nueva nota
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E2E7EE] bg-white p-2">
        {(['Todas', 'Nota', 'Recordatorio', 'Tarea', 'Completadas'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
              filter === tab
                ? 'bg-[#10233F] text-white'
                : 'text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#10233F]'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#E2E7EE] bg-white p-10 text-center text-sm text-[#5A6779]">
          No hay registros en esta pestaña.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((n) => (
            <article
              key={n.id}
              className={`flex flex-col justify-between rounded-xl border p-5 ${
                n.pinned ? 'border-[#E4D5B5] bg-[#FBF8F1]/60' : 'border-[#E2E7EE] bg-white'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[11px] font-medium text-[#7B8797]">
                    <span className="text-[#10233F]">{n.kind}</span>
                    {' · '}
                    <span
                      className={
                        n.priority === 'Alta'
                          ? 'text-[#B91C1C]'
                          : n.priority === 'Media'
                          ? 'text-[#B45309]'
                          : 'text-[#5A6779]'
                      }
                    >
                      {n.priority}
                    </span>
                    {n.dueDate && ` · ${formatShortDate(n.dueDate)}`}
                  </div>
                  <button
                    type="button"
                    onClick={() => patchNote(n, { pinned: !n.pinned })}
                    title={n.pinned ? 'Desfijar' : 'Fijar nota'}
                    className={`rounded p-1 transition-colors ${
                      n.pinned ? 'text-[#8D6E2E]' : 'text-[#9AA6B5] hover:text-[#10233F]'
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                </div>

                {n.title && (
                  <h3 className="mt-2 text-sm font-semibold text-[#0F1B2D]">{n.title}</h3>
                )}
                <p
                  className={`mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#2E3B4E] ${
                    n.completed ? 'line-through opacity-60' : ''
                  }`}
                >
                  {n.content}
                </p>

                {n.caseId && (
                  <p className="mt-3 text-xs text-[#7B8797]">
                    Expediente: {caseMap.get(n.caseId) || 'Vinculado'}
                  </p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#EEF1F5] pt-3">
                <button
                  type="button"
                  onClick={() => patchNote(n, { completed: !n.completed })}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10233F] hover:text-[#15803D]"
                >
                  <Check className="h-3.5 w-3.5" />
                  {n.completed ? 'Reabrir' : 'Completar'}
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(n)}
                    title="Editar"
                    className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(n)}
                    title="Eliminar"
                    className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar nota' : 'Nueva nota, recordatorio o tarea'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Tipo</label>
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as NoteKind })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              <option value="Nota">Nota</option>
              <option value="Recordatorio">Recordatorio</option>
              <option value="Tarea">Tarea pendiente</option>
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
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Título (opcional)</label>
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Contenido *</label>
            <textarea
              required
              rows={4}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Fecha recordatorio (opcional)
            </label>
            <input
              type="date"
              value={form.dueDate}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Asociar a expediente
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
          <div className="flex items-center gap-2 sm:col-span-2">
            <input
              id="pin-note"
              type="checkbox"
              checked={form.pinned}
              onChange={(e) => setForm({ ...form, pinned: e.target.checked })}
              className="h-4 w-4 rounded border-[#D8DFE8] text-[#10233F]"
            />
            <label htmlFor="pin-note" className="text-xs font-medium text-[#2E3B4E]">
              Fijar como importante en el escritorio
            </label>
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
              {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Guardar'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar nota"
        message="¿Seguro que deseas eliminar este registro?"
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
