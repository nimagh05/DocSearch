import { AlertTriangle } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { fa } from '../i18n/fa';
import { Button } from './ui/Button';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  variant?: 'danger' | 'primary';
  isBusy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = fa.common.confirm,
  cancelLabel = fa.common.cancel,
  busyLabel,
  variant = 'danger',
  isBusy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusy) {
        event.preventDefault();
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, isBusy, onCancel]);

  if (!open) {
    return null;
  }

  const resolvedBusyLabel =
    busyLabel ?? (variant === 'danger' ? fa.common.deleting : fa.common.loading);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isBusy) {
          onCancel();
        }
      }}
    >
      <div
        className="flex w-full max-w-[440px] animate-[fadeInUp_0.18s_ease-out] flex-col gap-4 rounded-xl border border-border bg-surface p-6 text-start text-fg shadow-xl motion-reduce:animate-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="flex items-center gap-2.5">
          {variant === 'danger' && (
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger"
              aria-hidden="true"
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
          )}
          <h2 id={titleId} className="m-0 text-lg font-semibold leading-snug text-fg">
            {title}
          </h2>
        </div>

        <p id={descId} className="m-0 text-sm leading-relaxed text-muted">
          {description}
        </p>

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button
            ref={cancelBtnRef}
            type="button"
            variant="secondary"
            disabled={isBusy}
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant === 'danger' ? 'danger' : 'primary'}
            disabled={isBusy}
            onClick={() => void onConfirm()}
          >
            {isBusy ? resolvedBusyLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
