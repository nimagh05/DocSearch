import { Check, Copy } from 'lucide-react';
import {
  createContext,
  Fragment,
  isValidElement,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { SourceCitationDto } from '../../api/types';
import { useToast } from '../../components/Toast';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';

export interface CitationRendererProps {
  text: string;
  sources: SourceCitationDto[];
  activeSourceIndex: number | null;
  onSelectSource: (index: number) => void;
  className?: string;
}

interface CitationContextValue {
  validIndices: Set<number>;
  activeSourceIndex: number | null;
  onSelectSource: (index: number) => void;
}

const CitationContext = createContext<CitationContextValue>({
  validIndices: new Set<number>(),
  activeSourceIndex: null,
  onSelectSource: () => {},
});

const BRACKET_PATTERN = /\[(\d+(?:\s*[,،]\s*\d+)*)\]/g;

function isTableDelimiterLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !/^\|?[\s:\-|]+\|?$/.test(trimmed)) {
    return false;
  }
  const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells = inner.split('|');
  return cells.length >= 1 && cells.every((cell) => /^:?-{1,}:?$/.test(cell.trim()));
}

function isTableHeaderLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes('|')) {
    return false;
  }
  return !isTableDelimiterLine(trimmed);
}

function getListItemMeta(line: string): { kind: 'ul' | 'ol'; indent: number } | null {
  const unordered = line.match(/^(\s*)[-*+]\s+/);
  if (unordered) {
    return { kind: 'ul', indent: unordered[1].length };
  }
  const ordered = line.match(/^(\s*)\d+\.\s+/);
  if (ordered) {
    return { kind: 'ol', indent: ordered[1].length };
  }
  return null;
}

function normalizeMarkdownBlocks(markdown: string): string {
  const rawLines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const expandedLines: Array<{ text: string; inFence: boolean }> = [];

  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  for (const rawLine of rawLines) {
    const fenceMatch = rawLine.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const markerChar = marker[0] as '`' | '~';
      if (activeFenceChar === null) {
        activeFenceChar = markerChar;
        activeFenceLen = marker.length;
        expandedLines.push({ text: rawLine, inFence: true });
        continue;
      }
      if (
        markerChar === activeFenceChar &&
        marker.length >= activeFenceLen &&
        rawLine.trim().slice(marker.length).trim() === ''
      ) {
        expandedLines.push({ text: rawLine, inFence: true });
        activeFenceChar = null;
        activeFenceLen = 0;
        continue;
      }
    }

    if (activeFenceChar !== null) {
      expandedLines.push({ text: rawLine, inFence: true });
      continue;
    }

    // Normalize compact ": * **term:**" sequences only outside fenced code blocks.
    const splitLine = rawLine.replace(/([:：])\s+\*\s+(?=\*\*)/g, '$1\n* ').split('\n');
    for (const part of splitLine) {
      expandedLines.push({ text: part, inFence: false });
    }
  }

  const output: string[] = [];
  let inPipeTable = false;

  for (let i = 0; i < expandedLines.length; i++) {
    const current = expandedLines[i];
    if (current.inFence) {
      inPipeTable = false;
      output.push(current.text);
      continue;
    }

    const prevLine = output.length > 0 ? output[output.length - 1] : '';
    const prevIsBlank = prevLine.trim() === '';
    const prevEntry = i > 0 ? expandedLines[i - 1] : null;
    const prevIsFence = Boolean(prevEntry?.inFence);
    const currentIsBlank = current.text.trim() === '';

    if (currentIsBlank) {
      inPipeTable = false;
      output.push(current.text);
      continue;
    }

    // Close an active GFM pipe table before a non-table line so prose/headings aren't absorbed as table rows.
    if (inPipeTable && !current.text.includes('|')) {
      output.push('');
      inPipeTable = false;
    }

    // Separate unindented prose lead-ins (ending with ":" / "：") from a preceding list item
    // so CommonMark lazy continuation doesn't swallow the next list's heading.
    if (
      !prevIsBlank &&
      !prevIsFence &&
      getListItemMeta(prevLine) !== null &&
      !getListItemMeta(current.text) &&
      !/^\s{2,}/.test(current.text) &&
      /[:：]\s*$/.test(current.text)
    ) {
      output.push('');
    }

    // Ensure GFM pipe tables lacking a preceding blank line are separated cleanly.
    const nextEntry = i + 1 < expandedLines.length ? expandedLines[i + 1] : null;
    const startsPipeTable =
      !inPipeTable &&
      !prevIsFence &&
      isTableHeaderLine(current.text) &&
      nextEntry !== null &&
      !nextEntry.inFence &&
      isTableDelimiterLine(nextEntry.text);

    if (startsPipeTable) {
      if (!prevIsBlank && output.length > 0) {
        output.push('');
      }
      inPipeTable = true;
      output.push(current.text);
      continue;
    }

    // Ensure single-newline ordered/unordered lists start a proper Markdown list block.
    const currentList = getListItemMeta(current.text);
    const effectivePrevLine = output.length > 0 ? output[output.length - 1] : '';
    const effectivePrevIsBlank = effectivePrevLine.trim() === '';
    if (currentList && !effectivePrevIsBlank && !prevIsFence) {
      const prevList = getListItemMeta(effectivePrevLine);
      const prevIsBlockquote = /^\s*>/.test(effectivePrevLine);
      const needsBlankLine =
        (!prevList && !prevIsBlockquote) ||
        (prevList !== null &&
          prevList.kind !== currentList.kind &&
          prevList.indent === currentList.indent);

      if (needsBlankLine) {
        output.push('');
      }
    }

    output.push(current.text);
  }

  return output.join('\n');
}

