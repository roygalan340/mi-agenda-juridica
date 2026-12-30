import { Eye, MessageCircle, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { formatShortDate, whatsappUrl } from '../../lib/utils';
import { ClientRecord, NavSection, WorkspaceData } from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

interface ClientsViewProps {
  workspace: WorkspaceData;
  focusId?: string | null;
  onClearFocus?: () => void;
  onCreate: (input: Omit<ClientRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, input: Omit<ClientRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNavigate: (section: NavSection, focusId?: string) => void;
}

const emptyClient = (): Omit<ClientRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => ({
  fullName: '',
  idNumber: '',
  phone: '',
  whatsapp: '',
  email: '',
  address: '',
  occupation: '',
  notes: '',
});

export function ClientsView({
  workspace,
  focusId,
  onClearFocus,
  onCreate,
  onUpdate,
  onDelete,
  onNavigate,
}: ClientsViewProps) {
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ClientRecord | null>(null);
  const [form, setForm] = useState(emptyClient());
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<ClientRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientRecord | null>(null);

  useEffect(() => {
    if (focusId) {
      const found = workspace.clients.find((c) => c.id === focusId);
      if (found) setDetail(found);
      onClearFocus?.();
    }
  }, [focusId, workspace.clients, onClearFocus]);

  const casesCountByClient = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of workspace.cases) {
      if (c.clientId) map.set(c.clientId, (map.get(c.clientId) || 0) + 1);
    }
    return map;
  }, [workspace.cases]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return workspace.clients;
    return workspace.clients.filter((cl) =>
      `${cl.fullName} ${cl.idNumber || ''} ${cl.phone || ''} ${cl.whatsapp || ''} ${
        cl.email || ''
      } ${cl.occupation || ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [workspace.clients, search]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyClient());
    setFormOpen(true);
  };

  const openEdit = (cl: ClientRecord) => {
    setEditing(cl);
    setForm({
      fullName: cl.fullName,
      idNumber: cl.idNumber || '',
      phone: cl.phone || '',
      whatsapp: cl.whatsapp || '',
      email: cl.email || '',
      address: cl.address || '',
      occupation: cl.occupation || '',
      notes: cl.notes || '',
    });
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await onUpdate(editing.id, form);
        if (detail?.id === editing.id) setDetail({ ...editing, ...form });
      } else {
        await onCreate(form);
      }
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const clientCases = detail
    ? workspace.cases.filter((c) => c.clientId === detail.id)
    : [];
  const clientCaseIds = new Set(clientCases.map((c) => c.id));
  const clientProceedings = detail
    ? workspace.proceedings.filter((p) => clientCaseIds.has(p.caseId))
    : [];
  const clientNotes = detail
    ? workspace.notes.filter((n) => n.clientId === detail.id)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Clientes
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Fichas personales, datos de contacto, expedientes asociados e historial de gestiones.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Registrar cliente
        </button>
      </div>

      <div className="rounded-xl border border-[#E2E7EE] bg-white p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#7B8797]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente por nombre, cédula de identidad, teléfono o correo..."
            className="w-full rounded-lg border border-[#D8DFE8] bg-[#F8F9FB] py-2 pr-3 pl-9 text-sm focus:border-[#10233F] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-[#5A6779]">
              {workspace.clients.length === 0
                ? 'Aún no registraste clientes en tu cartera personal.'
                : 'No hay clientes que coincidan con tu búsqueda.'}
            </p>
            {workspace.clients.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
              >
                <Plus className="h-4 w-4 text-[#E4D5B5]" />
                Crear primer cliente
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-[#E2E7EE] bg-[#F8F9FB] text-xs font-medium text-[#5A6779]">
                <tr>
                  <th className="px-5 py-3">Nombre completo</th>
                  <th className="px-4 py-3">Cédula / ID</th>
                  <th className="px-4 py-3">Contacto</th>
                  <th className="px-4 py-3 text-center">Expedientes</th>
                  <th className="px-5 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F5]">
                {filtered.map((cl) => {
                  const wa = whatsappUrl(cl.whatsapp || cl.phone);
                  const expCount = casesCountByClient.get(cl.id) || 0;
                  return (
                    <tr key={cl.id} className="hover:bg-[#F8F9FB]">
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => setDetail(cl)}
                          className="text-left"
                        >
                          <p className="font-medium text-[#0F1B2D] hover:underline">
                            {cl.fullName}
                          </p>
                          {cl.occupation && (
                            <p className="mt-0.5 text-xs text-[#7B8797]">{cl.occupation}</p>
                          )}
                        </button>
                      </td>
                      <td className="font-mono px-4 py-3.5 text-xs text-[#2E3B4E]">
                        {cl.idNumber || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#2E3B4E]">
                        <p>{cl.whatsapp || cl.phone || '—'}</p>
                        {cl.email && <p className="mt-0.5 text-[#7B8797]">{cl.email}</p>}
                      </td>
                      <td className="font-mono px-4 py-3.5 text-center text-xs font-medium text-[#10233F] tabular-nums">
                        {expCount}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          {wa && (
                            <a
                              href={wa}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir WhatsApp"
                              className="rounded-md p-1.5 text-[#15803D] hover:bg-[#F0FDF4]"
                            >
                              <MessageCircle className="h-4 w-4" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetail(cl)}
                            title="Ver ficha"
                            className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(cl)}
                            title="Editar"
                            className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(cl)}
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

      {/* Form Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar cliente' : 'Registrar cliente'}
        subtitle="Solo el nombre completo es obligatorio."
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Nombre completo *</label>
            <input
              required
              type="text"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Cédula de identidad</label>
            <input
              type="text"
              value={form.idNumber}
              onChange={(e) => setForm({ ...form, idNumber: e.target.value })}
              className="font-mono mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Ocupación</label>
            <input
              type="text"
              value={form.occupation}
              onChange={(e) => setForm({ ...form, occupation: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Teléfono</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">WhatsApp</label>
            <input
              type="text"
              value={form.whatsapp}
              onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
              placeholder="+591 70000000"
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Correo electrónico</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Dirección</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Observaciones</label>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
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
              {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Registrar cliente'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.fullName || ''}
        subtitle={
          detail
            ? [detail.idNumber && `CI ${detail.idNumber}`, detail.occupation].filter(Boolean).join(' · ')
            : ''
        }
      >
        {detail && (
          <div className="space-y-6 text-sm">
            <dl className="grid grid-cols-1 gap-3 border-b border-[#EEF1F5] pb-5 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-[#7B8797]">Teléfono</dt>
                <dd className="mt-0.5 text-[#0F1B2D]">{detail.phone || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#7B8797]">WhatsApp</dt>
                <dd className="mt-0.5 text-[#0F1B2D]">
                  {detail.whatsapp || '—'}{' '}
                  {whatsappUrl(detail.whatsapp || detail.phone) && (
                    <a
                      href={whatsappUrl(detail.whatsapp || detail.phone)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-2 text-xs font-medium text-[#15803D] underline"
                    >
                      Escribir
                    </a>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#7B8797]">Correo</dt>
                <dd className="mt-0.5 text-[#0F1B2D]">{detail.email || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#7B8797]">Dirección</dt>
                <dd className="mt-0.5 text-[#0F1B2D]">{detail.address || '—'}</dd>
              </div>
              {detail.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-[#7B8797]">Observaciones</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-[#0F1B2D]">{detail.notes}</dd>
                </div>
              )}
            </dl>

            <div>
              <h3 className="text-xs font-semibold text-[#10233F]">
                Expedientes relacionados ({clientCases.length})
              </h3>
              {clientCases.length === 0 ? (
                <p className="mt-2 text-xs text-[#7B8797]">Sin expedientes vinculados todavía.</p>
              ) : (
                <ul className="mt-2 divide-y divide-[#EEF1F5]">
                  {clientCases.map((c) => (
                    <li key={c.id} className="flex items-center justify-between py-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDetail(null);
                          onNavigate('expedientes', c.id);
                        }}
                        className="text-left text-xs font-medium text-[#10233F] hover:underline"
                      >
                        {c.title}
                      </button>
                      <span className="text-xs text-[#7B8797]">{c.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#10233F]">
                Historial de gestiones ({clientProceedings.length + clientNotes.length})
              </h3>
              {clientProceedings.length === 0 && clientNotes.length === 0 ? (
                <p className="mt-2 text-xs text-[#7B8797]">Sin gestiones registradas.</p>
              ) : (
                <ul className="mt-2 divide-y divide-[#EEF1F5] text-xs">
                  {clientProceedings.map((p) => (
                    <li key={p.id} className="py-2">
                      <span className="font-mono text-[#7B8797]">{formatShortDate(p.date)}</span>{' '}
                      · <strong className="text-[#0F1B2D]">{p.actionType}:</strong> {p.description}
                    </li>
                  ))}
                  {clientNotes.map((n) => (
                    <li key={n.id} className="py-2">
                      <span className="text-[#8D6E2E]">{n.kind}:</span>{' '}
                      {n.title || n.content}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar cliente"
        message={`¿Seguro que deseas eliminar la ficha de “${deleteTarget?.fullName}”?`}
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
