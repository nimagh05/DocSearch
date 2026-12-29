import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { collectionsApi } from '../api/endpoints';
import type { CollectionDto } from '../api/types';
import { AuthProvider } from '../auth/AuthContext';
import { tokenStorage } from '../auth/tokenStorage';
import { ToastProvider } from '../components/Toast';
import { TooltipProvider } from '../components/ui/Tooltip';
import { fa } from '../i18n/fa';
import { CollectionsPage } from '../pages/CollectionsPage';
import { ThemeProvider } from '../theme/ThemeContext';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {
        return undefined;
      }
      unobserve() {
        return undefined;
      }
      disconnect() {
        return undefined;
      }
    };
  }

  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => undefined;
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => undefined;
  }
});

function seedAuth() {
  tokenStorage.setSession({
    accessToken: 'jwt-collections-token',
    expiresAtUtc: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    roles: ['User'],
  });
}

function renderCollections() {
  return render(
    <ThemeProvider>
      <TooltipProvider delayDuration={0}>
        <ToastProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={['/collections']}>
              <Routes>
                <Route path="/collections" element={<CollectionsPage />} />
                <Route path="/login" element={<div>Login Page</div>} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </ToastProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_COLLECTIONS: CollectionDto[] = [
  {
    id: 'c1',
    name: 'پژوهش و پایان نامه',
    description: 'دستورالعمل نگارش رساله',
    role: 'Viewer',
    documentCount: 1,
    createdAt: '2026-10-03T10:00:00Z',
  },
  {
    id: 'c2',
    name: 'آیین‌نامه آموزشی',
    description: 'English academic regulations guide',
    role: 'Owner',
    documentCount: 8,
    createdAt: '2026-10-02T10:00:00Z',
  },
  {
    id: 'c3',
    name: 'بخشنامه‌های دانشجویی',
    description: 'مقررات رفاهی و خوابگاه‌ها',
    role: 'Editor',
    documentCount: 3,
    createdAt: '2026-10-01T10:00:00Z',
  },
];

describe('collectionsApi.list', () => {
  it('omits q when undefined, empty, or whitespace and trims non-empty q', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      requestedUrls.push(String(input));
      return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
    });

    await collectionsApi.list(1, 20, undefined);
    await collectionsApi.list(1, 20, undefined, '');
    await collectionsApi.list(1, 20, undefined, '   ');
    await collectionsApi.list(2, 10, undefined, '  آیین‌نامه  ');

    expect(requestedUrls).toEqual([
      '/api/v1/collections?page=1&pageSize=20',
      '/api/v1/collections?page=1&pageSize=20',
      '/api/v1/collections?page=1&pageSize=20',
      '/api/v1/collections?page=2&pageSize=10&q=%D8%A2%DB%8C%DB%8C%D9%86%E2%80%8C%D9%86%D8%A7%D9%85%D9%87',
    ]);
  });
});