function renderCitationsInSegment(
  segment: string,
  validIndices: Set<number>,
  activeSourceIndex: number | null,
  onSelectSource: (index: number) => void,
  keyPrefix: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;

  BRACKET_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = BRACKET_PATTERN.exec(segment)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(segment.slice(lastIndex, match.index));
    }

    const rawGroup = match[1];
    const parts = rawGroup.split(/([,،]\s*)/);
    const parsedTokens: Array<{
      isSeparator: boolean;
      raw: string;
      num?: number;
      isValid?: boolean;
    }> = [];
    let hasAtLeastOneValid = false;
    let hasInvalidNumber = false;

    for (const part of parts) {
      if (!part) continue;
      if (/^[,،]\s*$/.test(part)) {
        parsedTokens.push({ isSeparator: true, raw: part });
        continue;
      }

      const trimmed = part.trim();
      if (/^\d+$/.test(trimmed)) {
        const num = Number.parseInt(trimmed, 10);
        const isValid = validIndices.has(num);
        if (isValid) {
          hasAtLeastOneValid = true;
        } else {
          hasInvalidNumber = true;
        }
        parsedTokens.push({ isSeparator: false, raw: part, num, isValid });
      } else {
        hasInvalidNumber = true;
        parsedTokens.push({ isSeparator: false, raw: part, isValid: false });
      }
    }

    const chipClass = (isActive: boolean) =>
      cn(
        'inline-flex cursor-pointer items-center justify-center rounded-md border px-1 py-0 font-mono text-[11px] font-semibold leading-5 tabular-nums align-baseline transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
        isActive
          ? 'border-brand bg-brand text-white dark:text-canvas'
          : 'border-brand/25 bg-brand/10 text-brand hover:border-brand/50 hover:bg-brand/20',
      );

    if (!hasAtLeastOneValid) {
      nodes.push(match[0]);
    } else if (!hasInvalidNumber) {
      const validNums = parsedTokens.filter(
        (tok) => !tok.isSeparator && tok.isValid && tok.num !== undefined,
      );
      nodes.push(
        <span
          key={`c-${keyPrefix}-${match.index}`}
          dir="ltr"
          className="mx-0.5 inline-flex items-center gap-0.5 align-baseline"
        >
          {validNums.map((tok, idx) => {
            const num = tok.num!;
            const isActive = activeSourceIndex === num;
            return (
              <button
                key={`b-${keyPrefix}-${match!.index}-${idx}`}
                type="button"
                aria-label={fa.chat.citationAriaLabel(num)}
                aria-pressed={isActive}
                onClick={() => onSelectSource(num)}
                className={chipClass(isActive)}
              >
                [{num}]
              </button>
            );
          })}
        </span>,
      );
    } else {
      nodes.push(
        <span
          key={`c-${keyPrefix}-${match.index}`}
          dir="ltr"
          className="mx-0.5 inline-flex items-center gap-0.5 align-baseline"
        >
          [
          {parsedTokens.map((tok, tokIdx) => {
            if (tok.isSeparator) {
              return (
                <Fragment key={`sep-${keyPrefix}-${match!.index}-${tokIdx}`}>
                  {tok.raw}
                </Fragment>
              );
            }
            if (tok.isValid && tok.num !== undefined) {
              const num = tok.num;
              const isActive = activeSourceIndex === num;
              return (
                <button
                  key={`b-${keyPrefix}-${match!.index}-${tokIdx}`}
                  type="button"
                  aria-label={fa.chat.citationAriaLabel(num)}
                  aria-pressed={isActive}
                  onClick={() => onSelectSource(num)}
                  className={chipClass(isActive)}
                >
                  {num}
                </button>
              );
            }
            return (
              <Fragment key={`raw-${keyPrefix}-${match!.index}-${tokIdx}`}>
                {tok.raw}
              </Fragment>
            );
          })}
          ]
        </span>,
      );
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < segment.length) {
    nodes.push(segment.slice(lastIndex));
  }

  return nodes;
}

