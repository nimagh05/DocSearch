import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/errors';
import { collectionsApi, documentsApi, triggerPdfAction } from '../../api/endpoints';
import type {
  CollectionDto,
  CollectionMemberDto,
  DocumentDetailResponse,
  DocumentResponse,
  DocumentStatus,
} from '../../api/types';
import { fa } from '../../i18n/fa';
import { DOCUMENTS_PAGE_SIZE, isNonTerminal } from './collectionMeta';

export type ConfirmTarget =
  | { kind: 'collection' }
  | { kind: 'document'; doc: DocumentResponse }
  | { kind: 'member'; member: CollectionMemberDto };

const POLL_INTERVAL_MS = 1500;
const MAX_CONSECUTIVE_POLL_ERRORS = 3;

export function useCollectionDetailData(
  id: string | undefined,
  options: {
    showToast: (message: string, tone?: 'success' | 'info' | 'error') => void;
    onCollectionDeleted: () => void;
  },
) {
  const { showToast, onCollectionDeleted } = options;
  const [collection, setCollection] = useState<CollectionDto | null>(null);
  const [members, setMembers] = useState<CollectionMemberDto[]>([]);
  const [isLoadingCollection, setIsLoadingCollection] = useState(true);
  const [pageError, setPageError] = useState<unknown>(null);

  const [documents, setDocuments] = useState<DocumentResponse[]>([]);
  const [totalDocs, setTotalDocs] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | ''>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingDocs, setIsLoadingDocs] = useState(true);
  const [documentsError, setDocumentsError] = useState<unknown>(null);

  const [detailsById, setDetailsById] = useState<Record<string, DocumentDetailResponse>>({});
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [loadingDetailIds, setLoadingDetailIds] = useState<Record<string, boolean>>({});
  const [detailError, setDetailError] = useState<unknown>(null);

  const [pollingStopped, setPollingStopped] = useState(false);
  const [pollTrigger, setPollTrigger] = useState(0);
  const pollFailCountRef = useRef(0);
  const previousIdRef = useRef<string | undefined>(id);

  const [headerError, setHeaderError] = useState<unknown>(null);
  const [memberActionError, setMemberActionError] = useState<unknown>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [reprocessingDocId, setReprocessingDocId] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(null);

  useEffect(() => {
    if (previousIdRef.current !== id) {
      previousIdRef.current = id;
      setPage(1);
      setStatusFilter('');
      setSearchQuery('');
      setDetailsById({});
      setSelectedDocId(null);
      setDetailError(null);
      setPollingStopped(false);
      pollFailCountRef.current = 0;
    }
  }, [id]);

  const loadCollectionAndMembers = useCallback(
    async (signal?: AbortSignal) => {
      if (!id) return;
      setIsLoadingCollection(true);
      setPageError(null);
      try {
        const col = await collectionsApi.get(id, signal);
        setCollection(col);

        if (col.role === 'Owner') {
          const memberList = await collectionsApi.listMembers(id, signal);
          setMembers(memberList);
        } else {
          setMembers([]);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setPageError(err);
      } finally {
        if (!signal?.aborted) setIsLoadingCollection(false);
      }
    },
    [id],
  );

  const loadDocuments = useCallback(
    async (
      targetPage: number,
      targetStatus: DocumentStatus | '',
      targetQuery: string,
      signal?: AbortSignal,
    ) => {
      if (!id) return;
      setIsLoadingDocs(true);
      setDocumentsError(null);
      try {
        const docPage = await documentsApi.list(id, {
          page: targetPage,
          pageSize: DOCUMENTS_PAGE_SIZE,
          status: targetStatus,
          q: targetQuery,
          signal,
        });
        if (signal?.aborted) return;
        setDocuments(docPage.items);
        setTotalDocs(docPage.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setDocumentsError(err);
      } finally {
        if (!signal?.aborted) setIsLoadingDocs(false);
      }
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCollectionAndMembers(controller.signal);
    return () => controller.abort();
  }, [loadCollectionAndMembers]);

  useEffect(() => {
    const controller = new AbortController();
    void loadDocuments(page, statusFilter, searchQuery, controller.signal);
    return () => controller.abort();
  }, [page, statusFilter, searchQuery, loadDocuments]);

  // Fetch details for initially Failed rows so translated error hints show immediately.
  useEffect(() => {
    const failedWithoutDetails = documents.filter(
      (doc) => doc.status === 'Failed' && !detailsById[doc.id],
    );
    if (failedWithoutDetails.length === 0) return;

    const controller = new AbortController();
    let active = true;

    void Promise.allSettled(
      failedWithoutDetails.map((doc) => documentsApi.get(doc.id, controller.signal)),
    ).then((results) => {
      if (!active) return;
      const updates: Record<string, DocumentDetailResponse> = {};
      for (const result of results) {
        if (
          result.status === 'fulfilled' &&
          result.value &&
          typeof result.value === 'object' &&
          'id' in result.value
        ) {
          updates[result.value.id] = result.value;
        }
      }
      if (Object.keys(updates).length > 0) {
        setDetailsById((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [documents, detailsById]);

  const activePollIds = documents.filter((doc) => isNonTerminal(doc.status)).map((doc) => doc.id);
  const activePollKey = activePollIds.join(',');

  // Poll non-terminal Uploaded / Processing documents until they reach Ready or Failed.
  useEffect(() => {
    if (!activePollKey || pollingStopped) return;

    const idsToPoll = activePollKey.split(',').filter(Boolean);
    let cancelled = false;
    let timerId: number | undefined;
    const controller = new AbortController();

    const pollOnce = async () => {
      try {
        const results = await Promise.all(
          idsToPoll.map((docId) => documentsApi.get(docId, controller.signal)),
        );
        if (cancelled) return;

        pollFailCountRef.current = 0;

        const detailMap: Record<string, DocumentDetailResponse> = {};
        for (const detail of results) {
          if (detail && detail.id) {
            detailMap[detail.id] = detail;
          }
        }

        setDetailsById((prev) => ({ ...prev, ...detailMap }));
        setDocuments((prevDocs) =>
          prevDocs.map((doc) => {
            const detail = detailMap[doc.id];
            if (!detail) return doc;
            return { ...doc, status: detail.status, pageCount: detail.pageCount };
          }),
        );

        const stillRunning = results.some((detail) => detail && isNonTerminal(detail.status));
        if (stillRunning && !cancelled) {
          timerId = window.setTimeout(() => void pollOnce(), POLL_INTERVAL_MS);
        }
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.status === 403 || err.status === 404)
        ) {
          setPollingStopped(true);
          return;
        }
        pollFailCountRef.current += 1;
        if (pollFailCountRef.current >= MAX_CONSECUTIVE_POLL_ERRORS) {
          setPollingStopped(true);
          return;
        }
        if (!cancelled) {
          timerId = window.setTimeout(() => void pollOnce(), POLL_INTERVAL_MS);
        }
      }
    };

    timerId = window.setTimeout(() => void pollOnce(), POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      controller.abort();
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [activePollKey, pollingStopped, pollTrigger]);

  const resumePolling = useCallback(() => {
    pollFailCountRef.current = 0;
    setPollingStopped(false);
    setPollTrigger((n) => n + 1);
  }, []);

  const fetchDocumentDetail = useCallback(async (docId: string) => {
    setDetailError(null);
    setLoadingDetailIds((prev) => ({ ...prev, [docId]: true }));
    try {
      const detail = await documentsApi.get(docId);
      setDetailsById((prev) => ({ ...prev, [docId]: detail }));
    } catch (err) {
      setDetailError(err);
    } finally {
      setLoadingDetailIds((prev) => ({ ...prev, [docId]: false }));
    }
  }, []);

  const openDocumentDrawer = useCallback(
    (doc: DocumentResponse) => {
      setSelectedDocId(doc.id);
      setDetailError(null);
      if (!detailsById[doc.id]) {
        void fetchDocumentDetail(doc.id);
      }
    },
    [detailsById, fetchDocumentDetail],
  );

  const registerUploadedDocument = useCallback(
    (uploaded: DocumentResponse) => {
      resumePolling();
      setCollection((prev) =>
        prev ? { ...prev, documentCount: prev.documentCount + 1 } : prev,
      );
      const matchesStatus = !statusFilter || statusFilter === uploaded.status;
      const matchesQuery =
        !searchQuery ||
        uploaded.fileName.toLowerCase().includes(searchQuery.toLowerCase());
      if (matchesStatus && matchesQuery) {
        setTotalDocs((prev) => prev + 1);
      }
      if (page === 1 && matchesStatus && matchesQuery) {
        setDocuments((prev) => [uploaded, ...prev.filter((doc) => doc.id !== uploaded.id)]);
      }
    },
    [page, statusFilter, searchQuery, resumePolling],
  );

  const reloadAll = useCallback(() => {
    void loadCollectionAndMembers();
    void loadDocuments(page, statusFilter, searchQuery);
  }, [loadCollectionAndMembers, loadDocuments, page, statusFilter, searchQuery]);

  const handleStatusFilterChange = useCallback((nextStatus: DocumentStatus | '') => {
    setPage(1);
    setStatusFilter(nextStatus);
  }, []);

  const handleSearchChange = useCallback((nextQuery: string) => {
    setPage(1);
    setSearchQuery(nextQuery);
  }, []);

  const handleDownloadPdf = useCallback(async (doc: DocumentResponse, mode: 'open' | 'download') => {
    setDocumentsError(null);
    setDownloadingDocId(doc.id);
    try {
      const blob = await documentsApi.downloadFile(doc.id);
      triggerPdfAction(blob, doc.fileName, mode);
    } catch (err) {
      setDocumentsError(err);
    } finally {
      setDownloadingDocId(null);
    }
  }, []);

  const handleReprocess = useCallback(
    async (docId: string) => {
      setDocumentsError(null);
      setReprocessingDocId(docId);
      try {
        const updated = await documentsApi.reprocess(docId);
        resumePolling();
        setDocuments((prev) => prev.map((doc) => (doc.id === docId ? updated : doc)));
        setDetailsById((prev) => {
          const copy = { ...prev };
          delete copy[docId];
          return copy;
        });
        showToast(fa.collectionDetail.reprocessSuccess, 'info');
      } catch (err) {
        setDocumentsError(err);
      } finally {
        setReprocessingDocId(null);
      }
    },
    [resumePolling, showToast],
  );

  const executeDeleteDocument = useCallback(
    async (doc: DocumentResponse) => {
      setDocumentsError(null);
      setDeletingDocId(doc.id);
      try {
        await documentsApi.delete(doc.id);
        setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
        setTotalDocs((prev) => Math.max(0, prev - 1));
        setCollection((prev) =>
          prev ? { ...prev, documentCount: Math.max(0, prev.documentCount - 1) } : prev,
        );
        setSelectedDocId((prev) => (prev === doc.id ? null : prev));
        setConfirmTarget(null);
        showToast(fa.collectionDetail.deleteSuccess, 'success');
      } catch (err) {
        setConfirmTarget(null);
        setDocumentsError(err);
      } finally {
        setDeletingDocId(null);
      }
    },
    [showToast],
  );

  const executeDeleteCollection = useCallback(async () => {
    if (!collection) return;
    setHeaderError(null);
    setIsDeletingCollection(true);
    try {
      await collectionsApi.delete(collection.id);
      setConfirmTarget(null);
      showToast(fa.collections.deletedSuccess, 'success');
      onCollectionDeleted();
    } catch (err) {
      setConfirmTarget(null);
      setHeaderError(err);
      setIsDeletingCollection(false);
    }
  }, [collection, onCollectionDeleted, showToast]);

  const executeRemoveMember = useCallback(
    async (member: CollectionMemberDto) => {
      if (!id) return;
      setMemberActionError(null);
      setRemovingMemberId(member.userId);
      try {
        await collectionsApi.removeMember(id, member.userId);
        setMembers((prev) => prev.filter((item) => item.userId !== member.userId));
        setConfirmTarget(null);
        showToast(fa.collectionDetail.members.removedSuccess, 'success');
      } catch (err) {
        setConfirmTarget(null);
        setMemberActionError(err);
      } finally {
        setRemovingMemberId(null);
      }
    },
    [id, showToast],
  );

  const isConfirmBusy =
    isDeletingCollection || Boolean(deletingDocId) || Boolean(removingMemberId);

  const confirmCopy =
    confirmTarget?.kind === 'collection' && collection
      ? {
          title: fa.collections.confirmDeleteTitle,
          description: fa.collections.confirmDeleteCollection(collection.name),
          confirmLabel: fa.collections.deleteCollection,
          onConfirm: executeDeleteCollection,
        }
      : confirmTarget?.kind === 'document'
        ? {
            title: fa.collectionDetail.confirmDeleteDocumentTitle,
            description: fa.collectionDetail.confirmDeleteDocument(confirmTarget.doc.fileName),
            confirmLabel: fa.collectionDetail.deleteDocument,
            onConfirm: () => executeDeleteDocument(confirmTarget.doc),
          }
        : confirmTarget?.kind === 'member'
          ? {
              title: fa.collectionDetail.members.confirmRemoveTitle,
              description: fa.collectionDetail.members.confirmRemoveMember(
                confirmTarget.member.email,
              ),
              confirmLabel: fa.collectionDetail.members.removeButton,
              onConfirm: () => executeRemoveMember(confirmTarget.member),
            }
          : null;

  const selectedDocument = documents.find((doc) => doc.id === selectedDocId) ?? null;

  return {
    collection,
    setCollection,
    members,
    setMembers,
    isLoadingCollection,
    pageError,
    headerError,
    setHeaderError,
    memberActionError,
    setMemberActionError,
    documents,
    totalDocs,
    page,
    setPage,
    statusFilter,
    searchQuery,
    isLoadingDocs,
    documentsError,
    setDocumentsError,
    detailsById,
    setSelectedDocId,
    selectedDocument,
    loadingDetailIds,
    detailError,
    downloadingDocId,
    reprocessingDocId,
    deletingDocId,
    isDeletingCollection,
    removingMemberId,
    confirmTarget,
    setConfirmTarget,
    isConfirmBusy,
    confirmCopy,
    activePollCount: activePollIds.length,
    pollingStopped,
    resumePolling,
    fetchDocumentDetail,
    openDocumentDrawer,
    registerUploadedDocument,
    handleStatusFilterChange,
    handleSearchChange,
    handleDownloadPdf,
    handleReprocess,
    reloadAll,
  };
}
