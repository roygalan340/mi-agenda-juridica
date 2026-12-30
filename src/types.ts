export type CurrencyCode = 'USD' | 'BOB' | 'EUR' | 'ARS' | 'MXN' | 'COP' | 'PEN' | 'CLP';

export type CaseSubject =
  | 'Civil'
  | 'Penal'
  | 'Familia'
  | 'Laboral'
  | 'Administrativo'
  | 'Comercial'
  | 'Constitucional'
  | 'Otro';

export type CaseStatus = 'Activo' | 'En espera' | 'Concluido' | 'Archivado';

export type PriorityLevel = 'Alta' | 'Media' | 'Baja';

export type ActivityType =
  | 'Audiencia judicial'
  | 'Declaración'
  | 'Inspección'
  | 'Reunión con cliente'
  | 'Visita a juzgado'
  | 'Presentación de memorial'
  | 'Diligencia'
  | 'Trámite administrativo'
  | 'Otra actividad';

export type HearingStatus = 'Programada' | 'Realizada' | 'Reprogramada' | 'Cancelada';

export type DeadlineRule = 'Manual' | 'Días hábiles' | 'Días calendario';

export type DeadlineStatus = 'Pendiente' | 'Cumplido' | 'Suspendido';

export type ProceedingType =
  | 'Presentación de demanda'
  | 'Admisión'
  | 'Citación'
  | 'Contestación'
  | 'Audiencia'
  | 'Resolución'
  | 'Apelación'
  | 'Notificación'
  | 'Presentación de memorial'
  | 'Sentencia'
  | 'Otro';

export type DocumentCategory =
  | 'Demanda'
  | 'Memorial'
  | 'Providencia'
  | 'Auto'
  | 'Sentencia'
  | 'Notificación'
  | 'Poder'
  | 'Contrato'
  | 'Prueba'
  | 'Fotografía'
  | 'Otro';

export type DocumentStatus = 'Recibido' | 'Pendiente' | 'Archivado';

export type NoteKind = 'Nota' | 'Recordatorio' | 'Tarea';

export type NavSection =
  | 'inicio'
  | 'agenda'
  | 'expedientes'
  | 'clientes'
  | 'audiencias'
  | 'plazos'
  | 'actuaciones'
  | 'documentos'
  | 'notas'
  | 'honorarios'
  | 'informes'
  | 'configuracion';

