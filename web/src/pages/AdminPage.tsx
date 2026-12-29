import { ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { adminApi, collectionsApi } from '../api/endpoints';
import type {
  AdminStatsResponse,
  CollectionDto,
  HealthReadyResponse,
  PagedResult,
  ReindexJobSummaryDto,
} from '../api/types';
import { Layout } from '../components/Layout';
import { HealthStatusGrid } from '../features/admin/HealthStatusGrid';
import { ReindexJobsTable } from '../features/admin/ReindexJobsTable';
import { SystemStatsCards } from '../features/admin/SystemStatsCards';
import { fa } from '../i18n/fa';

const REINDEX_PAGE_SIZE = 10;
const REINDEX_POLL_INTERVAL_MS = 2000;

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function hasActiveJobs(page: PagedResult<ReindexJobSummaryDto> | null): boolean {
  return Boolean(
    page?.items.some((job) => job.status === 'Queued' || job.status === 'Running'),
  );
}

export function AdminPage() {
  const [health, setHealth] = useState<HealthReadyResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<unknown>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const [stats, setStats] = useState<AdminStatsResponse | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<unknown>(null);

  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [collectionsLoading, setCollectionsLoading] = useState(true);

  const [page, setPage] = useState(1);
  const [jobsPage, setJobsPage] = useState<PagedResult<ReindexJobSummaryDto> | null>(null);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState<unknown>(null);
  const [pollingStoppedOnError, setPollingStoppedOnError] = useState(false);

  const mountedRef = useRef(true);
  const hadActiveJobsRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchHealth = useCallback(async (signal?: AbortSignal) => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const report = await adminApi.getHealthReady(signal);
      if (!mountedRef.current || signal?.aborted) {
        return;
      }
      setHealth(report);
      setLastCheckedAt(new Date().toISOString());
    } catch (err) {
      if (!mountedRef.current || isAbortError(err)) {
        return;
      }
      setHealthError(err);
    } finally {
      if (mountedRef.current && !signal?.aborted) {
        setHealthLoading(false);
      }
    }
  }, []);

  const fetchStats = useCallback(async (signal?: AbortSignal, silent = false) => {
    if (!silent) {
      setStatsLoading(true);
      setStatsError(null);
    }
    try {
      const nextStats = await adminApi.getStats(signal);
      if (!mountedRef.current || signal?.aborted) {
        return;
      }
      setStats(nextStats);
      setStatsError(null);
    } catch (err) {
      if (!mountedRef.current || isAbortError(err)) {
        return;
      }
      if (!silent) {
        setStatsError(err);
      }
    } finally {
      if (mountedRef.current && !signal?.aborted && !silent) {
        setStatsLoading(false);
      }
    }
  }, []);

  const fetchCollections = useCallback(async (signal?: AbortSignal) => {
    setCollectionsLoading(true);
    try {
      const result = await collectionsApi.list(1, 100, signal);
      if (!mountedRef.current || signal?.aborted) {
        return;
      }
      setCollections(result.items);
    } catch (err) {
      if (!mountedRef.current || isAbortError(err)) {
        return;
      }
      setCollections([]);
    } finally {
      if (mountedRef.current && !signal?.aborted) {
        setCollectionsLoading(false);
      }
    }
  }, []);

  const fetchJobs = useCallback(
    async (targetPage: number, signal?: AbortSignal, silent = false) => {
      if (!silent) {
        setJobsLoading(true);
        setJobsError(null);
      }
      try {
        const result = await adminApi.listReindexJobs(
          targetPage,
          REINDEX_PAGE_SIZE,
          signal,
        );
        if (!mountedRef.current || signal?.aborted) {
          return;
        }
        const nowActive = hasActiveJobs(result);
        const justFinished = hadActiveJobsRef.current && !nowActive;
        hadActiveJobsRef.current = nowActive;

        setJobsPage(result);
        setJobsError(null);
        setPollingStoppedOnError(false);

        if (justFinished) {
          void fetchStats(undefined, true);
        }
      } catch (err) {
        if (!mountedRef.current || isAbortError(err)) {
          return;
        }
        setJobsError(err);
        if (silent) {
          setPollingStoppedOnError(true);
        }
      } finally {
        if (mountedRef.current && !signal?.aborted && !silent) {
          setJobsLoading(false);
        }
      }
    },
    [fetchStats],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal);
    void fetchStats(controller.signal);
    void fetchCollections(controller.signal);
    return () => controller.abort();
  }, [fetchHealth, fetchStats, fetchCollections]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchJobs(page, controller.signal);
    return () => controller.abort();
  }, [page, fetchJobs]);

  const isPolling = hasActiveJobs(jobsPage) && !pollingStoppedOnError;

  useEffect(() => {
    if (!isPolling) {
      return;
    }

    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      void fetchJobs(page, controller.signal, true);
    }, REINDEX_POLL_INTERVAL_MS);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [isPolling, jobsPage, page, fetchJobs]);

  const handleJobStarted = useCallback(async () => {
    setPollingStoppedOnError(false);
    if (page !== 1) {
      setPage(1);
    } else {
      await fetchJobs(1);
    }
  }, [page, fetchJobs]);

  return (
    <Layout>
      <div className="space-y-8">
        <header className="flex flex-col gap-2 border-b border-border pb-5">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"
            >
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="m-0 text-2xl font-bold tracking-tight text-fg">
                {fa.admin.pageTitle}
              </h1>
              <p className="m-0 mt-0.5 text-sm text-muted">
                {fa.admin.pageSubtitle}
              </p>
            </div>
          </div>
        </header>

        <HealthStatusGrid
          health={health}
          isLoading={healthLoading}
          error={healthError}
          activeEmbeddingModel={stats?.activeEmbeddingModel}
          lastCheckedAt={lastCheckedAt}
          onRefresh={() => void fetchHealth()}
        />

        <SystemStatsCards
          stats={stats}
          isLoading={statsLoading}
          error={statsError}
          onRetry={() => void fetchStats()}
        />

        <ReindexJobsTable
          collections={collections}
          collectionsLoading={collectionsLoading}
          jobsPage={jobsPage}
          isLoading={jobsLoading}
          error={jobsError}
          page={page}
          pageSize={REINDEX_PAGE_SIZE}
          isPolling={isPolling}
          onPageChange={(nextPage) => {
            setPollingStoppedOnError(false);
            setPage(nextPage);
          }}
          onRetry={() => {
            setPollingStoppedOnError(false);
            void fetchJobs(page);
          }}
          onJobStarted={handleJobStarted}
        />
      </div>
    </Layout>
  );
}
