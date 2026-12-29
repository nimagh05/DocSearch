import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export type BadgeVariant = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps extends ComponentProps<'span'> {
  variant?: BadgeVariant;
  dot?: boolean;
  pulse?: boolean;
}

const variantClasses: Record<BadgeVariant, string> = {
  neutral: 'border-border bg-subtle text-muted',
  primary: 'border-brand/25 bg-brand/10 text-brand',
  accent: 'border-brand-accent/25 bg-brand-accent/10 text-brand-accent',
  success:
    'border-emerald-600/25 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300',
  warning: 'border-warning/30 bg-warning/15 text-amber-800 dark:text-warning',
  danger: 'border-danger/30 bg-danger/10 text-danger',
};

export function Badge({
  variant = 'neutral',
  dot = false,
  pulse = false,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        variantClasses[variant],
        className,
      )}
      {...props}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={cn(
            'h-1.5 w-1.5 shrink-0 rounded-full bg-current',
            pulse && 'animate-pulse motion-reduce:animate-none',
          )}
        />
      )}
      {children}
    </span>
  );
}
