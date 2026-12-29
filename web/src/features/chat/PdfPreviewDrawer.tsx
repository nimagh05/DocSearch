import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  Quote,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { documentsApi, triggerPdfAction } from '../../api/endpoints';
import { ApiError } from '../../api/errors';
import { isAbortError } from '../../api/streamClient';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '../../components/ui/Drawer';
import { Skeleton } from '../../components/ui/Skeleton';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';

const MAX_CACHED_BLOBS = 5;
const MAX_CACHE_BYTES = 50 * 1024 * 1024;
const NEW_TAB_REVOKE_DELAY_MS = 60_000;

interface BlobCacheEntry {
  blob: Blob;
  sizeBytes: number;
}

export interface PdfPreviewTarget {
  documentId: string;
  fileName: string;
  page?: number | null;
  sectionTitle?: string | null;
  snippet?: string | null;
}

export interface PdfPreviewDrawerProps {
  target: PdfPreviewTarget | null;
  onOpenChange: (open: boolean) => void;
}

function normalizePage(page: number | null | undefined): number | null {
  if (typeof page !== 'number' || !Number.isFinite(page) || page <= 0) {
    return null;
  }
  return Math.floor(page);
}

const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-

function ensurePdfBlob(blob: Blob): Blob {
  if (blob.type === 'application/pdf') {
    return blob;
  }
  if (!blob.type || blob.type === 'application/octet-stream') {
    return new Blob([blob], { type: 'application/pdf' });
  }
  return blob;
}

async function validateAndNormalizePdfBlob(rawBlob: Blob): Promise<Blob> {
  if (rawBlob.size === 0) {
    throw new ApiError({
      status: 0,
      code: 'document.invalid_preview',
      detail: fa.pdfPreview.emptyPdfError,
    });
  }

  const slice = rawBlob.slice(0, PDF_MAGIC_BYTES.length);
  const buffer =
    typeof slice.arrayBuffer === 'function'
      ? await slice.arrayBuffer()
      : await new Response(slice).arrayBuffer();
  const header = new Uint8Array(buffer);
  const isPdf =
    header.length === PDF_MAGIC_BYTES.length &&
    PDF_MAGIC_BYTES.every((byte, idx) => header[idx] === byte);

  if (!isPdf) {
    throw new ApiError({
      status: 0,
      code: 'document.invalid_preview',
      detail: fa.pdfPreview.invalidPdfError,
    });
  }

  return ensurePdfBlob(rawBlob);
}

function getCachedBlob(cache: Map<string, BlobCacheEntry>, key: string): Blob | null {
  const entry = cache.get(key);
  if (!entry) {
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.blob;
}

function setCachedBlob(cache: Map<string, BlobCacheEntry>, key: string, blob: Blob): void {
  const sizeBytes = blob.size;
  if (sizeBytes > MAX_CACHE_BYTES) {
    return;
  }

  cache.delete(key);

  let totalBytes = 0;
  for (const entry of cache.values()) {
    totalBytes += entry.sizeBytes;
  }

  while (
    cache.size > 0 &&
    (cache.size >= MAX_CACHED_BLOBS || totalBytes + sizeBytes > MAX_CACHE_BYTES)
  ) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    const oldest = cache.get(oldestKey);
    if (oldest) {
      totalBytes -= oldest.sizeBytes;
    }
    cache.delete(oldestKey);
  }

  cache.set(key, { blob, sizeBytes });
}

function openPdfBlobInNewTab(blob: Blob, fileName: string, page: number | null): void {
  if (page === null) {
    triggerPdfAction(blob, fileName, 'open');
    return;
  }

  const url = URL.createObjectURL(blob);
  const opened = window.open(`${url}#page=${page}&view=FitH`, '_blank', 'noopener,noreferrer');
  if (!opened) {
    URL.revokeObjectURL(url);
    triggerPdfAction(blob, fileName, 'download');
    return;
  }

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, NEW_TAB_REVOKE_DELAY_MS);
}

