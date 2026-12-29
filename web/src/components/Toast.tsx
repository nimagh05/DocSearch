import { AlertCircle, CheckCircle2, Info, X, type LucideIcon } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { fa } from '../i18n/fa';
import { cn } from '../lib/cn';

export type ToastTone = 'success' | 'info' | 'error';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone, durationMs?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const NOOP_TOAST: ToastContextValue = {
  showToast: () => {},
};

const TOAST_DURATION_MS = 4000;
const ERROR_TOAST_DURATION_MS = 5000;

const TONE_META: Record<
  ToastTone,
  {
    Icon: LucideIcon;
    containerClass: string;
    iconClass: string;
  }
> = {
  success: {
    Icon: CheckCircle2,
    containerClass: 'border-emerald-600/30 dark:border-emerald-400/30',
    iconClass: 'text-emerald-600 dark:text-emerald-400',
  },
  info: {
    Icon: Info,
    containerClass: 'border-brand/30',
    iconClass: 'text-brand',
  },
  error: {
    Icon: AlertCircle,
    containerClass: 'border-danger/35',
    iconClass: 'text-danger',
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'success', durationMs?: number) => {
      const resolvedDuration =
        durationMs ?? (tone === 'error' ? ERROR_TOAST_DURATION_MS : TOAST_DURATION_MS);

      setToasts((prev) => {
        const existing = prev.find((item) => item.message === message && item.tone === tone);
        if (existing) {
          const prevTimer = timersRef.current.get(existing.id);
          if (prevTimer !== undefined) {
            window.clearTimeout(prevTimer);
          }
          const nextTimer = window.setTimeout(() => {
            dismissToast(existing.id);
          }, resolvedDuration);
          timersRef.current.set(existing.id, nextTimer);
          return prev;
        }

        const id = nextIdRef.current++;
        const timer = window.setTimeout(() => {
          dismissToast(id);
        }, resolvedDuration);
        timersRef.current.set(id, timer);
        return [...prev.slice(-3), { id, message, tone }];
      });
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 end-4 z-[110] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2"
        aria-live="polite"
        aria-atomic="false"
      >
        {toasts.map((toast) => {
          const { Icon, containerClass, iconClass } = TONE_META[toast.tone];
          return (
            <div
              key={toast.id}
              className={cn(
                'pointer-events-auto flex animate-[fadeInUp_0.18s_ease-out] items-start gap-2.5 rounded-xl border bg-surface px-4 py-3 text-sm text-fg shadow-lg motion-reduce:animate-none',
                containerClass,
              )}
              role={toast.tone === 'error' ? 'alert' : 'status'}
            >
              <Icon
                className={cn('mt-0.5 h-4 w-4 shrink-0', iconClass)}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 leading-relaxed">{toast.message}</span>
              <button
                type="button"
                className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                aria-label={fa.common.close}
                onClick={() => dismissToast(toast.id)}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? NOOP_TOAST;
}
