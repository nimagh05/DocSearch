import { FileSearch } from 'lucide-react';
import { fa } from '../i18n/fa';
import { cn } from '../lib/cn';

export interface BrandMarkProps {
  compact?: boolean;
  className?: string;
}

export function BrandMark({ compact = false, className }: BrandMarkProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-xl',
          'bg-gradient-to-br from-blue-700 to-teal-700 text-white shadow-sm',
          'dark:from-blue-500 dark:to-teal-500 dark:text-slate-950',
          compact ? 'h-9 w-9' : 'h-10 w-10',
        )}
      >
        <FileSearch className={compact ? 'h-5 w-5' : 'h-5.5 w-5.5'} strokeWidth={2} />
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-sm font-bold text-fg sm:text-base">{fa.appName}</span>
        <bdi
          dir="ltr"
          className="text-start font-mono text-[11px] font-medium tracking-wide text-muted"
        >
          {fa.nav.brandMark}
        </bdi>
      </span>
    </span>
  );
}
