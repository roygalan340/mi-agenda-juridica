import { Pencil, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import { formatMoney, formatShortDate, generateSafeId, todayISO } from '../../lib/utils';
import { CURRENCIES, CurrencyCode, FeePayment, FeeRecord, WorkspaceData } from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

interface FeesViewProps {
  workspace: WorkspaceData;
  onCreate: (input: Omit<FeeRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, input: Omit<FeeRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function FeesView({ workspace, onCreate, onUpdate, onDelete }: FeesViewProps) {
  const defaultCurrency: CurrencyCode = workspace.profile?.defaultCurrency || 'USD';
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<FeeRecord | null>(null);
  const [concept, setConcept] = useState('');
  const [clientId, setClientId] = useState('');
  const [caseId, setCaseId] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency);
  const [agreedAmount, setAgreedAmount] = useState<number>(0);
  const [observations, setObservations] = useState('');
  const [saving, setSaving] = useState(false);

  const [paymentTarget, setPaymentTarget] = useState<FeeRecord | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payDate, setPayDate] = useState(todayISO());
  const [payMethod, setPayMethod] = useState('Transferencia bancaria');
  const [payNote, setPayNote] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<FeeRecord | null>(null);

  const clientMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cl of workspace.clients) map.set(cl.id, cl.fullName);
    return map;
  }, [workspace.clients]);

  const caseMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of workspace.cases) map.set(c.id, c.title);
    return map;
  }, [workspace.cases]);

  const summaryByCurrency = useMemo(() => {
    const map = new Map<CurrencyCode, { agreed: number; paid: number }>();
    for (const f of workspace.fees) {
      const cur = map.get(f.currency) || { agreed: 0, paid: 0 };
      cur.agreed += f.agreedAmount || 0;
      cur.paid += (f.payments || []).reduce((acc, p) => acc + (p.amount || 0), 0);
      map.set(f.currency, cur);
    }
    return Array.from(map.entries());
  }, [workspace.fees]);

  const openCreate = () => {
    setEditing(null);
    setConcept('');
    setClientId('');
    setCaseId('');
    setCurrency(defaultCurrency);
    setAgreedAmount(0);
    setObservations('');
    setFormOpen(true);
  };

  const openEdit = (f: FeeRecord) => {
    setEditing(f);
    setConcept(f.concept);
    setClientId(f.clientId || '');
    setCaseId(f.caseId || '');
    setCurrency(f.currency);
    setAgreedAmount(f.agreedAmount);
    setObservations(f.observations || '');
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!concept.trim()) return;
    setSaving(true);
    try {
      const payload = {
        concept,
        clientId,
        caseId,
        currency,
        agreedAmount: Number(agreedAmount) || 0,
        payments: editing ? editing.payments || [] : [],
        observations,
      };
      if (editing) await onUpdate(editing.id, payload);
      else await onCreate(payload);
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleAddPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!paymentTarget || Number(payAmount) <= 0) return;
    const newPayment: FeePayment = {
      id: generateSafeId('pay'),
      date: payDate || todayISO(),
      amount: Number(payAmount),
      method: payMethod,
      note: payNote,
    };
    const nextPayments = [...(paymentTarget.payments || []), newPayment].slice(0, 50);
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = paymentTarget;
    void _o;
    void _c;
    void _u;
    await onUpdate(id, { ...rest, payments: nextPayments });
    setPaymentTarget(null);
    setPayAmount(0);
    setPayNote('');
  };

  const removePayment = async (f: FeeRecord, payId: string) => {
    const nextPayments = (f.payments || []).filter((p) => p.id !== payId);
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = f;
    void _o;
    void _c;
    void _u;
    await onUpdate(id, { ...rest, payments: nextPayments });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Control de honorarios
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Registro sencillo de honorarios acordados, anticipos, pagos recibidos y saldos
            pendientes.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#10233F] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
        >
          <Plus className="h-4 w-4 text-[#E4D5B5]" />
          Nuevo acuerdo
        </button>
      </div>

      {/* Summary strip */}
      {summaryByCurrency.length > 0 && (
        <div className="space-y-3">
          {summaryByCurrency.map(([cur, totals]) => {
            const pending = Math.max(0, totals.agreed - totals.paid);
            return (
              <div key={cur} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-[#E2E7EE] bg-white p-5">
                  <p className="text-xs font-medium text-[#5A6779]">Total acordado ({cur})</p>
                  <p className="font-mono mt-1.5 text-2xl font-semibold text-[#10233F] tabular-nums">
                    {formatMoney(totals.agreed, cur)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2E7EE] bg-white p-5">
                  <p className="text-xs font-medium text-[#15803D]">Total cobrado ({cur})</p>
                  <p className="font-mono mt-1.5 text-2xl font-semibold text-[#15803D] tabular-nums">
                    {formatMoney(totals.paid, cur)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2E7EE] bg-white p-5">
                  <p className="text-xs font-medium text-[#B45309]">Saldo pendiente ({cur})</p>
                  <p className="font-mono mt-1.5 text-2xl font-semibold text-[#B45309] tabular-nums">
                    {formatMoney(pending, cur)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-4">
        {workspace.fees.length === 0 ? (
          <div className="rounded-xl border border-[#E2E7EE] bg-white p-10 text-center text-sm text-[#5A6779]">
            Aún no registraste acuerdos de honorarios.
          </div>
        ) : (
          workspace.fees.map((f) => {
            const paid = (f.payments || []).reduce((acc, p) => acc + (p.amount || 0), 0);
            const balance = Math.max(0, (f.agreedAmount || 0) - paid);
            return (
              <div key={f.id} className="rounded-xl border border-[#E2E7EE] bg-white p-6">
                <div className="flex flex-col justify-between gap-4 border-b border-[#EEF1F5] pb-4 sm:flex-row sm:items-start">
                  <div>
                    <h2 className="text-base font-semibold text-[#0F1B2D]">{f.concept}</h2>
                    <p className="mt-0.5 text-xs text-[#5A6779]">
                      {[
                        f.clientId ? clientMap.get(f.clientId) : '',
                        f.caseId ? caseMap.get(f.caseId) : '',
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Sin cliente o expediente vinculado'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentTarget(f);
                        setPayAmount(balance);
                        setPayDate(todayISO());
                        setPayNote('');
                      }}
                      className="rounded-lg border border-[#D8DFE8] bg-white px-3 py-1.5 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
                    >
                      + Registrar pago
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(f)}
                      title="Editar acuerdo"
                      className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#EEF2F7] hover:text-[#10233F]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(f)}
                      title="Eliminar"
                      className="rounded-md p-1.5 text-[#5A6779] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-[#7B8797]">Acordado</p>
                    <p className="font-mono mt-0.5 font-medium text-[#0F1B2D] tabular-nums">
                      {formatMoney(f.agreedAmount, f.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#7B8797]">Pagado</p>
                    <p className="font-mono mt-0.5 font-medium text-[#15803D] tabular-nums">
                      {formatMoney(paid, f.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#7B8797]">Saldo pendiente</p>
                    <p
                      className={`font-mono mt-0.5 font-semibold tabular-nums ${
                        balance === 0 ? 'text-[#15803D]' : 'text-[#B45309]'
                      }`}
                    >
                      {balance === 0 ? 'Saldado' : formatMoney(balance, f.currency)}
                    </p>
                  </div>
                </div>

                {f.payments && f.payments.length > 0 && (
                  <div className="mt-4 border-t border-[#EEF1F5] pt-3">
                    <p className="text-[11px] font-medium text-[#7B8797]">Pagos registrados</p>
                    <ul className="mt-2 divide-y divide-[#F3F5F9] text-xs">
                      {f.payments.map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-4 py-2">
                          <div className="min-w-0">
                            <span className="font-mono text-[#5A6779]">
                              {formatShortDate(p.date)}
                            </span>{' '}
                            · <span className="text-[#0F1B2D]">{p.method || 'Pago'}</span>
                            {p.note && <span className="text-[#7B8797]"> · {p.note}</span>}
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            <span className="font-mono font-medium text-[#15803D] tabular-nums">
                              {formatMoney(p.amount, f.currency)}
                            </span>
                            <button
                              type="button"
                              onClick={() => removePayment(f, p.id)}
                              title="Quitar pago"
                              className="text-[#9AA6B5] hover:text-[#B91C1C]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {f.observations && (
                  <p className="mt-3 text-xs text-[#7B8797]">{f.observations}</p>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Agreement Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar honorarios' : 'Registrar acuerdo de honorarios'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Concepto *</label>
            <input
              required
              type="text"
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              placeholder="Ej: Patrocinio proceso civil ordinario"
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Cliente</label>
            <select
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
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
            <label className="block text-xs font-medium text-[#2E3B4E]">Expediente</label>
            <select
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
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
            <label className="block text-xs font-medium text-[#2E3B4E]">Moneda</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] bg-white px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Honorarios acordados</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={agreedAmount}
              onChange={(e) => setAgreedAmount(Number(e.target.value))}
              className="font-mono mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#2E3B4E]">Observaciones</label>
            <textarea
              rows={2}
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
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

      {/* Register Payment Modal */}
      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title="Registrar anticipo o pago"
        subtitle={paymentTarget?.concept}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAddPayment} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">
              Monto ({paymentTarget?.currency}) *
            </label>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(Number(e.target.value))}
              className="font-mono mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Fecha de pago *</label>
            <input
              required
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Medio de pago</label>
            <input
              type="text"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2E3B4E]">Nota / Recibo</label>
            <input
              type="text"
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D8DFE8] px-3 py-2 text-sm focus:border-[#10233F] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-3 border-t border-[#E2E7EE] pt-4">
            <button
              type="button"
              onClick={() => setPaymentTarget(null)}
              className="rounded-lg border border-[#D8DFE8] px-4 py-2 text-sm font-medium text-[#2E3B4E] hover:bg-[#F3F5F9]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#10233F] px-5 py-2 text-sm font-medium text-white hover:bg-[#1A3358]"
            >
              Guardar pago
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar acuerdo de honorarios"
        message={`¿Seguro que deseas eliminar “${deleteTarget?.concept}”?`}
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
