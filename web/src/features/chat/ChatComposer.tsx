import { ArrowUp, Folder, Square, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import type { CollectionDto } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { fa, formatPersianNumber } from '../../i18n/fa';
import { cn } from '../../lib/cn';

const MAX_QUESTION_LENGTH = 2000;
const MAX_TEXTAREA_HEIGHT_PX = 144; // ~6 lines at 24px line-height

function getComposerDirection(text: string): 'rtl' | 'ltr' {
  const trimmed = text.trim();
  if (!trimmed) {
    return 'rtl';
  }
  const firstStrong = trimmed.match(
    /[A-Za-z\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/,
  );
  if (firstStrong && /[A-Za-z]/.test(firstStrong[0])) {
    return 'ltr';
  }
  return 'rtl';
}

export interface ChatComposerProps {
  value: string;
  selectedCollections: CollectionDto[];
  isStreaming: boolean;
  disabled: boolean;
  validationError: string | null;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  onRemoveCollection: (collectionId: string) => void;
  onSubmit: () => void;
  onStop: () => void;
}

export function ChatComposer({
  value,
  selectedCollections,
  isStreaming,
  disabled,
  validationError,
  textareaRef,
  onChange,
  onRemoveCollection,
  onSubmit,
  onStop,
}: ChatComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const resolvedRef = textareaRef ?? internalRef;
  const questionId = useId();
  const errorId = useId();
  const hintId = useId();

  useEffect(() => {
    const el = resolvedRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT_PX);
    el.style.height = nextHeight > 0 ? `${nextHeight}px` : 'auto';
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT_PX ? 'auto' : 'hidden';
  }, [value, resolvedRef]);

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isStreaming) {
      onStop();
      return;
    }
    onSubmit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!isStreaming && !disabled) {
        onSubmit();
      }
    }
  };

  return (
    <div className="shrink-0 border-t border-border bg-surface/95 px-4 pt-3 pb-3.5 backdrop-blur-md sm:px-6">
      <form
        onSubmit={handleFormSubmit}
        noValidate
        className="mx-auto flex w-full max-w-3xl flex-col gap-2"
      >
        {selectedCollections.length > 0 && (
          <div
            aria-label={fa.chat.activeScopeLabel}
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="sr-only">{fa.chat.activeScopeLabel}</span>
            {selectedCollections.map((col) => (
              <span
                key={col.id}
                className="inline-flex max-w-[220px] items-center gap-1 rounded-full border border-brand/25 bg-brand/8 py-0.5 ps-2.5 pe-1 text-xs font-medium text-brand"
              >
                <Folder className="h-3 w-3 shrink-0" aria-hidden="true" />
                <bdi className="truncate">{col.name}</bdi>
                <button
                  type="button"
                  aria-label={fa.chat.removeCollectionAria(col.name)}
                  onClick={() => onRemoveCollection(col.id)}
                  className={cn(
                    'inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-brand/80 transition-colors',
                    'hover:bg-brand/20 hover:text-brand',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  )}
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div
          className={cn(
            'rounded-2xl border bg-canvas/70 transition-all',
            'focus-within:border-brand focus-within:bg-surface focus-within:ring-2 focus-within:ring-brand/20',
            validationError ? 'border-danger focus-within:border-danger focus-within:ring-danger/20' : 'border-border',
          )}
        >
          <label htmlFor={questionId} className="sr-only">
            {fa.chat.questionLabel}
          </label>
          <textarea
            ref={resolvedRef}
            id={questionId}
            name="question"
            rows={2}
            dir={getComposerDirection(value)}
            maxLength={MAX_QUESTION_LENGTH}
            placeholder={fa.chat.questionPlaceholder}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            aria-invalid={Boolean(validationError)}
            aria-describedby={validationError ? errorId : hintId}
            className="block max-h-[144px] w-full resize-none bg-transparent px-4 pt-3 pb-1.5 text-sm leading-6 text-fg placeholder:text-muted/75 focus:outline-none"
          />

          <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
            <span className="text-[11px] text-muted tabular-nums">
              <bdi dir="ltr">
                {formatPersianNumber(value.trim().length)} / {formatPersianNumber(MAX_QUESTION_LENGTH)}
              </bdi>
            </span>

            {isStreaming ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={onStop}
                className="gap-1.5 rounded-xl px-3"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>{fa.chat.stopGenerating}</span>
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={disabled}
                className="gap-1.5 rounded-xl px-3.5"
              >
                <ArrowUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{fa.chat.sendButton}</span>
              </Button>
            )}
          </div>
        </div>

        <div className="flex min-h-4 items-center justify-between gap-2 px-1">
          {validationError ? (
            <span id={errorId} role="alert" className="text-xs font-medium text-danger">
              {validationError}
            </span>
          ) : (
            <span id={hintId} className="text-[11px] text-muted">
              {fa.chat.composerKeyboardHint}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
