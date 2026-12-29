import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  LoaderCircle,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { documentsApi } from '../../api/endpoints';
import { getFriendlyErrorMessage } from '../../api/errors';
import type { DocumentResponse } from '../../api/types';
import { useToast } from '../../components/Toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { fa, formatPersianNumber } from '../../i18n/fa';
import { cn } from '../../lib/cn';
import { formatBytes } from './collectionMeta';

type QueueItemStatus = 'pending' | 'uploading' | 'success' | 'error';

interface UploadQueueItem {
  id: string;
  file: File;
  status: QueueItemStatus;
  progress: number;
  errorMessage?: string;
}

export interface BatchFileDropProps {
  collectionId: string;
  disabled?: boolean;
  maxSizeMb?: number;
  onFileUploaded: (doc: DocumentResponse) => void;
}

function validateFile(file: File, maxSizeMb: number): string | null {
  if (!file.name.toLowerCase().endsWith('.pdf')) {
    return fa.collectionDetail.invalidFileType;
  }
  if (file.size <= 0) {
    return fa.collectionDetail.emptyFileError;
  }
  const maxBytes = maxSizeMb * 1024 * 1024;
  if (file.size > maxBytes) {
    return fa.collectionDetail.fileTooLargeClient(maxSizeMb);
  }
  return null;
}

