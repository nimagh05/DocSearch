import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { fa } from '../i18n/fa';
import { cn } from '../lib/cn';
import { useTheme, type Theme } from '../theme/ThemeContext';
import { Button } from './ui/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/DropdownMenu';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/Tooltip';

const THEME_OPTIONS: ReadonlyArray<{ value: Theme; label: string; Icon: LucideIcon }> = [
  { value: 'light', label: fa.theme.light, Icon: Sun },
  { value: 'dark', label: fa.theme.dark, Icon: Moon },
  { value: 'system', label: fa.theme.system, Icon: Monitor },
];

function isTheme(value: string): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

export interface ThemeToggleProps {
  variant?: 'menu' | 'segmented';
  className?: string;
}

export function ThemeToggle({ variant = 'menu', className }: ThemeToggleProps) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const activeOption = THEME_OPTIONS.find((item) => item.value === theme) ?? THEME_OPTIONS[2];
  const TriggerIcon =
    theme === 'system' ? Monitor : resolvedTheme === 'dark' ? Moon : Sun;

  if (variant === 'segmented') {
    return (
      <div
        role="group"
        aria-label={fa.theme.sectionLabel}
        className={cn(
          'grid grid-cols-3 gap-1 rounded-xl border border-border bg-subtle p-1',
          className,
        )}
      >
        {THEME_OPTIONS.map(({ value, label, Icon }) => {
          const active = theme === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={() => setTheme(value)}
              className={cn(
                'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                active
                  ? 'bg-surface text-brand shadow-sm'
                  : 'text-muted hover:text-fg',
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <DropdownMenu dir="rtl">
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="secondary"
              size="icon"
              aria-label={fa.theme.toggleLabel}
              className={cn('rounded-lg', className)}
            >
              <TriggerIcon className="h-4 w-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{fa.theme.tooltip(activeOption.label)}</TooltipContent>
      </Tooltip>

      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>{fa.theme.sectionLabel}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(next) => {
            if (isTheme(next)) {
              setTheme(next);
            }
          }}
        >
          {THEME_OPTIONS.map(({ value, label, Icon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              <span>{label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
