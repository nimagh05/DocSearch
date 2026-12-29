import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tokenStorage } from '../auth/tokenStorage';
import {
  PdfPreviewDrawer,
  type PdfPreviewTarget,
} from '../features/chat/PdfPreviewDrawer';
import { fa } from '../i18n/fa';

const DOC_1 = '11111111-1111-1111-1111-111111111111';
const DOC_2 = '22222222-2222-2222-2222-222222222222';

function seedAuth() {
  tokenStorage.setSession({
    accessToken: 'jwt-preview-token',
    expiresAtUtc: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    roles: ['User'],
  });
}

function pdfResponse(content = '%PDF-1.4 sample'): Response {
  return new Response(new TextEncoder().encode(content), {
    status: 200,
    headers: { 'Content-Type': 'application/pdf' },
  });
}

describe('PdfPreviewDrawer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches with ?inline=true and Bearer header, renders filename/page/section/snippet, builds #page=N&view=FitH, and toggles snippet', async () => {
    seedAuth();
    const user = userEvent.setup();
    const requestedUrls: string[] = [];
    const authHeaders: Array<string | null> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      requestedUrls.push(String(input));
      authHeaders.push((init?.headers as Record<string, string>)?.Authorization ?? null);
      return pdfResponse();
    });

    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:doc-1');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const target: PdfPreviewTarget = {
      documentId: DOC_1,
      fileName: 'aein-nameh-1403.pdf',
      page: 14,
      sectionTitle: 'ماده ۱۴',
      snippet: 'حداکثر سنوات مجاز تحصیل در مقطع کارشناسی هشت نیمسال است.',
    };

    const { rerender, unmount } = render(
      <PdfPreviewDrawer target={target} onOpenChange={() => {}} />,
    );

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('aein-nameh-1403.pdf').tagName).toBe('BDI');
    expect(within(dialog).getByText(fa.pdfPreview.pageBadge(14))).toBeInTheDocument();
    expect(within(dialog).getByText('ماده ۱۴').tagName).toBe('BDI');
    expect(
      within(dialog).getByText('حداکثر سنوات مجاز تحصیل در مقطع کارشناسی هشت نیمسال است.'),
    ).toBeInTheDocument();

    const iframe = await within(dialog).findByTitle(
      fa.pdfPreview.iframeTitle('aein-nameh-1403.pdf', 14),
    );
    expect(iframe).toHaveAttribute('src', 'blob:doc-1#page=14&view=FitH');
    expect(requestedUrls).toEqual([`/api/v1/documents/${DOC_1}/file?inline=true`]);
    expect(authHeaders).toEqual(['Bearer jwt-preview-token']);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

    // Toggle collapsible cited snippet box.
    const hideSnippetBtn = within(dialog).getByRole('button', {
      name: fa.pdfPreview.snippetHide,
    });
    expect(hideSnippetBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(hideSnippetBtn);
    expect(
      within(dialog).queryByText('حداکثر سنوات مجاز تحصیل در مقطع کارشناسی هشت نیمسال است.'),
    ).not.toBeInTheDocument();

    const showSnippetBtn = within(dialog).getByRole('button', {
      name: fa.pdfPreview.snippetShow,
    });
    expect(showSnippetBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(showSnippetBtn);
    expect(
      within(dialog).getByText('حداکثر سنوات مجاز تحصیل در مقطع کارشناسی هشت نیمسال است.'),
    ).toBeInTheDocument();

    // Closing revokes the active Object URL.
    rerender(<PdfPreviewDrawer target={null} onOpenChange={() => {}} />);
    await waitFor(() => {
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:doc-1');
    });

    unmount();
  });

  it('uses #view=FitH when no page is provided and revokes Object URL on unmount', async () => {
    seedAuth();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(pdfResponse());
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:no-page');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const { unmount } = render(
      <PdfPreviewDrawer
        target={{ documentId: DOC_1, fileName: 'full-doc.pdf' }}
        onOpenChange={() => {}}
      />,
    );

    const dialog = await screen.findByRole('dialog');
    const iframe = await within(dialog).findByTitle(fa.pdfPreview.iframeTitle('full-doc.pdf', null));
    expect(iframe).toHaveAttribute('src', 'blob:no-page#view=FitH');
    expect(within(dialog).queryByText(fa.pdfPreview.snippetHeading)).not.toBeInTheDocument();

    unmount();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:no-page');
  });

  it('reuses cached Blob without re-fetching when switching pages of the same document, and revokes previous URL when switching documents', async () => {
    seedAuth();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes(DOC_1)) return pdfResponse('%PDF-1.4 doc1');
      if (url.includes(DOC_2)) return pdfResponse('%PDF-1.4 doc2');
      throw new Error(`Unexpected fetch: ${url}`);
    });

    let urlCounter = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:preview-${++urlCounter}`);
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const { rerender, unmount } = render(
      <PdfPreviewDrawer
        target={{ documentId: DOC_1, fileName: 'doc1.pdf', page: 3, snippet: 'صفحه ۳' }}
        onOpenChange={() => {}}
      />,
    );

    const dialog = await screen.findByRole('dialog');
    const iframePage3 = await within(dialog).findByTitle(fa.pdfPreview.iframeTitle('doc1.pdf', 3));
    expect(iframePage3).toHaveAttribute('src', 'blob:preview-1#page=3&view=FitH');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Switch to page 9 of the same document -> iframe remounts without re-fetching.
    rerender(
      <PdfPreviewDrawer
        target={{ documentId: DOC_1, fileName: 'doc1.pdf', page: 9, snippet: 'صفحه ۹' }}
        onOpenChange={() => {}}
      />,
    );

    const iframePage9 = await within(dialog).findByTitle(fa.pdfPreview.iframeTitle('doc1.pdf', 9));
    expect(iframePage9).not.toBe(iframePage3);
    expect(iframePage9).toHaveAttribute('src', 'blob:preview-1#page=9&view=FitH');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).not.toHaveBeenCalled();

    // Switch to a different document -> previous Object URL is revoked and new PDF fetched.
    rerender(
      <PdfPreviewDrawer
        target={{ documentId: DOC_2, fileName: 'doc2.pdf', page: 2, snippet: 'سند دوم' }}
        onOpenChange={() => {}}
      />,
    );

    const iframeDoc2 = await within(dialog).findByTitle(fa.pdfPreview.iframeTitle('doc2.pdf', 2));
    expect(iframeDoc2).toHaveAttribute('src', 'blob:preview-2#page=2&view=FitH');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:preview-1');

    // Switch back to DOC_1 -> served from in-memory LRU cache without a 3rd fetch.
    rerender(
      <PdfPreviewDrawer
        target={{ documentId: DOC_1, fileName: 'doc1.pdf', page: 5 }}
        onOpenChange={() => {}}
      />,
    );

    const iframeDoc1Again = await within(dialog).findByTitle(
      fa.pdfPreview.iframeTitle('doc1.pdf', 5),
    );
    expect(iframeDoc1Again).toHaveAttribute('src', 'blob:preview-3#page=5&view=FitH');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:preview-2');

    unmount();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:preview-3');
  });

  it('shows ErrorAlert on failure and successfully retries fetching the PDF', async () => {
    seedAuth();
    const user = userEvent.setup();
    let attempt = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      attempt += 1;
      if (attempt === 1) {
        return new Response(
          JSON.stringify({
            type: 'https://docsearch.local/errors/server.error',
            title: 'Internal Server Error',
            status: 500,
            detail: 'Storage failure.',
            code: 'server.error',
            traceId: 'trace-pdf-500',
          }),
          { status: 500, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      return pdfResponse();
    });

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:retry-ok');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const { unmount } = render(
      <PdfPreviewDrawer
        target={{ documentId: DOC_1, fileName: 'retry.pdf', page: 4 }}
        onOpenChange={() => {}}
      />,
    );

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(fa.errors.serverError)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: fa.common.retry }));

    const iframe = await within(dialog).findByTitle(fa.pdfPreview.iframeTitle('retry.pdf', 4));
    expect(iframe).toHaveAttribute('src', 'blob:retry-ok#page=4&view=FitH');
    expect(attempt).toBe(2);

    unmount();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:retry-ok');
  });

  it('supports Open in New Tab (with #page=N) and Download PDF actions', async () => {
    seedAuth();
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(pdfResponse());

    let urlSeq = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:action-${++urlSeq}`);
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const windowOpenSpy = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const { unmount } = render(
      <PdfPreviewDrawer
        target={{ documentId: DOC_1, fileName: 'actions.pdf', page: 7 }}
        onOpenChange={() => {}}
      />,
    );

    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByTitle(fa.pdfPreview.iframeTitle('actions.pdf', 7));

    await user.click(within(dialog).getByRole('button', { name: fa.pdfPreview.openInNewTab }));
    expect(windowOpenSpy).toHaveBeenCalledWith(
      'blob:action-2#page=7&view=FitH',
      '_blank',
      'noopener,noreferrer',
    );

    await user.click(within(dialog).getByRole('button', { name: fa.pdfPreview.downloadPdf }));
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);

    unmount();
    expect(revokeSpy).toHaveBeenCalledWith('blob:action-1');
  });

  it('rejects empty (0-byte / 204) and non-PDF payloads with localized ErrorAlert, skips Object URL creation, and exposes retry/download/open fallbacks', async () => {
    seedAuth();
    const user = userEvent.setup();
    let callCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(null, { status: 204 });
      }
      if (callCount === 2) {
        return new Response('<html>not a pdf</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return pdfResponse('%PDF-1.4 recovered');
    });

    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:recovered-ok');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const { unmount } = render(
      <PdfPreviewDrawer
        target={{ documentId: DOC_1, fileName: 'broken.pdf', page: 2 }}
        onOpenChange={() => {}}
      />,
    );

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(fa.pdfPreview.emptyPdfError)).toBeInTheDocument();
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    expect(within(dialog).queryByTitle(/broken\.pdf/)).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { name: fa.pdfPreview.downloadPdf }).length).toBe(
      2,
    );
    expect(within(dialog).getAllByRole('button', { name: fa.pdfPreview.openInNewTab }).length).toBe(
      2,
    );

    // Retry -> receives HTML non-PDF body
    await user.click(within(dialog).getByRole('button', { name: fa.common.retry }));
    expect(await within(dialog).findByText(fa.pdfPreview.invalidPdfError)).toBeInTheDocument();
    expect(createObjectUrlSpy).not.toHaveBeenCalled();

    // Retry again -> receives valid %PDF- bytes
    await user.click(within(dialog).getByRole('button', { name: fa.common.retry }));
    const iframe = await within(dialog).findByTitle(fa.pdfPreview.iframeTitle('broken.pdf', 2));
    expect(iframe).toHaveAttribute('src', 'blob:recovered-ok#page=2&view=FitH');
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

    unmount();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:recovered-ok');
  });
});
