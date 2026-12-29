import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  FileSearch,
  Sparkles,
  Square,
} from 'lucide-react';
import type { SourceCitationDto } from '../../api/types';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';
import { CitationRenderer } from './CitationRenderer';
import { SourceCard } from './SourceCard';

export type ChatMessageStatus = 'complete' | 'streaming' | 'stopped' | 'error';

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  notFound: boolean;
  degraded: boolean;
  sources: SourceCitationDto[];
  status?: ChatMessageStatus;
  errorDetail?: string | null;
  embedRetrieveMs?: number;
  llmMs?: number;
}

export interface ChatMessageProps {
  message: ChatMessageItem;
  activeSourceIndex: number | null;
  downloadingSourceKey?: string | null;
  isCopied: boolean;
  onSelectCitation: (messageId: string, sourceIndex: number) => void;
  onCopyAnswer: (message: ChatMessageItem) => void;
  onOpenSourcePdf?: (sourceKey: string, source: SourceCitationDto) => void;
  onPreviewSource?: (source: SourceCitationDto) => void;
}

export function ChatMessage({
  message,
  activeSourceIndex,
  downloadingSourceKey = null,
  isCopied,
  onSelectCitation,
  onCopyAnswer,
  onOpenSourcePdf,
  onPreviewSource,
}: ChatMessageProps) {
  const status = message.status ?? 'complete';
  const isStreaming = status === 'streaming';
  const isStopped = status === 'stopped';
  const isStreamError = status === 'error';
  const hasTimings =
    status === 'complete' &&
    (message.embedRetrieveMs !== undefined || message.llmMs !== undefined);

  if (message.role === 'user') {
    return (
      <article className="flex justify-start" aria-label={fa.chat.userLabel}>
        <div className="max-w-[85%] rounded-2xl rounded-ss-sm border border-border bg-subtle px-4 py-3 text-fg shadow-2xs sm:max-w-[78%]">
          <span className="sr-only">{fa.chat.userLabel}</span>
          <p dir="auto" className="m-0 whitespace-pre-wrap break-words text-sm leading-7">
            {message.content}
          </p>
        </div>
      </article>
    );
  }

  return (
    <article
      aria-label={fa.chat.assistantLabel}
      aria-busy={isStreaming || undefined}
      className="rounded-2xl border border-border bg-surface p-4 shadow-2xs sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-accent/12 text-brand-accent"
          >
            <Sparkles className="h-4 w-4" />
          </span>
          <span className="text-xs font-semibold text-fg">{fa.chat.assistantLabel}</span>

          {message.degraded && (
            <Badge variant="warning" dot>
              {fa.chat.degradedBadge}
            </Badge>
          )}
          {message.notFound && (
            <Badge variant="neutral">{fa.chat.notFoundBadge}</Badge>
          )}
          {isStopped && (
            <Badge variant="neutral">
              <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
              <span>{fa.chat.generationStopped}</span>
            </Badge>
          )}
          {isStreaming && (
            <Badge variant="accent" dot pulse>
              {message.sources.length > 0 ? fa.chat.streamingStatus : fa.chat.retrievingStatus}
            </Badge>
          )}
        </div>

        {!message.notFound && message.content && !isStreaming && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onCopyAnswer(message)}
            className="min-h-7 gap-1.5 px-2 text-xs text-muted hover:text-fg"
          >
            {isCopied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isCopied ? fa.chat.copiedAnswer : fa.chat.copyAnswer}</span>
          </Button>
        )}
      </div>

      {message.degraded && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-start"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-warning"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-0.5">
            <p className="m-0 text-xs font-semibold text-amber-900 dark:text-warning">
              {fa.chat.degradedTitle}
            </p>
            <p className="m-0 text-xs leading-relaxed text-amber-900/85 dark:text-fg/80">
              {fa.chat.degradedDescription}
            </p>
          </div>
        </div>
      )}

      {message.notFound && (
        <div
          role="status"
          className="mb-3 flex items-start gap-2.5 rounded-xl border border-border bg-subtle/70 px-3.5 py-3 text-start"
        >
          <FileSearch className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <p className="m-0 text-xs font-semibold text-fg">{fa.chat.notFoundTitle}</p>
            <p className="m-0 text-xs leading-relaxed text-muted">
              {fa.chat.notFoundDescription}
            </p>
          </div>
        </div>
      )}

      {isStreaming && !message.content && (
        <div className="flex items-center gap-2 py-2 text-xs text-muted" role="status">
          <span className="inline-flex items-center gap-1" aria-hidden="true">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-accent [animation-delay:-0.2s] motion-reduce:animate-none" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-accent [animation-delay:-0.1s] motion-reduce:animate-none" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-accent motion-reduce:animate-none" />
          </span>
          <span>
            {message.sources.length > 0 ? fa.chat.streamingStatus : fa.chat.retrievingStatus}
          </span>
        </div>
      )}

      {!message.notFound && message.content && (
        <div className="min-w-0">
          <CitationRenderer
            text={message.content}
            sources={message.sources}
            activeSourceIndex={activeSourceIndex}
            onSelectSource={(idx) => onSelectCitation(message.id, idx)}
          />
          {isStreaming && (
            <span
              aria-hidden="true"
              className="mt-1 inline-block h-4 w-1.5 animate-pulse rounded-xs bg-brand-accent align-middle motion-reduce:animate-none"
            />
          )}
        </div>
      )}

      {isStreamError && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2.5 rounded-xl border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-start"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <p className="m-0 text-xs font-semibold text-danger">
              {fa.chat.streamInterruptedTitle}
            </p>
            <p className="m-0 text-xs leading-relaxed text-fg/85">
              {message.errorDetail || fa.chat.streamInterruptedDescription}
            </p>
          </div>
        </div>
      )}

      {message.sources.length > 0 && (
        <div className="mt-4 border-t border-border/80 pt-3.5">
          <h3 className="m-0 mb-2.5 text-xs font-semibold text-muted">
            {fa.chat.sourcesHeading(message.sources.length)}
          </h3>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {message.sources.map((src) => {
              const sourceKey = `${message.id}-${src.index}`;
              const isActive = activeSourceIndex === src.index;
              return (
                <SourceCard
                  key={sourceKey}
                  source={src}
                  elementId={`source-${sourceKey}`}
                  isActive={isActive}
                  isDownloading={downloadingSourceKey === sourceKey}
                  onOpenPdf={
                    onOpenSourcePdf
                      ? (selectedSource) => onOpenSourcePdf(sourceKey, selectedSource)
                      : undefined
                  }
                  onPreviewSource={onPreviewSource}
                />
              );
            })}
          </div>
        </div>
      )}

      {hasTimings && (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border/60 pt-2.5 text-[11px] text-muted">
          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
          {message.embedRetrieveMs !== undefined && (
            <span className={cn('tabular-nums')}>
              {fa.chat.timingRetrieve(message.embedRetrieveMs)}
            </span>
          )}
          {message.llmMs !== undefined && (
            <span className="tabular-nums">{fa.chat.timingLlm(message.llmMs)}</span>
          )}
        </div>
      )}
    </article>
  );
}
