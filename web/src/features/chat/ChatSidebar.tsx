import {
  Check,
  Folder,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useId, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { CollectionDto, ConversationSummaryDto } from '../../api/types';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { fa, formatPersianNumber } from '../../i18n/fa';
import { cn } from '../../lib/cn';

const MAX_TITLE_LENGTH = 100;

export interface ChatSidebarProps {
  collections: CollectionDto[];
  selectedCollectionIds: string[];
  conversations: ConversationSummaryDto[];
  activeConversationId: string | null;
  initLoading: boolean;
  showCollectionHint: boolean;
  onToggleCollection: (collectionId: string) => void;
  onSelectAllCollections: () => void;
  onClearCollections: () => void;
  onNewConversation: () => void;
  onSelectConversation: (conversationId: string) => void;
  onRenameConversation: (conversationId: string, newTitle: string) => Promise<void>;
  onRequestDeleteConversation: (conversation: ConversationSummaryDto) => void;
  onAfterNavigate?: () => void;
}

export function ChatSidebar({
  collections,
  selectedCollectionIds,
  conversations,
  activeConversationId,
  initLoading,
  showCollectionHint,
  onToggleCollection,
  onSelectAllCollections,
  onClearCollections,
  onNewConversation,
  onSelectConversation,
  onRenameConversation,
  onRequestDeleteConversation,
  onAfterNavigate,
}: ChatSidebarProps) {
  const [collectionQuery, setCollectionQuery] = useState('');
  const [conversationQuery, setConversationQuery] = useState('');

  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isSavingRename, setIsSavingRename] = useState(false);
  const idPrefix = useId();

  const filteredCollections = useMemo(() => {
    const q = collectionQuery.trim().toLowerCase();
    if (!q) return collections;
    return collections.filter(
      (col) =>
        col.name.toLowerCase().includes(q) ||
        (col.description ?? '').toLowerCase().includes(q),
    );
  }, [collections, collectionQuery]);

  const filteredConversations = useMemo(() => {
    const q = conversationQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) =>
      (conv.title ?? fa.chat.newConversation).toLowerCase().includes(q),
    );
  }, [conversations, conversationQuery]);

  const startRename = (conv: ConversationSummaryDto) => {
    setEditingConvId(conv.id);
    setEditingTitle(conv.title ?? '');
    setRenameError(null);
  };

  const cancelRename = () => {
    if (isSavingRename) return;
    setEditingConvId(null);
    setEditingTitle('');
    setRenameError(null);
  };

  const submitRename = async (event: FormEvent, conversationId: string) => {
    event.preventDefault();
    const trimmed = editingTitle.trim();
    if (trimmed.length < 1 || trimmed.length > MAX_TITLE_LENGTH) {
      setRenameError(fa.chat.validation.conversationTitleLength);
      return;
    }

    setRenameError(null);
    setIsSavingRename(true);
    try {
      await onRenameConversation(conversationId, trimmed);
      setEditingConvId(null);
      setEditingTitle('');
    } catch {
      // Parent displays ErrorAlert; keep inline edit open for retry or cancel.
    } finally {
      setIsSavingRename(false);
    }
  };

  const handleRenameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelRename();
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface/60">
      <div className="shrink-0 border-b border-border p-3.5">
        <Button
          type="button"
          variant="primary"
          size="md"
          onClick={() => {
            onNewConversation();
            onAfterNavigate?.();
          }}
          className="w-full justify-center gap-2 rounded-xl"
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{fa.chat.newConversation}</span>
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col divide-y divide-border overflow-hidden">
        {/* Collections Scope Picker */}
        <section
          aria-label={fa.chat.collectionsHeading}
          className="flex max-h-[45%] min-h-[160px] flex-col gap-2.5 overflow-hidden p-3.5"
        >
          <div className="flex shrink-0 items-center justify-between gap-2">
            <h2 className="m-0 inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg">
              <Folder className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
              <span className="truncate">{fa.chat.collectionsHeading}</span>
            </h2>
            <Badge variant={selectedCollectionIds.length > 0 ? 'primary' : 'neutral'}>
              {fa.chat.selectedCollectionsCount(selectedCollectionIds.length)}
            </Badge>
          </div>

          {initLoading ? (
            <div className="space-y-2 py-1">
              <Skeleton className="h-8 w-full rounded-lg" />
              <Skeleton className="h-7 w-full rounded-lg" />
              <Skeleton className="h-7 w-4/5 rounded-lg" />
            </div>
          ) : collections.length === 0 ? (
            <div className="space-y-2.5 py-2">
              <p className="m-0 text-xs leading-relaxed text-muted">
                {fa.chat.noCollectionsAvailable}
              </p>
              <Link
                to="/collections"
                onClick={onAfterNavigate}
                className="inline-flex min-h-8 items-center justify-center rounded-lg border border-border bg-surface px-3 text-xs font-medium text-fg no-underline transition-colors hover:bg-subtle"
              >
                {fa.nav.collections}
              </Link>
            </div>
          ) : (
            <>
              <div className="relative shrink-0">
                <Search
                  className="pointer-events-none absolute top-1/2 start-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  id={`${idPrefix}-collection-search`}
                  name="collectionSearch"
                  type="search"
                  aria-label={fa.chat.collectionSearchLabel}
                  placeholder={fa.chat.collectionSearchPlaceholder}
                  value={collectionQuery}
                  onChange={(event) => setCollectionQuery(event.target.value)}
                  className="h-8 w-full rounded-lg border border-border bg-canvas/70 ps-8 pe-7 text-xs text-fg placeholder:text-muted/75 focus:border-brand focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand/20"
                />
                {collectionQuery && (
                  <button
                    type="button"
                    aria-label={fa.collections.clearSearch}
                    onClick={() => setCollectionQuery('')}
                    className="absolute top-1/2 end-1.5 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted hover:bg-subtle hover:text-fg"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="flex shrink-0 items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={onSelectAllCollections}
                  className="cursor-pointer font-medium text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
                >
                  {fa.chat.selectAllCollections}
                </button>
                <button
                  type="button"
                  onClick={onClearCollections}
                  className="cursor-pointer font-medium text-muted hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
                >
                  {fa.chat.clearCollections}
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pe-1">
                {filteredCollections.length === 0 ? (
                  <p className="m-0 py-2 text-xs text-muted">{fa.chat.noMatchingCollections}</p>
                ) : (
                  filteredCollections.map((col) => {
                    const checked = selectedCollectionIds.includes(col.id);
                    const nameId = `${idPrefix}-col-name-${col.id}`;
                    const countId = `${idPrefix}-col-count-${col.id}`;
                    return (
                      <label
                        key={col.id}
                        className={cn(
                          'flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors',
                          checked
                            ? 'border-brand/30 bg-brand/[0.06] text-fg'
                            : 'border-transparent hover:bg-subtle text-fg/90',
                        )}
                      >
                        <input
                          id={`${idPrefix}-col-${col.id}`}
                          name="collectionIds"
                          value={col.id}
                          type="checkbox"
                          checked={checked}
                          aria-labelledby={nameId}
                          aria-describedby={countId}
                          onChange={() => onToggleCollection(col.id)}
                          className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-brand"
                        />
                        <span id={nameId} className="min-w-0 flex-1 truncate text-start font-medium">
                          <bdi>{col.name}</bdi>
                        </span>
                        <span
                          id={countId}
                          className="shrink-0 text-[10px] text-muted tabular-nums"
                        >
                          <span className="sr-only">
                            {fa.collections.documentCount(col.documentCount)}
                          </span>
                          <span aria-hidden="true">
                            {formatPersianNumber(col.documentCount)}
                          </span>
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              {showCollectionHint && (
                <p className="m-0 shrink-0 text-[11px] font-medium text-amber-700 dark:text-warning">
                  {fa.chat.selectCollectionHint}
                </p>
              )}
            </>
          )}
        </section>

        {/* Conversation History */}
        <section
          aria-label={fa.chat.conversationsHeading}
          className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-3.5"
        >
          <div className="flex shrink-0 items-center justify-between gap-2">
            <h2 className="m-0 inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg">
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-brand-accent" aria-hidden="true" />
              <span className="truncate">{fa.chat.conversationsHeading}</span>
            </h2>
            {conversations.length > 0 && (
              <span className="text-[11px] text-muted tabular-nums">
                {formatPersianNumber(conversations.length)}
              </span>
            )}
          </div>

          {conversations.length > 0 && (
            <div className="relative shrink-0">
              <Search
                className="pointer-events-none absolute top-1/2 start-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-conversation-search`}
                name="conversationSearch"
                type="search"
                aria-label={fa.chat.conversationSearchLabel}
                placeholder={fa.chat.conversationSearchPlaceholder}
                value={conversationQuery}
                onChange={(event) => setConversationQuery(event.target.value)}
                className="h-8 w-full rounded-lg border border-border bg-canvas/70 ps-8 pe-7 text-xs text-fg placeholder:text-muted/75 focus:border-brand focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand/20"
              />
              {conversationQuery && (
                <button
                  type="button"
                  aria-label={fa.collections.clearSearch}
                  onClick={() => setConversationQuery('')}
                  className="absolute top-1/2 end-1.5 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted hover:bg-subtle hover:text-fg"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto pe-1">
            {conversations.length === 0 ? (
              <p className="m-0 py-2 text-xs text-muted">{fa.chat.emptyConversations}</p>
            ) : filteredConversations.length === 0 ? (
              <p className="m-0 py-2 text-xs text-muted">{fa.chat.noMatchingConversations}</p>
            ) : (
              <ul className="m-0 list-none space-y-1 p-0">
                {filteredConversations.map((conv) => {
                  const isActive = activeConversationId === conv.id;
                  const isEditing = editingConvId === conv.id;
                  const displayTitle = conv.title || fa.chat.newConversation;

                  if (isEditing) {
                    return (
                      <li
                        key={conv.id}
                        className="rounded-lg border border-brand/40 bg-surface p-2"
                      >
                        <form
                          onSubmit={(event) => void submitRename(event, conv.id)}
                          className="space-y-1.5"
                          noValidate
                        >
                          <div className="flex items-center gap-1">
                            <input
                              id={`${idPrefix}-rename-${conv.id}`}
                              name="conversationTitle"
                              type="text"
                              autoFocus
                              maxLength={MAX_TITLE_LENGTH}
                              disabled={isSavingRename}
                              aria-label={fa.chat.renameInputLabel}
                              placeholder={fa.chat.renamePlaceholder}
                              value={editingTitle}
                              onChange={(event) => {
                                setEditingTitle(event.target.value);
                                if (renameError) setRenameError(null);
                              }}
                              onKeyDown={handleRenameKeyDown}
                              aria-invalid={Boolean(renameError)}
                              className="h-7 min-w-0 flex-1 rounded-md border border-border bg-canvas px-2 text-xs text-fg focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                            />
                            <button
                              type="submit"
                              disabled={isSavingRename}
                              aria-label={fa.chat.renameSave}
                              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-brand text-white hover:opacity-90 disabled:opacity-50 dark:text-canvas"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={isSavingRename}
                              aria-label={fa.chat.renameCancel}
                              onClick={cancelRename}
                              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-fg disabled:opacity-50"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          {renameError && (
                            <p role="alert" className="m-0 text-[11px] font-medium text-danger">
                              {renameError}
                            </p>
                          )}
                        </form>
                      </li>
                    );
                  }

                  return (
                    <li
                      key={conv.id}
                      className={cn(
                        'group flex items-center gap-1 rounded-lg px-1.5 py-1 transition-colors',
                        isActive ? 'bg-brand/10 text-brand' : 'hover:bg-subtle text-fg',
                      )}
                    >
                      <button
                        type="button"
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => {
                          onSelectConversation(conv.id);
                          onAfterNavigate?.();
                        }}
                        className={cn(
                          'min-w-0 flex-1 cursor-pointer truncate rounded-md px-1.5 py-1 text-start text-xs transition-colors',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                          isActive ? 'font-semibold text-brand' : 'text-fg',
                        )}
                      >
                        <bdi>{displayTitle}</bdi>
                      </button>

                      <div
                        className={cn(
                          'flex shrink-0 items-center gap-0.5 transition-opacity',
                          isActive
                            ? 'opacity-100'
                            : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100',
                        )}
                      >
                        <button
                          type="button"
                          aria-label={`${fa.chat.renameConversation}: ${conv.title ?? ''}`}
                          onClick={() => startRename(conv)}
                          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${fa.chat.deleteConversation}: ${conv.title ?? ''}`}
                          onClick={() => onRequestDeleteConversation(conv)}
                          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
