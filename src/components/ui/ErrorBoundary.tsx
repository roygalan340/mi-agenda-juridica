import { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Ocurrió un error inesperado.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let readable = 'Ocurrió un problema al cargar la información. Intenta recargar la página.';
      if (this.state.message.includes('Quota exceeded')) {
        readable =
          'Se alcanzó el límite diario gratuito de operaciones en la base de datos. Intenta nuevamente mañana.';
      } else if (this.state.message.includes('Missing or insufficient permissions')) {
        readable =
          'No tienes permiso para acceder a este recurso. Verifica haber iniciado sesión con tu cuenta.';
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] p-6">
          <div className="w-full max-w-md rounded-xl border border-[#E2E7EE] bg-white p-8 text-center">
            <h1 className="font-editorial text-2xl font-semibold text-[#10233F]">
              Mi Agenda Jurídica
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#5A6779]">{readable}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 rounded-lg bg-[#10233F] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3358]"
            >
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
