import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSearch,
  FileText,
  RefreshCw,
  Search,
  SearchX,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useId, useState, type MouseEvent } from 'react';
import { translateDocumentError } from '../../api/errors';
import type { DocumentDetailResponse, DocumentResponse, DocumentStatus } from '../../api/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/Tooltip';
import { fa, formatPersianNumber } from '../../i18n/fa';
import { cn } from '../../lib/cn';
import {
  DOC_STATUS_BADGE_VARIANT,
  formatBytes,
  formatJalaliDate,
} from './collectionMeta';

const SEARCH_DEBOUNCE_MS = 300;
const ALL_STATUSES_VALUE = 'all';

type SelectStatusValue = DocumentStatus | typeof ALL_STATUSES_VALUE;

const STATUS_SELECT_OPTIONS: ReadonlyArray<{
  value: SelectStatusValue;
  label: string;
  dotClass: string;
}> = [
  { value: 'all', label: fa.collectionDetail.allStatuses, dotClass: 'bg-slate-400' },
  { value: 'Ready', label: fa.documentStatuses.Ready, dotClass: 'bg-emerald-600 dark:bg-emerald-400' },
  { value: 'Processing', label: fa.documentStatuses.Processing, dotClass: 'bg-brand' },
  { value: 'Uploaded', label: fa.documentStatuses.Uploaded, dotClass: 'bg-slate-500' },
  { value: 'Failed', label: fa.documentStatuses.Failed, dotClass: 'bg-danger' },
];

export interface DocumentsTableProps {
  documents: DocumentResponse[];
  totalDocs: number;
  page: number;
  pageSize: number;
  isLoading: boolean;
  statusFilter: DocumentStatus | '';
  searchQuery: string;
  canEdit: boolean;
  detailsById: Record<string, DocumentDetailResponse>;
  documentsError: unknown;
  activePollingCount: number;
  pollingStopped: boolean;
  downloadingDocId: string | null;
  reprocessingDocId: string | null;
  deletingDocId: string | null;
  onStatusFilterChange: (status: DocumentStatus | '') => void;
  onSearchChange: (query: string) => void;
  onPageChange: (page: number) => void;
  onDismissError: () => void;
  onResumePolling: () => void;
  onSelectDocument: (doc: DocumentResponse) => void;
  onPreviewDocument?: (doc: DocumentResponse) => void;
  onDownloadDocument: (doc: DocumentResponse, mode: 'open' | 'download') => void;
  onReprocessDocument: (docId: string) => void;
  onRequestDeleteDocument: (doc: DocumentResponse) => void;
}

function isInteractiveTarget(target: EventTarget | null, currentRow: HTMLElement): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const interactive = target.closest('button, a, input, select, textarea, [role="button"]');
  return Boolean(interactive && currentRow.contains(interactive));
}

