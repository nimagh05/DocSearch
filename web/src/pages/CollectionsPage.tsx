import {
  ArrowUpDown,
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  FolderPlus,
  MessageSquareText,
  Plus,
  Search,
  SearchX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collectionsApi } from '../api/endpoints';
import type { CollectionDto, CollectionRole } from '../api/types';
import { ErrorAlert } from '../components/ErrorAlert';
import { Layout } from '../components/Layout';
import { useToast } from '../components/Toast';
import { Badge, type BadgeVariant } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/Select';
import { Skeleton } from '../components/ui/Skeleton';
import { CreateCollectionDialog } from '../features/collections/CreateCollectionDialog';
import { fa } from '../i18n/fa';
import { cn } from '../lib/cn';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;
const SKELETON_COUNT = 6;

type CollectionSort = 'newest' | 'name' | 'documents';

const ROLE_STYLES: Record<CollectionRole, { badgeVariant: BadgeVariant; iconWrapClass: string }> = {
  Owner: {
    badgeVariant: 'primary',
    iconWrapClass: 'border-brand/20 bg-brand/10 text-brand',
  },
  Editor: {
    badgeVariant: 'accent',
    iconWrapClass: 'border-brand-accent/20 bg-brand-accent/10 text-brand-accent',
  },
  Viewer: {
    badgeVariant: 'neutral',
    iconWrapClass: 'border-border bg-subtle text-muted',
  },
};

const jalaliFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatJalaliDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return jalaliFormatter.format(date);
}

const actionLinkBase =
  'inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface';