function CitedText({ children, keyPrefix }: { children: ReactNode; keyPrefix: string }) {
  const { validIndices, activeSourceIndex, onSelectSource } = useContext(CitationContext);

  if (typeof children === 'string') {
    if (validIndices.size === 0 || !children.includes('[')) {
      return children;
    }
    return (
      <>
        {renderCitationsInSegment(
          children,
          validIndices,
          activeSourceIndex,
          onSelectSource,
          keyPrefix,
        )}
      </>
    );
  }

  if (Array.isArray(children)) {
    return (
      <>
        {children.map((child, idx) => {
          if (typeof child === 'string') {
            if (validIndices.size === 0 || !child.includes('[')) {
              return child;
            }
            return (
              <Fragment key={`${keyPrefix}-s-${idx}`}>
                {renderCitationsInSegment(
                  child,
                  validIndices,
                  activeSourceIndex,
                  onSelectSource,
                  `${keyPrefix}-${idx}`,
                )}
              </Fragment>
            );
          }
          return child;
        })}
      </>
    );
  }

  return children;
}

function extractPlainText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractPlainText).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractPlainText(node.props.children);
  }
  return '';
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  let language: string | null = null;
  if (isValidElement<{ className?: string }>(children)) {
    const match = children.props.className?.match(/language-([^\s]+)/);
    if (match) {
      language = match[1];
    }
  }

  const rawCode = extractPlainText(children).replace(/\n$/, '');

  const handleCopy = async () => {
    if (!rawCode) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(rawCode);
      }
      setCopied(true);
      showToast(fa.chat.codeCopiedToast, 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div
      dir="ltr"
      className="my-3 overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-xs dark:border-slate-700 dark:bg-slate-950"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-700/70 bg-slate-800/80 px-3 py-1.5 text-[11px] dark:bg-slate-900/90">
        <span className="font-mono font-medium text-slate-300">
          {language ?? 'code'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className={cn(
            'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-200 transition-colors',
            'hover:bg-slate-700 hover:text-white',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400',
          )}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{copied ? fa.chat.copiedCode : fa.chat.copyCode}</span>
        </button>
      </div>
      <pre className="m-0 overflow-x-auto p-3.5 text-start font-mono text-xs leading-relaxed text-slate-100">
        <code>{rawCode}</code>
      </pre>
    </div>
  );
}

