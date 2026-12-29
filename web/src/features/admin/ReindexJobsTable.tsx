import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { adminApi } from '../../api/endpoints';
import type {
  CollectionDto,
  PagedResult,
  ReindexJobStatus,
  ReindexJobSummaryDto,
} from '../../api/types';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useToast } from '../../components/Toast';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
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
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';
import { formatJalaliDateTime } from '../collections/collectionMeta';

export interface ReindexJobsTableProps {
  collections: CollectionDto[];
  collectionsLoading: boolean;
  jobsPage: PagedResult<ReindexJobSummaryDto> | null;
  isLoading: boolean;
  error: unknown;
  page: number;
  pageSize: number;
  isPolling: boolean;
  onPageChange: (nextPage: number) => void;
  onRetry: () => void;
  onJobStarted: () => Promise<void> | void;
}

const JOB_STATUS_BADGE: Record<
  ReindexJobStatus,
  { variant: BadgeVariant; pulse?: boolean }
> = {
  Queued: { variant: 'neutral' },
  Running: { variant: 'primary', pulse: true },
  Completed: { variant: 'success' },
  Failed: { variant: 'danger' },
};

function computeChunkProgress(job: ReindexJobSummaryDto): {
  done: number;
  total: number;
  percent: number;
} {
  const total = Math.max(0, job.totalChunks);
  const done = Math.max(0, Math.min(job.doneChunks, total > 0 ? total : job.doneChunks));
  if (total === 0) {
    return {
      done,
      total,
      percent: job.status === 'Completed' ? 100 : 0,
    };
  }
  return {
    done,
    total,
    percent: Math.min(100, Math.max(0, Math.round((done / total) * 100))),
  };
}