export function CollectionsPage() {
  const { showToast } = useToast();

  const [items, setItems] = useState<CollectionDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [sortBy, setSortBy] = useState<CollectionSort>('newest');
  const [refreshTick, setRefreshTick] = useState(0);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const searchId = useId();
  const sortId = useId();

  const loadCollections = useCallback(
    async (targetPage: number, query: string, signal?: AbortSignal) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const result = await collectionsApi.list(targetPage, PAGE_SIZE, signal, query);
        if (signal?.aborted) {
          return;
        }
        setItems(result.items);
        setTotal(result.total);
        setHasLoaded(true);
      } catch (err) {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setItems([]);
        setTotal(0);
        setLoadError(err);
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === activeQuery) {
      return;
    }
    const timerId = window.setTimeout(() => {
      setActiveQuery(trimmed);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timerId);
  }, [searchInput, activeQuery]);

  useEffect(() => {
    const controller = new AbortController();
    void loadCollections(page, activeQuery, controller.signal);
    return () => controller.abort();
  }, [page, activeQuery, refreshTick, loadCollections]);

  const handleClearSearch = useCallback(() => {
    setSearchInput('');
    setActiveQuery('');
    setPage(1);
  }, []);

  const handleCollectionCreated = useCallback(() => {
    showToast(fa.collections.createdSuccess, 'success');
    setSearchInput('');
    setActiveQuery('');
    setPage(1);
    setRefreshTick((tick) => tick + 1);
  }, [showToast]);

  const sortedItems = useMemo(() => {
    const list = [...items];
    switch (sortBy) {
      case 'name':
        return list.sort((a, b) => a.name.localeCompare(b.name, 'fa'));
      case 'documents':
        return list.sort(
          (a, b) =>
            b.documentCount - a.documentCount ||
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
      case 'newest':
      default:
        return list.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
    }
  }, [items, sortBy]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const showToolbar = Boolean(
    activeQuery || searchInput.trim() || (hasLoaded && items.length > 0),
  );

  return (
    <Layout>
      <div className="space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="m-0 text-2xl font-bold tracking-tight text-fg">
                {fa.collections.pageTitle}
              </h1>
              {hasLoaded && !isLoading && loadError === null && (
                <Badge variant={activeQuery ? 'accent' : 'primary'}>
                  {activeQuery
                    ? fa.collections.searchResultsBadge(total)
                    : fa.collections.totalBadge(total)}
                </Badge>
              )}
            </div>
            <p className="m-0 text-sm leading-relaxed text-muted">
              {fa.collections.pageDescription}
            </p>
          </div>

          <Button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="self-start sm:self-auto"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{fa.collections.newCollection}</span>
          </Button>
        </header>

        <CreateCollectionDialog
          open={isCreateOpen}
          onOpenChange={setIsCreateOpen}
          onCreated={handleCollectionCreated}
        />

        {showToolbar && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-md">
              <label htmlFor={searchId} className="sr-only">
                {fa.collections.filterLabel}
              </label>
              <Search
                className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id={searchId}
                type="search"
                className={cn(
                  'min-h-10 w-full appearance-none rounded-lg border border-border bg-surface py-2 ps-10 pe-10 text-sm text-fg transition-colors',
                  'placeholder:text-muted/75',
                  'hover:border-slate-300 dark:hover:border-slate-700',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-brand',
                  '[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
                )}
                placeholder={fa.collections.filterPlaceholder}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              {searchInput.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label={fa.collections.clearSearch}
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
              <ArrowUpDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              <label htmlFor={sortId} className="text-xs font-medium whitespace-nowrap text-muted">
                {fa.collections.sortLabel}
              </label>
              <Select
                value={sortBy}
                onValueChange={(value) => {
                  if (value === 'newest' || value === 'name' || value === 'documents') {
                    setSortBy(value);
                  }
                }}
              >
                <SelectTrigger id={sortId} className="w-40 min-w-[9.5rem]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">{fa.collections.sortOptions.newest}</SelectItem>
                  <SelectItem value="name">{fa.collections.sortOptions.name}</SelectItem>
                  <SelectItem value="documents">{fa.collections.sortOptions.documents}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        {loadError !== null && (
          <ErrorAlert
            error={loadError}
            context="collection"
            onRetry={() => setRefreshTick((tick) => tick + 1)}
          />
        )}

        {isLoading ? (
          <div
            role="status"
            aria-live="polite"
            aria-label={fa.common.loading}
            className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            <span className="sr-only">{fa.common.loading}</span>
            {Array.from({ length: SKELETON_COUNT }, (_, index) => (
              <Card key={index} className="flex h-48 flex-col justify-between p-5" aria-hidden="true">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Skeleton className="h-10 w-10 shrink-0 rounded-xl" />
                      <Skeleton className="h-5 w-3/4" />
                    </div>
                    <Skeleton className="h-5 w-14 shrink-0 rounded-full" />
                  </div>
                  <div className="space-y-2 pt-1">
                    <Skeleton className="h-3.5 w-full" />
                    <Skeleton className="h-3.5 w-2/3" />
                  </div>
                </div>
                <div className="space-y-3 border-t border-border/70 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-3.5 w-16" />
                    <Skeleton className="h-3.5 w-20" />
                  </div>
                  <div className="flex gap-2">
                    <Skeleton className="h-9 flex-1 rounded-lg" />
                    <Skeleton className="h-9 flex-1 rounded-lg" />
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : loadError === null && sortedItems.length === 0 ? (
          activeQuery ? (
            <EmptyState
              icon={<SearchX className="h-6 w-6" />}
              title={fa.collections.searchEmptyTitle}
              description={fa.collections.searchEmptyDescription(activeQuery)}
              action={
                <Button type="button" variant="secondary" onClick={handleClearSearch}>
                  <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{fa.collections.clearSearch}</span>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<FolderPlus className="h-6 w-6" />}
              title={fa.collections.emptyTitle}
              description={fa.collections.emptyDescription}
              action={
                <Button type="button" onClick={() => setIsCreateOpen(true)}>
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{fa.collections.newCollection}</span>
                </Button>
              }
            />
          )
        ) : loadError === null ? (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {sortedItems.map((collection) => {
                const roleStyle = ROLE_STYLES[collection.role];
                const formattedDate = formatJalaliDate(collection.createdAt);

                return (
                  <article key={collection.id} className="h-full min-w-0">
                    <Card
                      className={cn(
                        'group flex h-full flex-col gap-4 border-border/90 p-5 transition-all duration-200',
                        'hover:-translate-y-0.5 hover:border-brand/35 hover:shadow-md',
                        'motion-reduce:hover:translate-y-0',
                      )}
                    >
                      <div className="flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              aria-hidden="true"
                              className={cn(
                                'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                                roleStyle.iconWrapClass,
                              )}
                            >
                              <FolderOpen className="h-5 w-5" />
                            </span>
                            <h2 className="m-0 line-clamp-2 min-w-0 break-words text-start text-base font-semibold leading-snug text-fg">
                              <bdi>{collection.name}</bdi>
                            </h2>
                          </div>

                          <Badge variant={roleStyle.badgeVariant} className="shrink-0">
                            {fa.roles[collection.role]}
                          </Badge>
                        </div>

                        {collection.description && (
                          <p className="m-0 line-clamp-2 break-words text-start text-sm leading-relaxed text-muted">
                            <bdi>{collection.description}</bdi>
                          </p>
                        )}
                      </div>

                      <div className="mt-auto flex flex-col gap-3 border-t border-border/70 pt-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                          <span className="inline-flex items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{fa.collections.documentCount(collection.documentCount)}</span>
                          </span>
                          {formattedDate && (
                            <span className="inline-flex items-center gap-1.5">
                              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span className="sr-only">{fa.collections.createdAtLabel}</span>
                              <bdi dir="ltr">{formattedDate}</bdi>
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/collections/${collection.id}`}
                            className={cn(
                              actionLinkBase,
                              'bg-brand text-white hover:bg-blue-800 dark:text-canvas dark:hover:bg-blue-400',
                            )}
                          >
                            <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{fa.collections.openCollection}</span>
                          </Link>
                          <Link
                            to={`/chat?collectionId=${encodeURIComponent(collection.id)}`}
                            className={cn(
                              actionLinkBase,
                              'border border-border bg-surface text-fg hover:bg-subtle',
                            )}
                          >
                            <MessageSquareText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{fa.collections.askInCollection}</span>
                          </Link>
                        </div>
                      </div>
                    </Card>
                  </article>
                );
              })}
            </div>

            {totalPages > 1 && (
              <nav
                aria-label={fa.collections.pageTitle}
                className="flex flex-col items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted sm:flex-row"
              >
                <span>{fa.common.totalItems(total)}</span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  >
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{fa.common.previousPage}</span>
                  </Button>
                  <span className="px-2 text-xs font-medium text-fg whitespace-nowrap">
                    {fa.common.pageOf(page, totalPages)}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
                  >
                    <span>{fa.common.nextPage}</span>
                    <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Button>
                </div>
              </nav>
            )}
          </>
        ) : null}
      </div>
    </Layout>
  );
}
