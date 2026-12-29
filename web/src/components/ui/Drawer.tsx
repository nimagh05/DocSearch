import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ComponentProps } from 'react';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';

export const Drawer = DialogPrimitive.Root;
export const DrawerTrigger = DialogPrimitive.Trigger;
export const DrawerPortal = DialogPrimitive.Portal;
export const DrawerClose = DialogPrimitive.Close;

export function DrawerOverlay({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      className={cn(
        'fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] transition-opacity',
        className,
      )}
      {...props}
    />
  );
}

export type DrawerSide = 'start' | 'end';
export type DrawerSize = 'sm' | 'md' | 'lg' | 'xl';

export interface DrawerContentProps
  extends ComponentProps<typeof DialogPrimitive.Content> {
  side?: DrawerSide;
  size?: DrawerSize;
  showCloseButton?: boolean;
}

const sideClasses: Record<DrawerSide, string> = {
  start: 'inset-y-0 start-0 border-e',
  end: 'inset-y-0 end-0 border-s',
};

const sizeClasses: Record<DrawerSize, string> = {
  sm: 'w-full max-w-xs',
  md: 'w-full max-w-md',
  lg: 'w-full max-w-xl',
  xl: 'w-full max-w-4xl',
};

export function DrawerContent({
  side = 'end',
  size = 'md',
  dir = 'rtl',
  showCloseButton = true,
  className,
  children,
  ...props
}: DrawerContentProps) {
  return (
    <DrawerPortal>
      <DrawerOverlay />
      <DialogPrimitive.Content
        dir={dir}
        className={cn(
          'fixed z-50 flex h-full flex-col border-border bg-surface text-start text-fg shadow-2xl',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
          sideClasses[side],
          sizeClasses[size],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            type="button"
            aria-label={fa.common.close}
            className={cn(
              'absolute top-4 end-4 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-muted transition-colors',
              'hover:bg-subtle hover:text-fg',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
            )}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DrawerPortal>
  );
}

export function DrawerHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col gap-1 border-b border-border p-5 pe-14 text-start',
        className,
      )}
      {...props}
    />
  );
}

export function DrawerBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('min-h-0 flex-1 overflow-y-auto p-5', className)}
      {...props}
    />
  );
}

export function DrawerFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-end gap-2 border-t border-border p-4',
        className,
      )}
      {...props}
    />
  );
}

export function DrawerTitle({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn('m-0 text-base font-semibold leading-snug text-fg', className)}
      {...props}
    />
  );
}

export function DrawerDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn('m-0 text-sm leading-relaxed text-muted', className)}
      {...props}
    />
  );
}
