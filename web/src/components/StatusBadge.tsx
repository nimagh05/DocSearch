import type { CollectionRole, DocumentStatus } from '../api/types';
import {
  DOC_STATUS_BADGE_VARIANT,
  ROLE_BADGE_VARIANT,
} from '../features/collections/collectionMeta';
import { fa } from '../i18n/fa';
import { Badge } from './ui/Badge';

export function StatusBadge({ status }: { status: DocumentStatus }) {
  return (
    <Badge
      variant={DOC_STATUS_BADGE_VARIANT[status]}
      dot={status === 'Processing'}
      pulse={status === 'Processing'}
    >
      {fa.documentStatuses[status]}
    </Badge>
  );
}

export function RoleBadge({ role }: { role: CollectionRole }) {
  return <Badge variant={ROLE_BADGE_VARIANT[role]}>{fa.roles[role]}</Badge>;
}
