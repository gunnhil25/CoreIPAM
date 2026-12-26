import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastContextValue {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  success: () => {},
  error: () => {},
  info: () => {},
});

let nextToastId = 1;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (tone: ToastTone, message: string) => {
      const id = nextToastId++;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      window.setTimeout(() => dismiss(id), tone === 'error' ? 5000 : 2800);
    },
    [dismiss]
  );

  const api = useMemo<ToastContextValue>(
    () => ({
      success: (msg) => push('success', msg),
      error: (msg) => push('error', msg),
      info: (msg) => push('info', msg),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
          aria-live="polite"
        >
          {toasts.map((t) => {
            const Icon =
              t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? AlertCircle : Info;
            const toneStyle =
              t.tone === 'success'
                ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : t.tone === 'error'
                ? 'border-rose-500/45 text-rose-700 dark:text-rose-300'
                : 'border-indigo-500/40 text-indigo-700 dark:text-indigo-300';
            return (
              <div
                key={t.id}
                className={`pointer-events-auto toast-enter flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border bg-[var(--surface)]/95 backdrop-blur-md shadow-xl text-xs ${toneStyle}`}
              >
                <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1 text-[var(--fg)] leading-relaxed">{t.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  className="p-0.5 rounded text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);
