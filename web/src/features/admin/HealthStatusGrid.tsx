import {
  Activity,
  Cpu,
  Database,
  FileScan,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import type { HealthCheckEntry, HealthReadyResponse, HealthStatus } from '../../api/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Skeleton } from '../../components/ui/Skeleton';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';
import { formatJalaliDateTime } from '../collections/collectionMeta';

export interface HealthStatusGridProps {
  health: HealthReadyResponse | null;
  isLoading: boolean;
  error: unknown;
  activeEmbeddingModel?: string | null;
  lastCheckedAt: string | null;
  onRefresh: () => void;
}

const CHECK_ORDER: Record<string, number> = {
  database: 0,
  embedding: 1,
  extractor: 2,
};

const STATUS_META: Record<
  HealthStatus,
  {
    badgeVariant: BadgeVariant;
    dotClass: string;
    cardBorderClass: string;
    iconContainerClass: string;
  }
> = {
  Healthy: {
    badgeVariant: 'success',
    dotClass: 'bg-emerald-500',
    cardBorderClass: 'border-emerald-600/25 dark:border-emerald-400/25',
    iconContainerClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  Degraded: {
    badgeVariant: 'warning',
    dotClass: 'bg-amber-500',
    cardBorderClass: 'border-warning/35',
    iconContainerClass: 'bg-warning/15 text-amber-800 dark:text-warning',
  },
  Unhealthy: {
    badgeVariant: 'danger',
    dotClass: 'bg-danger',
    cardBorderClass: 'border-danger/35',
    iconContainerClass: 'bg-danger/10 text-danger',
  },
};

function getCheckMeta(
  name: string,
  activeEmbeddingModel?: string | null,
): { title: string; subtitle: string; Icon: LucideIcon } {
  switch (name.toLowerCase()) {
    case 'database':
      return {
        title: fa.admin.health.checks.database.title,
        subtitle: fa.admin.health.checks.database.subtitle,
        Icon: Database,
      };
    case 'embedding':
      return {
        title: fa.admin.health.checks.embedding.title,
        subtitle: activeEmbeddingModel
          ? `${fa.admin.health.checks.embedding.subtitle} ${activeEmbeddingModel}`
          : fa.admin.health.checks.embedding.subtitle,
        Icon: Cpu,
      };
    case 'extractor':
      return {
        title: fa.admin.health.checks.extractor.title,
        subtitle: fa.admin.health.checks.extractor.subtitle,
        Icon: FileScan,
      };
    default:
      return {
        title: name,
        subtitle: fa.admin.health.unknownCheckSubtitle,
        Icon: Activity,
      };
  }
}

function sortChecks(checks: HealthCheckEntry[]): HealthCheckEntry[] {
  return [...checks].sort((a, b) => {
    const orderA = CHECK_ORDER[a.name.toLowerCase()] ?? 99;
    const orderB = CHECK_ORDER[b.name.toLowerCase()] ?? 99;
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    return a.name.localeCompare(b.name);
  });
}

export function HealthStatusGrid({
  health,
  isLoading,
  error,
  activeEmbeddingModel,
  lastCheckedAt,
  onRefresh,
}: HealthStatusGridProps) {
  const orderedChecks = health ? sortChecks(health.checks) : [];
  const overallMeta = health ? STATUS_META[health.status] : null;

  return (
    <section aria-labelledby="admin-health-heading" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="admin-health-heading"
              className="m-0 text-lg font-semibold text-fg"
            >
              {fa.admin.health.heading}
            </h2>
            {health && overallMeta && (
              <Badge variant={overallMeta.badgeVariant} dot>
                <span>{fa.admin.health.overallLabel}</span>
                <span>{fa.admin.health.statuses[health.status]}</span>
              </Badge>
            )}
          </div>
          <p className="m-0 text-sm text-muted">{fa.admin.health.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {lastCheckedAt && (
            <span className="text-xs text-muted">
              {fa.admin.health.lastChecked(formatJalaliDateTime(lastCheckedAt))}
            </span>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isLoading}
            onClick={onRefresh}
          >
            <RefreshCw
              className={cn(
                'h-4 w-4 shrink-0',
                isLoading && 'animate-spin motion-reduce:animate-none',
              )}
              aria-hidden="true"
            />
            <span>
              {isLoading ? fa.admin.health.checking : fa.admin.health.checkAgain}
            </span>
          </Button>
        </div>
      </div>

      {error !== null && (
        <ErrorAlert error={error} context="general" onRetry={onRefresh} />
      )}

      {isLoading && !health && error === null && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <Card key={index} className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <Skeleton className="h-10 w-10 rounded-lg" />
                <Skeleton className="h-6 w-20 rounded-full" />
              </div>
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-40" />
            </Card>
          ))}
        </div>
      )}

      {!isLoading && !health && error === null && (
        <Card className="p-6 text-center text-sm text-muted">
          {fa.admin.health.empty}
        </Card>
      )}

      {health && orderedChecks.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {orderedChecks.map((check) => {
            const visual = STATUS_META[check.status];
            const info = getCheckMeta(check.name, activeEmbeddingModel);
            const Icon = info.Icon;

            return (
              <Card
                key={check.name}
                data-health-check={check.name}
                data-status={check.status}
                className={cn(
                  'flex flex-col justify-between gap-4 p-5 transition-colors',
                  visual.cardBorderClass,
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                        visual.iconContainerClass,
                      )}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="m-0 flex items-center gap-2 text-sm font-semibold text-fg">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'h-2 w-2 shrink-0 rounded-full',
                            visual.dotClass,
                          )}
                        />
                        <span className="truncate">{info.title}</span>
                      </h3>
                      <p className="m-0 mt-0.5 truncate text-start font-mono text-xs text-muted">
                        <bdi dir="ltr">{info.subtitle}</bdi>
                      </p>
                    </div>
                  </div>

                  <Badge variant={visual.badgeVariant} className="shrink-0">
                    {fa.admin.health.statuses[check.status]}
                  </Badge>
                </div>

                {check.description && (
                  <p className="m-0 rounded-lg border border-border bg-subtle/70 px-3 py-2 text-start font-mono text-xs leading-relaxed text-fg break-words">
                    <bdi dir="ltr">{check.description}</bdi>
                  </p>
                )}

                <div className="flex items-center justify-between border-t border-border/70 pt-3 text-xs text-muted">
                  <bdi dir="ltr" className="font-mono">
                    {check.name}
                  </bdi>
                  <bdi dir="ltr" className="font-mono font-medium text-fg">
                    {fa.admin.health.latencyLabel(check.durationMs)}
                  </bdi>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
