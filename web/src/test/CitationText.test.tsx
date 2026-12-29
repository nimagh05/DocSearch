import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SourceCitationDto } from '../api/types';
import { CitationText } from '../components/CitationText';
import { ToastProvider } from '../components/Toast';
import { CitationRenderer } from '../features/chat/CitationRenderer';
import { fa } from '../i18n/fa';

const sampleSources: SourceCitationDto[] = [
  {
    index: 1,
    documentId: 'doc-1',
    fileName: 'aein-91.pdf',
    page: 12,
    sectionTitle: 'ماده ۱۲',
    snippet: 'حداکثر واحد مجاز ۲۰ واحد است.',
    score: 0.89,
  },
  {
    index: 2,
    documentId: 'doc-1',
    fileName: 'aein-91.pdf',
    page: 13,
    sectionTitle: 'تبصره ۱',
    snippet: 'دانشجوی ممتاز تا ۲۴ واحد مجاز است.',
    score: 0.84,
  },
];

describe('CitationText (legacy widget compatibility)', () => {
  it('renders [1], [1][2], [1, 2], and [1، 2] as clickable buttons while keeping unmatched brackets as text', () => {
    const onSelect = vi.fn();

    render(
      <CitationText
        text={
          'سقف واحد ۲۰ واحد است [1]. در شرایط خاص [1, 2] یا [1، 2] و همچنین [1][2]؛ مورد نامعتبر [99] و فارسی [۱].'
        }
        sources={sampleSources}
        activeSourceIndex={1}
        onSelectSource={onSelect}
      />,
    );

    const source1Buttons = screen.getAllByRole('button', { name: /منبع شماره 1/ });
    const source2Buttons = screen.getAllByRole('button', { name: /منبع شماره 2/ });
    expect(source1Buttons.length).toBe(4);
    expect(source2Buttons.length).toBe(3);
    expect(source1Buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(source2Buttons[0]).toHaveAttribute('aria-pressed', 'false');

    expect(screen.queryByRole('button', { name: /99/ })).not.toBeInTheDocument();
    expect(screen.getByText(/\[99\]/)).toBeInTheDocument();
    expect(screen.getByText(/\[۱\]/)).toBeInTheDocument();

    fireEvent.click(source2Buttons[0]);
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it('escapes HTML/XSS payloads as plain text with zero injected DOM tags', () => {
    const { container } = render(
      <CitationText
        text={'متن آزمایشی <script>alert(1)</script> و **<img src=x onerror=alert(2)>** [1]'}
        sources={sampleSources}
        activeSourceIndex={null}
        onSelectSource={vi.fn()}
      />,
    );

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(screen.getByText(/<img src=x onerror=alert\(2\)>/)).toBeInTheDocument();
  });
});

describe('CitationRenderer (V2 react-markdown + remark-gfm)', () => {
  it('renders [1], [1][2], [1, 2], and [1، 2] as interactive citation chips while leaving invalid and Persian brackets as text', () => {
    const onSelect = vi.fn();

    render(
      <ToastProvider>
        <CitationRenderer
          text={
            'سقف واحد ۲۰ واحد است [1]. در شرایط خاص [1, 2] یا [1، 2] و همچنین [1][2]؛ مورد نامعتبر [99] و فارسی [۱].'
          }
          sources={sampleSources}
          activeSourceIndex={1}
          onSelectSource={onSelect}
        />
      </ToastProvider>,
    );

    const source1Buttons = screen.getAllByRole('button', { name: /منبع شماره 1/ });
    const source2Buttons = screen.getAllByRole('button', { name: /منبع شماره 2/ });
    expect(source1Buttons).toHaveLength(4);
    expect(source2Buttons).toHaveLength(3);
    expect(source1Buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(source2Buttons[0]).toHaveAttribute('aria-pressed', 'false');

    expect(screen.queryByRole('button', { name: /99/ })).not.toBeInTheDocument();
    expect(screen.getByText(/\[99\]/)).toBeInTheDocument();
    expect(screen.getByText(/\[۱\]/)).toBeInTheDocument();

    fireEvent.click(source2Buttons[0]);
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it('blocks raw HTML/XSS payloads and unsafe javascript: links', () => {
    const { container } = render(
      <ToastProvider>
        <CitationRenderer
          text={
            'متن <script>alert(1)</script> و **<img src=x onerror=alert(2)>** و [لینک](javascript:alert(3)) [1]'
          }
          sources={sampleSources}
          activeSourceIndex={null}
          onSelectSource={vi.fn()}
        />
      </ToastProvider>,
    );

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(screen.getByText(/<img src=x onerror=alert\(2\)>/)).toBeInTheDocument();

    const link = container.querySelector('a');
    expect(link?.getAttribute('href') ?? '').not.toMatch(/javascript:/i);
  });

  it('renders GFM tables inside an overflow-x-auto wrapper with citations in cells, blockquotes, lists, and dir="auto" paragraphs', () => {
    const onSelect = vi.fn();
    const markdown = [
      'پاراگراف اول [1]',
      '',
      'پاراگراف دوم درباره JCR [2]',
      '',
      '> نقل‌قول مهم آیین‌نامه [1]',
      '',
      '| نوع دانشجو | سقف واحد |',
      '| --- | --- |',
      '| عادی | ۲۰ واحد [1] |',
      '| ممتاز | ۲۴ واحد [2] |',
      '',
      'تعاریف به شرح زیر است: * **مؤسسه:** دانشگاه است [1].',
      '* **شورای آموزشی:** شورا است [2].',
    ].join('\n');

    const { container } = render(
      <ToastProvider>
        <CitationRenderer
          text={markdown}
          sources={sampleSources}
          activeSourceIndex={null}
          onSelectSource={onSelect}
        />
      </ToastProvider>,
    );

    expect(container.querySelectorAll('p[dir="auto"]').length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector('blockquote')).toBeInTheDocument();

    const table = container.querySelector('table');
    expect(table).toBeInTheDocument();
    expect(table?.parentElement).toHaveClass('overflow-x-auto');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.querySelectorAll('ul li')).toHaveLength(2);

    const citeInsideTable = screen.getAllByRole('button', { name: /منبع شماره 2/ })[1];
    fireEvent.click(citeInsideTable);
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it('renders fenced code blocks as dir="ltr" with copy button and keeps [1] literal inside code', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const markdown = [
      'نمونه کد و `arr[1]` همراه با ضریب 2 * 3 و *بدون بستن:',
      '',
      '```ts',
      'const value = items[1];',
      '```',
    ].join('\n');

    const { container } = render(
      <ToastProvider>
        <CitationRenderer
          text={markdown}
          sources={sampleSources}
          activeSourceIndex={null}
          onSelectSource={vi.fn()}
        />
      </ToastProvider>,
    );

    expect(screen.queryByRole('button', { name: /منبع شماره 1/ })).not.toBeInTheDocument();
    expect(screen.getByText(/2 \* 3/)).toBeInTheDocument();
    expect(screen.getByText(/\*بدون بستن/)).toBeInTheDocument();

    const codeContainer = container.querySelector('pre')?.parentElement;
    expect(codeContainer).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('ts')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: fa.chat.copyCode }));
    expect(writeTextMock).toHaveBeenCalledWith('const value = items[1];');
    expect(await screen.findByText(fa.chat.codeCopiedToast)).toBeInTheDocument();
  });
});
