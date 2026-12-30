import { Download, ExternalLink, Paperclip, Pencil, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useMemo, useRef, useState } from 'react';
import { deleteLocalFile, formatBytes, getLocalFile, saveLocalFile } from '../../lib/fileStore';
import { formatShortDate, generateSafeId, safeExternalUrl, todayISO } from '../../lib/utils';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
  DocumentCategory,
  DocumentStatus,
  LegalDocumentRecord,
  WorkspaceData,
} from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

interface DocumentsViewProps {
  workspace: WorkspaceData;
  onCreate: (
    input: Omit<LegalDocumentRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    explicitId?: string,
  ) => Promise<void>;
  onUpdate: (
    id: string,
    input: Omit<LegalDocumentRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNotify: (text: string, tone?: 'success' | 'error') => void;
}

const emptyDoc = (): Omit<LegalDocumentRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => ({
  title: '',
  category: 'Memorial',
  caseId: '',
  status: 'Recibido',
  date: todayISO(),
  fileName: '',
  fileType: '',
  fileSize: 0,
  hasLocalBlob: false,
  externalUrl: '',
  observations: '',
});

export function DocumentsView({
  workspace,
  onCreate,
  onUpdate,
  onDelete,
  onNotify,
}: DocumentsViewProps) {
  const [statusTab, setStatusTab] = useState<'Todos' | DocumentStatus>('Todos');
  const [catFilter, setCatFilter] = useState<'Todas' | DocumentCategory>('Todas');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LegalDocumentRecord | null>(null);
  const [form, setForm] = useState(emptyDoc());
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<LegalDocumentRecord | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const caseMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) map.set(c.id, c.title);
    return map;
  }, [workspace.cases]);

  const filtered = useMemo(
    () =>
      workspace.documents.filter((d) => {
        if (statusTab !== 'Todos' && d.status !== statusTab) return false;
        if (catFilter !== 'Todas' && d.category !== catFilter) return false;
        return true;
      }),
    [workspace.documents, statusTab, catFilter],
  );

  const pendingCount = workspace.documents.filter((d) => d.status === 'Pendiente').length;
  const receivedCount = workspace.documents.filter((d) => d.status === 'Recibido').length;

  const openCreate = () => {
    setEditing(null);
    setForm(emptyDoc());
    setSelectedFile(null);
    setFormOpen(true);
  };

  const openEdit = (d: LegalDocumentRecord) => {
    setEditing(d);
    setForm({
      title: d.title,
      category: d.category,
      caseId: d.caseId || '',
      status: d.status,
      date: d.date || todayISO(),
      fileName: d.fileName || '',
      fileType: d.fileType || '',
      fileSize: d.fileSize || 0,
      hasLocalBlob: d.hasLocalBlob,
      externalUrl: d.externalUrl || '',
      observations: d.observations || '',
    });
    setSelectedFile(null);
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      const targetId = editing?.id || generateSafeId('doc');
      const nextPayload = { ...form };
      if (selectedFile) {
        await saveLocalFile(targetId, selectedFile);
        nextPayload.fileName = selectedFile.name;
        nextPayload.fileType = selectedFile.type;
        nextPayload.fileSize = selectedFile.size;
        nextPayload.hasLocalBlob = true;
      }
      if (editing) {
        await onUpdate(targetId, nextPayload);
      } else {
        await onCreate(nextPayload, targetId);
      }
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadLocal = async (d: LegalDocumentRecord) => {
    const blob = await getLocalFile(d.id);
    if (!blob) {
      onNotify(
        'El archivo adjunto no se encuentra almacenado en este navegador. Adjúntalo nuevamente si cambiaste de equipo.',
        'error',
      );
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = d.fileName || d.title;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Documentos y archivos
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Demandas, memoriales, providencias, sentencias, poderes y pruebas organizados por
            expediente.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Registrar documento
        </button>
      </div>

      {/* Tabs + Category filter */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E2E7EE] bg-white p-4 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F3F5F9] p-1">
          {[
            { id: 'Todos', label: `Todos (${workspace.documents.length})` },
            { id: 'Pendiente', label: `Pendientes (${pendingCount})` },
            { id: 'Recibido', label: `Recibidos (${receivedCount})` },
            { id: 'Archivado', label: 'Archivados' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusTab(t.id as typeof statusTab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                statusTab === t.id
                  ? 'bg-white text-[#10233F] shadow-sm'
                  : 'text-[#5A6779] hover:text-[#10233F]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value as typeof catFilter)}
          className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-xs font-medium text-[#10233F] focus:border-[#10233F] focus:outline-none"
        >
          <option value="Todas">Todas las categorías</option>
          {DOCUMENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <p className="text-xs text-[#7B8797]">
        Nota: los registros y metadatos se sincronizan en tu cuenta; los archivos adjuntos (PDF,
        Word, imágenes) se guardan de forma local y privada dentro de este navegador para preservar
        su tamaño completo.
      </p>

      <div className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5A6779]">
            No hay documentos en esta sección.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-[#E2E7EE] bg-[#F8F9FB] text-xs font-medium text-[#5A6779]">
                <tr>
                  <th className="px-5 py-3">Documento</th>
                  <th className="px-4 py-3">Categoría / Expediente</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-5 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F5]">
                {filtered.map((d) => {
                  const extUrl = safeExternalUrl(d.externalUrl);
                  return (
                    <tr key={d.id} className="hover:bg-[#F8F9FB]">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-[#0F1B2D]">{d.title}</p>
                        {d.fileName && (
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-[#7B8797]">
                            <Paperclip className="h-3 w-3" />
                            <span>
                              {d.fileName} · {formatBytes(d.fileSize)}
                            </span>
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#2E3B4E]">
                        <p className="font-medium">{d.category}</p>
                        <p className="mt-0.5 text-[#7B8797]">
                          {d.caseId ? caseMap.get(d.caseId) || 'Expediente' : 'General'}
                        </p>
                      </td>
                      <td
                        className={`px-4 py-3.5 text-xs font-medium ${
                          d.status === 'Pendiente'
                            ? 'text-[#B45309]'
                            : d.status === 'Recibido'
                            ? 'text-[#15803D]'
                            : 'text-[#5A6779]'
                        }`}
                      >
                        {d.status}
                      </td>
                      <td className="font-mono px-4 py-3.5 text-xs text-[#5A6779] tabular-nums">
                        {formatShortDate(d.date)}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          {d.hasLocalBlob && (
                            <button
                              type="button"
                              onClick={() => handleDownloadLocal(d)}
                              title="Descargar archivo adjunto"
                              className="rounded-md p-1.5 text-[#10233F] hover:bg-[#EEF2F7]"
                            >
                              <Download className="h-4 w-4" />
                            </button>
                          )}
                          {extUrl && (
                            <a
                              href={extUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir enlace externo"
                              className="rounded-md p-1.5 text-[#10233F] hover:bg-[#EEF2F7]"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          )}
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
        title={editing ? 'Editar documento' : 'Registrar documento'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Título o referencia *
            </label>
            <input
              required
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Ej: Sentencia de primera instancia"
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Categoría</label>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as DocumentCategory })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {DOCUMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Estado</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as DocumentStatus })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {DOCUMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Expediente</label>
            <select
              value={form.caseId}
              onChange={(e) => setForm({ ...form, caseId: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              <option value="">General / Sin vincular</option>
              {workspace.cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Fecha</label>
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Adjuntar archivo (PDF, Word, imagen)
            </label>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.txt"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="mt-1 block w-full rounded-lg border border-dashed border-[#B8C4D4] bg-[#F8F9FB] px-3 py-2.5 text-xs text-[#2E3B4E] file:mr-3 file:rounded-md file:border-0 file:bg-[#10233F] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white"
            />
            {selectedFile && (
              <p className="mt-1 text-xs text-[#15803D]">
                Listo para adjuntar: {selectedFile.name} ({formatBytes(selectedFile.size)})
              </p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Enlace externo opcional (https://...)
            </label>
            <input
              type="url"
              value={form.externalUrl}
              onChange={(e) => setForm({ ...form, externalUrl: e.target.value })}
              placeholder="https://drive.google.com/..."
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
              {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Guardar documento'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar documento"
        message={`¿Seguro que deseas eliminar “${deleteTarget?.title}” y su archivo local asociado?`}
        confirmLabel="Eliminar"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteLocalFile(deleteTarget.id).catch(() => undefined);
            await onDelete(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
