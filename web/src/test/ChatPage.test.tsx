import fs from 'node:fs';
import path from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { tokenStorage } from '../auth/tokenStorage';
import { ToastProvider } from '../components/Toast';
import { TooltipProvider } from '../components/ui/Tooltip';
import { fa } from '../i18n/fa';
import { ChatPage } from '../pages/ChatPage';
import { ThemeProvider } from '../theme/ThemeContext';

const COL_1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const COL_2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

function seedAuth() {
  tokenStorage.setSession({
    accessToken: 'jwt-chat-token',
    expiresAtUtc: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    roles: ['User'],
  });
}

function renderChat(initialEntry = `/chat?collectionId=${COL_2}`) {
  return render(
    <ThemeProvider>
      <TooltipProvider delayDuration={0}>
        <AuthProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={[initialEntry]}>
              <Routes>
                <Route path="/chat" element={<ChatPage />} />
                <Route path="/login" element={<div>Login Page</div>} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
        await Promise.resolve();
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

describe('ChatPage V2 streaming experience and RTL hygiene', () => {
  it('enforces lang="fa" dir="rtl" in index.html without external CDN links', () => {
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(indexHtml).toMatch(/<html\s+lang="fa"\s+dir="rtl"/i);
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|cdn\.|unpkg\.com|jsdelivr/i);
  });

  it('pre-selects collectionId, populates composer from starter prompt, streams SSE meta/delta/done with timings, highlights citation, and copies answer', async () => {
    seedAuth();
    const user = userEvent.setup();
    const scrollIntoViewMock = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    let capturedAskBody: { collectionIds?: string[]; question?: string } | null = null;
    let capturedAuthHeader: string | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/collections')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: COL_1,
                name: 'آیین‌نامه کارشناسی',
                description: null,
                role: 'Viewer',
                documentCount: 1,
                createdAt: '2026-10-01T00:00:00Z',
              },
              {
                id: COL_2,
                name: 'آیین‌نامه ارشد',
                description: null,
                role: 'Viewer',
                documentCount: 2,
                createdAt: '2026-10-01T00:00:00Z',
              },
            ],
            total: 2,
            page: 1,
            pageSize: 100,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/conversations')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/ask/stream')) {
        capturedAskBody = JSON.parse(String(init?.body)) as {
          collectionIds?: string[];
          question?: string;
        };
        capturedAuthHeader = (init?.headers as Record<string, string>)?.Authorization ?? null;
        return sseResponse([
          `event: meta\ndata: ${JSON.stringify({
            conversationId: 'conv-1',
            sources: [
              {
                index: 1,
                documentId: 'doc-91',
                fileName: 'aein-91.pdf',
                page: 12,
                sectionTitle: 'ماده ۱۲',
                snippet: 'حداکثر واحد مجاز در نیمسال ۲۰ واحد است.',
                score: 0.87,
              },
            ],
          })}\n\n`,
          `event: delta\ndata: ${JSON.stringify({ text: 'سقف مجاز ' })}\n\n`,
          `event: delta\ndata: ${JSON.stringify({ text: '۲۰ واحد است [1].' })}\n\n`,
          `event: done\ndata: ${JSON.stringify({
            conversationId: 'conv-1',
            answer: 'سقف مجاز ۲۰ واحد است [1].',
            notFound: false,
            degraded: false,
            sources: [
              {
                index: 1,
                documentId: 'doc-91',
                fileName: 'aein-91.pdf',
                page: 12,
                sectionTitle: 'ماده ۱۲',
                snippet: 'حداکثر واحد مجاز در نیمسال ۲۰ واحد است.',
                score: 0.87,
              },
            ],
            embedRetrieveMs: 125,
            llmMs: 440,
          })}\n\n`,
        ]);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const { container } = renderChat(`/chat?collectionId=${COL_2}`);

    const arshadCheckbox = await screen.findByLabelText('آیین‌نامه ارشد');
    const bsCheckbox = screen.getByLabelText('آیین‌نامه کارشناسی');
    expect(arshadCheckbox).toBeChecked();
    expect(bsCheckbox).not.toBeChecked();

    // Active collection chip appears above composer
    expect(
      screen.getByRole('button', { name: fa.chat.removeCollectionAria('آیین‌نامه ارشد') }),
    ).toBeInTheDocument();

    // Starter prompt populates composer
    const firstStarter = fa.chat.starterPrompts[0];
    await user.click(screen.getByRole('button', { name: new RegExp(firstStarter.title) }));

    const composer = screen.getByLabelText(fa.chat.questionLabel);
    expect(composer).toHaveValue(firstStarter.prompt);
    expect(composer).toHaveAttribute('dir', 'rtl');

    // Shift+Enter inserts newline without submitting
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(composer).toHaveValue(`${firstStarter.prompt}\n`);
    expect(capturedAskBody).toBeNull();

    // Enter submits the question
    await user.keyboard('{Enter}');

    expect(await screen.findByText(/سقف مجاز ۲۰ واحد است/)).toBeInTheDocument();
    expect(capturedAuthHeader).toBe('Bearer jwt-chat-token');
    expect(capturedAskBody?.collectionIds).toEqual([COL_2]);
    expect(screen.getByText(fa.chat.timingRetrieve(125))).toBeInTheDocument();
    expect(screen.getByText(fa.chat.timingLlm(440))).toBeInTheDocument();

    const fileBdi = container.querySelector('[data-source-title="true"] bdi');
    expect(fileBdi).toHaveTextContent('aein-91.pdf');
    expect(container.querySelector('[data-source-snippet="true"]')).toHaveAttribute('dir', 'auto');

    const citationBtn = screen.getByRole('button', { name: fa.chat.citationAriaLabel(1) });
    await user.click(citationBtn);

    expect(citationBtn).toHaveAttribute('aria-pressed', 'true');
    const sourceCard = container.querySelector('[data-source-card="true"]');
    expect(sourceCard).toHaveAttribute('data-active', 'true');
    expect(scrollIntoViewMock).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: fa.chat.copyAnswer }));
    expect(writeTextMock).toHaveBeenCalledWith('سقف مجاز ۲۰ واحد است [1].');
    expect(await screen.findByText(fa.chat.answerCopiedToast)).toBeInTheDocument();
  });

  it('supports Stop Generation mid-stream via AbortController without adding orphan conversation', async () => {
    seedAuth();
    const user = userEvent.setup();
    const encoder = new TextEncoder();

    let abortSignalFired = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/collections')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: COL_1,
                name: 'آیین‌نامه تست',
                description: null,
                role: 'Viewer',
                documentCount: 1,
                createdAt: '2026-10-01T00:00:00Z',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 100,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/conversations')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/ask/stream')) {
        const signal = init?.signal;
        signal?.addEventListener('abort', () => {
          abortSignalFired = true;
        });

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `event: meta\ndata: ${JSON.stringify({
                  conversationId: 'conv-orphan',
                  sources: [
                    {
                      index: 1,
                      documentId: 'doc-1',
                      fileName: 'stream.pdf',
                      page: 1,
                      sectionTitle: null,
                      snippet: 'منبع نمایش‌داده‌شده قبل از توقف',
                      score: 0.9,
                    },
                  ],
                })}\n\n`,
              ),
            );
            controller.enqueue(
              encoder.encode(`event: delta\ndata: ${JSON.stringify({ text: 'شروع پاسخ ' })}\n\n`),
            );
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderChat('/chat');
    await screen.findByLabelText('آیین‌نامه تست');

    const composer = screen.getByLabelText(fa.chat.questionLabel);
    await user.type(composer, 'سوالی که متوقف می‌شود');
    await user.click(screen.getByRole('button', { name: fa.chat.sendButton }));

    // Source card and partial token appear while streaming
    expect(await screen.findByText('stream.pdf')).toBeInTheDocument();
    expect(await screen.findByText(/شروع پاسخ/)).toBeInTheDocument();

    const stopBtn = screen.getByRole('button', { name: fa.chat.stopGenerating });
    await user.click(stopBtn);

    await waitFor(() => {
      expect(abortSignalFired).toBe(true);
    });
    expect(await screen.findByText(fa.chat.generationStopped)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fa.chat.sendButton })).toBeInTheDocument();
    // Unpersisted conversation must not appear in sidebar history
    expect(screen.getByText(fa.chat.emptyConversations)).toBeInTheDocument();
  });

  it('handles Degraded, NotFound, 429 Retry-After, inline rename (PATCH), and delete ConfirmDialog', async () => {
    seedAuth();
    const user = userEvent.setup();
    let askAttempt = 0;
    let capturedRenameBody: { title?: string } | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/collections')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: COL_1,
                name: 'مجموعه تست',
                description: null,
                role: 'Viewer',
                documentCount: 1,
                createdAt: '2026-10-01T00:00:00Z',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 100,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/conversations?') && method === 'GET') {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/conversations/conv-deg') && method === 'PATCH') {
        capturedRenameBody = JSON.parse(String(init?.body)) as { title?: string };
        return new Response(
          JSON.stringify({
            id: 'conv-deg',
            title: capturedRenameBody.title,
            createdAt: '2026-10-01T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/conversations/conv-deg') && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/api/v1/ask/stream')) {
        askAttempt += 1;
        if (askAttempt === 1) {
          return sseResponse([
            `event: meta\ndata: ${JSON.stringify({
              conversationId: 'conv-deg',
              sources: [
                {
                  index: 1,
                  documentId: 'doc-1',
                  fileName: 'rules.pdf',
                  page: 4,
                  sectionTitle: null,
                  snippet: 'متن بازیابی‌شده در حالت بازیابی مستقیم.',
                  score: 0.72,
                },
              ],
            })}\n\n`,
            `event: done\ndata: ${JSON.stringify({
              conversationId: 'conv-deg',
              answer: null,
              notFound: false,
              degraded: true,
              sources: [
                {
                  index: 1,
                  documentId: 'doc-1',
                  fileName: 'rules.pdf',
                  page: 4,
                  sectionTitle: null,
                  snippet: 'متن بازیابی‌شده در حالت بازیابی مستقیم.',
                  score: 0.72,
                },
              ],
              embedRetrieveMs: 85,
              llmMs: 0,
            })}\n\n`,
          ]);
        }
        if (askAttempt === 2) {
          return sseResponse([
            `event: done\ndata: ${JSON.stringify({
              conversationId: 'conv-deg',
              answer: '«در اسناد موجود پاسخی برای این پرسش پیدا نشد.»',
              notFound: true,
              degraded: false,
              sources: [],
              embedRetrieveMs: 70,
              llmMs: 0,
            })}\n\n`,
          ]);
        }
        return new Response(
          JSON.stringify({
            type: 'https://docsearch.local/errors/rate.limited',
            title: 'Too Many Requests',
            status: 429,
            detail: 'Rate limit exceeded.',
            code: 'rate.limited',
            traceId: 'trace-429',
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/problem+json',
              'Retry-After': '45',
            },
          },
        );
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderChat('/chat');
    await screen.findByLabelText('مجموعه تست');

    const textbox = screen.getByLabelText(fa.chat.questionLabel);
    const sendBtn = screen.getByRole('button', { name: fa.chat.sendButton });

    // 1) Degraded mode
    await user.type(textbox, 'پرسش اول در زمان قطعی مدل');
    await user.click(sendBtn);
    expect(await screen.findByText(fa.chat.degradedTitle)).toBeInTheDocument();
    expect(screen.getByText('rules.pdf')).toBeInTheDocument();

    // 2) Not found mode
    await user.type(textbox, 'پرسش خارج از اسناد');
    await user.click(sendBtn);
    expect(await screen.findByText(fa.chat.notFoundTitle)).toBeInTheDocument();
    expect(screen.getByText(fa.chat.notFoundDescription)).toBeInTheDocument();
    expect(
      screen.queryByText('«در اسناد موجود پاسخی برای این پرسش پیدا نشد.»'),
    ).not.toBeInTheDocument();

    // 3) 429 Retry-After restores prompt
    await user.type(textbox, 'پرسش سوم با محدودیت نرخ');
    await user.click(sendBtn);
    await waitFor(() => {
      expect(screen.getByText(fa.errors.rateLimitedWithSeconds(45))).toBeInTheDocument();
    });
    expect(textbox).toHaveValue('پرسش سوم با محدودیت نرخ');

    // 4) Inline rename conversation (PATCH /api/v1/conversations/{id})
    await user.click(screen.getByRole('button', { name: /تغییر نام گفتگو/ }));
    const renameInput = screen.getByLabelText(fa.chat.renameInputLabel);
    await user.clear(renameInput);
    await user.click(screen.getByRole('button', { name: fa.chat.renameSave }));
    expect(await screen.findByText(fa.chat.validation.conversationTitleLength)).toBeInTheDocument();

    await user.type(renameInput, 'قوانین مرخصی ۱۴۰۴');
    await user.click(screen.getByRole('button', { name: fa.chat.renameSave }));
    expect(await screen.findByText(fa.chat.conversationRenamedSuccess)).toBeInTheDocument();
    expect(capturedRenameBody).toEqual({ title: 'قوانین مرخصی ۱۴۰۴' });

    // 5) Delete conversation opens ConfirmDialog
    await user.click(screen.getByRole('button', { name: /حذف گفتگو/ }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: fa.chat.deleteConversation }));
    expect(await screen.findByText(fa.chat.conversationDeletedSuccess)).toBeInTheDocument();
  });

  it('opens mobile sidebar Drawer via toggle button and allows removing active collection chip', async () => {
    seedAuth();
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/collections')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: COL_1,
                name: 'آیین‌نامه دکتری',
                description: null,
                role: 'Viewer',
                documentCount: 3,
                createdAt: '2026-10-01T00:00:00Z',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 100,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/conversations')) {
        return new Response(
          JSON.stringify([
            {
              id: 'c-10',
              title: 'پرسش دفاع',
              createdAt: '2026-10-02T00:00:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderChat('/chat');
    const removeChipBtn = await screen.findByRole('button', {
      name: fa.chat.removeCollectionAria('آیین‌نامه دکتری'),
    });
    await user.click(removeChipBtn);
    expect(
      screen.queryByRole('button', { name: fa.chat.removeCollectionAria('آیین‌نامه دکتری') }),
    ).not.toBeInTheDocument();

    // Open mobile sidebar Drawer
    await user.click(screen.getByRole('button', { name: fa.chat.sidebarToggle }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText(fa.chat.mobileSidebarTitle)).toBeInTheDocument();
    expect(within(drawer).getByText('پرسش دفاع')).toBeInTheDocument();
  });

  it('opens PdfPreviewDrawer at cited page when clicking "مشاهده در سند" on a SourceCard and revokes Object URL on close', async () => {
    seedAuth();
    const user = userEvent.setup();
    const fetchedPdfUrls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({ id: 'u1', email: 'u1@uni.ac.ir', roles: ['User'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/collections')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: COL_1,
                name: 'آیین‌نامه آموزشی',
                description: null,
                role: 'Viewer',
                documentCount: 1,
                createdAt: '2026-10-01T00:00:00Z',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 100,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/conversations')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/ask/stream')) {
        return sseResponse([
          `event: done\ndata: ${JSON.stringify({
            conversationId: 'conv-preview',
            answer: 'مطابق ماده ۱۲ سقف واحد ۲۰ است [1].',
            notFound: false,
            degraded: false,
            sources: [
              {
                index: 1,
                documentId: 'doc-91',
                fileName: 'aein-91.pdf',
                page: 12,
                sectionTitle: 'ماده ۱۲',
                snippet: 'حداکثر واحد مجاز در نیمسال ۲۰ واحد است.',
                score: 0.91,
              },
            ],
            embedRetrieveMs: 60,
            llmMs: 120,
          })}\n\n`,
        ]);
      }
      if (url.includes('/api/v1/documents/doc-91/file')) {
        fetchedPdfUrls.push(url);
        return new Response(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:chat-doc-91');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    renderChat('/chat');
    await screen.findByLabelText('آیین‌نامه آموزشی');

    await user.type(screen.getByLabelText(fa.chat.questionLabel), 'سقف واحد مجاز چیست؟');
    await user.click(screen.getByRole('button', { name: fa.chat.sendButton }));

    const previewBtn = await screen.findByRole('button', {
      name: fa.chat.sourceCard.previewInDocument,
    });
    await user.click(previewBtn);

    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('aein-91.pdf')).toBeInTheDocument();
    expect(within(drawer).getByText(fa.pdfPreview.pageBadge(12))).toBeInTheDocument();
    expect(within(drawer).getByText('ماده ۱۲')).toBeInTheDocument();
    expect(
      within(drawer).getByText('حداکثر واحد مجاز در نیمسال ۲۰ واحد است.'),
    ).toBeInTheDocument();

    const iframe = await within(drawer).findByTitle(fa.pdfPreview.iframeTitle('aein-91.pdf', 12));
    expect(iframe).toHaveAttribute('src', 'blob:chat-doc-91#page=12&view=FitH');
    expect(fetchedPdfUrls).toEqual(['/api/v1/documents/doc-91/file?inline=true']);

    await user.click(within(drawer).getByRole('button', { name: fa.common.close }));
    await waitFor(() => {
      expect(revokeSpy).toHaveBeenCalledWith('blob:chat-doc-91');
    });
  });
});