export function BatchFileDrop({
  collectionId,
  disabled = false,
  maxSizeMb = 50,
  onFileUploaded,
}: BatchFileDropProps) {
  const { showToast } = useToast();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const nextItemIdRef = useRef(1);
  const pendingRef = useRef<Array<{ id: string; file: File }>>([]);
  const processingRef = useRef(false);
  const mountedRef = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);
  const onFileUploadedRef = useRef(onFileUploaded);

  const [isDragging, setIsDragging] = useState(false);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);

  useEffect(() => {
    onFileUploadedRef.current = onFileUploaded;
  }, [onFileUploaded]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pendingRef.current = [];
      abortControllerRef.current?.abort();
    };
  }, []);

  const updateItem = useCallback((itemId: string, patch: Partial<UploadQueueItem>) => {
    if (!mountedRef.current) return;
    setQueue((prev) => prev.map((item) => (item.id === itemId ? { ...item, ...patch } : item)));
  }, []);

  const processQueue = useCallback(async () => {
    if (processingRef.current) {
      return;
    }
    processingRef.current = true;

    try {
      while (pendingRef.current.length > 0 && mountedRef.current) {
        const current = pendingRef.current.shift();
        if (!current) continue;

        const controller = new AbortController();
        abortControllerRef.current = controller;
        updateItem(current.id, { status: 'uploading', progress: 0, errorMessage: undefined });

        try {
          const uploaded = await documentsApi.upload(collectionId, current.file, {
            signal: controller.signal,
            onProgress: (percent) => {
              updateItem(current.id, { progress: percent });
            },
          });

          if (!mountedRef.current) {
            return;
          }

          updateItem(current.id, { status: 'success', progress: 100 });
          onFileUploadedRef.current(uploaded);
          showToast(fa.collectionDetail.uploadSuccess, 'success');
        } catch (err) {
          if (!mountedRef.current || (err instanceof DOMException && err.name === 'AbortError')) {
            return;
          }
          updateItem(current.id, {
            status: 'error',
            errorMessage: getFriendlyErrorMessage(err, 'upload'),
          });
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
        }
      }
    } finally {
      processingRef.current = false;
    }
  }, [collectionId, showToast, updateItem]);

  const enqueueFiles = useCallback(
    (files: File[]) => {
      if (disabled || files.length === 0) {
        return;
      }

      const additions: UploadQueueItem[] = [];
      let hasValid = false;

      for (const file of files) {
        const itemId = `upload-${nextItemIdRef.current++}`;
        const validationError = validateFile(file, maxSizeMb);
        if (validationError) {
          additions.push({
            id: itemId,
            file,
            status: 'error',
            progress: 0,
            errorMessage: validationError,
          });
        } else {
          hasValid = true;
          additions.push({
            id: itemId,
            file,
            status: 'pending',
            progress: 0,
          });
          pendingRef.current.push({ id: itemId, file });
        }
      }

      setQueue((prev) => [...additions, ...prev]);

      if (hasValid) {
        void processQueue();
      }
    },
    [disabled, maxSizeMb, processQueue],
  );

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files ? Array.from(event.target.files) : [];
    enqueueFiles(selected);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const related = event.relatedTarget;
    if (related instanceof Node && event.currentTarget.contains(related)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (disabled) {
      return;
    }
    const dropped = event.dataTransfer.files ? Array.from(event.dataTransfer.files) : [];
    enqueueFiles(dropped);
  };

  const handleRemoveItem = (itemId: string) => {
    pendingRef.current = pendingRef.current.filter((entry) => entry.id !== itemId);
    setQueue((prev) => prev.filter((item) => item.id !== itemId));
  };

  const handleClearCompleted = () => {
    setQueue((prev) => prev.filter((item) => item.status === 'pending' || item.status === 'uploading'));
  };

  const queueStats = useMemo(() => {
    let succeeded = 0;
    let failed = 0;
    for (const item of queue) {
      if (item.status === 'success') succeeded += 1;
      if (item.status === 'error') failed += 1;
    }
    return { succeeded, failed, finished: succeeded + failed, total: queue.length };
  }, [queue]);

  return (
    <Card
      aria-label={fa.collectionDetail.uploadSectionTitle}
      role="region"
      className="space-y-4 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-base font-semibold text-fg">
          {fa.collectionDetail.uploadSectionTitle}
        </h2>
        {queueStats.total > 0 && (
          <Badge variant={queueStats.failed > 0 ? 'warning' : 'primary'}>
            {fa.collectionDetail.uploadQueue.summary(
              queueStats.succeeded,
              queueStats.failed,
              queueStats.total,
            )}
          </Badge>
        )}
      </div>

      <div
        data-dragging={isDragging ? 'true' : 'false'}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors',
          isDragging
            ? 'border-brand bg-brand/5'
            : 'border-border bg-subtle/40 hover:border-brand/50 hover:bg-subtle/70',
          disabled && 'opacity-60',
        )}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          multiple
          accept=".pdf,application/pdf"
          className="sr-only"
          disabled={disabled}
          onChange={handleInputChange}
        />

        <span
          aria-hidden="true"
          className={cn(
            'mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl border transition-colors',
            isDragging
              ? 'border-brand/30 bg-brand/15 text-brand'
              : 'border-border bg-surface text-brand',
          )}
        >
          <UploadCloud className="h-6 w-6" />
        </span>

        <p className="m-0 text-sm font-semibold text-fg">
          {fa.collectionDetail.dropTitleMultiple}
        </p>
        <p className="m-0 mt-1 text-xs leading-relaxed text-muted">
          {fa.collectionDetail.dropSubtitleMultiple}
        </p>

        <Button
          type="button"
          className="mt-4"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{fa.collectionDetail.selectFilesButton}</span>
        </Button>
      </div>

      {queue.length > 0 && (
        <div className="space-y-3" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold text-fg">
              {fa.collectionDetail.uploadQueue.title}
            </h3>
            {queueStats.finished > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={handleClearCompleted}>
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fa.collectionDetail.uploadQueue.clearCompleted}</span>
              </Button>
            )}
          </div>

          <ul className="m-0 list-none space-y-2 p-0">
            {queue.map((item) => (
              <li
                key={item.id}
                className={cn(
                  'rounded-lg border p-3 transition-colors',
                  item.status === 'error'
                    ? 'border-danger/30 bg-danger/5'
                    : item.status === 'success'
                      ? 'border-emerald-600/25 bg-emerald-500/5 dark:border-emerald-400/25'
                      : 'border-border bg-surface',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span className="mt-0.5 shrink-0" aria-hidden="true">
                      {item.status === 'uploading' && (
                        <LoaderCircle className="h-4 w-4 animate-spin text-brand motion-reduce:animate-none" />
                      )}
                      {item.status === 'pending' && <Clock className="h-4 w-4 text-muted" />}
                      {item.status === 'success' && (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      )}
                      {item.status === 'error' && <AlertCircle className="h-4 w-4 text-danger" />}
                    </span>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                        <span className="min-w-0 truncate text-sm font-medium text-fg">
                          <bdi>{item.file.name}</bdi>
                        </span>
                        <span className="text-xs text-muted">
                          <bdi dir="ltr">{formatBytes(item.file.size)}</bdi>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {item.status === 'pending' && (
                          <span className="text-muted">
                            {fa.collectionDetail.uploadQueue.pending}
                          </span>
                        )}
                        {item.status === 'uploading' && (
                          <span className="font-medium text-brand">
                            {fa.collectionDetail.uploadQueue.uploading(item.progress)}
                          </span>
                        )}
                        {item.status === 'success' && (
                          <span className="font-medium text-emerald-700 dark:text-emerald-300">
                            {fa.collectionDetail.uploadQueue.success}
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="font-medium text-danger" role="alert">
                            {item.errorMessage ?? fa.collectionDetail.uploadQueue.error}
                          </span>
                        )}
                      </div>

                      {item.status === 'uploading' && (
                        <div
                          role="progressbar"
                          aria-label={fa.collectionDetail.uploadQueue.progressAriaLabel(
                            item.file.name,
                          )}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={item.progress}
                          className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-subtle"
                        >
                          <div
                            className="h-full rounded-full bg-brand transition-all duration-150"
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                      )}

                      {item.status === 'success' && (
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-emerald-500/20">
                          <div className="h-full w-full rounded-full bg-emerald-600 dark:bg-emerald-400" />
                        </div>
                      )}
                    </div>
                  </div>

                  {item.status !== 'uploading' && (
                    <button
                      type="button"
                      aria-label={fa.collectionDetail.uploadQueue.removeItem(item.file.name)}
                      onClick={() => handleRemoveItem(item.id)}
                      className={cn(
                        'inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors',
                        'hover:bg-subtle hover:text-fg',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                      )}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <span className="sr-only">
            {formatPersianNumber(queueStats.succeeded)} / {formatPersianNumber(queueStats.total)}
          </span>
        </div>
      )}
    </Card>
  );
}
