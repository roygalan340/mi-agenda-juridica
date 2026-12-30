import { Download, Printer } from 'lucide-react';
import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { downloadCSV, formatMoney, getDeadlineVisual } from '../../lib/utils';
import { CurrencyCode, WorkspaceData } from '../../types';

interface ReportsViewProps {
  workspace: WorkspaceData;
}

const CHART_COLORS = ['#10233F', '#B89448', '#274876', '#5A6779', '#8D6E2E', '#15803D'];

export function ReportsView({ workspace }: ReportsViewProps) {
  const bySubject = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of workspace.cases) {
      counts.set(c.subject, (counts.get(c.subject) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, total]) => ({ name, total }));
  }, [workspace.cases]);

  const byStatus = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of workspace.cases) {
      counts.set(c.status, (counts.get(c.status) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
  }, [workspace.cases]);

  const deadlineStats = useMemo(() => {
    let red = 0;
    let amber = 0;
    let green = 0;
    let done = 0;
    for (const d of workspace.deadlines) {
      if (d.status === 'Cumplido') done += 1;
      else {
        const lvl = getDeadlineVisual(d).level;
        if (lvl === 'red') red += 1;
        else if (lvl === 'amber') amber += 1;
        else if (lvl === 'green') green += 1;
      }
    }
    return { red, amber, green, done };
  }, [workspace.deadlines]);

  const feeTotals = useMemo(() => {
    const map = new Map<CurrencyCode, { agreed: number; paid: number }>();
    for (const f of workspace.fees) {
      const cur = map.get(f.currency) || { agreed: 0, paid: 0 };
      cur.agreed += f.agreedAmount || 0;
      cur.paid += (f.payments || []).reduce((acc, p) => acc + (p.amount || 0), 0);
      map.set(f.currency, cur);
    }
    return Array.from(map.entries());
  }, [workspace.fees]);

  const exportCasesCSV = () => {
    downloadCSV(
      'expedientes_mi_agenda_juridica.csv',
      ['Número', 'Código', 'Carátula', 'Materia', 'Juzgado', 'Ciudad', 'Estado', 'Prioridad', 'Inicio'],
      workspace.cases.map((c) => [
        c.caseNumber || '',
        c.internalCode || '',
        c.title,
        c.subject,
        `${c.court || ''} ${c.courtNumber || ''}`.trim(),
        c.city || '',
        c.status,
        c.priority,
        c.startDate || '',
      ]),
    );
  };

  const exportDeadlinesCSV = () => {
    downloadCSV(
      'plazos_procesales.csv',
      ['Tipo de plazo', 'Notificación', 'Inicio', 'Días', 'Regla', 'Fecha límite', 'Estado', 'Observaciones'],
      workspace.deadlines.map((d) => [
        d.deadlineType,
        d.notificationDate || '',
        d.startDate || '',
        d.daysCount || 0,
        d.dayRule,
        d.dueDate,
        d.status,
        d.observations || '',
      ]),
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-semibold text-[#10233F] sm:text-4xl">
            Informes del despacho
          </h1>
          <p className="mt-1 text-sm text-[#5A6779]">
            Panorama estadístico de tu cartera jurídica, plazos e ingresos registrados.
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCasesCSV}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D8DFE8] bg-white px-3.5 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar expedientes (CSV)
          </button>
          <button
            type="button"
            onClick={exportDeadlinesCSV}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D8DFE8] bg-white px-3.5 py-2 text-xs font-medium text-[#10233F] hover:bg-[#F3F5F9]"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar plazos (CSV)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#10233F] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1A3358]"
          >
            <Printer className="h-3.5 w-3.5 text-[#E4D5B5]" />
            Imprimir informe
          </button>
        </div>
      </div>

      {/* Overview counters */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E2E7EE] bg-white p-5">
          <p className="text-xs text-[#5A6779]">Total de expedientes</p>
          <p className="font-mono mt-1.5 text-3xl font-semibold text-[#10233F] tabular-nums">
            {workspace.cases.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E7EE] bg-white p-5">
          <p className="text-xs text-[#5A6779]">Clientes registrados</p>
          <p className="font-mono mt-1.5 text-3xl font-semibold text-[#10233F] tabular-nums">
            {workspace.clients.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E7EE] bg-white p-5">
          <p className="text-xs text-[#5A6779]">Audiencias y actividades</p>
          <p className="font-mono mt-1.5 text-3xl font-semibold text-[#10233F] tabular-nums">
            {workspace.hearings.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E7EE] bg-white p-5">
          <p className="text-xs text-[#5A6779]">Actuaciones procesales</p>
          <p className="font-mono mt-1.5 text-3xl font-semibold text-[#10233F] tabular-nums">
            {workspace.proceedings.length}
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
          <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
            Expedientes por materia
          </h2>
          {bySubject.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#7B8797]">
              Registra expedientes para visualizar la distribución por materia.
            </p>
          ) : (
            <div className="mt-4 h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bySubject} margin={{ top: 8, right: 12, left: -16, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EEF1F5" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: '#5A6779', fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#5A6779', fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="total" name="Expedientes" fill="#10233F" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
          <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
            Expedientes por estado
          </h2>
          {byStatus.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#7B8797]">
              Sin datos suficientes todavía.
            </p>
          ) : (
            <div className="mt-4 h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={byStatus}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={88}
                    paddingAngle={2}
                  >
                    {byStatus.map((entry, idx) => (
                      <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-2 flex flex-wrap justify-center gap-4 text-xs text-[#5A6779]">
            {byStatus.map((entry, idx) => (
              <span key={entry.name} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                />
                {entry.name}: <strong className="font-mono text-[#0F1B2D]">{entry.value}</strong>
              </span>
            ))}
          </div>
        </section>
      </div>

      {/* Deadlines & Fees Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
          <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
            Estado de plazos procesales
          </h2>
          <dl className="mt-4 divide-y divide-[#EEF1F5] text-sm">
            <div className="flex items-center justify-between py-3">
              <dt className="font-medium text-[#B91C1C]">Urgentes o vencidos</dt>
              <dd className="font-mono font-semibold text-[#B91C1C] tabular-nums">
                {deadlineStats.red}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="font-medium text-[#B45309]">Próximos (4 a 7 días)</dt>
              <dd className="font-mono font-semibold text-[#B45309] tabular-nums">
                {deadlineStats.amber}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="font-medium text-[#15803D]">Controlados</dt>
              <dd className="font-mono font-semibold text-[#15803D] tabular-nums">
                {deadlineStats.green}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-[#5A6779]">Cumplidos</dt>
              <dd className="font-mono font-semibold text-[#10233F] tabular-nums">
                {deadlineStats.done}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-[#E2E7EE] bg-white p-6">
          <h2 className="font-editorial text-2xl font-semibold text-[#10233F]">
            Resumen de honorarios
          </h2>
          {feeTotals.length === 0 ? (
            <p className="mt-4 text-sm text-[#7B8797]">
              No hay registros de honorarios cargados todavía.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {feeTotals.map(([cur, t]) => (
                <div key={cur} className="space-y-2 border-b border-[#EEF1F5] pb-4 last:border-0">
                  <p className="text-xs font-semibold text-[#10233F]">Moneda: {cur}</p>
                  <div className="flex justify-between text-sm">
                    <span className="text-[#5A6779]">Acordado</span>
                    <span className="font-mono font-medium text-[#0F1B2D] tabular-nums">
                      {formatMoney(t.agreed, cur)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-[#15803D]">Cobrado</span>
                    <span className="font-mono font-medium text-[#15803D] tabular-nums">
                      {formatMoney(t.paid, cur)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-[#B45309]">Pendiente</span>
                    <span className="font-mono font-semibold text-[#B45309] tabular-nums">
                      {formatMoney(Math.max(0, t.agreed - t.paid), cur)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
