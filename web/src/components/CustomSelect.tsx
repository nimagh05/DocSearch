import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn';

export interface CustomSelectOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  dotColor?: string;
}

interface CustomSelectProps<T extends string> {
  id?: string;
  value: T;
  options: readonly CustomSelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  compact?: boolean;
  alignEnd?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
}

export function CustomSelect<T extends string>({
  id,
  value,
  options,
  onChange,
  disabled = false,
  compact = false,
  alignEnd = false,
  ariaLabel,
  ariaLabelledBy,
  className = '',
}: CustomSelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [placement, setPlacement] = useState<'bottom' | 'top'>('bottom');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();
  const generatedId = useId();
  const triggerId = id ?? generatedId;

  const selectedOption = options.find((o) => o.value === value) ?? options[0];
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  useEffect(() => {
    if (!isOpen) {
      setHighlightedIndex(selectedIndex);
    }
  }, [isOpen, selectedIndex]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (rootRef.current && target && !rootRef.current.contains(target)) {
        setIsOpen(false);
      }
    };

    const handleWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleWindowKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [isOpen]);

  const computePlacement = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect || (rect.bottom === 0 && rect.top === 0)) {
      setPlacement('bottom');
      return;
    }
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    if (spaceBelow < 230 && spaceAbove > spaceBelow) {
      setPlacement('top');
    } else {
      setPlacement('bottom');
    }
  };

  const openMenu = () => {
    if (disabled || options.length === 0) return;
    computePlacement();
    setHighlightedIndex(selectedIndex);
    setIsOpen(true);
  };

  const selectByIndex = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || options.length === 0) return;

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          setHighlightedIndex((prev) => (prev + 1) % options.length);
        }
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          setHighlightedIndex((prev) => (prev - 1 + options.length) % options.length);
        }
        break;
      }
      case 'Home': {
        if (isOpen) {
          event.preventDefault();
          setHighlightedIndex(0);
        }
        break;
      }
      case 'End': {
        if (isOpen) {
          event.preventDefault();
          setHighlightedIndex(options.length - 1);
        }
        break;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          selectByIndex(highlightedIndex);
        }
        break;
      }
      case 'Escape': {
        if (isOpen) {
          event.preventDefault();
          event.stopPropagation();
          setIsOpen(false);
        }
        break;
      }
      case 'Tab': {
        if (isOpen) {
          setIsOpen(false);
        }
        break;
      }
      default:
        break;
    }
  };

  const activeDescendantId = isOpen ? `${listboxId}-opt-${highlightedIndex}` : undefined;

  return (
    <div
      ref={rootRef}
      className={cn(
        'relative min-w-0',
        compact ? 'inline-block w-auto min-w-[150px]' : 'w-full',
        isOpen && 'z-40',
        className,
      )}
      data-open={isOpen ? 'true' : 'false'}
      data-placement={placement}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={activeDescendantId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        className={cn(
          'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border bg-surface text-start text-fg transition-colors',
          'hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
          'disabled:cursor-not-allowed disabled:opacity-60',
          isOpen ? 'border-brand' : 'border-border',
          compact ? 'min-h-8 px-3 py-1 text-xs font-semibold' : 'min-h-10 px-3 py-2 text-sm',
        )}
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          {selectedOption?.dotColor && (
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: selectedOption.dotColor }}
              aria-hidden="true"
            />
          )}
          <span className="truncate">{selectedOption?.label ?? ''}</span>
        </span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-muted transition-transform duration-150',
            isOpen && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className={cn(
            'absolute z-50 m-0 flex w-max min-w-full max-w-[min(320px,88vw)] list-none flex-col gap-0.5 rounded-lg border border-border bg-surface p-1 shadow-lg',
            'animate-[fadeInUp_0.18s_ease-out] motion-reduce:animate-none',
            placement === 'bottom' ? 'top-[calc(100%+4px)]' : 'bottom-[calc(100%+4px)]',
            alignEnd ? 'end-0 start-auto' : 'start-0',
          )}
          tabIndex={-1}
        >
          {options.map((option, idx) => {
            const isSelected = option.value === value;
            const isHighlighted = idx === highlightedIndex;
            return (
              <li
                key={option.value}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={isSelected}
                data-selected={isSelected ? 'true' : 'false'}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={cn(
                  'flex cursor-pointer items-start justify-between gap-3 rounded-md px-3 py-2 text-start transition-colors',
                  isSelected && 'bg-brand/10 text-brand',
                  !isSelected && isHighlighted && 'bg-subtle text-fg',
                )}
                onMouseEnter={() => setHighlightedIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                }}
                onClick={() => selectByIndex(idx)}
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="inline-flex items-center gap-2">
                    {option.dotColor && (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: option.dotColor }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-sm font-semibold">{option.label}</span>
                  </span>
                  {option.description && (
                    <span className="text-xs leading-snug text-muted">
                      {option.description}
                    </span>
                  )}
                </span>
                {isSelected && (
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
