import {
  ApiError,
  getFriendlyErrorMessage,
  isExpectedUserError,
  translateValidationDetail,
  type ErrorContext,
} from '../api/errors';
import { fa } from '../i18n/fa';
import { AlertTriangleIcon } from './Icons';

interface ErrorAlertProps {
  error: unknown;
  context?: ErrorContext;
  onRetry?: () => void;
  onDismiss?: () => void;
}

export function ErrorAlert({ error, context = 'general', onRetry, onDismiss }: ErrorAlertProps) {
  if (!error) {
    return null;
  }

  const message = getFriendlyErrorMessage(error, context);
  const traceId = error instanceof ApiError ? error.traceId : undefined;
  const expectedError = isExpectedUserError(error);
  const rawFieldErrors =
    error instanceof ApiError && error.errors ? Object.values(error.errors).flat() : [];
  const translatedFieldErrors = Array.from(
    new Set(
      rawFieldErrors
        .map((item) => translateValidationDetail(item))
        .filter((item): item is string => Boolean(item) && item !== message),
    ),
  );

  // Retain widget.css semantic hook classes (.alert, .btn, etc.) for Shadow DOM widget compatibility until V2-12.
  return (
    <div
      className="alert alert-error flex items-start justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
      role="alert"
    >
      <div className="alert-content flex min-w-0 flex-1 flex-col gap-1">
        <div className="alert-lead flex items-start gap-2">
          <AlertTriangleIcon className="ui-icon mt-0.5 h-4 w-4 shrink-0" />
          <p className="alert-detail m-0 leading-relaxed">{message}</p>
        </div>
        {translatedFieldErrors.length > 0 && (
          <ul className="m-0 mt-1 list-disc space-y-0.5 ps-5">
            {translatedFieldErrors.map((item, idx) => (
              <li key={idx}>
                <bdi>{item}</bdi>
              </li>
            ))}
          </ul>
        )}
        {traceId &&
          (expectedError ? (
            <details className="alert-trace-details group mt-1 text-xs text-muted">
              <summary className="inline-block cursor-pointer font-medium">
                {fa.common.traceIdToggle}
              </summary>
              <bdi
                dir="ltr"
                className="mono alert-trace-badge inline-block rounded border border-danger/30 bg-surface/80 px-1.5 py-0.5 font-mono text-fg break-all group-open:ms-2"
              >
                {traceId}
              </bdi>
            </details>
          ) : (
            <div className="alert-footer mt-2 flex flex-wrap items-center gap-2 border-t border-danger/20 pt-2 text-xs text-muted">
              <span>{fa.common.traceIdLabel}</span>
              <bdi
                dir="ltr"
                className="mono alert-trace-badge inline-block rounded border border-danger/30 bg-surface/80 px-1.5 py-0.5 font-mono text-fg break-all"
              >
                {traceId}
              </bdi>
            </div>
          ))}
      </div>
      {(onRetry || onDismiss) && (
        <div className="doc-actions flex shrink-0 flex-wrap gap-1.5">
          {onRetry && (
            <button
              type="button"
              className="btn btn-secondary btn-sm inline-flex min-h-8 cursor-pointer items-center justify-center rounded-md border border-border bg-surface px-3 py-1 text-xs font-medium text-fg transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              onClick={onRetry}
            >
              {fa.common.retry}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="btn btn-ghost btn-sm inline-flex min-h-8 cursor-pointer items-center justify-center rounded-md px-3 py-1 text-xs font-medium text-danger transition-colors hover:bg-danger/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
              onClick={onDismiss}
            >
              {fa.common.close}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
