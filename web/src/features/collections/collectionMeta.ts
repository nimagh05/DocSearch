import type { CollectionRole, DocumentStatus } from '../../api/types';
import type { BadgeVariant } from '../../components/ui/Badge';
import { fa } from '../../i18n/fa';

export const DOCUMENTS_PAGE_SIZE = 20;

export const ROLE_ORDER: Record<CollectionRole, number> = {
  Owner: 0,
  Editor: 1,
  Viewer: 2,
};

export const ROLE_BADGE_VARIANT: Record<CollectionRole, BadgeVariant> = {
  Owner: 'primary',
  Editor: 'accent',
  Viewer: 'neutral',
};

export const DOC_STATUS_BADGE_VARIANT: Record<DocumentStatus, BadgeVariant> = {
  Ready: 'success',
  Processing: 'primary',
  Uploaded: 'neutral',
  Failed: 'danger',
};

const jalaliDateFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatJalaliDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return jalaliDateFormatter.format(date);
}

export function formatJalaliDateTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return date.toLocaleString('fa-IR');
}

export function formatBytes(sizeBytes: number): string {
  if (sizeBytes >= 1024 * 1024) {
    return fa.collectionDetail.sizeMb((sizeBytes / (1024 * 1024)).toFixed(1));
  }
  const kb = Math.max(1, Math.round(sizeBytes / 1024));
  return fa.collectionDetail.sizeKb(kb);
}

export function isNonTerminal(status: DocumentStatus): boolean {
  return status === 'Uploaded' || status === 'Processing';
}
