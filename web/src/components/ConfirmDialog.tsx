import { AlertTriangle } from 'lucide-react';
import { useRef } from 'react';
import { fa } from '../i18n/fa';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/Dialog';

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
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const resolvedBusyLabel =
    busyLabel ?? (variant === 'danger' ? fa.common.deleting : fa.common.loading);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isBusy) {
          onCancel();
        }
      }}
    >
      <DialogContent
        aria-modal="true"
        showCloseButton={false}
        overlayClassName="z-[90]"
        className="z-[100] max-w-[440px] gap-4 p-6"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelBtnRef.current?.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (isBusy) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          if (isBusy) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (isBusy) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader className="flex-row items-center gap-2.5 pe-0">
          {variant === 'danger' && (
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger"
              aria-hidden="true"
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
          )}
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <DialogDescription>{description}</DialogDescription>

        <DialogFooter className="flex-row flex-wrap justify-end gap-2 pt-1">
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
