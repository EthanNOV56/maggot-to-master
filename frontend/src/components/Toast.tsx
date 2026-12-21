import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';

export interface ToastItem {
  id: number;
  message: string;
  tone?: 'success' | 'info' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto z-[70] flex flex-col gap-2 pointer-events-none md:max-w-md">
      {toasts.map((t) => {
        const tone = t.tone ?? 'info';
        const toneClasses =
          tone === 'success'
            ? 'border-emerald-500/35 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100'
            : tone === 'error'
              ? 'border-rose-500/40 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100'
              : 'border-sky-500/30 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100';

        const Icon =
          tone === 'success'
            ? CheckCircle2
            : tone === 'error'
              ? AlertTriangle
              : Info;

        const iconColor =
          tone === 'success'
            ? 'text-emerald-500'
            : tone === 'error'
              ? 'text-rose-500'
              : 'text-sky-500';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl border shadow-xl backdrop-blur-md transition-all ${toneClasses}`}
          >
            <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
            <span className="text-sm font-medium flex-1 leading-snug">{t.message}</span>
            {t.actionLabel && t.onAction && (
              <button
                type="button"
                onClick={() => {
                  t.onAction?.();
                  onDismiss(t.id);
                }}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors shrink-0 cursor-pointer"
              >
                {t.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              aria-label="关闭通知"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
