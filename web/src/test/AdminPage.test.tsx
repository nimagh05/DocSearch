import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import type {
  AdminStatsResponse,
  CollectionDto,
  CurrentUserResponse,
  HealthReadyResponse,
  PagedResult,
  ReindexJobSummaryDto,
} from '../api/types';
import { AuthProvider } from '../auth/AuthContext';
import { tokenStorage } from '../auth/tokenStorage';
import { ToastProvider } from '../components/Toast';
import { TooltipProvider } from '../components/ui/Tooltip';
import { fa, formatPersianNumber } from '../i18n/fa';
import { ThemeProvider } from '../theme/ThemeContext';

if (!HTMLElement.prototype.hasPointerCapture) {
  HTMLElement.prototype.hasPointerCapture = () => false;
}
if (!HTMLElement.prototype.setPointerCapture) {
  HTMLElement.prototype.setPointerCapture = () => {};
}
if (!HTMLElement.prototype.releasePointerCapture) {
  HTMLElement.prototype.releasePointerCapture = () => {};
}

const ADMIN_USER: CurrentUserResponse = {
  id: 'admin-1',
  email: 'admin@university.ac.ir',
  roles: ['Admin', 'User'],
  displayName: 'مدیر سامانه',
};

const REGULAR_USER: CurrentUserResponse = {
  id: 'user-1',
  email: 'student@university.ac.ir',
  roles: ['User'],
  displayName: 'دانشجو',
};

const SAMPLE_COLLECTIONS: CollectionDto[] = [
  {
    id: 'col-1',
    name: 'آیین‌نامه‌های آموزشی',
    description: 'مقررات کارشناسی',
    role: 'Owner',
    documentCount: 4,
    createdAt: '2026-01-10T10:00:00Z',
  },
  {
    id: 'col-2',
    name: 'دستورالعمل پژوهشی',
    description: 'پژوهش و پایان‌نامه',
    role: 'Owner',
    documentCount: 2,
    createdAt: '2026-02-15T12:00:00Z',
  },
];

const SAMPLE_STATS: AdminStatsResponse = {
  totalUsers: 14,
  totalCollections: 6,
  totalDocuments: 25,
  documentsByStatus: {
    Ready: 18,
    Processing: 2,
    Uploaded: 1,
    Failed: 4,
  },
  totalChunks: 420,
  totalConversations: 37,
  activeEmbeddingModel: 'bge-m3',
  chatProvider: 'OpenAICompatible',
  ocrMode: 'Auto',
};

const HEALTH_ALL_HEALTHY: HealthReadyResponse = {
  status: 'Healthy',
  checks: [
    { name: 'database', status: 'Healthy', durationMs: 4.2 },
    { name: 'embedding', status: 'Healthy', durationMs: 18.7 },
    { name: 'extractor', status: 'Healthy', durationMs: 9.1 },
  ],
};