// Stable module-level map keeps DOM nodes and focus mounted when activeSourceIndex updates.
const MARKDOWN_COMPONENTS: Components = {
  p: ({ node: _node, children, ...props }) => (
    <p dir="auto" className="my-2 first:mt-0 last:mb-0 leading-7 text-fg" {...props}>
      <CitedText keyPrefix="p">{children}</CitedText>
    </p>
  ),
  h1: ({ node: _node, children, ...props }) => (
    <h2
      dir="auto"
      className="mt-4 mb-2 first:mt-0 text-lg font-bold leading-snug text-fg"
      {...props}
    >
      <CitedText keyPrefix="h1">{children}</CitedText>
    </h2>
  ),
  h2: ({ node: _node, children, ...props }) => (
    <h3
      dir="auto"
      className="mt-4 mb-2 first:mt-0 text-base font-bold leading-snug text-fg"
      {...props}
    >
      <CitedText keyPrefix="h2">{children}</CitedText>
    </h3>
  ),
  h3: ({ node: _node, children, ...props }) => (
    <h4
      dir="auto"
      className="mt-3 mb-1.5 first:mt-0 text-sm font-bold leading-snug text-fg"
      {...props}
    >
      <CitedText keyPrefix="h3">{children}</CitedText>
    </h4>
  ),
  h4: ({ node: _node, children, ...props }) => (
    <h4
      dir="auto"
      className="mt-3 mb-1.5 first:mt-0 text-sm font-semibold leading-snug text-fg"
      {...props}
    >
      <CitedText keyPrefix="h4">{children}</CitedText>
    </h4>
  ),
  ul: ({ node: _node, children, ...props }) => (
    <ul className="my-2 list-disc space-y-1.5 ps-5 text-fg first:mt-0 last:mb-0" {...props}>
      {children}
    </ul>
  ),
  ol: ({ node: _node, children, ...props }) => (
    <ol
      className="my-2 list-decimal space-y-1.5 ps-5 text-fg first:mt-0 last:mb-0"
      {...props}
    >
      {children}
    </ol>
  ),
  li: ({ node: _node, children, ...props }) => (
    <li dir="auto" className="leading-7 text-fg marker:text-muted" {...props}>
      <CitedText keyPrefix="li">{children}</CitedText>
    </li>
  ),
  blockquote: ({ node: _node, children, ...props }) => (
    <blockquote
      dir="auto"
      className="my-3 border-s-4 border-brand/40 bg-subtle/60 py-2 ps-4 pe-3 text-fg/90 rounded-e-lg"
      {...props}
    >
      {children}
    </blockquote>
  ),
  strong: ({ node: _node, children, ...props }) => (
    <strong className="font-semibold text-fg" {...props}>
      <CitedText keyPrefix="strong">{children}</CitedText>
    </strong>
  ),
  em: ({ node: _node, children, ...props }) => (
    <em className="italic" {...props}>
      <CitedText keyPrefix="em">{children}</CitedText>
    </em>
  ),
  del: ({ node: _node, children, ...props }) => (
    <del className="line-through text-muted" {...props}>
      <CitedText keyPrefix="del">{children}</CitedText>
    </del>
  ),
  a: ({ node: _node, children, href, ...props }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-brand underline decoration-brand/40 underline-offset-2 hover:decoration-brand"
      {...props}
    >
      {children}
    </a>
  ),
  hr: ({ node: _node, ...props }) => (
    <hr className="my-4 border-t border-border" {...props} />
  ),
  pre: ({ node: _node, children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ node: _node, children, ...props }) => (
    <code
      dir="ltr"
      className="inline-block rounded-md border border-border/70 bg-subtle px-1.5 py-0.5 font-mono text-[0.85em] text-fg"
      {...props}
    >
      {children}
    </code>
  ),
  table: ({ node: _node, children, ...props }) => (
    <div className="my-3 w-full overflow-x-auto rounded-lg border border-border bg-surface">
      <table
        className="w-full min-w-[320px] border-collapse text-start text-xs leading-6 sm:text-sm"
        {...props}
      >
        {children}
      </table>
    </div>
  ),
  thead: ({ node: _node, children, ...props }) => (
    <thead className="border-b border-border bg-subtle/80 text-fg" {...props}>
      {children}
    </thead>
  ),
  tbody: ({ node: _node, children, ...props }) => (
    <tbody className="divide-y divide-border/70" {...props}>
      {children}
    </tbody>
  ),
  tr: ({ node: _node, children, ...props }) => (
    <tr className="transition-colors hover:bg-subtle/40" {...props}>
      {children}
    </tr>
  ),
  th: ({ node: _node, children, ...props }) => (
    <th
      dir="auto"
      className="px-3 py-2 text-start font-semibold whitespace-nowrap text-fg"
      {...props}
    >
      <CitedText keyPrefix="th">{children}</CitedText>
    </th>
  ),
  td: ({ node: _node, children, ...props }) => (
    <td dir="auto" className="px-3 py-2 text-start text-fg/95" {...props}>
      <CitedText keyPrefix="td">{children}</CitedText>
    </td>
  ),
};

export function CitationRenderer({
  text,
  sources,
  activeSourceIndex,
  onSelectSource,
  className,
}: CitationRendererProps) {
  const validIndices = useMemo(
    () => new Set(sources.map((source) => source.index)),
    [sources],
  );

  const normalizedMarkdown = useMemo(
    () => normalizeMarkdownBlocks(text),
    [text],
  );

  const contextValue = useMemo<CitationContextValue>(
    () => ({ validIndices, activeSourceIndex, onSelectSource }),
    [validIndices, activeSourceIndex, onSelectSource],
  );

  if (!normalizedMarkdown.trim()) {
    return null;
  }

  return (
    <CitationContext.Provider value={contextValue}>
      <div className={cn('min-w-0 break-words text-sm leading-7 text-fg', className)}>
        <Markdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
          {normalizedMarkdown}
        </Markdown>
      </div>
    </CitationContext.Provider>
  );
}
