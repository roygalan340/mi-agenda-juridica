import { X } from 'lucide-react';
import { ReactNode, useEffect } from 'react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0A1628]/55 p-4 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`relative my-auto w-full ${maxWidthClass} rounded-xl border border-[#E2E7EE] bg-white shadow-xl transition-opacity duration-150`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E2E7EE] px-6 py-4">
          <div className="min-w-0">
            <h2 className="font-editorial text-2xl font-semibold tracking-tight text-[#10233F]">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-sm text-[#5A6779]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#5A6779] transition-colors hover:bg-[#F3F5F9] hover:text-[#10233F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10233F]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[calc(88vh-84px)] overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}
