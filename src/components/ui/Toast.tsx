import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error';
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  return (
    <div className="fixed right-5 bottom-5 z-50 max-w-sm">
      <div
        className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${
          toast.tone === 'success'
            ? 'border-[#10233F]/15 bg-[#10233F] text-white'
            : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
        }`}
        role="status"
      >
        {toast.tone === 'success' ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#E4D5B5]" />
        ) : (
          <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" />
        )}
        <span className="min-w-0 flex-1 leading-snug">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar aviso"
          className="shrink-0 opacity-75 transition-opacity hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