export function ReindexJobsTable({
  collections,
  collectionsLoading,
  jobsPage,
  isLoading,
  error,
  page,
  pageSize,
  isPolling,
  onPageChange,
  onRetry,
  onJobStarted,
}: ReindexJobsTableProps) {
  const { showToast } = useToast();
  const selectLabelId = useId();
  const [selectedCollectionId, setSelectedCollectionId] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [startError, setStartError] = useState<unknown>(null);

  useEffect(() => {
    if (collections.length === 0) {
      if (selectedCollectionId !== '') {
        setSelectedCollectionId('');
      }
      return;
    }
    const stillPresent = collections.some((col) => col.id === selectedCollectionId);
    if (!stillPresent) {
      setSelectedCollectionId(collections[0].id);
    }
  }, [collections, selectedCollectionId]);

  const selectedCollection =
    collections.find((col) => col.id === selectedCollectionId) ?? null;

  const totalItems = jobsPage?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const jobs = jobsPage?.items ?? [];

  const handleConfirmReindex = async () => {
    if (!selectedCollection) {
      return;
    }
    setStartError(null);
    setIsStarting(true);
    try {
      await adminApi.startReindex(selectedCollection.id);
      setConfirmOpen(false);
      showToast(fa.admin.reindex.startedToast(selectedCollection.name), 'success');
      await onJobStarted();
    } catch (err) {
      setConfirmOpen(false);
      setStartError(err);
    } finally {
      setIsStarting(false);
    }
  };

  return (
    <section aria-labelledby="admin-reindex-heading" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="admin-reindex-heading"
              className="m-0 text-lg font-semibold text-fg"
            >
              {fa.admin.reindex.heading}
            </h2>
            {isPolling && (
              <Badge variant="primary" dot pulse>
                {fa.admin.reindex.pollingNotice}
              </Badge>
            )}
          </div>
          <p className="m-0 text-sm text-muted">{fa.admin.reindex.subtitle}</p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={isLoading}
          onClick={onRetry}
        >
          <RefreshCw
            className={cn(
              'h-4 w-4 shrink-0',
              isLoading && 'animate-spin motion-reduce:animate-none',
            )}
            aria-hidden="true"
          />
          <span>{fa.admin.reindex.refreshButton}</span>
        </Button>
      </div>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-1.5">
            <label
              id={selectLabelId}
              className="block text-sm font-medium text-fg"
            >
              {fa.admin.reindex.collectionLabel}
            </label>
            <Select
              value={selectedCollectionId}
              onValueChange={(nextValue) => {
                setSelectedCollectionId(nextValue);
                if (startError) {
                  setStartError(null);
                }
              }}
              disabled={collectionsLoading || collections.length === 0 || isStarting}
            >
              <SelectTrigger aria-labelledby={selectLabelId}>
                <SelectValue placeholder={fa.admin.reindex.collectionPlaceholder} />
              </SelectTrigger>
              <SelectContent>
                {collections.map((collection) => (
                  <SelectItem key={collection.id} value={collection.id}>
                    <bdi>{collection.name}</bdi>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!collectionsLoading && collections.length === 0 && (
              <p className="m-0 text-xs text-muted">
                {fa.admin.reindex.noCollectionsHint}
              </p>
            )}
          </div>

          <Button
            type="button"
            variant="primary"
            disabled={!selectedCollection || collectionsLoading || isStarting}
            isLoading={isStarting}
            onClick={() => {
              setStartError(null);
              setConfirmOpen(true);
            }}
          >
            {!isStarting && (
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {isStarting
                ? fa.admin.reindex.startingButton
                : fa.admin.reindex.startButton}
            </span>
          </Button>
        </div>

        {startError !== null && (
          <div className="mt-4">
            <ErrorAlert
              error={startError}
              context="collection"
              onDismiss={() => setStartError(null)}
            />
          </div>
        )}
      </Card>

      {error !== null && (
        <ErrorAlert error={error} context="general" onRetry={onRetry} />
      )}

      {isLoading && !jobsPage && error === null && (
        <Card className="space-y-3 p-5" aria-hidden="true">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </Card>
      )}

      {jobsPage && jobs.length === 0 && error === null && (
        <EmptyState
          icon={<RefreshCw className="h-5 w-5" aria-hidden="true" />}
          title={fa.admin.reindex.emptyTitle}
          description={fa.admin.reindex.emptyDescription}
        />
      )}

      {jobsPage && jobs.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-border bg-subtle/60 text-xs font-semibold text-muted">
                  <th scope="col" className="px-4 py-3 text-start">
                    {fa.admin.reindex.columns.collection}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {fa.admin.reindex.columns.status}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {fa.admin.reindex.columns.progress}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {fa.admin.reindex.columns.embeddingModel}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {fa.admin.reindex.columns.createdAt}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {fa.admin.reindex.columns.finishedAt}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {fa.admin.reindex.columns.error}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {jobs.map((job) => {
                  const statusMeta = JOB_STATUS_BADGE[job.status];
                  const progress = computeChunkProgress(job);
                  const barColor =
                    job.status === 'Failed'
                      ? 'bg-danger'
                      : job.status === 'Completed'
                        ? 'bg-emerald-500'
                        : 'bg-brand';

                  return (
                    <tr key={job.id} className="transition-colors hover:bg-subtle/40">
                      <td className="px-4 py-3 font-medium text-fg">
                        <bdi>{job.collectionName}</bdi>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={statusMeta.variant}
                          dot
                          pulse={statusMeta.pulse}
                        >
                          {fa.admin.reindex.statuses[job.status]}
                        </Badge>
                      </td>
                      <td className="min-w-[180px] px-4 py-3">
                        {(() => {
                          const hasNoChunks = progress.total === 0;
                          const noChunksText =
                            job.status === 'Completed'
                              ? fa.admin.reindex.noChunksCompletedLabel
                              : fa.admin.reindex.noChunksLabel;
                          const ariaMax = hasNoChunks ? 1 : progress.total;
                          const ariaNow = hasNoChunks
                            ? job.status === 'Completed'
                              ? 1
                              : 0
                            : progress.done;
                          const ariaLabel = hasNoChunks
                            ? fa.admin.reindex.noChunksProgressAriaLabel(
                                job.collectionName,
                                noChunksText,
                              )
                            : fa.admin.reindex.progressAriaLabel(
                                job.collectionName,
                                progress.done,
                                progress.total,
                              );

                          return (
                            <div className="space-y-1.5">
                              <div
                                className="h-2 w-full overflow-hidden rounded-full bg-subtle"
                                role="progressbar"
                                aria-valuemin={0}
                                aria-valuemax={ariaMax}
                                aria-valuenow={ariaNow}
                                aria-label={ariaLabel}
                              >
                                <div
                                  className={cn(
                                    'h-full rounded-full transition-all duration-300',
                                    barColor,
                                  )}
                                  style={{ width: `${progress.percent}%` }}
                                />
                              </div>
                              <div className="text-xs text-muted tabular-nums">
                                {hasNoChunks
                                  ? noChunksText
                                  : fa.admin.reindex.chunkProgress(
                                      progress.done,
                                      progress.total,
                                      progress.percent,
                                    )}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 text-start">
                        <bdi dir="ltr" className="font-mono text-xs text-fg">
                          {job.embeddingModel}
                        </bdi>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted whitespace-nowrap">
                        <bdi dir="ltr">{formatJalaliDateTime(job.createdAt)}</bdi>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted whitespace-nowrap">
                        {job.finishedAt ? (
                          <bdi dir="ltr">{formatJalaliDateTime(job.finishedAt)}</bdi>
                        ) : (
                          fa.admin.reindex.notFinished
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {job.errorMessage ? (
                          <details className="group">
                            <summary className="inline-flex cursor-pointer items-center gap-1 font-medium text-danger select-none">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{fa.admin.reindex.errorToggle}</span>
                            </summary>
                            <p className="m-0 mt-1.5 max-w-xs rounded-md border border-danger/30 bg-danger/10 p-2 text-start font-mono text-[11px] leading-relaxed text-danger break-words">
                              <bdi dir="ltr">{job.errorMessage}</bdi>
                            </p>
                          </details>
                        ) : (
                          <span className="text-muted">
                            {fa.admin.reindex.notFinished}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-subtle/30 px-4 py-3 text-xs text-muted">
              <span>{fa.common.pageOf(page, totalPages)}</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1 || isLoading}
                  onClick={() => onPageChange(page - 1)}
                >
                  <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{fa.common.previousPage}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages || isLoading}
                  onClick={() => onPageChange(page + 1)}
                >
                  <span>{fa.common.nextPage}</span>
                  <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={fa.admin.reindex.confirmTitle}
        description={
          selectedCollection
            ? fa.admin.reindex.confirmDescription(selectedCollection.name)
            : ''
        }
        confirmLabel={fa.admin.reindex.confirmButton}
        busyLabel={fa.admin.reindex.startingButton}
        variant="primary"
        isBusy={isStarting}
        onConfirm={handleConfirmReindex}
        onCancel={() => {
          if (!isStarting) {
            setConfirmOpen(false);
          }
        }}
      />
    </section>
  );
}
