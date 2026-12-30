import {
  BarChart3,
  Briefcase,
  Calendar,
  CalendarClock,
  Clock,
  FileText,
  Gavel,
  Home,
  Lock,
  LogOut,
  Menu,
  Scale,
  Search,
  Settings,
  StickyNote,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ReactNode, useState } from 'react';
import { NavSection, UserProfile } from '../../types';

interface NavItemDef {
  id: NavSection;
  label: string;
  icon: typeof Home;
}

export const NAV_ITEMS: NavItemDef[] = [
  { id: 'inicio', label: 'Inicio', icon: Home },
  { id: 'agenda', label: 'Mi agenda', icon: Calendar },
  { id: 'expedientes', label: 'Expedientes', icon: Briefcase },
  { id: 'clientes', label: 'Clientes', icon: Users },
  { id: 'audiencias', label: 'Audiencias', icon: Gavel },
  { id: 'plazos', label: 'Plazos procesales', icon: Clock },
  { id: 'actuaciones', label: 'Actuaciones', icon: CalendarClock },
  { id: 'documentos', label: 'Documentos', icon: FileText },
  { id: 'notas', label: 'Notas y recordatorios', icon: StickyNote },
  { id: 'honorarios', label: 'Honorarios', icon: Wallet },
  { id: 'informes', label: 'Informes', icon: BarChart3 },
  { id: 'configuracion', label: 'Configuración', icon: Settings },
];

interface AppShellProps {
  active: NavSection;
  onNavigate: (section: NavSection) => void;
  profile: UserProfile | null;
  urgentDeadlinesCount: number;
  onOpenSearch: () => void;
  onLockDesk?: () => void;
  tempSessionMinutesLeft?: number | null;
  onEndTempSession?: () => void;
  children: ReactNode;
}

export function AppShell({
  active,
  onNavigate,
  profile,
  urgentDeadlinesCount,
  onOpenSearch,
  onLockDesk,
  tempSessionMinutesLeft,
  onEndTempSession,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentItem = NAV_ITEMS.find((i) => i.id === active) || NAV_ITEMS[0];

  const handleNav = (id: NavSection) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#10233F] text-white">
      {/* Brand mark */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
        <button
          type="button"
          onClick={() => handleNav('inicio')}
          className="flex items-center gap-3 text-left focus-visible:outline-none"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#B89448]/50 bg-[#0A1628] text-[#E4D5B5]">
            <Scale className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <span className="font-editorial block truncate text-xl leading-tight font-semibold tracking-tight text-white">
              Mi Agenda Jurídica
            </span>
            <span className="mt-0.5 block truncate text-[10px] tracking-wide text-white/45">
              Forma parte de GRUPO GALAN
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Cerrar menú"
          className="flex h-8 w-8 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation list */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4" aria-label="Menú principal">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-white/12 text-white'
                  : 'text-white/72 hover:bg-white/7 hover:text-white'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive ? 'text-[#E4D5B5]' : 'text-white/55 group-hover:text-white/85'
                }`}
              />
              <span className="truncate">{item.label}</span>
              {item.id === 'plazos' && urgentDeadlinesCount > 0 && (
                <span className="ml-auto font-mono text-[11px] font-medium text-[#FCA5A5] tabular-nums">
                  {urgentDeadlinesCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom owner strip */}
      <div className="border-t border-white/10 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-white">
              {profile?.title ? `${profile.title} ` : ''}
              {profile?.lawyerName || 'Mi Despacho'}
            </p>
            <p className="truncate text-[11px] text-white/55">
              {profile?.officeName || 'Uso personal privado'}
            </p>
          </div>
          {profile?.lockEnabled && onLockDesk && (
            <button
              type="button"
              onClick={onLockDesk}
              title="Bloquear agenda"
              aria-label="Bloquear agenda"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-[#E4D5B5]"
            >
              <Lock className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F7F9]">
      {/* Desktop fixed sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[252px] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-[#0A1628]/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-[264px] max-w-[82vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-[252px]">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[#E2E7EE] bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menú de navegación"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#10233F] hover:bg-[#F3F5F9] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-[#7B8797] sm:inline">Mi Agenda Jurídica</span>
              <span className="hidden text-[#C5CEDB] sm:inline">/</span>
              <span className="truncate font-semibold text-[#10233F]">{currentItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {tempSessionMinutesLeft != null && onEndTempSession && (
              <button
                type="button"
                onClick={onEndTempSession}
                title="Cerrar esta sesión temporal y limpiar la PC"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1.5 text-xs font-medium text-[#92400E] hover:bg-[#FEF3C7] whitespace-nowrap shrink-0"
              >
                <span className="font-mono tabular-nums">{tempSessionMinutesLeft} min</span>
                <span className="hidden sm:inline">· Salir y limpiar</span>
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSearch}
              className="flex items-center gap-2.5 rounded-lg border border-[#D8DFE8] bg-[#F8F9FB] px-3.5 py-2 text-xs font-medium text-[#5A6779] transition-colors hover:border-[#B8C4D4] hover:text-[#10233F] whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Buscar en mi agenda</span>
              <span className="hidden rounded border border-[#D8DFE8] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#7B8797] md:inline">
                Ctrl K
              </span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