describe('CollectionsPage', () => {
  it('shows skeleton loader, role badges, Jalali dates, action links, and <bdi> description without dir="auto"', async () => {
    seedAuth();
    const requestedUrls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] });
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

    renderCollections();

    expect(screen.getByRole('status', { name: fa.common.loading })).toBeInTheDocument();

    expect(await screen.findByText('آیین‌نامه آموزشی')).toBeInTheDocument();
    expect(screen.getByText('پژوهش و پایان نامه')).toBeInTheDocument();
    expect(screen.getByText('بخشنامه‌های دانشجویی')).toBeInTheDocument();
    expect(screen.getByText(fa.collections.totalBadge(3))).toBeInTheDocument();

    expect(screen.getByText(fa.roles.Owner)).toBeInTheDocument();
    expect(screen.getByText(fa.roles.Editor)).toBeInTheDocument();
    expect(screen.getByText(fa.roles.Viewer)).toBeInTheDocument();

    const expectedDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date('2026-10-02T10:00:00Z'));
    expect(screen.getByText(expectedDate)).toBeInTheDocument();

    // Description paragraph inherits RTL alignment while wrapping text in <bdi>
    const descBdi = screen.getByText('English academic regulations guide');
    expect(descBdi.tagName).toBe('BDI');
    expect(descBdi.closest('p')).not.toHaveAttribute('dir', 'auto');

    const ownerArticle = screen.getByText('آیین‌نامه آموزشی').closest('article');
    expect(ownerArticle).not.toBeNull();
    expect(
      within(ownerArticle!).getByRole('link', { name: fa.collections.openCollection }),
    ).toHaveAttribute('href', '/collections/c2');
    expect(
      within(ownerArticle!).getByRole('link', { name: fa.collections.askInCollection }),
    ).toHaveAttribute('href', '/chat?collectionId=c2');

    expect(requestedUrls.some((url) => url === '/api/v1/collections?page=1&pageSize=20')).toBe(true);
  });

  it('creates a collection via the Radix Dialog with validation, API error handling, and reset on close', async () => {
    seedAuth();
    const user = userEvent.setup();
    const collections: CollectionDto[] = [...SAMPLE_COLLECTIONS];
    let shouldFailCreate = true;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] });
      }
      if (method === 'GET' && url.includes('/api/v1/collections')) {
        return jsonResponse({
          items: collections,
          total: collections.length,
          page: 1,
          pageSize: 20,
        });
      }
      if (method === 'POST' && url.endsWith('/api/v1/collections')) {
        if (shouldFailCreate) {
          shouldFailCreate = false;
          return jsonResponse(
            {
              type: 'about:blank',
              title: 'Conflict',
              status: 409,
              detail: 'A collection with this name already exists.',
              code: 'collection.name_taken',
              traceId: 'trace-dup-1',
            },
            409,
          );
        }
        const payload = JSON.parse(String(init?.body)) as {
          name: string;
          description: string | null;
        };
        const created: CollectionDto = {
          id: 'c4',
          name: payload.name,
          description: payload.description,
          role: 'Owner',
          documentCount: 0,
          createdAt: '2026-10-04T12:00:00Z',
        };
        collections.unshift(created);
        return jsonResponse(created, 201);
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderCollections();
    expect(await screen.findByText('آیین‌نامه آموزشی')).toBeInTheDocument();

    // Open dialog
    await user.click(screen.getByRole('button', { name: fa.collections.newCollection }));
    const dialog = screen.getByRole('dialog', { name: fa.collections.newCollection });
    expect(dialog).toHaveAttribute('dir', 'rtl');

    // Submit empty -> validation error
    await user.click(within(dialog).getByRole('button', { name: fa.common.create }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(fa.collections.nameRequired);

    // Submit duplicate -> API error rendered inside dialog while keeping inputs
    const nameInput = within(dialog).getByLabelText(fa.collections.nameLabel);
    const descInput = within(dialog).getByLabelText(fa.collections.descriptionLabel);
    await user.type(nameInput, 'مجموعه تکراری');
    await user.type(descInput, 'توضیح آزمایشی');
    await user.click(within(dialog).getByRole('button', { name: fa.common.create }));
    expect(await within(dialog).findByText(fa.errors.collectionNameTaken)).toBeInTheDocument();
    expect(nameInput).toHaveValue('مجموعه تکراری');

    // Cancel and reopen -> form state and errors reset cleanly
    await user.click(within(dialog).getByRole('button', { name: fa.common.cancel }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: fa.collections.newCollection }));
    const reopenedDialog = screen.getByRole('dialog', { name: fa.collections.newCollection });
    expect(within(reopenedDialog).getByLabelText(fa.collections.nameLabel)).toHaveValue('');
    expect(within(reopenedDialog).getByLabelText(fa.collections.descriptionLabel)).toHaveValue('');
    expect(within(reopenedDialog).queryByRole('alert')).not.toBeInTheDocument();

    // Submit valid collection -> closes dialog, shows toast, refreshes list
    await user.type(
      within(reopenedDialog).getByLabelText(fa.collections.nameLabel),
      'آیین‌نامه‌های ۱۴۰۴',
    );
    await user.type(
      within(reopenedDialog).getByLabelText(fa.collections.descriptionLabel),
      'مجموعه جدید دانشکده',
    );
    await user.click(within(reopenedDialog).getByRole('button', { name: fa.common.create }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('آیین‌نامه‌های ۱۴۰۴')).toBeInTheDocument();
    expect(screen.getByText(fa.collections.createdSuccess)).toBeInTheDocument();
  });

  it('sends debounced ?q= search resetting to page 1 and clears search immediately', async () => {
    seedAuth();
    const user = userEvent.setup();
    const listRequests: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] });
      }
      if (url.includes('/api/v1/collections')) {
        listRequests.push(url);
        const parsed = new URL(url, 'http://localhost');
        const q = parsed.searchParams.get('q') ?? '';
        const page = Number(parsed.searchParams.get('page') ?? '1');

        if (q === 'academic') {
          return jsonResponse({
            items: [SAMPLE_COLLECTIONS[1]],
            total: 1,
            page: 1,
            pageSize: 20,
          });
        }
        if (q === 'missing') {
          return jsonResponse({
            items: [],
            total: 0,
            page: 1,
            pageSize: 20,
          });
        }
        if (page === 2) {
          return jsonResponse({
            items: [SAMPLE_COLLECTIONS[2]],
            total: 21,
            page: 2,
            pageSize: 20,
          });
        }
        return jsonResponse({
          items: SAMPLE_COLLECTIONS,
          total: 21,
          page: 1,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderCollections();
    expect(await screen.findByText('آیین‌نامه آموزشی')).toBeInTheDocument();

    // Move to page 2 first so we verify search resets page to 1
    await user.click(screen.getByRole('button', { name: fa.common.nextPage }));
    expect(await screen.findByText(fa.common.pageOf(2, 2))).toBeInTheDocument();
    expect(listRequests.at(-1)).toBe('/api/v1/collections?page=2&pageSize=20');

    const countBeforeSearch = listRequests.length;
    const searchInput = screen.getByRole('searchbox', { name: fa.collections.filterLabel });
    await user.type(searchInput, 'academic');

    // Immediately after typing, debounce should still be waiting
    expect(listRequests.length).toBe(countBeforeSearch);

    await waitFor(
      () => {
        expect(listRequests).toContain('/api/v1/collections?page=1&pageSize=20&q=academic');
      },
      { timeout: 1500 },
    );

    expect(await screen.findByText(fa.collections.searchResultsBadge(1))).toBeInTheDocument();
    expect(screen.getByText('آیین‌نامه آموزشی')).toBeInTheDocument();
    expect(screen.queryByText('پژوهش و پایان نامه')).not.toBeInTheDocument();

    // Clear search button resets query immediately without q parameter
    await user.click(screen.getByRole('button', { name: fa.collections.clearSearch }));
    expect(searchInput).toHaveValue('');

    await waitFor(() => {
      expect(listRequests.at(-1)).toBe('/api/v1/collections?page=1&pageSize=20');
    });
    expect(await screen.findByText('پژوهش و پایان نامه')).toBeInTheDocument();

    // Search with no matches shows dedicated search empty state with clear CTA
    await user.type(searchInput, 'missing');
    expect(await screen.findByText(fa.collections.searchEmptyTitle)).toBeInTheDocument();
    expect(screen.getByText(fa.collections.searchEmptyDescription('missing'))).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: fa.collections.filterLabel })).toBeInTheDocument();

    const clearButtons = screen.getAllByRole('button', { name: fa.collections.clearSearch });
    await user.click(clearButtons[clearButtons.length - 1]);
    expect(await screen.findByText('آیین‌نامه آموزشی')).toBeInTheDocument();
  });

  it('sorts loaded collections by document count and name via Radix Select', async () => {
    seedAuth();
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] });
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

    renderCollections();
    expect(await screen.findByText('پژوهش و پایان نامه')).toBeInTheDocument();

    const getCardTitles = () =>
      screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent?.trim());

    // Default: newest first
    expect(getCardTitles()).toEqual([
      'پژوهش و پایان نامه',
      'آیین‌نامه آموزشی',
      'بخشنامه‌های دانشجویی',
    ]);

    const sortTrigger = screen.getByRole('combobox', { name: fa.collections.sortLabel });
    await user.click(sortTrigger);
    await user.click(await screen.findByRole('option', { name: fa.collections.sortOptions.documents }));

    expect(getCardTitles()).toEqual([
      'آیین‌نامه آموزشی',
      'بخشنامه‌های دانشجویی',
      'پژوهش و پایان نامه',
    ]);

    await user.click(sortTrigger);
    await user.click(await screen.findByRole('option', { name: fa.collections.sortOptions.name }));

    const expectedAlphabetical = [...SAMPLE_COLLECTIONS]
      .sort((a, b) => a.name.localeCompare(b.name, 'fa'))
      .map((item) => item.name);
    expect(getCardTitles()).toEqual(expectedAlphabetical);
  });

  it('shows empty workspace CTA when user has no collections yet', async () => {
    seedAuth();
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] });
      }
      if (url.includes('/api/v1/collections')) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderCollections();

    expect(await screen.findByText(fa.collections.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(fa.collections.emptyDescription)).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: fa.collections.filterLabel })).not.toBeInTheDocument();

    const newButtons = screen.getAllByRole('button', { name: fa.collections.newCollection });
    await user.click(newButtons[newButtons.length - 1]);
    expect(screen.getByRole('dialog', { name: fa.collections.newCollection })).toBeInTheDocument();
  });

  it('shows error alert without empty state on fetch failure and retries successfully', async () => {
    seedAuth();
    const user = userEvent.setup();
    let shouldFail = true;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] });
      }
      if (url.includes('/api/v1/collections')) {
        if (shouldFail) {
          shouldFail = false;
          return jsonResponse(
            {
              type: 'about:blank',
              title: 'Server Error',
              status: 500,
              detail: 'Database unavailable',
              code: 'server.error',
              traceId: 'trace-col-err',
            },
            500,
          );
        }
        return jsonResponse({
          items: [SAMPLE_COLLECTIONS[1]],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderCollections();

    expect(await screen.findByRole('alert')).toHaveTextContent(fa.errors.serverError);
    expect(screen.queryByText(fa.collections.emptyTitle)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: fa.common.retry }));
    expect(await screen.findByText('آیین‌نامه آموزشی')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
