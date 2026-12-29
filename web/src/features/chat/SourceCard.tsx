import { ExternalLink, FileSearch, FileText } from 'lucide-react';
import type { SourceCitationDto } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';

export interface SourceCardProps {
  source: SourceCitationDto;
  elementId: string;
  isActive: boolean;
  isDownloading?: boolean;
  onOpenPdf?: (source: SourceCitationDto) => void;
  /** Opens the inline PDF preview drawer (#page=N). */
  onPreviewSource?: (source: SourceCitationDto) => void;
}

export function SourceCard({
  source,
  elementId,
  isActive,
  isDownloading = false,
  onOpenPdf,
  onPreviewSource,
}: SourceCardProps) {
  const handlePdfAction = () => {
    if (onPreviewSource) {
      onPreviewSource(source);
      return;
    }
    onOpenPdf?.(source);
  };

  const actionLabel = isDownloading
    ? fa.chat.sourceCard.downloading
    : onPreviewSource
      ? fa.chat.sourceCard.previewInDocument
      : fa.chat.sourceCard.openPdf;

  return (
    <article
      id={elementId}
      data-source-card="true"
      data-document-id={source.documentId}
      data-page={source.page}
      data-active={isActive ? 'true' : 'false'}
      tabIndex={-1}
      className={cn(
        'flex flex-col gap-2.5 rounded-xl border bg-surface p-3.5 text-start transition-all',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
        isActive
          ? 'border-brand bg-brand/[0.04] ring-2 ring-brand/20 shadow-sm'
          : 'border-border hover:border-brand/35 hover:shadow-xs',
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums',
            isActive
              ? 'bg-brand text-white dark:text-canvas'
              : 'bg-brand/10 text-brand',
          )}
        >
          <bdi dir="ltr">[{source.index}]</bdi>
        </span>

        <span
          data-source-title="true"
          className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-xs font-semibold text-fg"
        >
          <FileText className="h-3.5 w-3.5 shrink-0 text-brand-accent" aria-hidden="true" />
          <bdi className="truncate">{source.fileName}</bdi>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
        <span className="inline-flex items-center rounded-md bg-subtle px-1.5 py-0.5 font-medium text-fg">
          {fa.chat.sourceCard.page(source.page)}
        </span>
        {source.sectionTitle && (
          <span className="min-w-0 truncate">
            {fa.chat.sourceCard.section} <bdi>{source.sectionTitle}</bdi>
          </span>
        )}
        <span className="ms-auto inline-flex items-center gap-1 whitespace-nowrap">
          <span>{fa.chat.sourceCard.score}</span>
          <bdi dir="ltr" className="font-mono font-medium text-fg tabular-nums">
            {source.score.toFixed(2)}
          </bdi>
        </span>
      </div>

      <div className="rounded-lg bg-subtle/60 px-2.5 py-2">
        <p
          data-source-snippet="true"
          dir="auto"
          className="m-0 line-clamp-3 text-xs leading-relaxed text-fg/90"
        >
          {source.snippet}
        </p>
      </div>

      <div className="mt-auto flex items-center gap-2 pt-0.5">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          isLoading={isDownloading}
          onClick={handlePdfAction}
          className="gap-1.5"
        >
          {!isDownloading &&
            (onPreviewSource ? (
              <FileSearch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ))}
          <span>{actionLabel}</span>
        </Button>
      </div>
    </article>
  );
}
