import {
  AlertTriangle,
  CalendarClock,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  Layers,
  RefreshCw,
  ScanText,
  Trash2,
} from 'lucide-react';
import { translateDocumentError } from '../../api/errors';
import type { DocumentDetailResponse, DocumentResponse } from '../../api/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '../../components/ui/Drawer';
import { Skeleton } from '../../components/ui/Skeleton';
import { fa, formatPersianNumber } from '../../i18n/fa';
import {
  DOC_STATUS_BADGE_VARIANT,
  formatBytes,
  formatJalaliDate,
  formatJalaliDateTime,
} from './collectionMeta';

export interface DocumentDetailDrawerProps {
  doc: DocumentResponse | null;
  detail: DocumentDetailResponse | undefined;
  isLoading: boolean;
  error: unknown;
  canEdit: boolean;
  downloadingDocId: string | null;
  reprocessingDocId: string | null;
  deletingDocId: string | null;
  onOpenChange: (open: boolean) => void;
  onRetryLoad: (docId: string) => void;
  onDownload: (doc: DocumentResponse, mode: 'open' | 'download') => void;
  onReprocess: (docId: string) => void;
  onRequestDelete: (doc: DocumentResponse) => void;
}

export function DocumentDetailDrawer({
  doc,
  detail,
  isLoading,
  error,
  canEdit,
  downloadingDocId,
  reprocessingDocId,
  deletingDocId,
  onOpenChange,
  onRetryLoad,
  onDownload,
  onReprocess,
  onRequestDelete,
}: DocumentDetailDrawerProps) {
  const effectiveStatus = detail?.status ?? doc?.status;
  const effectivePageCount = detail?.pageCount ?? doc?.pageCount ?? null;
  const translatedError =
    doc && (effectiveStatus === 'Failed' || detail?.errorMessage)
      ? translateDocumentError(detail?.errorMessage)
      : null;

  return (
    <Drawer open={doc !== null} onOpenChange={onOpenChange}>
      <DrawerContent side="end" size="lg">
        <DrawerHeader>
          <DrawerTitle className="break-words">
            {doc ? <bdi>{doc.fileName}</bdi> : fa.collectionDetail.drawer.title}
          </DrawerTitle>
          <DrawerDescription>
            {fa.collectionDetail.drawer.description}
          </DrawerDescription>
          {doc && effectiveStatus && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Badge
                variant={DOC_STATUS_BADGE_VARIANT[effectiveStatus]}
                dot={effectiveStatus === 'Processing'}
                pulse={effectiveStatus === 'Processing'}
              >
                {fa.documentStatuses[effectiveStatus]}
              </Badge>
              <span className="inline-flex items-center gap-1 text-xs text-muted">
                <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <bdi dir="ltr">{formatBytes(doc.sizeBytes)}</bdi>
              </span>
              <span className="text-xs text-muted">
                <span className="sr-only">{fa.collectionDetail.drawer.uploadedAt}</span>
                <bdi dir="ltr">{formatJalaliDate(doc.createdAt)}</bdi>
              </span>
            </div>
          )}
        </DrawerHeader>

        <DrawerBody className="space-y-5">
          {error !== null && doc && (
            <ErrorAlert
              error={error}
              context="document"
              onRetry={() => onRetryLoad(doc.id)}
            />
          )}

          {isLoading && !detail ? (
            <div
              role="status"
              aria-live="polite"
              aria-label={fa.collectionDetail.detailFields.loading}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            >
              <span className="sr-only">{fa.collectionDetail.detailFields.loading}</span>
              {Array.from({ length: 4 }, (_, index) => (
                <div
                  key={index}
                  className="space-y-2 rounded-xl border border-border bg-subtle/40 p-4"
                >
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-6 w-16" />
                </div>
              ))}
            </div>
          ) : (
            doc && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-subtle/40 p-4">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                      <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{fa.collectionDetail.drawer.pages}</span>
                    </div>
                    <p className="m-0 mt-2 text-lg font-semibold text-fg">
                      <bdi dir="ltr">
                        {effectivePageCount !== null
                          ? formatPersianNumber(effectivePageCount)
                          : '—'}
                      </bdi>
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-subtle/40 p-4">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                      <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{fa.collectionDetail.detailFields.chunks}</span>
                    </div>
                    <p className="m-0 mt-2 text-lg font-semibold text-fg">
                      <bdi dir="ltr">
                        {detail ? formatPersianNumber(detail.chunkCount) : '—'}
                      </bdi>
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-subtle/40 p-4">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                      <ScanText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {fa.collectionDetail.detailFields.ocrPagesPrefix}{' '}
                        <bdi dir="ltr">{fa.collectionDetail.detailFields.ocrAcronym}</bdi>
                      </span>
                    </div>
                    <p className="m-0 mt-2 text-sm font-semibold text-fg">
                      {detail?.ocrPages && detail.ocrPages.length > 0 ? (
                        <bdi>
                          {formatPersianNumber(detail.ocrPages.length)} (
                          {detail.ocrPages.map((p) => formatPersianNumber(p)).join('، ')})
                        </bdi>
                      ) : (
                        fa.collectionDetail.detailFields.none
                      )}
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-subtle/40 p-4">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                      <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{fa.collectionDetail.detailFields.processedAt}</span>
                    </div>
                    <p className="m-0 mt-2 text-sm font-semibold text-fg">
                      {detail?.processedAt ? (
                        <bdi dir="ltr">{formatJalaliDateTime(detail.processedAt)}</bdi>
                      ) : (
                        '—'
                      )}
                    </p>
                  </div>
                </div>

                {translatedError && (
                  <div
                    role="alert"
                    className="space-y-2.5 rounded-xl border border-danger/30 bg-danger/5 p-4"
                  >
                    <div className="flex items-center gap-2 text-sm font-semibold text-danger">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{translatedError.title}</span>
                    </div>
                    <p className="m-0 text-sm leading-relaxed text-fg">
                      {translatedError.guidance}
                    </p>
                    {translatedError.technicalDetail && (
                      <details className="pt-1 text-xs">
                        <summary className="cursor-pointer font-medium text-muted hover:text-fg">
                          {fa.collectionDetail.detailFields.technicalDetailToggle}
                        </summary>
                        <pre
                          dir="ltr"
                          className="mt-2 overflow-x-auto rounded-lg border border-border bg-surface p-2.5 font-mono text-xs whitespace-pre-wrap text-fg"
                        >
                          {translatedError.technicalDetail}
                        </pre>
                      </details>
                    )}
                  </div>
                )}
              </>
            )
          )}
        </DrawerBody>

        {doc && (
          <DrawerFooter className="flex-wrap justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={downloadingDocId === doc.id}
                onClick={() => onDownload(doc, 'open')}
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {downloadingDocId === doc.id
                    ? fa.collectionDetail.openingPdf
                    : fa.collectionDetail.openPdf}
                </span>
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={downloadingDocId === doc.id}
                onClick={() => onDownload(doc, 'download')}
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fa.collectionDetail.downloadPdf}</span>
              </Button>

              {canEdit && effectiveStatus !== 'Processing' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={reprocessingDocId === doc.id}
                  onClick={() => onReprocess(doc.id)}
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {reprocessingDocId === doc.id
                      ? fa.collectionDetail.reprocessing
                      : fa.collectionDetail.reprocess}
                  </span>
                </Button>
              )}
            </div>

            {canEdit && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={deletingDocId === doc.id}
                onClick={() => onRequestDelete(doc)}
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {deletingDocId === doc.id
                    ? fa.common.deleting
                    : fa.collectionDetail.deleteDocument}
                </span>
              </Button>
            )}
          </DrawerFooter>
        )}
      </DrawerContent>
    </Drawer>
  );
}
