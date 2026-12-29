import {
  Cpu,
  FileText,
  FolderOpen,
  Layers,
  MessageSquareText,
  ScanText,
  Sparkles,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { AdminStatsResponse, DocumentStatus } from '../../api/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { Skeleton } from '../../components/ui/Skeleton';
import { fa, formatPersianNumber } from '../../i18n/fa';
import { cn } from '../../lib/cn';

export interface SystemStatsCardsProps {
  stats: AdminStatsResponse | null;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

const DOC_STATUS_ORDER: ReadonlyArray<{
  key: DocumentStatus;
  variant: BadgeVariant;
}> = [
  { key: 'Ready', variant: 'success' },
  { key: 'Processing', variant: 'primary' },
  { key: 'Uploaded', variant: 'neutral' },
  { key: 'Failed', variant: 'danger' },
];

interface StatTileProps {
  label: string;
  value: number;
  Icon: LucideIcon;
  iconClassName: string;
  testId?: string;
}

function StatTile({ label, value, Icon, iconClassName, testId }: StatTileProps) {
  return (
    <Card className="flex flex-col justify-between gap-3 p-5" data-testid={testId}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted">{label}</span>
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
            iconClassName,
          )}
        >
          <Icon className="h-4.5 w-4.5" aria-hidden="true" />
        </span>
      </div>
      <p className="m-0 text-3xl font-bold tracking-tight text-fg tabular-nums">
        {formatPersianNumber(value)}
      </p>
    </Card>
  );
}

export function SystemStatsCards({
  stats,
  isLoading,
  error,
  onRetry,
}: SystemStatsCardsProps) {
  return (
    <section aria-labelledby="admin-stats-heading" className="space-y-4">
      <div className="space-y-1">
        <h2
          id="admin-stats-heading"
          className="m-0 text-lg font-semibold text-fg"
        >
          {fa.admin.stats.heading}
        </h2>
        <p className="m-0 text-sm text-muted">{fa.admin.stats.subtitle}</p>
      </div>

      {error !== null && (
        <ErrorAlert error={error} context="general" onRetry={onRetry} />
      )}

      {isLoading && !stats && error === null && (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[0, 1, 2, 3, 4].map((index) => (
              <Card key={index} className="space-y-4 p-5">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-9 w-9 rounded-lg" />
                </div>
                <Skeleton className="h-8 w-16" />
              </Card>
            ))}
          </div>
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      )}

      {stats && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatTile
              label={fa.admin.stats.totalUsers}
              value={stats.totalUsers}
              Icon={Users}
              iconClassName="bg-brand/10 text-brand"
              testId="stat-users"
            />
            <StatTile
              label={fa.admin.stats.totalCollections}
              value={stats.totalCollections}
              Icon={FolderOpen}
              iconClassName="bg-brand-accent/10 text-brand-accent"
              testId="stat-collections"
            />
            <StatTile
              label={fa.admin.stats.totalDocuments}
              value={stats.totalDocuments}
              Icon={FileText}
              iconClassName="bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
              testId="stat-documents"
            />
            <StatTile
              label={fa.admin.stats.totalChunks}
              value={stats.totalChunks}
              Icon={Layers}
              iconClassName="bg-amber-500/15 text-amber-800 dark:text-warning"
              testId="stat-chunks"
            />
            <StatTile
              label={fa.admin.stats.totalConversations}
              value={stats.totalConversations}
              Icon={MessageSquareText}
              iconClassName="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              testId="stat-conversations"
            />
          </div>

          <Card className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div
              className="flex flex-wrap items-center gap-2"
              aria-label={fa.admin.stats.totalDocuments}
            >
              {DOC_STATUS_ORDER.map(({ key, variant }) => {
                const count = stats.documentsByStatus[key] ?? 0;
                const label = fa.documentStatuses[key];
                return (
                  <Badge
                    key={key}
                    variant={variant}
                    dot
                    aria-label={fa.admin.stats.statusCountAria(label, count)}
                  >
                    <span>{label}:</span>
                    <span className="font-semibold tabular-nums">
                      {formatPersianNumber(count)}
                    </span>
                  </Badge>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 border-t border-border pt-3 lg:border-t-0 lg:border-s lg:ps-4 lg:pt-0">
              <span className="text-xs font-semibold text-muted">
                {fa.admin.stats.configHeading}:
              </span>
              <Badge variant="primary">
                <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fa.admin.stats.embeddingModel}:</span>
                <bdi dir="ltr" className="font-mono font-semibold">
                  {stats.activeEmbeddingModel}
                </bdi>
              </Badge>
              <Badge variant="accent">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fa.admin.stats.chatProvider}:</span>
                <bdi dir="ltr" className="font-mono font-semibold">
                  {stats.chatProvider}
                </bdi>
              </Badge>
              <Badge variant="neutral">
                <ScanText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fa.admin.stats.ocrMode}:</span>
                {fa.admin.stats.ocrModes[stats.ocrMode] ? (
                  <span className="font-semibold">
                    {fa.admin.stats.ocrModes[stats.ocrMode]}
                  </span>
                ) : (
                  <bdi dir="ltr" className="font-mono font-semibold">
                    {stats.ocrMode}
                  </bdi>
                )}
              </Badge>
            </div>
          </Card>
        </div>
      )}
    </section>
  );
}
