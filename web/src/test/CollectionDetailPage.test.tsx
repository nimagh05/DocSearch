import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { tokenStorage } from '../auth/tokenStorage';
import { ToastProvider } from '../components/Toast';
import { TooltipProvider } from '../components/ui/Tooltip';
import { fa, formatPersianNumber } from '../i18n/fa';
import { CollectionDetailPage } from '../pages/CollectionDetailPage';
import { ThemeProvider } from '../theme/ThemeContext';

const COLLECTION_ID = '11111111-1111-1111-1111-111111111111';
const DOC_NEW_ID = '22222222-2222-2222-2222-222222222222';
const DOC_FAILED_ID = '33333333-3333-3333-3333-333333333333';
const DOC_SECOND_ID = '44444444-4444-4444-4444-444444444444';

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

function seedAuthSession(roles: string[] = ['User']) {
  tokenStorage.setSession({
    accessToken: 'jwt-valid-token',
    expiresAtUtc: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    roles,
  });
}

function jsonResponse(body: unknown, status = 200, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': contentType },
  });
}

function renderDetailPage() {
  return render(
    <ThemeProvider>
      <TooltipProvider delayDuration={0}>
        <AuthProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={[`/collections/${COLLECTION_ID}`]}>
              <Routes>
                <Route path="/collections/:id" element={<CollectionDetailPage />} />
                <Route path="/collections" element={<div>Collections Index</div>} />
                <Route path="/login" element={<div>Login Page</div>} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

describe('CollectionDetailPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uploads PDF via field "file" with progress, polls status to Ready, and shows details in DocumentDetailDrawer', async () => {
    seedAuthSession();
    const user = userEvent.setup();
    let docGetCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'owner-1', email: 'owner@uni.ac.ir', roles: ['User'] });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`)) {
        return jsonResponse({
          id: COLLECTION_ID,
          name: 'آیین‌نامه‌ها',
          description: 'مجموعه آزمایشی',
          role: 'Owner',
          documentCount: 1,
          createdAt: '2026-10-01T10:00:00Z',
        });
      }
      if (url.includes(`/api/v1/collections/${COLLECTION_ID}/documents`)) {
        return jsonResponse({
          items: [
            {
              id: DOC_FAILED_ID,
              collectionId: COLLECTION_ID,
              fileName: 'broken-scan.pdf',
              sizeBytes: 2048,
              status: 'Failed',
              pageCount: 2,
              createdAt: '2026-10-01T09:00:00Z',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}/members`)) {
        return jsonResponse([{ userId: 'owner-1', email: 'owner@uni.ac.ir', role: 'Owner' }]);
      }
      if (url.endsWith(`/api/v1/documents/${DOC_FAILED_ID}`)) {
        return jsonResponse({
          id: DOC_FAILED_ID,
          collectionId: COLLECTION_ID,
          fileName: 'broken-scan.pdf',
          sizeBytes: 2048,
          status: 'Failed',
          errorMessage: 'No extractable text found in PDF.',
          pageCount: 2,
          ocrPages: [1, 2],
          chunkCount: 0,
          createdAt: '2026-10-01T09:00:00Z',
          processedAt: '2026-10-01T09:01:00Z',
        });
      }
      if (url.endsWith(`/api/v1/documents/${DOC_NEW_ID}`)) {
        docGetCalls += 1;
        const status = docGetCalls === 1 ? 'Processing' : 'Ready';
        return jsonResponse({
          id: DOC_NEW_ID,
          collectionId: COLLECTION_ID,
          fileName: 'aein-91.pdf',
          sizeBytes: 4096,
          status,
          errorMessage: null,
          pageCount: status === 'Ready' ? 14 : null,
          ocrPages: status === 'Ready' ? [3] : null,
          chunkCount: status === 'Ready' ? 18 : 0,
          createdAt: '2026-10-02T10:00:00Z',
          processedAt: status === 'Ready' ? '2026-10-02T10:00:05Z' : null,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    let capturedFormData: FormData | null = null;
    class MockXHR {
      upload = { onprogress: null as ((ev: ProgressEvent) => void) | null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      status = 202;
      responseText = JSON.stringify({
        id: DOC_NEW_ID,
        collectionId: COLLECTION_ID,
        fileName: 'aein-91.pdf',
        sizeBytes: 4096,
        status: 'Uploaded',
        pageCount: null,
        createdAt: '2026-10-02T10:00:00Z',
      });
      open = vi.fn();
      setRequestHeader = vi.fn();
      getResponseHeader = vi.fn(() => null);
      abort = vi.fn();
      send = vi.fn((body: FormData) => {
        capturedFormData = body;
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: 50,
          total: 100,
        } as ProgressEvent);
        setTimeout(() => {
          this.onload?.();
        }, 10);
      });
    }
    vi.stubGlobal('XMLHttpRequest', MockXHR);

    renderDetailPage();

    expect(await screen.findByText('broken-scan.pdf')).toBeInTheDocument();
    const rowErrorHint = await screen.findByRole('button', {
      name: fa.collectionDetail.documentErrors.noExtractableText.title,
    });

    await user.click(rowErrorHint);
    const failedDrawer = await screen.findByRole('dialog');
    expect(
      within(failedDrawer).getByText(fa.collectionDetail.documentErrors.noExtractableText.guidance),
    ).toBeInTheDocument();
    expect(within(failedDrawer).getByText('No extractable text found in PDF.')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4 content'], 'aein-91.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    expect(capturedFormData?.get('file')).toBe(pdfFile);

    const table = screen.getByRole('table');
    expect(await within(table).findByText('aein-91.pdf')).toBeInTheDocument();
    expect(within(table).getByText(fa.documentStatuses.Uploaded)).toBeInTheDocument();

    await waitFor(
      () => {
        expect(within(table).getByText(fa.documentStatuses.Processing)).toBeInTheDocument();
      },
      { timeout: 3000 },
    );

    await waitFor(
      () => {
        expect(within(table).getByText(fa.documentStatuses.Ready)).toBeInTheDocument();
      },
      { timeout: 3000 },
    );

    const newRow = within(table).getByText('aein-91.pdf').closest('tr')!;
    fireEvent.click(newRow);

    const readyDrawer = await screen.findByRole('dialog');
    expect(await within(readyDrawer).findByText(formatPersianNumber(18))).toBeInTheDocument();
    expect(
      within(readyDrawer).getByText(`${formatPersianNumber(1)} (${formatPersianNumber(3)})`),
    ).toBeInTheDocument();
    expect(within(readyDrawer).getByText(formatPersianNumber(14))).toBeInTheDocument();
  });

  it('uploads two PDFs sequentially and continues to the second file when the first fails', async () => {
    seedAuthSession();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'owner-1', email: 'owner@uni.ac.ir', roles: ['User'] });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`)) {
        return jsonResponse({
          id: COLLECTION_ID,
          name: 'آپلود دسته‌ای',
          description: null,
          role: 'Owner',
          documentCount: 0,
          createdAt: '2026-10-01T10:00:00Z',
        });
      }
      if (url.includes(`/api/v1/collections/${COLLECTION_ID}/documents`)) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}/members`)) {
        return jsonResponse([{ userId: 'owner-1', email: 'owner@uni.ac.ir', role: 'Owner' }]);
      }
      if (url.endsWith(`/api/v1/documents/${DOC_SECOND_ID}`)) {
        return jsonResponse({
          id: DOC_SECOND_ID,
          collectionId: COLLECTION_ID,
          fileName: 'pass-second.pdf',
          sizeBytes: 2048,
          status: 'Ready',
          errorMessage: null,
          pageCount: 4,
          ocrPages: null,
          chunkCount: 6,
          createdAt: '2026-10-02T10:00:00Z',
          processedAt: '2026-10-02T10:00:02Z',
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const uploadOrder: string[] = [];
    const activeUploads: MockXHR[] = [];

    class MockXHR {
      upload = { onprogress: null as ((ev: ProgressEvent) => void) | null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      status = 202;
      responseText = '';
      open = vi.fn();
      setRequestHeader = vi.fn();
      getResponseHeader = vi.fn(() => null);
      abort = vi.fn();
      send = vi.fn((body: FormData) => {
        const file = body.get('file') as File;
        uploadOrder.push(file.name);
        activeUploads.push(this);
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: 40,
          total: 100,
        } as ProgressEvent);

        setTimeout(() => {
          if (file.name === 'fail-first.pdf') {
            this.status = 409;
            this.responseText = JSON.stringify({
              type: 'https://docsearch.local/errors/document.duplicate',
              title: 'Conflict',
              status: 409,
              detail: 'Duplicate document.',
              code: 'document.duplicate',
              traceId: 'trace-dup-1',
            });
          } else {
            this.status = 202;
            this.responseText = JSON.stringify({
              id: DOC_SECOND_ID,
              collectionId: COLLECTION_ID,
              fileName: file.name,
              sizeBytes: file.size,
              status: 'Uploaded',
              pageCount: null,
              createdAt: '2026-10-02T10:00:00Z',
            });
          }
          this.onload?.();
        }, 25);
      });
    }
    vi.stubGlobal('XMLHttpRequest', MockXHR);

    renderDetailPage();

    expect(await screen.findByText(fa.collectionDetail.dropTitleMultiple)).toBeInTheDocument();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toHaveAttribute('multiple');

    const failPdf = new File(['%PDF-1.4 fail'], 'fail-first.pdf', { type: 'application/pdf' });
    const passPdf = new File(['%PDF-1.4 pass'], 'pass-second.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [failPdf, passPdf] } });

    // Only the first upload should start initially (strict sequential queue).
    expect(uploadOrder).toEqual(['fail-first.pdf']);
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');

    // First fails with duplicate error, then second uploads automatically.
    expect(await screen.findByText(fa.errors.duplicateDocument)).toBeInTheDocument();
    await waitFor(() => {
      expect(uploadOrder).toEqual(['fail-first.pdf', 'pass-second.pdf']);
    });

    expect(await screen.findByText(fa.collectionDetail.uploadQueue.success)).toBeInTheDocument();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('pass-second.pdf')).toBeInTheDocument();
    expect(within(table).queryByText('fail-first.pdf')).not.toBeInTheDocument();
  });

  it('sends debounced server-side ?q= search and Radix Select status filter', async () => {
    seedAuthSession();
    const user = userEvent.setup();
    const documentRequests: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'viewer-1', email: 'viewer@uni.ac.ir', roles: ['User'] });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`)) {
        return jsonResponse({
          id: COLLECTION_ID,
          name: 'مجموعه جستجو',
          description: null,
          role: 'Viewer',
          documentCount: 1,
          createdAt: '2026-10-01T10:00:00Z',
        });
      }
      if (url.includes(`/api/v1/collections/${COLLECTION_ID}/documents`)) {
        documentRequests.push(url);
        return jsonResponse({
          items: [
            {
              id: DOC_NEW_ID,
              collectionId: COLLECTION_ID,
              fileName: 'thesis-guide.pdf',
              sizeBytes: 1024,
              status: 'Ready',
              pageCount: 10,
              createdAt: '2026-10-01T10:00:00Z',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderDetailPage();

    expect(await screen.findByText('thesis-guide.pdf')).toBeInTheDocument();
    expect(documentRequests).toHaveLength(1);

    const searchInput = screen.getByLabelText(fa.collectionDetail.searchLabel);
    await user.type(searchInput, 'thesis');

    // Should not fire a server request immediately before the 300ms debounce settles.
    expect(documentRequests).toHaveLength(1);

    await waitFor(
      () => {
        expect(documentRequests.some((url) => url.includes('q=thesis'))).toBe(true);
      },
      { timeout: 1500 },
    );

    const statusTrigger = screen.getByRole('combobox', {
      name: fa.collectionDetail.statusFilterLabel,
    });
    await user.click(statusTrigger);
    await user.click(await screen.findByRole('option', { name: fa.documentStatuses.Ready }));

    await waitFor(() => {
      expect(
        documentRequests.some((url) => url.includes('q=thesis') && url.includes('status=Ready')),
      ).toBe(true);
    });

    await user.click(screen.getByRole('button', { name: fa.collectionDetail.clearSearch }));

    await waitFor(() => {
      const latest = documentRequests[documentRequests.length - 1];
      expect(latest).toContain('status=Ready');
      expect(latest).not.toContain('q=');
    });
  });

  it('hides upload, delete, reprocess, members tab, and admin reindex for Viewer role and downloads PDF with Bearer header', async () => {
    seedAuthSession(['User']);
    const user = userEvent.setup();
    const authHeadersSent: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string> | undefined;
      if (headers?.Authorization) {
        authHeadersSent.push(headers.Authorization);
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'viewer-1', email: 'viewer@uni.ac.ir', roles: ['User'] });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`)) {
        return jsonResponse({
          id: COLLECTION_ID,
          name: 'مجموعه خواندنی',
          description: null,
          role: 'Viewer',
          documentCount: 1,
          createdAt: '2026-10-01T10:00:00Z',
        });
      }
      if (url.includes(`/api/v1/collections/${COLLECTION_ID}/documents`)) {
        return jsonResponse({
          items: [
            {
              id: DOC_NEW_ID,
              collectionId: COLLECTION_ID,
              fileName: 'reg-1403.pdf',
              sizeBytes: 1024,
              status: 'Ready',
              pageCount: 5,
              createdAt: '2026-10-01T10:00:00Z',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      if (url.endsWith(`/api/v1/documents/${DOC_NEW_ID}/file`)) {
        return new Response(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pdf-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderDetailPage();

    expect(await screen.findByText('reg-1403.pdf')).toBeInTheDocument();
    expect(screen.queryByText(fa.collectionDetail.uploadSectionTitle)).not.toBeInTheDocument();
    expect(screen.queryByText(fa.collectionDetail.membersSectionTitle)).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: new RegExp(fa.collectionDetail.tabs.members) })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: fa.collectionDetail.reindex })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: fa.collectionDetail.deleteDocument })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: fa.collectionDetail.reprocess })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: fa.collectionDetail.downloadPdf }));

    await waitFor(() => {
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    });
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(authHeadersSent).toContain('Bearer jwt-valid-token');
    expect(revokeSpy).not.toHaveBeenCalled();
  });

  it('shows Admin-only Reindex shortcut button, calls reindex API, and handles 409 conflict', async () => {
    seedAuthSession(['Admin']);
    const user = userEvent.setup();
    let reindexAttempts = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'admin-1', email: 'admin@uni.ac.ir', roles: ['Admin'] });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`)) {
        return jsonResponse({
          id: COLLECTION_ID,
          name: 'مجموعه مدیریتی',
          description: null,
          role: 'Viewer',
          documentCount: 0,
          createdAt: '2026-10-01T10:00:00Z',
        });
      }
      if (url.includes(`/api/v1/collections/${COLLECTION_ID}/documents`)) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
      }
      if (url.endsWith(`/api/v1/admin/collections/${COLLECTION_ID}/reindex`) && method === 'POST') {
        reindexAttempts += 1;
        if (reindexAttempts === 1) {
          return jsonResponse({ jobId: 'job-123' }, 202);
        }
        return jsonResponse(
          {
            type: 'https://docsearch.local/errors/reindex.already_running',
            title: 'Conflict',
            status: 409,
            detail: 'A reindex job is already running for this collection.',
            code: 'reindex.already_running',
            traceId: 'trace-reindex-409',
          },
          409,
          'application/problem+json',
        );
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderDetailPage();

    const reindexBtn = await screen.findByRole('button', { name: fa.collectionDetail.reindex });
    await user.click(reindexBtn);

    expect(await screen.findByText(fa.collectionDetail.reindexStarted)).toBeInTheDocument();

    await user.click(reindexBtn);
    expect(await screen.findByText(fa.errors.reindexAlreadyRunning)).toBeInTheDocument();
  });

  it('switches Radix Tabs between Documents and Members, scopes errors, protects owner, edits roles inline, and confirms deletion via ConfirmDialog', async () => {
    seedAuthSession(['User']);
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'owner-1', email: 'owner@uni.ac.ir', roles: ['User'] });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`) && method === 'GET') {
        return jsonResponse({
          id: COLLECTION_ID,
          name: 'آیین‌نامه‌ها',
          description: 'توضیح',
          role: 'Owner',
          documentCount: 1,
          createdAt: '2026-10-01T10:00:00Z',
        });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`) && method === 'PUT') {
        return jsonResponse(
          {
            type: 'https://docsearch.local/errors/collection.name_taken',
            title: 'Conflict',
            status: 409,
            detail: 'A collection with this name already exists.',
            code: 'collection.name_taken',
            traceId: 'trace-edit-409',
          },
          409,
          'application/problem+json',
        );
      }
      if (url.includes(`/api/v1/collections/${COLLECTION_ID}/documents`)) {
        return jsonResponse({
          items: [
            {
              id: DOC_NEW_ID,
              collectionId: COLLECTION_ID,
              fileName: 'aein.pdf',
              sizeBytes: 2048,
              status: 'Ready',
              pageCount: 3,
              createdAt: '2026-10-01T10:00:00Z',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      if (url.endsWith(`/api/v1/documents/${DOC_NEW_ID}`) && method === 'GET') {
        return jsonResponse({
          id: DOC_NEW_ID,
          collectionId: COLLECTION_ID,
          fileName: 'aein.pdf',
          sizeBytes: 2048,
          status: 'Ready',
          errorMessage: null,
          pageCount: 3,
          ocrPages: null,
          chunkCount: 5,
          createdAt: '2026-10-01T10:00:00Z',
          processedAt: '2026-10-01T10:01:00Z',
        });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}/members`) && method === 'GET') {
        return jsonResponse([
          { userId: 'owner-1', email: 'owner@uni.ac.ir', role: 'Owner' },
          { userId: 'member-2', email: 'student@uni.ac.ir', role: 'Viewer' },
        ]);
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}/members`) && method === 'PUT') {
        const body = JSON.parse(String(init?.body)) as { email: string; role: string };
        if (body.email === 'missing@uni.ac.ir') {
          return jsonResponse(
            {
              type: 'https://docsearch.local/errors/resource.not_found',
              title: 'Resource not found',
              status: 404,
              detail: 'User with this email was not found.',
              code: 'resource.not_found',
              traceId: 'trace-member-404',
            },
            404,
            'application/problem+json',
          );
        }
        return jsonResponse({ userId: 'member-2', email: 'student@uni.ac.ir', role: body.role });
      }
      if (url.endsWith(`/api/v1/documents/${DOC_NEW_ID}`) && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderDetailPage();

    // Wait for initial load; Reindex button must be hidden for non-Admin Owner.
    expect(await screen.findByText('aein.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: fa.collectionDetail.reindex })).not.toBeInTheDocument();

    // Switch to Members tab via Radix Tabs.
    await user.click(screen.getByRole('tab', { name: new RegExp(fa.collectionDetail.tabs.members) }));

    const membersRegion = await screen.findByRole('region', {
      name: fa.collectionDetail.membersSectionTitle,
    });
    expect(within(membersRegion).getByText(fa.collectionDetail.members.primaryOwnerBadge)).toBeInTheDocument();
    expect(
      within(membersRegion).getAllByRole('button', { name: fa.collectionDetail.members.removeButton }),
    ).toHaveLength(1);

    await user.type(
      within(membersRegion).getByLabelText(fa.collectionDetail.members.emailLabel),
      'missing@uni.ac.ir',
    );
    await user.click(
      within(membersRegion).getByRole('button', { name: fa.collectionDetail.members.addButton }),
    );
    expect(await within(membersRegion).findByText(fa.errors.memberUserNotFound)).toBeInTheDocument();

    // Inline role change via Radix Select.
    const rowRoleTrigger = within(membersRegion).getByRole('combobox', {
      name: fa.collectionDetail.members.rowRoleAriaLabel('student@uni.ac.ir'),
    });
    await user.click(rowRoleTrigger);
    await user.click(await screen.findByRole('option', { name: fa.roles.Editor }));
    expect(
      await screen.findByText(
        fa.collectionDetail.members.roleUpdatedSuccess('student@uni.ac.ir', fa.roles.Editor),
      ),
    ).toBeInTheDocument();

    // Edit metadata validation + 409 error cleared on cancel.
    await user.click(screen.getByRole('button', { name: fa.collections.editCollection }));
    const editNameInput = screen.getByLabelText(fa.collections.nameLabel);
    await user.clear(editNameInput);
    await user.click(screen.getByRole('button', { name: fa.common.save }));
    expect(screen.getByText(fa.collections.nameRequired)).toBeInTheDocument();

    await user.type(editNameInput, 'نام تکراری');
    await user.click(screen.getByRole('button', { name: fa.common.save }));
    expect(await screen.findByText(fa.errors.collectionNameTaken)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: fa.common.cancel }));
    expect(screen.queryByText(fa.errors.collectionNameTaken)).not.toBeInTheDocument();

    // Switch back to Documents tab and delete from inside DocumentDetailDrawer -> ConfirmDialog.
    await user.click(screen.getByRole('tab', { name: new RegExp(fa.collectionDetail.tabs.documents) }));
    const docsRegion = await screen.findByRole('region', {
      name: fa.collectionDetail.documentsSectionTitle,
    });
    await user.click(within(docsRegion).getByRole('button', { name: fa.common.details }));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText(formatPersianNumber(5))).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: fa.collectionDetail.deleteDocument }));

    const confirmDialog = await screen.findByRole('dialog', {
      name: fa.collectionDetail.confirmDeleteDocumentTitle,
    });
    expect(
      within(confirmDialog).getByText(fa.collectionDetail.confirmDeleteDocument('aein.pdf')),
    ).toBeInTheDocument();
    await user.click(
      within(confirmDialog).getByRole('button', { name: fa.collectionDetail.deleteDocument }),
    );

    await waitFor(() => {
      expect(within(docsRegion).queryByText('aein.pdf')).not.toBeInTheDocument();
    });
  });

  it('locks self row when multiple Owners exist and rolls back inline Radix Select on 409 collection.owner_protected', async () => {
    seedAuthSession(['User']);
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'owner-2', email: 'co-owner@uni.ac.ir', roles: ['User'] });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`)) {
        return jsonResponse({
          id: COLLECTION_ID,
          name: 'مجموعه مشترک',
          description: null,
          role: 'Owner',
          documentCount: 0,
          createdAt: '2026-10-01T10:00:00Z',
        });
      }
      if (url.includes(`/api/v1/collections/${COLLECTION_ID}/documents`)) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}/members`) && method === 'GET') {
        return jsonResponse([
          { userId: 'owner-1', email: 'primary@uni.ac.ir', role: 'Owner' },
          { userId: 'owner-2', email: 'co-owner@uni.ac.ir', role: 'Owner' },
        ]);
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}/members`) && method === 'PUT') {
        return jsonResponse(
          {
            type: 'https://docsearch.local/errors/collection.owner_protected',
            title: 'Conflict',
            status: 409,
            detail: 'Cannot demote the collection owner.',
            code: 'collection.owner_protected',
            traceId: 'trace-owner-409',
          },
          409,
          'application/problem+json',
        );
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderDetailPage();

    await user.click(
      await screen.findByRole('tab', { name: new RegExp(fa.collectionDetail.tabs.members) }),
    );
    const membersRegion = await screen.findByRole('region', {
      name: fa.collectionDetail.membersSectionTitle,
    });
    expect(
      within(membersRegion).queryByText(fa.collectionDetail.members.primaryOwnerBadge),
    ).not.toBeInTheDocument();
    expect(within(membersRegion).getByText(fa.collectionDetail.members.youBadge)).toBeInTheDocument();

    const otherOwnerSelect = within(membersRegion).getByRole('combobox', {
      name: fa.collectionDetail.members.rowRoleAriaLabel('primary@uni.ac.ir'),
    });
    expect(otherOwnerSelect).toHaveTextContent(fa.roles.Owner);

    await user.click(otherOwnerSelect);
    await user.click(await screen.findByRole('option', { name: fa.roles.Viewer }));

    expect(await within(membersRegion).findByText(fa.errors.ownerProtectedDemote)).toBeInTheDocument();
    expect(otherOwnerSelect).toHaveTextContent(fa.roles.Owner);
  });

  it('shows inline preview icon button on Ready/Uploaded documents, hides on Failed, and opens PdfPreviewDrawer with ?inline=true', async () => {
    seedAuthSession(['User']);
    const user = userEvent.setup();
    const fetchedPdfUrls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ id: 'viewer-1', email: 'viewer@uni.ac.ir', roles: ['User'] });
      }
      if (url.endsWith(`/api/v1/collections/${COLLECTION_ID}`)) {
        return jsonResponse({
          id: COLLECTION_ID,
          name: 'مجموعه پیش‌نمایش',
          description: null,
          role: 'Viewer',
          documentCount: 3,
          createdAt: '2026-10-01T10:00:00Z',
        });
      }
      if (url.includes(`/api/v1/collections/${COLLECTION_ID}/documents`)) {
        return jsonResponse({
          items: [
            {
              id: DOC_NEW_ID,
              collectionId: COLLECTION_ID,
              fileName: 'ready-doc.pdf',
              sizeBytes: 1024,
              status: 'Ready',
              pageCount: 5,
              createdAt: '2026-10-01T10:00:00Z',
            },
            {
              id: DOC_SECOND_ID,
              collectionId: COLLECTION_ID,
              fileName: 'uploaded-doc.pdf',
              sizeBytes: 2048,
              status: 'Uploaded',
              pageCount: null,
              createdAt: '2026-10-01T10:01:00Z',
            },
            {
              id: DOC_FAILED_ID,
              collectionId: COLLECTION_ID,
              fileName: 'failed-doc.pdf',
              sizeBytes: 512,
              status: 'Failed',
              pageCount: null,
              createdAt: '2026-10-01T10:02:00Z',
            },
          ],
          total: 3,
          page: 1,
          pageSize: 20,
        });
      }
      if (url.endsWith(`/api/v1/documents/${DOC_SECOND_ID}`)) {
        return jsonResponse({
          id: DOC_SECOND_ID,
          collectionId: COLLECTION_ID,
          fileName: 'uploaded-doc.pdf',
          sizeBytes: 2048,
          status: 'Uploaded',
          errorMessage: null,
          pageCount: null,
          ocrPages: null,
          chunkCount: 0,
          createdAt: '2026-10-01T10:01:00Z',
          processedAt: null,
        });
      }
      if (url.includes(`/api/v1/documents/${DOC_NEW_ID}/file`)) {
        fetchedPdfUrls.push(url);
        return new Response(new TextEncoder().encode('%PDF-1.4'), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:col-preview-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    renderDetailPage();

    const table = await screen.findByRole('table');
    expect(
      within(table).getByRole('button', { name: fa.pdfPreview.previewButtonLabel('ready-doc.pdf') }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('button', {
        name: fa.pdfPreview.previewButtonLabel('uploaded-doc.pdf'),
      }),
    ).toBeInTheDocument();
    expect(
      within(table).queryByRole('button', {
        name: fa.pdfPreview.previewButtonLabel('failed-doc.pdf'),
      }),
    ).not.toBeInTheDocument();

    await user.click(
      within(table).getByRole('button', { name: fa.pdfPreview.previewButtonLabel('ready-doc.pdf') }),
    );

    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('ready-doc.pdf')).toBeInTheDocument();
    const iframe = await within(drawer).findByTitle(fa.pdfPreview.iframeTitle('ready-doc.pdf', null));
    expect(iframe).toHaveAttribute('src', 'blob:col-preview-1#view=FitH');
    expect(fetchedPdfUrls).toEqual([`/api/v1/documents/${DOC_NEW_ID}/file?inline=true`]);

    await user.click(within(drawer).getByRole('button', { name: fa.common.close }));
    await waitFor(() => {
      expect(revokeSpy).toHaveBeenCalledWith('blob:col-preview-1');
    });
  });
});
