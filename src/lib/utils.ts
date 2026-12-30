import { CURRENCIES, CurrencyCode, DeadlineRecord, DeadlineRule } from '../types';

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(dateISO: string, days: number, rule: DeadlineRule): string {
  if (!dateISO || Number.isNaN(days) || days < 0) return dateISO;
  const parts = dateISO.split('-').map(Number);
  if (parts.length !== 3) return dateISO;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  if (rule === 'Días hábiles') {
    let added = 0;
    while (added < days) {
      d.setDate(d.getDate() + 1);
      const dayOfWeek = d.getDay();
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        added += 1;
      }
    }
  } else {
    d.setDate(d.getDate() + days);
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysUntil(dateISO: string): number {
  if (!dateISO) return 9999;
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!y || !m || !d) return 9999;
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatLongDateES(date: Date = new Date()): string {
  const formatted = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatShortDate(dateISO?: string): string {
  if (!dateISO) return '—';
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!y || !m || !d) return dateISO;
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(y, m - 1, d));
}

export function formatGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export interface DeadlineVisual {
  level: 'red' | 'amber' | 'green' | 'muted';
  label: string;
  detail: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
}

export function getDeadlineVisual(deadline: DeadlineRecord): DeadlineVisual {
  if (deadline.status === 'Cumplido') {
    return {
      level: 'green',
      label: 'Cumplido',
      detail: 'Plazo cerrado',
      textClass: 'text-[#15803D]',
      bgClass: 'bg-[#F0FDF4]',
      borderClass: 'border-[#BBF7D0]',
    };
  }
  if (deadline.status === 'Suspendido') {
    return {
      level: 'muted',
      label: 'Suspendido',
      detail: 'Cómputo en pausa',
      textClass: 'text-[#5A6779]',
      bgClass: 'bg-[#F3F5F9]',
      borderClass: 'border-[#DCE2EB]',
    };
  }
  const diff = daysUntil(deadline.dueDate);
  if (diff < 0) {
    return {
      level: 'red',
      label: 'Vencido',
      detail: `Venció hace ${Math.abs(diff)} ${Math.abs(diff) === 1 ? 'día' : 'días'}`,
      textClass: 'text-[#B91C1C]',
      bgClass: 'bg-[#FEF2F2]',
      borderClass: 'border-[#FECACA]',
    };
  }
  if (diff === 0) {
    return {
      level: 'red',
      label: 'Vence hoy',
      detail: 'Prioridad inmediata',
      textClass: 'text-[#B91C1C]',
      bgClass: 'bg-[#FEF2F2]',
      borderClass: 'border-[#FECACA]',
    };
  }
  if (diff <= 3) {
    return {
      level: 'red',
      label: 'Urgente',
      detail: `Vence en ${diff} ${diff === 1 ? 'día' : 'días'}`,
      textClass: 'text-[#B91C1C]',
      bgClass: 'bg-[#FEF2F2]',
      borderClass: 'border-[#FECACA]',
    };
  }
  if (diff <= 7) {
    return {
      level: 'amber',
      label: 'Próximo',
      detail: `Vence en ${diff} días`,
      textClass: 'text-[#B45309]',
      bgClass: 'bg-[#FFFBEB]',
      borderClass: 'border-[#FDE68A]',
    };
  }
  return {
    level: 'green',
    label: 'Controlado',
    detail: `Faltan ${diff} días`,
    textClass: 'text-[#15803D]',
    bgClass: 'bg-[#F0FDF4]',
    borderClass: 'border-[#BBF7D0]',
  };
}

export function formatMoney(amount: number, currency: CurrencyCode = 'USD'): string {
  const meta = CURRENCIES.find((c) => c.code === currency);
  const symbol = meta?.symbol || '$';
  const formatted = new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount || 0);
  return `${symbol} ${formatted}`;
}

export function safeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function whatsappUrl(phone?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Guard against CSV formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCSV(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadJSON(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function generateSafeId(prefix = 'id'): string {
  const rand = crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(rand)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

export function getMonthGridDays(year: number, month: number): { dateISO: string; day: number; inMonth: boolean }[] {
  const firstDay = new Date(year, month, 1);
  // Start week on Monday (0 = Monday, 6 = Sunday)
  const startWeekday = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells: { dateISO: string; day: number; inMonth: boolean }[] = [];

  for (let i = startWeekday - 1; i >= 0; i -= 1) {
    const day = prevMonthDays - i;
    const d = new Date(year, month - 1, day);
    cells.push({
      dateISO: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      day,
      inMonth: false,
    });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({
      dateISO: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      day,
      inMonth: true,
    });
  }

  const remaining = cells.length % 7 === 0 ? 0 : 7 - (cells.length % 7);
  for (let day = 1; day <= remaining; day += 1) {
    const d = new Date(year, month + 1, day);
    cells.push({
      dateISO: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      day,
      inMonth: false,
    });
  }

  return cells;
}

export function getWeekDatesISO(anchorISO: string): string[] {
  const [y, m, d] = anchorISO.split('-').map(Number);
  const anchor = new Date(y, (m || 1) - 1, d || 1);
  const mondayOffset = (anchor.getDay() + 6) % 7;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() - mondayOffset);
  const days: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const cur = new Date(monday);
    cur.setDate(monday.getDate() + i);
    days.push(
      `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`,
    );
  }
  return days;
}
