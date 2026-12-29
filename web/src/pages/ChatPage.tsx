import { ArrowDown, PanelRightOpen, Plus, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  collectionsApi,
  conversationsApi,
  documentsApi,
  triggerPdfAction,
} from '../api/endpoints';
import { ApiError } from '../api/errors';
import { isAbortError, streamAsk } from '../api/streamClient';
import type {
  CollectionDto,
  ConversationSummaryDto,
  SourceCitationDto,
} from '../api/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorAlert } from '../components/ErrorAlert';
import { Layout } from '../components/Layout';
import { useToast } from '../components/Toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '../components/ui/Drawer';
import { Skeleton } from '../components/ui/Skeleton';
import { ChatComposer } from '../features/chat/ChatComposer';
import { ChatMessage, type ChatMessageItem } from '../features/chat/ChatMessage';
import { ChatSidebar } from '../features/chat/ChatSidebar';
import { StarterPrompts } from '../features/chat/StarterPrompts';
import { fa } from '../i18n/fa';

const NEAR_BOTTOM_THRESHOLD_PX = 120;

export function ChatPage() {
  const [searchParams] = useSearchParams();
  const initialCollectionIdParam = searchParams.get('collectionId');
  const { showToast } = useToast();

  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [selectedCollectionIds, setSelectedCollectionIds] = useState<string[]>([]);
  const [conversations, setConversations] = useState<ConversationSummaryDto[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);

  const [question, setQuestion] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [initLoading, setInitLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [pdfError, setPdfError] = useState<unknown>(null);

  const [activeCitation, setActiveCitation] = useState<{
    messageId: string;
    index: number;
  } | null>(null);
  const [downloadingSourceKey, setDownloadingSourceKey] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [confirmDeleteConv, setConfirmDeleteConv] = useState<ConversationSummaryDto | null>(null);
  const [isDeletingConv, setIsDeletingConv] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isNearBottomRef = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);
  const streamRunIdRef = useRef(0);
  const msgSeqRef = useRef(0);

  const nextLocalId = (prefix: string) => {
    msgSeqRef.current += 1;
    return `${prefix}-${Date.now()}-${msgSeqRef.current}`;
  };

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ top: el.scrollHeight, behavior });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
  }, []);

  const handleThreadScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
    isNearBottomRef.current = nearBottom;
    setShowJumpToLatest(!nearBottom && messages.length > 0);
  }, [messages.length]);

  useEffect(() => {
    if (messages.length === 0) {
      setShowJumpToLatest(false);
      isNearBottomRef.current = true;
      return;
    }
    if (isNearBottomRef.current) {
      scrollToBottom(isStreaming ? 'auto' : 'smooth');
    }
  }, [messages, isStreaming, scrollToBottom]);

  const cancelActiveStream = useCallback(() => {
    streamRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
  }, []);

  useEffect(() => {
    return () => {
      streamRunIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const loadInitial = useCallback(
    async (signal?: AbortSignal) => {
      setInitLoading(true);
      setError(null);
      try {
        const [colPage, convList] = await Promise.all([
          collectionsApi.list(1, 100, signal),
          conversationsApi.list(1, 50, signal),
        ]);

        setCollections(colPage.items);
        setConversations(convList);

        setSelectedCollectionIds((prev) => {
          if (
            initialCollectionIdParam &&
            colPage.items.some((c) => c.id === initialCollectionIdParam)
          ) {
            return [initialCollectionIdParam];
          }
          if (prev.length > 0) {
            return prev.filter((cid) => colPage.items.some((c) => c.id === cid));
          }
          return colPage.items.length > 0 ? [colPage.items[0].id] : [];
        });
      } catch (err) {
        if (isAbortError(err)) {
          return;
        }
        setError(err);
      } finally {
        setInitLoading(false);
      }
    },
    [initialCollectionIdParam],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadInitial(controller.signal);
    return () => controller.abort();
  }, [loadInitial]);

  const selectedCollections = useMemo(
    () =>
      selectedCollectionIds
        .map((id) => collections.find((col) => col.id === id))
        .filter((col): col is CollectionDto => Boolean(col)),
    [collections, selectedCollectionIds],
  );

  const activeConversationTitle = useMemo(() => {
    if (!activeConversationId) {
      return fa.chat.pageTitle;
    }
    const found = conversations.find((conv) => conv.id === activeConversationId);
    return found?.title || fa.chat.newConversation;
  }, [activeConversationId, conversations]);

  const toggleCollection = (collectionId: string) => {
    setValidationError(null);
    setSelectedCollectionIds((prev) =>
      prev.includes(collectionId)
        ? prev.filter((id) => id !== collectionId)
        : prev.length < 20
          ? [...prev, collectionId]
          : prev,
    );
  };

  const removeCollection = (collectionId: string) => {
    setValidationError(null);
    setSelectedCollectionIds((prev) => prev.filter((id) => id !== collectionId));
  };

  const handleSelectAllCollections = () => {
    setValidationError(null);
    setSelectedCollectionIds(collections.slice(0, 20).map((c) => c.id));
  };

  const handleClearCollections = () => {
    setSelectedCollectionIds([]);
  };

  const handleSelectConversation = async (conversationId: string) => {
    cancelActiveStream();
    setError(null);
    setPdfError(null);
    setActiveCitation(null);
    setActiveConversationId(conversationId);
    setMessagesLoading(true);
    isNearBottomRef.current = true;

    try {
      const loaded = await conversationsApi.getMessages(conversationId);
      setMessages(
        loaded.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          notFound: m.notFound,
          degraded: m.degraded,
          sources: m.sources ?? [],
          status: 'complete',
        })),
      );
    } catch (err) {
      setError(err);
    } finally {
      setMessagesLoading(false);
    }
  };

  const handleRenameConversation = async (conversationId: string, newTitle: string) => {
    setError(null);
    try {
      const updated = await conversationsApi.rename(conversationId, newTitle);
      setConversations((prev) =>
        prev.map((conv) => (conv.id === conversationId ? updated : conv)),
      );
      showToast(fa.chat.conversationRenamedSuccess, 'success');
    } catch (err) {
      setError(err);
      throw err;
    }
  };

  const executeDeleteConversation = async () => {
    if (!confirmDeleteConv) return;
    const targetId = confirmDeleteConv.id;
    setError(null);
    setIsDeletingConv(true);
    try {
      await conversationsApi.delete(targetId);
      setConversations((prev) => prev.filter((c) => c.id !== targetId));
      if (activeConversationId === targetId) {
        cancelActiveStream();
        setActiveConversationId(null);
        setMessages([]);
        setActiveCitation(null);
      }
      setConfirmDeleteConv(null);
      showToast(fa.chat.conversationDeletedSuccess, 'success');
    } catch (err) {
      setConfirmDeleteConv(null);
      setError(err);
    } finally {
      setIsDeletingConv(false);
    }
  };

  const handleNewConversation = () => {
    cancelActiveStream();
    setActiveConversationId(null);
    setMessages([]);
    setActiveCitation(null);
    setError(null);
    setPdfError(null);
    setValidationError(null);
    setShowJumpToLatest(false);
    isNearBottomRef.current = true;
    composerTextareaRef.current?.focus();
  };

  const handleSelectStarterPrompt = (prompt: string) => {
    setValidationError(null);
    setQuestion(prompt);
    composerTextareaRef.current?.focus();
  };

  const handleCopyAnswer = async (msg: ChatMessageItem) => {
    if (!msg.content) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(msg.content);
      }
      setCopiedMessageId(msg.id);
      showToast(fa.chat.answerCopiedToast, 'success');
      window.setTimeout(() => {
        setCopiedMessageId((prev) => (prev === msg.id ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const submitQuestion = async () => {
    const trimmed = question.trim();
    if (trimmed.length < 3 || trimmed.length > 2000) {
      setValidationError(fa.chat.validation.questionLength);
      return;
    }

    if (selectedCollectionIds.length === 0) {
      setValidationError(fa.chat.validation.noCollectionsSelected);
      return;
    }

    if (selectedCollectionIds.length > 20) {
      setValidationError(fa.chat.validation.tooManyCollections);
      return;
    }

    abortControllerRef.current?.abort();
    const runId = ++streamRunIdRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setValidationError(null);
    setError(null);
    setPdfError(null);
    setActiveCitation(null);
    setIsStreaming(true);
    isNearBottomRef.current = true;

    const userMsgId = nextLocalId('user');
    const assistantMsgId = nextLocalId('assistant');

    setMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        role: 'user',
        content: trimmed,
        notFound: false,
        degraded: false,
        sources: [],
        status: 'complete',
      },
      {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        notFound: false,
        degraded: false,
        sources: [],
        status: 'streaming',
      },
    ]);
    setQuestion('');

    let receivedAnyEvent = false;
    let finalized = false;

    const updateAssistantMessage = (updater: (msg: ChatMessageItem) => ChatMessageItem) => {
      setMessages((prev) => prev.map((msg) => (msg.id === assistantMsgId ? updater(msg) : msg)));
    };

    try {
      await streamAsk(
        {
          question: trimmed,
          collectionIds: selectedCollectionIds,
          conversationId: activeConversationId,
        },
        {
          signal: controller.signal,
          onMeta: (meta) => {
            if (streamRunIdRef.current !== runId) return;
            receivedAnyEvent = true;
            updateAssistantMessage((msg) => ({
              ...msg,
              sources: meta.sources ?? [],
            }));
          },
          onDelta: (delta) => {
            if (streamRunIdRef.current !== runId) return;
            receivedAnyEvent = true;
            updateAssistantMessage((msg) => ({
              ...msg,
              content: msg.content + delta.text,
            }));
          },
          onDone: (done) => {
            if (streamRunIdRef.current !== runId) return;
            receivedAnyEvent = true;
            finalized = true;

            if (done.conversationId) {
              const convId = done.conversationId;
              setActiveConversationId(convId);
              setConversations((prev) => {
                if (prev.some((c) => c.id === convId)) {
                  return prev;
                }
                return [
                  {
                    id: convId,
                    title: trimmed.slice(0, 60),
                    createdAt: new Date().toISOString(),
                  },
                  ...prev,
                ];
              });
            }

            updateAssistantMessage((msg) => ({
              ...msg,
              content: done.answer ?? '',
              notFound: done.notFound,
              degraded: done.degraded,
              sources: done.sources ?? [],
              embedRetrieveMs: done.embedRetrieveMs,
              llmMs: done.llmMs,
              status: 'complete',
            }));
            setActiveCitation(null);
          },
          onError: (streamErr) => {
            if (streamRunIdRef.current !== runId) return;
            receivedAnyEvent = true;
            finalized = true;
            const friendlyDetail =
              streamErr.code === 'llm.stream_interrupted'
                ? fa.errors.streamInterrupted
                : fa.errors.serverError;
            updateAssistantMessage((msg) => ({
              ...msg,
              status: 'error',
              errorDetail: friendlyDetail,
            }));
          },
        },
      );

      if (streamRunIdRef.current !== runId) {
        return;
      }

      if (!finalized) {
        if (!receivedAnyEvent) {
          setMessages((prev) =>
            prev.filter((m) => m.id !== userMsgId && m.id !== assistantMsgId),
          );
          setQuestion(trimmed);
          setError(
            new ApiError({
              status: 0,
              code: 'stream.empty',
              detail: fa.errors.streamInterrupted,
            }),
          );
        } else {
          updateAssistantMessage((msg) => ({
            ...msg,
            status: 'error',
            errorDetail: fa.errors.streamInterrupted,
          }));
        }
      }
    } catch (err) {
      if (streamRunIdRef.current !== runId) {
        return;
      }

      if (isAbortError(err)) {
        updateAssistantMessage((msg) => ({
          ...msg,
          status: 'stopped',
        }));
        return;
      }

      if (!receivedAnyEvent) {
        setMessages((prev) => prev.filter((m) => m.id !== userMsgId && m.id !== assistantMsgId));
        setQuestion(trimmed);
        setError(err);
      } else {
        updateAssistantMessage((msg) => ({
          ...msg,
          status: 'error',
          errorDetail: fa.errors.streamInterrupted,
        }));
      }
    } finally {
      if (streamRunIdRef.current === runId) {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }
    }
  };

  const handleSelectCitation = (messageId: string, index: number) => {
    setActiveCitation({ messageId, index });
    const targetId = `source-${messageId}-${index}`;
    const element = document.getElementById(targetId);
    if (element) {
      if (typeof element.scrollIntoView === 'function') {
        element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      element.focus({ preventScroll: true });
    }
  };

  const handleOpenSourcePdf = async (sourceKey: string, source: SourceCitationDto) => {
    setPdfError(null);
    setDownloadingSourceKey(sourceKey);
    try {
      const blob = await documentsApi.downloadFile(source.documentId);
      triggerPdfAction(blob, source.fileName, 'open');
    } catch (err) {
      setPdfError(err);
    } finally {
      setDownloadingSourceKey(null);
    }
  };

  const showSidebarCollectionHint =
    selectedCollectionIds.length === 0 &&
    validationError !== fa.chat.validation.noCollectionsSelected;

  const sidebarContent = (onAfterNavigate?: () => void) => (
    <ChatSidebar
      collections={collections}
      selectedCollectionIds={selectedCollectionIds}
      conversations={conversations}
      activeConversationId={activeConversationId}
      initLoading={initLoading}
      showCollectionHint={showSidebarCollectionHint}
      onToggleCollection={toggleCollection}
      onSelectAllCollections={handleSelectAllCollections}
      onClearCollections={handleClearCollections}
      onNewConversation={handleNewConversation}
      onSelectConversation={(id) => void handleSelectConversation(id)}
      onRenameConversation={handleRenameConversation}
      onRequestDeleteConversation={setConfirmDeleteConv}
      onAfterNavigate={onAfterNavigate}
    />
  );

  return (
    <Layout fullHeight>
      <div className="flex h-[calc(100dvh-var(--header-height))] w-full min-w-0 overflow-hidden bg-canvas">
        {/* Desktop Sidebar */}
        <aside
          aria-label={fa.chat.sidebarToggle}
          className="hidden h-full w-80 shrink-0 min-h-0 flex-col border-e border-border bg-surface/60 lg:flex"
        >
          {sidebarContent()}
        </aside>

        {/* Mobile / Tablet Sidebar Drawer */}
        <Drawer open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <DrawerContent side="start" size="sm" className="p-0">
            <DrawerHeader className="py-3.5">
              <DrawerTitle>{fa.chat.mobileSidebarTitle}</DrawerTitle>
              <DrawerDescription className="sr-only">
                {fa.chat.mobileSidebarDescription}
              </DrawerDescription>
            </DrawerHeader>
            <div className="min-h-0 flex-1 overflow-hidden">
              {sidebarContent(() => setMobileSidebarOpen(false))}
            </div>
          </DrawerContent>
        </Drawer>

        {/* Main Chat Workspace */}
        <section
          aria-label={fa.chat.pageTitle}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-canvas"
        >
          {/* Compact Workspace Sub-bar */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface/80 px-4 py-2.5 backdrop-blur-xs sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="h-8 w-8 lg:hidden"
                aria-label={fa.chat.sidebarToggle}
                onClick={() => setMobileSidebarOpen(true)}
              >
                <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
              </Button>
              <h1 className="m-0 truncate text-sm font-semibold text-fg sm:text-base">
                <bdi>{activeConversationTitle}</bdi>
              </h1>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Badge
                variant={selectedCollectionIds.length > 0 ? 'primary' : 'warning'}
                className="hidden sm:inline-flex"
              >
                {fa.chat.selectedCollectionsCount(selectedCollectionIds.length)}
              </Badge>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 lg:hidden"
                aria-label={fa.chat.newConversation}
                onClick={handleNewConversation}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          {/* Alerts */}
          {(error !== null || pdfError !== null) && (
            <div className="shrink-0 space-y-2 border-b border-border/60 bg-canvas px-4 py-2.5 sm:px-6">
              <div className="mx-auto w-full max-w-3xl space-y-2">
                {error !== null && (
                  <ErrorAlert error={error} context="chat" onDismiss={() => setError(null)} />
                )}
                {pdfError !== null && (
                  <ErrorAlert
                    error={pdfError}
                    context="document"
                    onDismiss={() => setPdfError(null)}
                  />
                )}
              </div>
            </div>
          )}

          {/* Independently Scrollable Messages Thread */}
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <div
              ref={scrollContainerRef}
              onScroll={handleThreadScroll}
              aria-live="polite"
              className="h-full overflow-y-auto px-4 py-5 sm:px-6"
            >
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
                {messagesLoading ? (
                  <div className="space-y-4" role="status">
                    <span className="sr-only">{fa.common.loading}</span>
                    <Skeleton className="h-16 w-2/3 rounded-2xl" />
                    <Skeleton className="h-36 w-full rounded-2xl" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex min-h-[calc(100dvh-var(--header-height)-260px)] flex-col items-center justify-center gap-6 py-8 text-center">
                    <div className="space-y-2.5">
                      <span
                        aria-hidden="true"
                        className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-accent/25 bg-brand-accent/10 text-brand-accent"
                      >
                        <Sparkles className="h-6 w-6" />
                      </span>
                      <h2 className="m-0 text-xl font-bold tracking-tight text-fg">
                        {fa.chat.emptyThreadTitle}
                      </h2>
                      <p className="m-0 mx-auto max-w-xl text-sm leading-relaxed text-muted">
                        {fa.chat.emptyThreadDescription}
                      </p>
                    </div>

                    <StarterPrompts
                      disabled={collections.length === 0 || isStreaming}
                      onSelectPrompt={handleSelectStarterPrompt}
                    />
                  </div>
                ) : (
                  messages.map((msg) => (
                    <ChatMessage
                      key={msg.id}
                      message={msg}
                      activeSourceIndex={
                        activeCitation?.messageId === msg.id ? activeCitation.index : null
                      }
                      downloadingSourceKey={downloadingSourceKey}
                      isCopied={copiedMessageId === msg.id}
                      onSelectCitation={handleSelectCitation}
                      onCopyAnswer={(item) => void handleCopyAnswer(item)}
                      onOpenSourcePdf={(sourceKey, source) =>
                        void handleOpenSourcePdf(sourceKey, source)
                      }
                    />
                  ))
                )}
              </div>
            </div>

            {showJumpToLatest && (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-4">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => scrollToBottom('smooth')}
                  className="pointer-events-auto gap-1.5 rounded-full border-border bg-surface/95 shadow-md backdrop-blur-xs hover:bg-subtle"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{fa.chat.jumpToLatest}</span>
                </Button>
              </div>
            )}
          </div>

          {/* Sticky Bottom Composer */}
          <ChatComposer
            value={question}
            selectedCollections={selectedCollections}
            isStreaming={isStreaming}
            disabled={collections.length === 0}
            validationError={validationError}
            textareaRef={composerTextareaRef}
            onChange={(nextValue) => {
              setQuestion(nextValue);
              if (validationError) setValidationError(null);
            }}
            onRemoveCollection={removeCollection}
            onSubmit={() => void submitQuestion()}
            onStop={handleStopGeneration}
          />
        </section>
      </div>

      {confirmDeleteConv && (
        <ConfirmDialog
          open={confirmDeleteConv !== null}
          title={fa.chat.confirmDeleteConversationTitle}
          description={fa.chat.confirmDeleteConversation(confirmDeleteConv.title ?? '')}
          confirmLabel={fa.chat.deleteConversation}
          variant="danger"
          isBusy={isDeletingConv}
          onConfirm={executeDeleteConversation}
          onCancel={() => {
            if (!isDeletingConv) {
              setConfirmDeleteConv(null);
            }
          }}
        />
      )}
    </Layout>
  );
}
