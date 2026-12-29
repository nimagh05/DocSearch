import { BookOpen, CalendarClock, GraduationCap, Scale, type LucideIcon } from 'lucide-react';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';

const PROMPT_ICONS: Readonly<Record<string, LucideIcon>> = {
  'max-units': BookOpen,
  'probation-rules': Scale,
  'leave-and-drop': CalendarClock,
  'thesis-defense': GraduationCap,
};

export interface StarterPromptsProps {
  onSelectPrompt: (prompt: string) => void;
  disabled?: boolean;
}

export function StarterPrompts({ onSelectPrompt, disabled = false }: StarterPromptsProps) {
  return (
    <section
      aria-label={fa.chat.starterPromptsHeading}
      className="w-full max-w-2xl space-y-3 text-start"
    >
      <p className="m-0 text-center text-xs font-medium text-muted">
        {fa.chat.starterPromptsHeading}
      </p>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {fa.chat.starterPrompts.map((item) => {
          const Icon = PROMPT_ICONS[item.id] ?? BookOpen;
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectPrompt(item.prompt)}
              className={cn(
                'group flex w-full cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface p-3.5 text-start shadow-xs transition-all',
                'hover:border-brand/40 hover:bg-brand/[0.03] hover:shadow-sm',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                'disabled:cursor-not-allowed disabled:opacity-55',
              )}
            >
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand transition-colors group-hover:bg-brand group-hover:text-white dark:group-hover:text-canvas"
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block text-sm font-semibold text-fg">{item.title}</span>
                <span className="line-clamp-2 block text-xs leading-relaxed text-muted">
                  {item.prompt}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