export interface UserProfile {
  ownerId: string;
  lawyerName: string;
  title?: string;
  officeName?: string;
  defaultCity?: string;
  defaultCurrency: CurrencyCode;
  lockEnabled: boolean;
  lockSalt?: string;
  lockHash?: string;
  seededDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClientRecord {
  id: string;
  ownerId: string;
  fullName: string;
  idNumber?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  occupation?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LegalCaseRecord {
  id: string;
  ownerId: string;
  caseNumber?: string;
  internalCode?: string;
  title: string;
  subject: CaseSubject;
  processType?: string;
  court?: string;
  courtNumber?: string;
  city?: string;
  judge?: string;
  secretary?: string;
  startDate?: string;
  status: CaseStatus;
  priority: PriorityLevel;
  clientId?: string;
  plaintiff?: string;
  defendant?: string;
  complainant?: string;
  reported?: string;
  accused?: string;
  victim?: string;
  opposingCounsel?: string;
  otherParties?: string;
  lastAction?: string;
  lastActionDate?: string;
  nextAction?: string;
  currentSituation?: string;
  observations?: string;
  nextSteps?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HearingRecord {
  id: string;
  ownerId: string;
  title: string;
  activityType: ActivityType;
  date: string;
  time?: string;
  location?: string;
  caseId?: string;
  clientId?: string;
  description?: string;
  importance: PriorityLevel;
  reminder?: string;
  status: HearingStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DeadlineRecord {
  id: string;
  ownerId: string;
  deadlineType: string;
  caseId?: string;
  notificationDate?: string;
  startDate?: string;
  daysCount?: number;
  dayRule: DeadlineRule;
  dueDate: string;
  status: DeadlineStatus;
  observations?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProceedingRecord {
  id: string;
  ownerId: string;
  caseId: string;
  date: string;
  actionType: ProceedingType;
  description: string;
  result?: string;
  observations?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LegalDocumentRecord {
  id: string;
  ownerId: string;
  title: string;
  category: DocumentCategory;
  caseId?: string;
  status: DocumentStatus;
  date?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  hasLocalBlob: boolean;
  externalUrl?: string;
  observations?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NoteRecord {
  id: string;
  ownerId: string;
  title?: string;
  content: string;
  kind: NoteKind;
  priority: PriorityLevel;
  dueDate?: string;
  completed: boolean;
  pinned: boolean;
  caseId?: string;
  clientId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FeePayment {
  id: string;
  date: string;
  amount: number;
  method?: string;
  note?: string;
}

export interface FeeRecord {
  id: string;
  ownerId: string;
  concept: string;
  clientId?: string;
  caseId?: string;
  currency: CurrencyCode;
  agreedAmount: number;
  payments: FeePayment[];
  observations?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkspaceData {
  profile: UserProfile | null;
  clients: ClientRecord[];
  cases: LegalCaseRecord[];
  hearings: HearingRecord[];
  deadlines: DeadlineRecord[];
  proceedings: ProceedingRecord[];
  documents: LegalDocumentRecord[];
  notes: NoteRecord[];
  fees: FeeRecord[];
}

export const CURRENCIES: { code: CurrencyCode; label: string; symbol: string }[] = [
  { code: 'USD', label: 'Dólar (USD)', symbol: 'US$' },
  { code: 'BOB', label: 'Boliviano (BOB)', symbol: 'Bs.' },
  { code: 'EUR', label: 'Euro (EUR)', symbol: '€' },
  { code: 'ARS', label: 'Peso argentino (ARS)', symbol: 'AR$' },
  { code: 'MXN', label: 'Peso mexicano (MXN)', symbol: 'MX$' },
  { code: 'COP', label: 'Peso colombiano (COP)', symbol: 'CO$' },
  { code: 'PEN', label: 'Sol peruano (PEN)', symbol: 'S/' },
  { code: 'CLP', label: 'Peso chileno (CLP)', symbol: 'CL$' },
];

export const CASE_SUBJECTS: CaseSubject[] = [
  'Civil',
  'Penal',
  'Familia',
  'Laboral',
  'Administrativo',
  'Comercial',
  'Constitucional',
  'Otro',
];

export const CASE_STATUSES: CaseStatus[] = ['Activo', 'En espera', 'Concluido', 'Archivado'];

export const PRIORITIES: PriorityLevel[] = ['Alta', 'Media', 'Baja'];

export const ACTIVITY_TYPES: ActivityType[] = [
  'Audiencia judicial',
  'Declaración',
  'Inspección',
  'Reunión con cliente',
  'Visita a juzgado',
  'Presentación de memorial',
  'Diligencia',
  'Trámite administrativo',
  'Otra actividad',
];

export const HEARING_STATUSES: HearingStatus[] = [
  'Programada',
  'Realizada',
  'Reprogramada',
  'Cancelada',
];

export const REMINDER_OPTIONS: string[] = [
  'Sin recordatorio',
  '30 minutos antes',
  '1 hora antes',
  '1 día antes',
  '2 días antes',
  '3 días antes',
  '1 semana antes',
];

export const DEADLINE_RULES: DeadlineRule[] = ['Manual', 'Días hábiles', 'Días calendario'];

export const DEADLINE_STATUSES: DeadlineStatus[] = ['Pendiente', 'Cumplido', 'Suspendido'];

export const PROCEEDING_TYPES: ProceedingType[] = [
  'Presentación de demanda',
  'Admisión',
  'Citación',
  'Contestación',
  'Audiencia',
  'Resolución',
  'Apelación',
  'Notificación',
  'Presentación de memorial',
  'Sentencia',
  'Otro',
];

export const DOCUMENT_CATEGORIES: DocumentCategory[] = [
  'Demanda',
  'Memorial',
  'Providencia',
  'Auto',
  'Sentencia',
  'Notificación',
  'Poder',
  'Contrato',
  'Prueba',
  'Fotografía',
  'Otro',
];

export const DOCUMENT_STATUSES: DocumentStatus[] = ['Pendiente', 'Recibido', 'Archivado'];
