import { Calendar, FileText, MessageSquareText, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { adminApi, collectionsApi } from '../../api/endpoints';
import type { CollectionDto } from '../../api/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useToast } from '../../components/Toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/Tooltip';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';
import { formatJalaliDate, ROLE_BADGE_VARIANT } from './collectionMeta';

export interface CollectionHeaderProps {
  collection: CollectionDto;
  isAdmin: boolean;
  isDeletingCollection: boolean;
  externalError: unknown;
  onDismissExternalError: () => void;
  onCollectionUpdated: (updated: CollectionDto) => void;
  onRequestDeleteCollection: () => void;
}

const fieldInputClass = (hasError: boolean) =>
  cn(
    'min-h-10 w-full rounded-lg border bg-surface px-3.5 py-2 text-sm text-fg transition-colors',
    'placeholder:text-muted/75',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-brand',
    hasError
      ? 'border-danger focus-visible:ring-danger focus-visible:border-danger'
      : 'border-border hover:border-slate-300 dark:hover:border-slate-700',
  );

export function CollectionHeader({
  collection,
  isAdmin,
  isDeletingCollection,
  externalError,
  onDismissExternalError,
  onCollectionUpdated,
  onRequestDeleteCollection,
}: CollectionHeaderProps) {
  const { showToast } = useToast();

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(collection.name);
  const [editDescription, setEditDescription] = useState(collection.description ?? '');
  const [editNameError, setEditNameError] = useState<string | null>(null);
  const [editError, setEditError] = useState<unknown>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [isReindexing, setIsReindexing] = useState(false);
  const [reindexError, setReindexError] = useState<unknown>(null);

  const editNameId = useId();
  const editNameErrorId = useId();
  const editDescId = useId();

  const canEdit = collection.role === 'Editor' || collection.role === 'Owner';
  const isOwner = collection.role === 'Owner';
  const createdDate = formatJalaliDate(collection.createdAt);

  const handleToggleEdit = () => {
    setEditError(null);
    setEditNameError(null);
    setEditName(collection.name);
    setEditDescription(collection.description ?? '');
    setIsEditing((prev) => !prev);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = editName.trim();
    if (!trimmedName || trimmedName.length > 200) {
      setEditNameError(fa.collections.nameRequired);
      return;
    }

    setEditNameError(null);
    setEditError(null);
    setIsSaving(true);
    try {
      const updated = await collectionsApi.update(collection.id, {
        name: trimmedName,
        description: editDescription.trim() || null,
      });
      onCollectionUpdated(updated);
      setIsEditing(false);
      showToast(fa.collections.updatedSuccess, 'success');
    } catch (err) {
      setEditError(err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleReindex = async () => {
    setReindexError(null);
    setIsReindexing(true);
    try {
      await adminApi.reindexCollection(collection.id);
      showToast(fa.collectionDetail.reindexStarted, 'info');
    } catch (err) {
      setReindexError(err);
    } finally {
      setIsReindexing(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0 break-words text-2xl font-bold tracking-tight text-fg">
              <bdi>{collection.name}</bdi>
            </h1>
            <Badge variant={ROLE_BADGE_VARIANT[collection.role]}>
              {fa.roles[collection.role]}
            </Badge>
          </div>

          {collection.description && (
            <p className="m-0 max-w-3xl break-words text-sm leading-relaxed text-muted">
              <bdi>{collection.description}</bdi>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{fa.collections.documentCount(collection.documentCount)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="sr-only">{fa.collections.createdAtLabel}</span>
              <bdi dir="ltr">{createdDate}</bdi>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <Link
            to={`/chat?collectionId=${encodeURIComponent(collection.id)}`}
            className={cn(
              'inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium whitespace-nowrap text-white no-underline transition-colors',
              'hover:bg-blue-800 dark:text-canvas dark:hover:bg-blue-400',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
            )}
          >
            <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{fa.collectionDetail.askAction}</span>
          </Link>

          {isAdmin && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  isLoading={isReindexing}
                  onClick={() => void handleReindex()}
                >
                  {!isReindexing && <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  <span>
                    {isReindexing
                      ? fa.collectionDetail.reindexing
                      : fa.collectionDetail.reindex}
                  </span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{fa.collectionDetail.reindexTooltip}</TooltipContent>
            </Tooltip>
          )}

          {canEdit && (
            <Button type="button" variant="secondary" onClick={handleToggleEdit}>
              {!isEditing && <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />}
              <span>{isEditing ? fa.common.cancel : fa.collections.editCollection}</span>
            </Button>
          )}

          {isOwner && (
            <Button
              type="button"
              variant="danger"
              disabled={isDeletingCollection}
              onClick={onRequestDeleteCollection}
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isDeletingCollection ? fa.common.deleting : fa.collections.deleteCollection}
              </span>
            </Button>
          )}
        </div>
      </div>

      {!isEditing && externalError !== null && (
        <div className="mt-4">
          <ErrorAlert
            error={externalError}
            context="collection"
            onDismiss={onDismissExternalError}
          />
        </div>
      )}

      {reindexError !== null && (
        <div className="mt-4">
          <ErrorAlert
            error={reindexError}
            context="collection"
            onDismiss={() => setReindexError(null)}
          />
        </div>
      )}

      {isEditing && canEdit && (
        <form
          className="mt-5 space-y-4 border-t border-border pt-5"
          onSubmit={handleSave}
          noValidate
        >
          {editError !== null && (
            <ErrorAlert
              error={editError}
              context="collection"
              onDismiss={() => setEditError(null)}
            />
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] md:items-end">
            <div className="space-y-1.5">
              <label htmlFor={editNameId} className="block text-sm font-medium text-fg">
                {fa.collections.nameLabel}
              </label>
              <input
                id={editNameId}
                type="text"
                maxLength={200}
                disabled={isSaving}
                className={fieldInputClass(Boolean(editNameError))}
                value={editName}
                onChange={(event) => {
                  setEditName(event.target.value);
                  if (editNameError) setEditNameError(null);
                  if (editError) setEditError(null);
                }}
                aria-invalid={Boolean(editNameError)}
                aria-describedby={editNameError ? editNameErrorId : undefined}
              />
              {editNameError && (
                <p
                  id={editNameErrorId}
                  role="alert"
                  className="m-0 text-xs font-medium text-danger"
                >
                  {editNameError}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={editDescId} className="block text-sm font-medium text-fg">
                {fa.collections.descriptionLabel}
              </label>
              <input
                id={editDescId}
                type="text"
                maxLength={2000}
                disabled={isSaving}
                className={fieldInputClass(false)}
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
              />
            </div>

            <Button type="submit" isLoading={isSaving} className="self-start md:self-auto">
              {isSaving ? fa.common.saving : fa.common.save}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
