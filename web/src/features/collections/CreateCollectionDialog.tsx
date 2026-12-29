import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { collectionsApi } from '../../api/endpoints';
import type { CollectionDto } from '../../api/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Button } from '../../components/ui/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/Dialog';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';

const MAX_NAME_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 2000;

export interface CreateCollectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (collection: CollectionDto) => Promise<void> | void;
}

const fieldControlClassName = (hasError: boolean) =>
  cn(
    'w-full rounded-lg border bg-surface px-3.5 py-2.5 text-sm text-fg transition-colors',
    'placeholder:text-muted/75',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-brand',
    'disabled:cursor-not-allowed disabled:opacity-60',
    hasError
      ? 'border-danger focus-visible:ring-danger focus-visible:border-danger'
      : 'border-border hover:border-slate-300 dark:hover:border-slate-700',
  );

export function CreateCollectionDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateCollectionDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<unknown>(null);
  const [isCreating, setIsCreating] = useState(false);

  const nameId = useId();
  const nameErrorId = useId();
  const descriptionId = useId();

  const resetForm = useCallback(() => {
    setName('');
    setDescription('');
    setFormError(null);
    setApiError(null);
  }, []);

  useEffect(() => {
    if (!open) {
      resetForm();
    }
  }, [open, resetForm]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isCreating) {
      return;
    }
    if (!nextOpen) {
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > MAX_NAME_LENGTH) {
      setFormError(fa.collections.nameRequired);
      return;
    }

    setFormError(null);
    setApiError(null);
    setIsCreating(true);

    try {
      const created = await collectionsApi.create({
        name: trimmedName,
        description: description.trim() || null,
      });
      resetForm();
      onOpenChange(false);
      await onCreated(created);
    } catch (err) {
      setApiError(err);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        closeDisabled={isCreating}
        onEscapeKeyDown={(event) => {
          if (isCreating) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (isCreating) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{fa.collections.newCollection}</DialogTitle>
          <DialogDescription>{fa.collections.createDialogDescription}</DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          {apiError !== null && (
            <ErrorAlert
              error={apiError}
              context="collection"
              onDismiss={() => setApiError(null)}
            />
          )}

          <div className="space-y-1.5">
            <label htmlFor={nameId} className="block text-sm font-medium text-fg">
              {fa.collections.nameLabel}
            </label>
            <input
              id={nameId}
              type="text"
              maxLength={MAX_NAME_LENGTH}
              disabled={isCreating}
              className={cn(fieldControlClassName(Boolean(formError)), 'min-h-10')}
              placeholder={fa.collections.namePlaceholder}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (formError) setFormError(null);
                if (apiError) setApiError(null);
              }}
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? nameErrorId : undefined}
            />
            {formError && (
              <p
                id={nameErrorId}
                role="alert"
                className="m-0 text-xs font-medium text-danger"
              >
                {formError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor={descriptionId} className="block text-sm font-medium text-fg">
              {fa.collections.descriptionLabel}
            </label>
            <textarea
              id={descriptionId}
              rows={3}
              maxLength={MAX_DESCRIPTION_LENGTH}
              disabled={isCreating}
              className={cn(fieldControlClassName(false), 'resize-y leading-relaxed')}
              placeholder={fa.collections.descriptionPlaceholder}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>

          <DialogFooter className="pt-2">
            <DialogClose asChild>
              <Button type="button" variant="secondary" disabled={isCreating}>
                {fa.common.cancel}
              </Button>
            </DialogClose>
            <Button type="submit" isLoading={isCreating}>
              {isCreating ? fa.common.creating : fa.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
