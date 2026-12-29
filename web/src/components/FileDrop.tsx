import { Upload } from 'lucide-react';
import { useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { fa } from '../i18n/fa';
import { cn } from '../lib/cn';
import { ErrorAlert } from './ErrorAlert';
import { Button } from './ui/Button';

interface FileDropProps {
  onFileSelected: (file: File) => void;
  disabled?: boolean;
  isUploading?: boolean;
  uploadProgress?: number;
  selectedFileName?: string | null;
  maxSizeMb?: number;
  externalError?: unknown;
  onClearExternalError?: () => void;
}

export function FileDrop({
  onFileSelected,
  disabled = false,
  isUploading = false,
  uploadProgress = 0,
  selectedFileName = null,
  maxSizeMb = 50,
  externalError = null,
  onClearExternalError,
}: FileDropProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);

  const validateAndEmit = (file: File | undefined) => {
    if (!file) {
      return;
    }

    onClearExternalError?.();

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setClientError(fa.collectionDetail.invalidFileType);
      return;
    }

    if (file.size <= 0) {
      setClientError(fa.collectionDetail.emptyFileError);
      return;
    }

    const maxBytes = maxSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      setClientError(fa.collectionDetail.fileTooLargeClient(maxSizeMb));
      return;
    }

    setClientError(null);
    onFileSelected(file);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    validateAndEmit(file);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled && !isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (disabled || isUploading) {
      return;
    }
    const file = event.dataTransfer.files?.[0];
    validateAndEmit(file);
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        className={cn(
          'flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors',
          isDragging
            ? 'border-brand bg-brand/5'
            : 'border-border bg-surface hover:border-slate-300 dark:hover:border-slate-700',
        )}
        data-dragging={isDragging ? 'true' : 'false'}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".pdf,application/pdf"
          className="sr-only"
          disabled={disabled || isUploading}
          onChange={handleInputChange}
        />

        <div
          className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-brand/10 text-brand"
          aria-hidden="true"
        >
          <Upload className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="m-0 text-sm font-semibold text-fg">{fa.collectionDetail.dropTitle}</p>
        <p className="m-0 mt-1 mb-4 text-xs text-muted">{fa.collectionDetail.dropSubtitle}</p>

        <Button
          type="button"
          variant="primary"
          disabled={disabled || isUploading}
          onClick={() => inputRef.current?.click()}
        >
          <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{fa.collectionDetail.selectFileButton}</span>
        </Button>

        {isUploading && (
          <div className="mt-4 w-full max-w-sm space-y-1.5" aria-live="polite">
            <span className="block text-xs text-muted">
              {fa.collectionDetail.uploadingFile(selectedFileName ?? 'PDF', uploadProgress)}
            </span>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-subtle"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={uploadProgress}
            >
              <div
                className="h-full rounded-full bg-brand transition-all duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {clientError && (
        <div
          className="flex items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          role="alert"
        >
          <p className="m-0">{clientError}</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-danger hover:bg-danger/15"
            onClick={() => setClientError(null)}
          >
            {fa.common.close}
          </Button>
        </div>
      )}

      {!clientError && externalError !== null && externalError !== undefined && (
        <ErrorAlert
          error={externalError}
          context="upload"
          onDismiss={onClearExternalError}
        />
      )}
    </div>
  );
}