export function DocumentsTable({
  documents,
  totalDocs,
  page,
  pageSize,
  isLoading,
  statusFilter,
  searchQuery,
  canEdit,
  detailsById,
  documentsError,
  activePollingCount,
  pollingStopped,
  downloadingDocId,
  reprocessingDocId,
  deletingDocId,
  onStatusFilterChange,
  onSearchChange,
  onPageChange,
  onDismissError,
  onResumePolling,
  onSelectDocument,
  onPreviewDocument,
  onDownloadDocument,
  onReprocessDocument,
  onRequestDeleteDocument,
}: DocumentsTableProps) {
  const [searchInput, setSearchInput] = useState(searchQuery);
  const searchId = useId();
  const statusSelectId = useId();
  const statusLabelId = useId();

  useEffect(() => {
    setSearchInput(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === searchQuery) {
      return;
    }
    const timerId = window.setTimeout(() => {
      onSearchChange(trimmed);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timerId);
  }, [searchInput, searchQuery, onSearchChange]);

  const handleClearSearch = () => {
    setSearchInput('');
    onSearchChange('');
  };

  const handleClearFilters = () => {
    setSearchInput('');
    onSearchChange('');
    onStatusFilterChange('');
  };

  const totalPages = Math.max(1, Math.ceil(totalDocs / pageSize));
  const hasActiveFilter = Boolean(statusFilter || searchQuery);

  return (
    <Card
      aria-label={fa.collectionDetail.documentsSectionTitle}
      role="region"
      className="space-y-4 p-5"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="m-0 text-base font-semibold text-fg">
            {fa.collectionDetail.documentsSectionTitle}
          </h2>
          {!isLoading && (
            <Badge variant="neutral">{fa.common.totalItems(totalDocs)}</Badge>
          )}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-64">
            <label htmlFor={searchId} className="sr-only">
              {fa.collectionDetail.searchLabel}
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              id={searchId}
              name="documentSearch"
              type="search"
              placeholder={fa.collectionDetail.searchPlaceholder}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              className={cn(
                'min-h-10 w-full appearance-none rounded-lg border border-border bg-surface py-2 ps-9 pe-9 text-sm text-fg transition-colors',
                'placeholder:text-muted/75',
                'hover:border-slate-300 dark:hover:border-slate-700',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-brand',
                '[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
              )}
            />
            {searchInput.length > 0 && (
              <button
                type="button"
                aria-label={fa.collectionDetail.clearSearch}
                onClick={handleClearSearch}
                className={cn(
                  'absolute top-1/2 end-1.5 inline-flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted transition-colors',
                  'hover:bg-subtle hover:text-fg',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                )}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 sm:shrink-0">
            <label
              id={statusLabelId}
              htmlFor={statusSelectId}
              className="text-xs font-medium whitespace-nowrap text-muted"
            >
              {fa.collectionDetail.statusFilterLabel}
            </label>
            <Select
              name="statusFilter"
              value={statusFilter || ALL_STATUSES_VALUE}
              onValueChange={(nextValue) => {
                if (nextValue === ALL_STATUSES_VALUE) {
                  onStatusFilterChange('');
                } else if (
                  nextValue === 'Ready' ||
                  nextValue === 'Processing' ||
                  nextValue === 'Uploaded' ||
                  nextValue === 'Failed'
                ) {
                  onStatusFilterChange(nextValue);
                }
              }}
            >
              <SelectTrigger
                id={statusSelectId}
                aria-labelledby={statusLabelId}
                className="w-44 min-w-[10.5rem]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_SELECT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    <span className="inline-flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={cn('h-2 w-2 shrink-0 rounded-full', option.dotClass)}
                      />
                      <span>{option.label}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {documentsError !== null && (
        <ErrorAlert
          error={documentsError}
          context="document"
          onDismiss={onDismissError}
        />
      )}

      {activePollingCount > 0 && !pollingStopped && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border border-brand/25 bg-brand/5 px-3.5 py-2.5 text-xs font-medium text-brand"
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-brand motion-reduce:animate-none"
          />
          <span>{fa.collectionDetail.pollingNotice}</span>
        </div>
      )}

      {activePollingCount > 0 && pollingStopped && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-warning"
        >
          <span>{fa.collectionDetail.pollingStoppedNotice}</span>
          <Button type="button" variant="secondary" size="sm" onClick={onResumePolling}>
            {fa.common.retry}
          </Button>
        </div>
      )}

      {isLoading ? (
        <div
          role="status"
          aria-live="polite"
          aria-label={fa.common.loading}
          className="space-y-2.5 rounded-lg border border-border p-4"
        >
          <span className="sr-only">{fa.common.loading}</span>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center gap-4 py-2">
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-5 w-20 rounded-full" />
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>
          ))}
        </div>
      ) : documents.length === 0 ? (
        hasActiveFilter ? (
          <EmptyState
            icon={<SearchX className="h-6 w-6" />}
            title={
              searchQuery
                ? fa.collectionDetail.noMatchingDocumentsFiltered
                : fa.collectionDetail.noMatchingDocuments
            }
            action={
              <Button type="button" variant="secondary" size="sm" onClick={handleClearFilters}>
                <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{fa.collectionDetail.clearSearch}</span>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title={fa.collectionDetail.emptyDocuments}
          />
        )
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[720px] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-border bg-subtle/70 text-xs font-semibold text-muted">
                  <th className="px-4 py-3 text-start">{fa.collectionDetail.columns.fileName}</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">
                    {fa.collectionDetail.columns.size}
                  </th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">
                    {fa.collectionDetail.columns.pages}
                  </th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">
                    {fa.collectionDetail.columns.status}
                  </th>
                  <th className="px-3 py-3 text-start whitespace-nowrap">
                    {fa.collectionDetail.columns.createdAt}
                  </th>
                  <th className="px-4 py-3 text-start whitespace-nowrap">
                    {fa.collectionDetail.columns.actions}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-surface">
                {documents.map((doc) => {
                  const detail = detailsById[doc.id];
                  const translatedError =
                    doc.status === 'Failed' || detail?.errorMessage
                      ? translateDocumentError(detail?.errorMessage)
                      : null;

                  const handleRowClick = (event: MouseEvent<HTMLTableRowElement>) => {
                    if (isInteractiveTarget(event.target, event.currentTarget)) {
                      return;
                    }
                    onSelectDocument(doc);
                  };

                  return (
                    <tr
                      key={doc.id}
                      onClick={handleRowClick}
                      className="cursor-pointer transition-colors hover:bg-subtle/50"
                    >
                      <td className="max-w-[260px] px-4 py-3 text-start align-middle">
                        <div className="flex flex-col items-start gap-1">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelectDocument(doc);
                            }}
                            aria-label={fa.collectionDetail.table.rowOpenAriaLabel(doc.fileName)}
                            className={cn(
                              'max-w-full cursor-pointer border-0 bg-transparent p-0 text-start font-medium text-fg transition-colors',
                              'hover:text-brand focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                            )}
                          >
                            <bdi className="break-words">{doc.fileName}</bdi>
                          </button>

                          {doc.status === 'Failed' && translatedError && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                onSelectDocument(doc);
                              }}
                              title={fa.collectionDetail.detailFields.errorHintClick}
                              className={cn(
                                'inline-flex cursor-pointer items-center gap-1 rounded-md border border-danger/25 bg-danger/10 px-2 py-0.5 text-start text-xs font-medium text-danger transition-colors',
                                'hover:bg-danger/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger',
                              )}
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{translatedError.title}</span>
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3 text-center whitespace-nowrap text-muted">
                        <bdi dir="ltr">{formatBytes(doc.sizeBytes)}</bdi>
                      </td>

                      <td className="px-3 py-3 text-center whitespace-nowrap text-muted">
                        <bdi dir="ltr">
                          {doc.pageCount !== null ? formatPersianNumber(doc.pageCount) : '—'}
                        </bdi>
                      </td>

                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <Badge
                          variant={DOC_STATUS_BADGE_VARIANT[doc.status]}
                          dot={doc.status === 'Processing'}
                          pulse={doc.status === 'Processing'}
                        >
                          {fa.documentStatuses[doc.status]}
                        </Badge>
                      </td>

                      <td className="px-3 py-3 text-start whitespace-nowrap text-muted">
                        <bdi dir="ltr">{formatJalaliDate(doc.createdAt)}</bdi>
                      </td>

                      <td className="px-4 py-3 text-start whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {onPreviewDocument &&
                            (doc.status === 'Ready' || doc.status === 'Uploaded') && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={fa.pdfPreview.previewButtonLabel(doc.fileName)}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      onPreviewDocument(doc);
                                    }}
                                  >
                                    <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>{fa.pdfPreview.previewShort}</TooltipContent>
                              </Tooltip>
                            )}

                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelectDocument(doc);
                            }}
                          >
                            <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{fa.common.details}</span>
                          </Button>

                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={downloadingDocId === doc.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              onDownloadDocument(doc, 'download');
                            }}
                          >
                            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {downloadingDocId === doc.id
                                ? fa.collectionDetail.openingPdf
                                : fa.collectionDetail.downloadPdf}
                            </span>
                          </Button>

                          {canEdit && doc.status !== 'Processing' && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              disabled={reprocessingDocId === doc.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                onReprocessDocument(doc.id);
                              }}
                            >
                              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                {reprocessingDocId === doc.id
                                  ? fa.collectionDetail.reprocessing
                                  : fa.collectionDetail.reprocess}
                              </span>
                            </Button>
                          )}

                          {canEdit && (
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              disabled={deletingDocId === doc.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                onRequestDeleteDocument(doc);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                {deletingDocId === doc.id
                                  ? fa.common.deleting
                                  : fa.collectionDetail.deleteDocument}
                              </span>
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <nav
              aria-label={fa.collectionDetail.documentsSectionTitle}
              className="flex flex-col items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted sm:flex-row"
            >
              <span>{fa.common.totalItems(totalDocs)}</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => onPageChange(Math.max(1, page - 1))}
                >
                  <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{fa.common.previousPage}</span>
                </Button>
                <span className="px-2 text-xs font-medium whitespace-nowrap text-fg">
                  {fa.common.pageOf(page, totalPages)}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => onPageChange(Math.min(totalPages, page + 1))}
                >
                  <span>{fa.common.nextPage}</span>
                  <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Button>
              </div>
            </nav>
          )}
        </>
      )}
    </Card>
  );
}