export function PdfPreviewDrawer({ target, onOpenChange }: PdfPreviewDrawerProps) {
  const isOpen = target !== null;
  const documentId = target?.documentId ?? null;
  const validPage = normalizePage(target?.page);
  const sectionTitle = target?.sectionTitle?.trim() || null;
  const snippet = target?.snippet?.trim() || null;

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [snippetExpanded, setSnippetExpanded] = useState(true);
  const [fallbackBusy, setFallbackBusy] = useState<'open' | 'download' | null>(null);

  const blobCacheRef = useRef<Map<string, BlobCacheEntry>>(new Map());
  const activeBlobRef = useRef<Blob | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setSnippetExpanded(true);
  }, [documentId, validPage, snippet]);

  useEffect(() => {
    const cache = blobCacheRef.current;
    return () => {
      cache.clear();
    };
  }, []);

  useEffect(() => {
    const revokeActiveUrl = () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      activeBlobRef.current = null;
    };

    if (!isOpen || !documentId) {
      revokeActiveUrl();
      setBlobUrl(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    const cached = getCachedBlob(blobCacheRef.current, documentId);
    if (cached) {
      revokeActiveUrl();
      const nextUrl = URL.createObjectURL(cached);
      activeBlobRef.current = cached;
      activeObjectUrlRef.current = nextUrl;
      setBlobUrl(nextUrl);
      setError(null);
      setIsLoading(false);
      return () => {
        revokeActiveUrl();
      };
    }

    const controller = new AbortController();
    let cancelled = false;

    revokeActiveUrl();
    setBlobUrl(null);
    setError(null);
    setIsLoading(true);

    void documentsApi
      .downloadFile(documentId, { inline: true, signal: controller.signal })
      .then((rawBlob) => validateAndNormalizePdfBlob(rawBlob))
      .then((pdfBlob) => {
        if (cancelled || controller.signal.aborted) {
          return;
        }
        setCachedBlob(blobCacheRef.current, documentId, pdfBlob);
        revokeActiveUrl();
        const nextUrl = URL.createObjectURL(pdfBlob);
        activeBlobRef.current = pdfBlob;
        activeObjectUrlRef.current = nextUrl;
        setBlobUrl(nextUrl);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled || controller.signal.aborted || isAbortError(err)) {
          return;
        }
        setError(err);
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
      revokeActiveUrl();
    };
  }, [isOpen, documentId, retryNonce]);

  const iframeSrc = blobUrl
    ? validPage !== null
      ? `${blobUrl}#page=${validPage}&view=FitH`
      : `${blobUrl}#view=FitH`
    : null;

  const canActOnBlob = Boolean(!isLoading && blobUrl && activeBlobRef.current && target);

  const handleOpenInNewTab = () => {
    if (!target || !activeBlobRef.current) {
      return;
    }
    openPdfBlobInNewTab(activeBlobRef.current, target.fileName, validPage);
  };

  const handleDownload = () => {
    if (!target || !activeBlobRef.current) {
      return;
    }
    triggerPdfAction(activeBlobRef.current, target.fileName, 'download');
  };

  const handleFallbackAction = async (mode: 'open' | 'download') => {
    if (!target || fallbackBusy !== null) {
      return;
    }
    setFallbackBusy(mode);
    try {
      const rawBlob = await documentsApi.downloadFile(target.documentId, {
        inline: mode === 'open',
      });
      const pdfBlob = await validateAndNormalizePdfBlob(rawBlob);
      if (mode === 'open') {
        openPdfBlobInNewTab(pdfBlob, target.fileName, validPage);
      } else {
        triggerPdfAction(pdfBlob, target.fileName, 'download');
      }
    } catch (err) {
      if (!isAbortError(err)) {
        setError(err);
      }
    } finally {
      setFallbackBusy(null);
    }
  };

  return (
    <Drawer open={isOpen} onOpenChange={onOpenChange}>
      <DrawerContent
        side="end"
        size="xl"
        className="w-full max-w-none p-0 lg:w-1/2 lg:max-w-[50vw]"
      >
        <DrawerHeader className="gap-2.5 p-4 pe-14 sm:p-5 sm:pe-14">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"
            >
              <FileText className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-0.5">
              <DrawerTitle className="break-words text-sm sm:text-base">
                {target ? <bdi>{target.fileName}</bdi> : fa.pdfPreview.title}
              </DrawerTitle>
              <DrawerDescription className="text-xs">
                {fa.pdfPreview.description}
              </DrawerDescription>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {validPage !== null && (
                <Badge variant="primary">{fa.pdfPreview.pageBadge(validPage)}</Badge>
              )}
              {sectionTitle && (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-border bg-subtle/70 px-2 py-0.5 text-xs text-muted">
                  <span className="shrink-0">{fa.pdfPreview.sectionLabel}</span>
                  <bdi className="truncate text-fg">{sectionTitle}</bdi>
                </span>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!canActOnBlob}
                onClick={handleOpenInNewTab}
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fa.pdfPreview.openInNewTab}</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!canActOnBlob}
                onClick={handleDownload}
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fa.pdfPreview.downloadPdf}</span>
              </Button>
            </div>
          </div>
        </DrawerHeader>

        {snippet && (
          <div className="shrink-0 border-b border-border bg-subtle/45 px-4 py-2.5 sm:px-5">
            <button
              type="button"
              aria-expanded={snippetExpanded}
              aria-label={snippetExpanded ? fa.pdfPreview.snippetHide : fa.pdfPreview.snippetShow}
              onClick={() => setSnippetExpanded((prev) => !prev)}
              className={cn(
                'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border-0 bg-transparent p-0 text-start text-xs font-semibold text-fg transition-colors',
                'hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <Quote className="h-3.5 w-3.5 shrink-0 text-brand-accent" aria-hidden="true" />
                <span>
                  {snippetExpanded
                    ? fa.pdfPreview.snippetHeading
                    : fa.pdfPreview.snippetShow}
                </span>
              </span>
              {snippetExpanded ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              )}
            </button>

            {snippetExpanded && (
              <p
                data-pdf-preview-snippet="true"
                dir="auto"
                className="m-0 mt-2 max-h-28 overflow-y-auto rounded-lg border border-border/80 bg-surface px-3 py-2 text-xs leading-relaxed text-fg/90"
              >
                {snippet}
              </p>
            )}
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col bg-subtle/30">
          {isLoading ? (
            <div
              role="status"
              aria-live="polite"
              aria-label={fa.pdfPreview.loading}
              className="flex flex-1 flex-col gap-4 p-5"
            >
              <p className="m-0 text-xs font-medium text-muted">{fa.pdfPreview.loading}</p>
              <Skeleton className="h-6 w-2/5 rounded-md" />
              <Skeleton className="min-h-64 w-full flex-1 rounded-xl" />
            </div>
          ) : error !== null ? (
            <div className="flex flex-1 items-start justify-center p-5">
              <div className="w-full max-w-xl space-y-3">
                <ErrorAlert
                  error={error}
                  context="document"
                  onRetry={() => setRetryNonce((prev) => prev + 1)}
                />
                {target && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={fallbackBusy !== null}
                      isLoading={fallbackBusy === 'open'}
                      onClick={() => void handleFallbackAction('open')}
                    >
                      {fallbackBusy !== 'open' && (
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{fa.pdfPreview.openInNewTab}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={fallbackBusy !== null}
                      isLoading={fallbackBusy === 'download'}
                      onClick={() => void handleFallbackAction('download')}
                    >
                      {fallbackBusy !== 'download' && (
                        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{fa.pdfPreview.downloadPdf}</span>
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            iframeSrc &&
            target && (
              <iframe
                key={`${target.documentId}-${validPage ?? 0}`}
                src={iframeSrc}
                title={fa.pdfPreview.iframeTitle(target.fileName, validPage)}
                className="h-full w-full flex-1 border-0 bg-subtle"
              />
            )
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
