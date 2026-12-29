import * as TabsPrimitive from '@radix-ui/react-tabs';
import { ArrowRight, FileText, Users } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorAlert } from '../components/ErrorAlert';
import { Layout } from '../components/Layout';
import { useToast } from '../components/Toast';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { Skeleton } from '../components/ui/Skeleton';
import { BatchFileDrop } from '../features/collections/BatchFileDrop';
import {
  PdfPreviewDrawer,
  type PdfPreviewTarget,
} from '../features/chat/PdfPreviewDrawer';
import { CollectionHeader } from '../features/collections/CollectionHeader';
import { DOCUMENTS_PAGE_SIZE } from '../features/collections/collectionMeta';
import { DocumentDetailDrawer } from '../features/collections/DocumentDetailDrawer';
import { DocumentsTable } from '../features/collections/DocumentsTable';
import { MembersPanel } from '../features/collections/MembersPanel';
import { useCollectionDetailData } from '../features/collections/useCollectionDetailData';
import { fa, formatPersianNumber } from '../i18n/fa';
import { cn } from '../lib/cn';

const tabTriggerClass = cn(
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-muted transition-colors',
  'hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
  'data-[state=active]:bg-surface data-[state=active]:text-fg data-[state=active]:shadow-sm',
);

export function CollectionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<'documents' | 'members'>('documents');
  const [previewTarget, setPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const onCollectionDeleted = useCallback(() => {
    navigate('/collections', { replace: true });
  }, [navigate]);

  const data = useCollectionDetailData(id, { showToast, onCollectionDeleted });

  const isAdmin = user?.roles.includes('Admin') ?? false;
  const canEdit = data.collection?.role === 'Editor' || data.collection?.role === 'Owner';
  const isOwner = data.collection?.role === 'Owner';

  const documentsWorkspace = (
    <div className="space-y-5">
      {canEdit && data.collection && (
        <BatchFileDrop
          collectionId={data.collection.id}
          onFileUploaded={data.registerUploadedDocument}
        />
      )}
      <DocumentsTable
        documents={data.documents}
        totalDocs={data.totalDocs}
        page={data.page}
        pageSize={DOCUMENTS_PAGE_SIZE}
        isLoading={data.isLoadingDocs}
        statusFilter={data.statusFilter}
        searchQuery={data.searchQuery}
        canEdit={canEdit}
        detailsById={data.detailsById}
        documentsError={data.documentsError}
        activePollingCount={data.activePollCount}
        pollingStopped={data.pollingStopped}
        downloadingDocId={data.downloadingDocId}
        reprocessingDocId={data.reprocessingDocId}
        deletingDocId={data.deletingDocId}
        onStatusFilterChange={data.handleStatusFilterChange}
        onSearchChange={data.handleSearchChange}
        onPageChange={data.setPage}
        onDismissError={() => data.setDocumentsError(null)}
        onResumePolling={data.resumePolling}
        onSelectDocument={data.openDocumentDrawer}
        onPreviewDocument={(doc) =>
          setPreviewTarget({
            documentId: doc.id,
            fileName: doc.fileName,
          })
        }
        onDownloadDocument={(doc, mode) => void data.handleDownloadPdf(doc, mode)}
        onReprocessDocument={(docId) => void data.handleReprocess(docId)}
        onRequestDeleteDocument={(doc) => data.setConfirmTarget({ kind: 'document', doc })}
      />
    </div>
  );

  return (
    <Layout>
      <div className="space-y-5">
        <Link
          to="/collections"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted no-underline transition-colors hover:bg-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{fa.collectionDetail.backToCollections}</span>
        </Link>

        {data.pageError !== null && (
          <ErrorAlert error={data.pageError} context="collection" onRetry={data.reloadAll} />
        )}

        {data.isLoadingCollection ? (
          <div role="status" aria-live="polite" aria-label={fa.common.loading} className="space-y-4">
            <span className="sr-only">{fa.common.loading}</span>
            <Card className="space-y-3 p-6" aria-hidden="true">
              <Skeleton className="h-7 w-1/3" />
              <Skeleton className="h-4 w-1/2" />
            </Card>
            <Card className="space-y-3 p-6" aria-hidden="true">
              <Skeleton className="h-5 w-1/4" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </Card>
          </div>
        ) : (
          data.collection && (
            <>
              <CollectionHeader
                collection={data.collection}
                isAdmin={isAdmin}
                isDeletingCollection={data.isDeletingCollection}
                externalError={data.headerError}
                onDismissExternalError={() => data.setHeaderError(null)}
                onCollectionUpdated={data.setCollection}
                onRequestDeleteCollection={() => data.setConfirmTarget({ kind: 'collection' })}
              />

              {isOwner ? (
                <TabsPrimitive.Root
                  dir="rtl"
                  value={activeTab}
                  onValueChange={(value) => setActiveTab(value as 'documents' | 'members')}
                  className="space-y-4"
                >
                  <TabsPrimitive.List
                    aria-label={fa.collectionDetail.tabs.label}
                    className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-subtle p-1"
                  >
                    <TabsPrimitive.Trigger value="documents" className={tabTriggerClass}>
                      <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{fa.collectionDetail.tabs.documents}</span>
                      <Badge variant="neutral">
                        {formatPersianNumber(data.collection.documentCount)}
                      </Badge>
                    </TabsPrimitive.Trigger>
                    <TabsPrimitive.Trigger value="members" className={tabTriggerClass}>
                      <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{fa.collectionDetail.tabs.members}</span>
                      <Badge variant="neutral">
                        {formatPersianNumber(data.members.length)}
                      </Badge>
                    </TabsPrimitive.Trigger>
                  </TabsPrimitive.List>

                  <TabsPrimitive.Content
                    value="documents"
                    forceMount
                    className="focus-visible:outline-none data-[state=inactive]:hidden"
                  >
                    {documentsWorkspace}
                  </TabsPrimitive.Content>
                  <TabsPrimitive.Content value="members" className="focus-visible:outline-none">
                    <MembersPanel
                      collectionId={data.collection.id}
                      members={data.members}
                      currentUserId={user?.id}
                      externalError={data.memberActionError}
                      removingMemberId={data.removingMemberId}
                      onDismissExternalError={() => data.setMemberActionError(null)}
                      onMembersChange={data.setMembers}
                      onRequestRemoveMember={(member) =>
                        data.setConfirmTarget({ kind: 'member', member })
                      }
                    />
                  </TabsPrimitive.Content>
                </TabsPrimitive.Root>
              ) : (
                documentsWorkspace
              )}
            </>
          )
        )}
      </div>

      <DocumentDetailDrawer
        doc={data.selectedDocument}
        detail={data.selectedDocument ? data.detailsById[data.selectedDocument.id] : undefined}
        isLoading={data.selectedDocument ? Boolean(data.loadingDetailIds[data.selectedDocument.id]) : false}
        error={data.detailError}
        canEdit={canEdit}
        downloadingDocId={data.downloadingDocId}
        reprocessingDocId={data.reprocessingDocId}
        deletingDocId={data.deletingDocId}
        onOpenChange={(open) => {
          if (!open) data.setSelectedDocId(null);
        }}
        onRetryLoad={(docId) => void data.fetchDocumentDetail(docId)}
        onDownload={(doc, mode) => void data.handleDownloadPdf(doc, mode)}
        onReprocess={(docId) => void data.handleReprocess(docId)}
        onRequestDelete={(doc) => {
          data.setSelectedDocId(null);
          data.setConfirmTarget({ kind: 'document', doc });
        }}
      />

      <PdfPreviewDrawer
        target={previewTarget}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewTarget(null);
          }
        }}
      />

      {data.confirmCopy && (
        <ConfirmDialog
          open={data.confirmTarget !== null}
          title={data.confirmCopy.title}
          description={data.confirmCopy.description}
          confirmLabel={data.confirmCopy.confirmLabel}
          variant="danger"
          isBusy={data.isConfirmBusy}
          onConfirm={data.confirmCopy.onConfirm}
          onCancel={() => {
            if (!data.isConfirmBusy) data.setConfirmTarget(null);
          }}
        />
      )}
    </Layout>
  );
}
