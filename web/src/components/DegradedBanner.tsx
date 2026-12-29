import { fa } from '../i18n/fa';

export function DegradedBanner() {
  // Retain widget.css semantic hook classes (.alert, .alert-warning, etc.) for Shadow DOM widget compatibility until V2-12.
  return (
    <div
      className="alert alert-warning flex items-start justify-between gap-3 rounded-lg border border-warning/30 bg-warning/15 px-4 py-3 text-sm text-amber-800 dark:text-warning"
      role="status"
      aria-live="polite"
    >
      <div className="alert-content flex min-w-0 flex-1 flex-col gap-1">
        <p className="alert-title m-0 font-bold">{fa.chat.degradedTitle}</p>
        <p className="alert-detail m-0 leading-relaxed">{fa.chat.degradedDescription}</p>
      </div>
    </div>
  );
}