const HEALTH_503_DEGRADED: HealthReadyResponse = {
  status: 'Unhealthy',
  checks: [
    { name: 'database', status: 'Healthy', durationMs: 5.5 },
    {
      name: 'embedding',
      status: 'Degraded',
      description: 'Ollama latency is elevated.',
      durationMs: 2850.3,
    },
    {
      name: 'extractor',
      status: 'Unhealthy',
      description: 'Extractor sidecar connection failed or timed out.',
      durationMs: 3001.2,
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function seedSession(roles: string[]) {
  tokenStorage.setSession({
    accessToken: 'jwt-admin-test-token',
    expiresAtUtc: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    roles,
  });
}

function renderAppAt(path = '/admin') {
  return render(
    <ThemeProvider>
      <TooltipProvider delayDuration={0}>
        <AuthProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <AppRoutes />
            </MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

function emptyJobsPage(): PagedResult<ReindexJobSummaryDto> {
  return { items: [], total: 0, page: 1, pageSize: 10 };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AdminPage', () => {
  it('redirects non-admin authenticated users from /admin to /collections with unauthorized toast', async () => {
    seedSession(REGULAR_USER.roles);
    const adminCalls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(REGULAR_USER);
      }
      if (url.includes('/api/v1/admin/') || url.includes('/health/ready')) {
        adminCalls.push(url);
        return jsonResponse({}, 403);
      }
      if (url.includes('/api/v1/collections')) {
        return jsonResponse({
          items: SAMPLE_COLLECTIONS,
          total: SAMPLE_COLLECTIONS.length,
          page: 1,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderAppAt('/admin');

    expect(
      await screen.findByRole('heading', { name: fa.collections.pageTitle }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(fa.admin.unauthorizedToast)).toHaveLength(1);
    expect(adminCalls).toHaveLength(0);
  });

  it('redirects unauthenticated users from /admin to /login', async () => {
    renderAppAt('/admin');

    expect(
      await screen.findByRole('heading', { name: fa.auth.loginTitle }),
    ).toBeInTheDocument();
  });

  it('renders health cards for 503 Unhealthy/Degraded report and re-checks when clicking Check Again', async () => {
    const user = userEvent.setup();
    seedSession(ADMIN_USER.roles);

    let healthCallCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(ADMIN_USER);
      }
      if (url.endsWith('/health/ready')) {
        healthCallCount += 1;
        return healthCallCount === 1
          ? jsonResponse(HEALTH_503_DEGRADED, 503)
          : jsonResponse(HEALTH_ALL_HEALTHY, 200);
      }
      if (url.endsWith('/api/v1/admin/stats')) {
        return jsonResponse(SAMPLE_STATS);
      }
      if (url.includes('/api/v1/admin/reindex-jobs')) {
        return jsonResponse(emptyJobsPage());
      }
      if (url.includes('/api/v1/collections')) {
        return jsonResponse({ items: SAMPLE_COLLECTIONS, total: 2, page: 1, pageSize: 100 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderAppAt('/admin');

    expect(
      await screen.findByRole('heading', { name: fa.admin.pageTitle }),
    ).toBeInTheDocument();

    const dbCard = await screen.findByText(fa.admin.health.checks.database.title);
    const dbCardContainer = dbCard.closest('[data-health-check="database"]') as HTMLElement;
    expect(dbCardContainer).toHaveAttribute('data-status', 'Healthy');
    expect(within(dbCardContainer).getByText(fa.admin.health.statuses.Healthy)).toBeInTheDocument();

    const embeddingCard = screen
      .getByText(fa.admin.health.checks.embedding.title)
      .closest('[data-health-check="embedding"]') as HTMLElement;
    expect(embeddingCard).toHaveAttribute('data-status', 'Degraded');
    expect(within(embeddingCard).getByText(fa.admin.health.statuses.Degraded)).toBeInTheDocument();
    expect(within(embeddingCard).getByText('Ollama latency is elevated.')).toBeInTheDocument();

    const extractorCard = screen
      .getByText(fa.admin.health.checks.extractor.title)
      .closest('[data-health-check="extractor"]') as HTMLElement;
    expect(extractorCard).toHaveAttribute('data-status', 'Unhealthy');
    expect(within(extractorCard).getByText(fa.admin.health.statuses.Unhealthy)).toBeInTheDocument();
    expect(
      within(extractorCard).getByText('Extractor sidecar connection failed or timed out.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: fa.admin.health.checkAgain }));

    await waitFor(() => {
      expect(healthCallCount).toBe(2);
      expect(extractorCard).toHaveAttribute('data-status', 'Healthy');
      expect(embeddingCard).toHaveAttribute('data-status', 'Healthy');
    });
  });

  it('renders system stats cards, PascalCase documentsByStatus breakdown, and active config badges', async () => {
    seedSession(ADMIN_USER.roles);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(ADMIN_USER);
      }
      if (url.endsWith('/health/ready')) {
        return jsonResponse(HEALTH_ALL_HEALTHY, 200);
      }
      if (url.endsWith('/api/v1/admin/stats')) {
        return jsonResponse(SAMPLE_STATS);
      }
      if (url.includes('/api/v1/admin/reindex-jobs')) {
        return jsonResponse(emptyJobsPage());
      }
      if (url.includes('/api/v1/collections')) {
        return jsonResponse({ items: SAMPLE_COLLECTIONS, total: 2, page: 1, pageSize: 100 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderAppAt('/admin');

    expect(await screen.findByTestId('stat-users')).toHaveTextContent(
      formatPersianNumber(SAMPLE_STATS.totalUsers),
    );
    expect(screen.getByTestId('stat-collections')).toHaveTextContent(
      formatPersianNumber(SAMPLE_STATS.totalCollections),
    );
    expect(screen.getByTestId('stat-documents')).toHaveTextContent(
      formatPersianNumber(SAMPLE_STATS.totalDocuments),
    );
    expect(screen.getByTestId('stat-chunks')).toHaveTextContent(
      formatPersianNumber(SAMPLE_STATS.totalChunks),
    );
    expect(screen.getByTestId('stat-conversations')).toHaveTextContent(
      formatPersianNumber(SAMPLE_STATS.totalConversations),
    );

    expect(
      screen.getByLabelText(fa.admin.stats.statusCountAria(fa.documentStatuses.Ready, 18)),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(fa.admin.stats.statusCountAria(fa.documentStatuses.Processing, 2)),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(fa.admin.stats.statusCountAria(fa.documentStatuses.Uploaded, 1)),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(fa.admin.stats.statusCountAria(fa.documentStatuses.Failed, 4)),
    ).toBeInTheDocument();

    expect(screen.getAllByText('bge-m3').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('OpenAICompatible')).toBeInTheDocument();
    expect(screen.getByText('Auto')).toBeInTheDocument();
  });

  it('starts a reindex job after confirmation dialog and refreshes the jobs table', async () => {
    const user = userEvent.setup();
    seedSession(ADMIN_USER.roles);

    const postUrls: string[] = [];
    let jobList: ReindexJobSummaryDto[] = [
      {
        id: 'job-failed-1',
        collectionId: 'col-1',
        collectionName: 'آیین‌نامه‌های آموزشی',
        status: 'Failed',
        totalChunks: 10,
        doneChunks: 3,
        embeddingModel: 'bge-m3',
        createdAt: '2026-12-28T08:00:00Z',
        finishedAt: '2026-12-28T08:02:00Z',
        errorMessage: 'Ollama timeout',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(ADMIN_USER);
      }
      if (url.endsWith('/health/ready')) {
        return jsonResponse(HEALTH_ALL_HEALTHY, 200);
      }
      if (url.endsWith('/api/v1/admin/stats')) {
        return jsonResponse(SAMPLE_STATS);
      }
      if (
        url.includes('/api/v1/admin/collections/') &&
        url.endsWith('/reindex') &&
        method === 'POST'
      ) {
        postUrls.push(url);
        jobList = [
          {
            id: 'job-new-2',
            collectionId: 'col-2',
            collectionName: 'دستورالعمل پژوهشی',
            status: 'Queued',
            totalChunks: 20,
            doneChunks: 0,
            embeddingModel: 'bge-m3',
            createdAt: '2026-12-29T10:00:00Z',
            finishedAt: null,
            errorMessage: null,
          },
          ...jobList,
        ];
        return jsonResponse({ jobId: 'job-new-2' }, 202);
      }
      if (url.includes('/api/v1/admin/reindex-jobs')) {
        return jsonResponse({ items: jobList, total: jobList.length, page: 1, pageSize: 10 });
      }
      if (url.includes('/api/v1/collections')) {
        return jsonResponse({ items: SAMPLE_COLLECTIONS, total: 2, page: 1, pageSize: 100 });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderAppAt('/admin');

    // Existing failed job renders chunk progress and error disclosure
    expect(await screen.findByText(fa.admin.reindex.chunkProgress(3, 10, 30))).toBeInTheDocument();
    await user.click(screen.getByText(fa.admin.reindex.errorToggle));
    expect(screen.getByText('Ollama timeout')).toBeInTheDocument();

    // Select second collection
    const selectTrigger = screen.getByRole('combobox', {
      name: fa.admin.reindex.collectionLabel,
    });
    await user.click(selectTrigger);
    await user.click(await screen.findByRole('option', { name: 'دستورالعمل پژوهشی' }));

    // Open confirm dialog and cancel first
    await user.click(screen.getByRole('button', { name: fa.admin.reindex.startButton }));
    const cancelDialog = await screen.findByRole('dialog');
    expect(
      within(cancelDialog).getByText(fa.admin.reindex.confirmDescription('دستورالعمل پژوهشی')),
    ).toBeInTheDocument();
    await user.click(within(cancelDialog).getByRole('button', { name: fa.common.cancel }));
    expect(postUrls).toHaveLength(0);

    // Re-open confirm dialog and confirm
    await user.click(screen.getByRole('button', { name: fa.admin.reindex.startButton }));
    const confirmDialog = await screen.findByRole('dialog');
    await user.click(
      within(confirmDialog).getByRole('button', { name: fa.admin.reindex.confirmButton }),
    );

    await waitFor(() => {
      expect(postUrls).toHaveLength(1);
      expect(postUrls[0]).toContain('/api/v1/admin/collections/col-2/reindex');
    });

    expect(
      await screen.findByText(fa.admin.reindex.startedToast('دستورالعمل پژوهشی')),
    ).toBeInTheDocument();
    expect(await screen.findByText(fa.admin.reindex.statuses.Queued)).toBeInTheDocument();
    expect(screen.getByText(fa.admin.reindex.chunkProgress(0, 20, 0))).toBeInTheDocument();
  });

  it('polls Queued and Running jobs every 2 seconds until completion and stops polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    seedSession(ADMIN_USER.roles);

    let jobsCallCount = 0;
    let statsCallCount = 0;

    const jobStates: ReindexJobSummaryDto[] = [
      {
        id: 'job-poll-1',
        collectionId: 'col-1',
        collectionName: 'آیین‌نامه‌های آموزشی',
        status: 'Queued',
        totalChunks: 10,
        doneChunks: 0,
        embeddingModel: 'bge-m3',
        createdAt: '2026-12-29T10:00:00Z',
        finishedAt: null,
        errorMessage: null,
      },
      {
        id: 'job-poll-1',
        collectionId: 'col-1',
        collectionName: 'آیین‌نامه‌های آموزشی',
        status: 'Running',
        totalChunks: 10,
        doneChunks: 5,
        embeddingModel: 'bge-m3',
        createdAt: '2026-12-29T10:00:00Z',
        finishedAt: null,
        errorMessage: null,
      },
      {
        id: 'job-poll-1',
        collectionId: 'col-1',
        collectionName: 'آیین‌نامه‌های آموزشی',
        status: 'Completed',
        totalChunks: 10,
        doneChunks: 10,
        embeddingModel: 'bge-m3',
        createdAt: '2026-12-29T10:00:00Z',
        finishedAt: '2026-12-29T10:00:05Z',
        errorMessage: null,
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(ADMIN_USER);
      }
      if (url.endsWith('/health/ready')) {
        return jsonResponse(HEALTH_ALL_HEALTHY, 200);
      }
      if (url.endsWith('/api/v1/admin/stats')) {
        statsCallCount += 1;
        return jsonResponse(
          statsCallCount >= 2 ? { ...SAMPLE_STATS, totalChunks: 430 } : SAMPLE_STATS,
        );
      }
      if (url.includes('/api/v1/admin/reindex-jobs')) {
        const idx = Math.min(jobsCallCount, jobStates.length - 1);
        jobsCallCount += 1;
        return jsonResponse({ items: [jobStates[idx]], total: 1, page: 1, pageSize: 10 });
      }
      if (url.includes('/api/v1/collections')) {
        return jsonResponse({ items: SAMPLE_COLLECTIONS, total: 2, page: 1, pageSize: 100 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderAppAt('/admin');

    expect(await screen.findByText(fa.admin.reindex.statuses.Queued)).toBeInTheDocument();
    expect(screen.getByText(fa.admin.reindex.pollingNotice)).toBeInTheDocument();
    expect(jobsCallCount).toBe(1);
    expect(statsCallCount).toBe(1);

    // First 2s poll -> Running (5 / 10 chunks)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(await screen.findByText(fa.admin.reindex.statuses.Running)).toBeInTheDocument();
    expect(screen.getByText(fa.admin.reindex.chunkProgress(5, 10, 50))).toBeInTheDocument();
    expect(jobsCallCount).toBe(2);

    // Second 2s poll -> Completed (10 / 10 chunks), stops polling & refreshes stats
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(await screen.findByText(fa.admin.reindex.statuses.Completed)).toBeInTheDocument();
    expect(screen.getByText(fa.admin.reindex.chunkProgress(10, 10, 100))).toBeInTheDocument();
    expect(screen.queryByText(fa.admin.reindex.pollingNotice)).not.toBeInTheDocument();
    expect(jobsCallCount).toBe(3);

    await waitFor(() => {
      expect(statsCallCount).toBe(2);
      expect(screen.getByTestId('stat-chunks')).toHaveTextContent(formatPersianNumber(430));
    });

    // Advance well beyond poll interval -> no further polling requests
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(jobsCallCount).toBe(3);
  });

  it('shows ErrorAlert when /health/ready returns a non-health 500 error', async () => {
    seedSession(ADMIN_USER.roles);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(ADMIN_USER);
      }
      if (url.endsWith('/health/ready')) {
        return new Response('<html>Internal Error</html>', { status: 500 });
      }
      if (url.endsWith('/api/v1/admin/stats')) {
        return jsonResponse(SAMPLE_STATS);
      }
      if (url.includes('/api/v1/admin/reindex-jobs')) {
        return jsonResponse(emptyJobsPage());
      }
      if (url.includes('/api/v1/collections')) {
        return jsonResponse({ items: SAMPLE_COLLECTIONS, total: 2, page: 1, pageSize: 100 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderAppAt('/admin');

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.length).toBeGreaterThanOrEqual(1);
    expect(alerts[0]).toHaveTextContent(fa.errors.serverError);
  });

  it('localizes OCR modes and renders non-degenerate progress labels when totalChunks is zero', async () => {
    seedSession(ADMIN_USER.roles);

    const zeroChunkJobs: ReindexJobSummaryDto[] = [
      {
        id: 'job-zero-done',
        collectionId: 'col-1',
        collectionName: 'مجموعه خالی',
        status: 'Completed',
        totalChunks: 0,
        doneChunks: 0,
        embeddingModel: 'bge-m3',
        createdAt: '2026-12-28T08:00:00Z',
        finishedAt: '2026-12-28T08:00:02Z',
        errorMessage: null,
      },
      {
        id: 'job-zero-queued',
        collectionId: 'col-2',
        collectionName: 'مجموعه در صف',
        status: 'Queued',
        totalChunks: 0,
        doneChunks: 0,
        embeddingModel: 'bge-m3',
        createdAt: '2026-12-28T09:00:00Z',
        finishedAt: null,
        errorMessage: null,
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(ADMIN_USER);
      }
      if (url.endsWith('/health/ready')) {
        return jsonResponse(HEALTH_ALL_HEALTHY, 200);
      }
      if (url.endsWith('/api/v1/admin/stats')) {
        return jsonResponse({ ...SAMPLE_STATS, ocrMode: 'Defective' });
      }
      if (url.includes('/api/v1/admin/reindex-jobs')) {
        return jsonResponse({ items: zeroChunkJobs, total: 2, page: 1, pageSize: 10 });
      }
      if (url.includes('/api/v1/collections')) {
        return jsonResponse({ items: SAMPLE_COLLECTIONS, total: 2, page: 1, pageSize: 100 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderAppAt('/admin');

    expect(await screen.findByText(fa.admin.stats.ocrModes.Defective)).toBeInTheDocument();
    expect(screen.getByText(fa.admin.reindex.noChunksCompletedLabel)).toBeInTheDocument();
    expect(screen.getByText(fa.admin.reindex.noChunksLabel)).toBeInTheDocument();

    const progressBars = screen.getAllByRole('progressbar');
    expect(progressBars).toHaveLength(2);
    expect(progressBars[0]).toHaveAttribute('aria-valuemax', '1');
    expect(progressBars[0]).toHaveAttribute('aria-valuenow', '1');
    expect(progressBars[1]).toHaveAttribute('aria-valuemax', '1');
    expect(progressBars[1]).toHaveAttribute('aria-valuenow', '0');
  });
});
