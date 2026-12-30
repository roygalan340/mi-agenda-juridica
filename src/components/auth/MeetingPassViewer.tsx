import {
  Briefcase,
  CalendarClock,
  Clock,
  FileText,
  Gavel,
  LogOut,
  Scale,
  StickyNote,
  Users,
  Wallet,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { MeetingPassPayload, PassSectionKey } from '../../lib/meetingPass';
import { formatMoney, formatShortDate, getDeadlineVisual, safeExternalUrl } from '../../lib/utils';

interface MeetingPassViewerProps {
  payload: MeetingPassPayload;
  onExit: (reason?: string) => void;
}

const SECTION_META: { key: PassSectionKey; label: string; icon: typeof Briefcase }[] = [
  { key: 'hearings', label: 'Agenda y audiencias', icon: Gavel },
  { key: 'deadlines', label: 'Plazos procesales', icon: Clock },
  { key: 'cases', label: 'Expedientes', icon: Briefcase },
  { key: 'clients', label: 'Clientes', icon: Users },
  { key: 'proceedings', label: 'Actuaciones', icon: CalendarClock },
  { key: 'documents', label: 'Documentos', icon: FileText },
  { key: 'notes', label: 'Notas y tareas', icon: StickyNote },
  { key: 'fees', label: 'Honorarios', icon: Wallet },
];

export function MeetingPassViewer({ payload, onExit }: MeetingPassViewerProps) {
  const availableSections = SECTION_META.filter((m) =>
    payload.includedSections.includes(m.key),
  );
  const [activeKey, setActiveKey] = useState<PassSectionKey>(
    availableSections[0]?.key || 'hearings',
  );
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= payload.expiresAtMs) {
        onExit('El tiempo del pase de reunión terminó. Se limpiaron los datos de esta PC.');
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [payload.expiresAtMs, onExit]);

  const remainingSeconds = Math.max(0, Math.ceil((payload.expiresAtMs - now) / 1000));
  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;

  const caseTitleMap = new Map(
    (payload.data.cases || []).map((c) => [c.id, c.caseNumber ? `${c.caseNumber} · ${c.title}` : c.title]),
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F7F9]">
      {/* Top read-only presentation bar */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#10233F] px-4 py-3 text-white sm:px-6">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#B89448]/50 bg-[#0A1628] text-[#E4D5B5]">
              <Scale className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <p className="font-editorial truncate text-lg leading-tight font-semibold">
                {payload.title}
              </p>
              <p className="truncate text-[11px] text-white/65">
                {payload.officeName} · Solo lectura (sin sesión de Google)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="rounded-md border border-[#FDE68A]/40 bg-[#FFFBEB]/10 px-2.5 py-1 font-mono text-xs text-[#FDE68A] tabular-nums">
              {mins}:{String(secs).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={() => onExit()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Salir y limpiar
            </button>
          </div>
        </div>
      </header>

      {/* Section tabs */}
      <div className="border-b border-[#E2E7EE] bg-white px-4 sm:px-6">
        <div className="mx-auto flex max-w-[1200px] gap-1 overflow-x-auto py-2">
          {availableSections.map((sec) => {
            const Icon = sec.icon;
            const isActive = activeKey === sec.key;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => setActiveKey(sec.key)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#10233F] text-white'
                    : 'text-[#5A6779] hover:bg-[#F3F5F9] hover:text-[#10233F]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {sec.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Read-only content area */}
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6">
        {activeKey === 'hearings' && (
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Agenda y audiencias
            </h2>
            {(payload.data.hearings || []).length === 0 ? (
              <EmptyMsg text="No hay audiencias ni actividades incluidas." />
            ) : (
              (payload.data.hearings || []).map((h) => (
                <article
                  key={h.id}
                  className="rounded-xl border border-[#E2E7EE] bg-white p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#10233F]">{h.title}</p>
                      <p className="mt-0.5 text-xs text-[#5A6779]">
                        {h.activityType} · {h.location || 'Lugar no especificado'}
                      </p>
                    </div>
                    <div className="text-right font-mono text-xs text-[#10233F]">
                      <p>{formatShortDate(h.date)}</p>
                      {h.time && <p className="text-[#8D6E2E]">{h.time}</p>}
                    </div>
                  </div>
                  {h.description && (
                    <p className="mt-2 text-xs leading-relaxed text-[#5A6779]">{h.description}</p>
                  )}
                </article>
              ))
            )}
          </div>
        )}

        {activeKey === 'deadlines' && (
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Plazos procesales
            </h2>
            {(payload.data.deadlines || []).length === 0 ? (
              <EmptyMsg text="No hay plazos procesales incluidos." />
            ) : (
              (payload.data.deadlines || []).map((d) => {
                const vis = getDeadlineVisual(d);
                return (
                  <article
                    key={d.id}
                    className={`rounded-xl border p-4 sm:p-5 ${vis.borderClass} ${vis.bgClass}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#0F1B2D]">{d.deadlineType}</p>
                        {d.caseId && caseTitleMap.get(d.caseId) && (
                          <p className="mt-0.5 text-xs text-[#5A6779]">
                            {caseTitleMap.get(d.caseId)}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className={`text-xs font-semibold ${vis.textClass}`}>{vis.label}</p>
                        <p className="font-mono text-xs text-[#0F1B2D]">
                          {formatShortDate(d.dueDate)}
                        </p>
                      </div>
                    </div>
                    {d.observations && (
                      <p className="mt-2 text-xs text-[#2E3B4E]">{d.observations}</p>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}

        {activeKey === 'cases' && (
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">Expedientes</h2>
            {(payload.data.cases || []).length === 0 ? (
              <EmptyMsg text="No hay expedientes incluidos." />
            ) : (
              (payload.data.cases || []).map((c) => (
                <article
                  key={c.id}
                  className="rounded-xl border border-[#E2E7EE] bg-white p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#10233F]">{c.title}</p>
                      <p className="mt-0.5 text-xs text-[#5A6779]">
                        {[c.caseNumber, c.subject, c.court].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className="rounded border border-[#D8DFE8] bg-[#F8F9FB] px-2.5 py-0.5 text-xs font-medium text-[#10233F]">
                      {c.status}
                    </span>
                  </div>
                  {(c.currentSituation || c.nextAction) && (
                    <div className="mt-3 grid gap-2 border-t border-[#E2E7EE] pt-3 text-xs sm:grid-cols-2">
                      {c.currentSituation && (
                        <div>
                          <span className="font-medium text-[#7B8797]">Situación actual:</span>{' '}
                          <span className="text-[#2E3B4E]">{c.currentSituation}</span>
                        </div>
                      )}
                      {c.nextAction && (
                        <div>
                          <span className="font-medium text-[#7B8797]">Próxima actuación:</span>{' '}
                          <span className="text-[#2E3B4E]">{c.nextAction}</span>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        )}

        {activeKey === 'clients' && (
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">Clientes</h2>
            {(payload.data.clients || []).length === 0 ? (
              <EmptyMsg text="No hay clientes incluidos." />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {(payload.data.clients || []).map((cl) => (
                  <article key={cl.id} className="rounded-xl border border-[#E2E7EE] bg-white p-4">
                    <p className="text-sm font-semibold text-[#10233F]">{cl.fullName}</p>
                    <p className="mt-1 text-xs text-[#5A6779]">
                      {[cl.idNumber && `CI: ${cl.idNumber}`, cl.phone, cl.email]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {activeKey === 'proceedings' && (
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Actuaciones procesales
            </h2>
            {(payload.data.proceedings || []).length === 0 ? (
              <EmptyMsg text="No hay actuaciones incluidas." />
            ) : (
              (payload.data.proceedings || []).map((p) => (
                <article key={p.id} className="rounded-xl border border-[#E2E7EE] bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#10233F]">{p.actionType}</p>
                    <span className="font-mono text-xs text-[#7B8797]">
                      {formatShortDate(p.date)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#2E3B4E]">{p.description}</p>
                  {p.result && <p className="mt-1 text-xs text-[#5A6779]">Resultado: {p.result}</p>}
                </article>
              ))
            )}
          </div>
        )}

        {activeKey === 'documents' && (
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Documentos (solo fichas)
            </h2>
            {(payload.data.documents || []).length === 0 ? (
              <EmptyMsg text="No hay documentos incluidos." />
            ) : (
              (payload.data.documents || []).map((doc) => {
                const safeHref = safeExternalUrl(doc.externalUrl);
                return (
                  <article
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E7EE] bg-white p-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#10233F]">{doc.title}</p>
                      <p className="mt-0.5 text-xs text-[#5A6779]">
                        {doc.category} · {doc.status} · {formatShortDate(doc.date)}
                      </p>
                    </div>
                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-[#D8DFE8] px-3 py-1.5 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
                      >
                        Abrir enlace
                      </a>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}

        {activeKey === 'notes' && (
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Notas y recordatorios
            </h2>
            {(payload.data.notes || []).length === 0 ? (
              <EmptyMsg text="No hay notas incluidas." />
            ) : (
              (payload.data.notes || []).map((n) => (
                <article key={n.id} className="rounded-xl border border-[#E2E7EE] bg-white p-4">
                  <p className="text-sm font-semibold text-[#10233F]">
                    {n.title || n.kind}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-xs text-[#2E3B4E]">{n.content}</p>
                </article>
              ))
            )}
          </div>
        )}

        {activeKey === 'fees' && (
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">Honorarios</h2>
            {(payload.data.fees || []).length === 0 ? (
              <EmptyMsg text="No hay registros de honorarios incluidos." />
            ) : (
              (payload.data.fees || []).map((f) => {
                const paid = (f.payments || []).reduce((acc, p) => acc + (p.amount || 0), 0);
                const balance = Math.max(0, (f.agreedAmount || 0) - paid);
                return (
                  <article key={f.id} className="rounded-xl border border-[#E2E7EE] bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#10233F]">{f.concept}</p>
                      <span className="font-mono text-xs text-[#5A6779]">
                        Acordado: {formatMoney(f.agreedAmount, f.currency)}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-xs text-[#2E3B4E]">
                      Cobrado: {formatMoney(paid, f.currency)} · Saldo:{' '}
                      <span className="font-semibold text-[#8D6E2E]">
                        {formatMoney(balance, f.currency)}
                      </span>
                    </p>
                  </article>
                );
              })
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function EmptyMsg({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-[#D8DFE8] bg-white p-8 text-center text-xs text-[#7B8797]">
      {text}
    </div>
  );
}
