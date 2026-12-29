import { ApiError, parseProblemDetailsPayload, parseRetryAfter } from '../api/errors';
import type {
  AskRequestDto,
  AskResponse,
  AskStreamDeltaDto,
  AskStreamDoneDto,
  AskStreamErrorDto,
  AskStreamMetaDto,
} from '../api/types';
import { fa } from '../i18n/fa';

export interface ParsedApiBaseUrl {
  valid: boolean;
  baseUrl: string;
}

export type WidgetAskStreamEvent =
  | { type: 'meta'; data: AskStreamMetaDto }
  | { type: 'delta'; data: AskStreamDeltaDto }
  | { type: 'done'; data: AskStreamDoneDto }
  | { type: 'error'; data: AskStreamErrorDto };

export interface WidgetAskStreamOptions {
  apiUrl: string;
  token: string;
  payload: AskRequestDto;
  signal?: AbortSignal;
  onMeta?: (data: AskStreamMetaDto) => void;
  onDelta?: (data: AskStreamDeltaDto) => void;
  onDone?: (data: AskStreamDoneDto) => void;
  onError?: (data: AskStreamErrorDto) => void;
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function createAbortError(): DOMException {
  return new DOMException('Stream aborted', 'AbortError');
}

export function normalizeApiBaseUrl(raw: string): ParsedApiBaseUrl {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, baseUrl: '' };
  }

  // Allow same-origin relative path prefix (e.g. "/docsearch-proxy" or "/"), reject protocol-relative "//".
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      return { valid: false, baseUrl: '' };
    }
    return { valid: true, baseUrl: trimmed.replace(/\/+$/, '') };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, baseUrl: '' };
    }
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return { valid: true, baseUrl: `${parsed.origin}${path}` };
  } catch {
    return { valid: false, baseUrl: '' };
  }
}

export function parseFontBaseUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${path}`;
  } catch {
    return null;
  }
}

export function parseCollectionIds(raw: string): string[] {
  const parts = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return Array.from(new Set(parts));
}

function buildEndpointUrl(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

function readChunkWithAbort(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (!signal) {
    return reader.read();
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      void reader.cancel().catch(() => undefined);
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    reader.read().then(
      (result) => {
        signal.removeEventListener('abort', onAbort);
        resolve(result);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function parseWidgetSseEvent(
  eventType: string,
  rawData: string,
  status: number,
): WidgetAskStreamEvent | null {
  if (
    eventType !== 'meta' &&
    eventType !== 'delta' &&
    eventType !== 'done' &&
    eventType !== 'error'
  ) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    throw new ApiError({
      status,
      code: 'stream.invalid_json',
      detail: fa.errors.unknown,
    });
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new ApiError({
      status,
      code: 'stream.invalid_payload',
      detail: fa.errors.unknown,
    });
  }

  switch (eventType) {
    case 'meta':
      return { type: 'meta', data: parsed as AskStreamMetaDto };
    case 'delta':
      return { type: 'delta', data: parsed as AskStreamDeltaDto };
    case 'done':
      return { type: 'done', data: parsed as AskStreamDoneDto };
    case 'error':
      return { type: 'error', data: parsed as AskStreamErrorDto };
  }
}

// Self-contained SSE parser so widget builds never import app auth/storage modules.
export function createWidgetSseParser(onEvent: (event: WidgetAskStreamEvent) => void, status = 200) {
  let buffer = '';
  let currentEvent = 'message';
  let dataLines: string[] = [];
  let terminated = false;

  const dispatchBuffered = () => {
    if (dataLines.length === 0 || terminated) {
      currentEvent = 'message';
      dataLines = [];
      return;
    }

    const rawData = dataLines.join('\n');
    const eventType = currentEvent;
    currentEvent = 'message';
    dataLines = [];

    const parsedEvent = parseWidgetSseEvent(eventType, rawData, status);
    if (!parsedEvent) {
      return;
    }

    if (parsedEvent.type === 'error') {
      terminated = true;
    }

    onEvent(parsedEvent);
  };

  const processLine = (line: string) => {
    if (terminated) {
      return;
    }

    if (line === '') {
      dispatchBuffered();
      return;
    }

    if (line.startsWith(':')) {
      return;
    }

    const colonIndex = line.indexOf(':');
    let field: string;
    let value: string;
    if (colonIndex === -1) {
      field = line;
      value = '';
    } else {
      field = line.slice(0, colonIndex);
      value = line.slice(colonIndex + 1);
      if (value.startsWith(' ')) {
        value = value.slice(1);
      }
    }

    if (field === 'event') {
      currentEvent = value;
    } else if (field === 'data') {
      dataLines.push(value);
    }
  };

  const drainBuffer = (flushAll: boolean) => {
    buffer = buffer.replace(/\r\n/g, '\n');

    while (!terminated) {
      const newlineIndex = buffer.indexOf('\n');
      const crIndex = buffer.indexOf('\r');

      let breakIndex = -1;
      if (newlineIndex !== -1 && (crIndex === -1 || newlineIndex < crIndex)) {
        breakIndex = newlineIndex;
      } else if (crIndex !== -1) {
        if (!flushAll && crIndex === buffer.length - 1) {
          break;
        }
        breakIndex = crIndex;
      } else {
        break;
      }

      const line = buffer.slice(0, breakIndex);
      buffer = buffer.slice(breakIndex + 1);
      processLine(line);
    }

    if (flushAll && !terminated) {
      if (buffer.length > 0) {
        const trailing = buffer;
        buffer = '';
        processLine(trailing);
      }
      dispatchBuffered();
    }
  };

  return {
    push(chunk: string): boolean {
      if (terminated || chunk.length === 0) {
        return terminated;
      }
      buffer += chunk;
      drainBuffer(false);
      return terminated;
    },
    finish(): void {
      drainBuffer(true);
    },
    isTerminated(): boolean {
      return terminated;
    },
  };
}

function shouldFallbackToNonStream(status: number, rawErrorText: string): boolean {
  if (status === 405) {
    return true;
  }

  if (status !== 404) {
    return false;
  }

  // Do not fall back when a v2 backend explicitly reports missing/unreadable collections.
  if (rawErrorText.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawErrorText) as { code?: unknown; detail?: unknown };
      const code = typeof parsed.code === 'string' ? parsed.code.toLowerCase() : '';
      const detail = typeof parsed.detail === 'string' ? parsed.detail.toLowerCase() : '';
      if (code === 'rag.invalid_scope' || detail.includes('none of the requested collections')) {
        return false;
      }
    } catch {
      // Empty/HTML/plain-text 404 indicates the streaming route is absent on an older backend.
    }
  }

  return true;
}

export async function widgetAskStream(
  options: WidgetAskStreamOptions,
): Promise<'streamed' | 'fallback'> {
  const { apiUrl, token, payload, signal, onMeta, onDelta, onDone, onError } = options;
  const url = buildEndpointUrl(apiUrl, '/api/v1/ask/stream');

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream, application/problem+json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    throw new ApiError({
      status: 0,
      code: 'network.error',
      detail: fa.errors.network,
      isNetworkError: true,
    });
  }

  if (!response.ok) {
    const rawText = await response.text();
    if (shouldFallbackToNonStream(response.status, rawText)) {
      return 'fallback';
    }
    const retryAfter =
      response.status === 429 ? parseRetryAfter(response.headers.get('Retry-After')) : undefined;
    throw parseProblemDetailsPayload(rawText, response.status, retryAfter);
  }

  const contentType = response.headers.get('Content-Type')?.toLowerCase() ?? '';
  if (!contentType.includes('text/event-stream')) {
    await response.body?.cancel().catch(() => undefined);
    return 'fallback';
  }

  const handleEvent = (event: WidgetAskStreamEvent) => {
    switch (event.type) {
      case 'meta':
        onMeta?.(event.data);
        break;
      case 'delta':
        onDelta?.(event.data);
        break;
      case 'done':
        onDone?.(event.data);
        break;
      case 'error':
        onError?.(event.data);
        break;
    }
  };

  const parser = createWidgetSseParser(handleEvent, response.status);

  if (!response.body) {
    const fallbackText = await response.text();
    if (signal?.aborted) {
      throw createAbortError();
    }
    parser.push(fallbackText);
    parser.finish();
    return 'streamed';
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw createAbortError();
      }

      const { done, value } = await readChunkWithAbort(reader, signal);
      if (done) {
        break;
      }

      if (value && value.byteLength > 0) {
        const textChunk = decoder.decode(value, { stream: true });
        if (parser.push(textChunk)) {
          await reader.cancel().catch(() => undefined);
          return 'streamed';
        }
      }
    }

    const tail = decoder.decode();
    if (tail) {
      parser.push(tail);
    }
    parser.finish();
    return 'streamed';
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) {
      throw isAbortError(err) ? err : createAbortError();
    }
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError({
      status: 0,
      code: 'network.error',
      detail: fa.errors.network,
      isNetworkError: true,
    });
  } finally {
    reader.releaseLock();
  }
}

export async function widgetAsk(params: {
  apiUrl: string;
  token: string;
  payload: AskRequestDto;
  signal?: AbortSignal;
}): Promise<AskResponse> {
  const url = buildEndpointUrl(params.apiUrl, '/api/v1/ask');

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json, application/problem+json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify(params.payload),
      signal: params.signal,
    });
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    throw new ApiError({
      status: 0,
      code: 'network.error',
      detail: fa.errors.network,
      isNetworkError: true,
    });
  }

  const rawText = await response.text();
  if (!response.ok) {
    const retryAfter =
      response.status === 429 ? parseRetryAfter(response.headers.get('Retry-After')) : undefined;
    throw parseProblemDetailsPayload(rawText, response.status, retryAfter);
  }

  if (!rawText) {
    throw new ApiError({
      status: response.status,
      code: 'response.empty',
      detail: fa.errors.unknown,
    });
  }

  return JSON.parse(rawText) as AskResponse;
}

export async function widgetDownloadDocument(params: {
  apiUrl: string;
  token: string;
  documentId: string;
  signal?: AbortSignal;
}): Promise<Blob> {
  const url = buildEndpointUrl(
    params.apiUrl,
    `/api/v1/documents/${encodeURIComponent(params.documentId)}/file`,
  );

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/pdf, application/problem+json',
        Authorization: `Bearer ${params.token}`,
      },
      signal: params.signal,
    });
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    throw new ApiError({
      status: 0,
      code: 'network.error',
      detail: fa.errors.network,
      isNetworkError: true,
    });
  }

  if (!response.ok) {
    const rawText = await response.text();
    const retryAfter =
      response.status === 429 ? parseRetryAfter(response.headers.get('Retry-After')) : undefined;
    throw parseProblemDetailsPayload(rawText, response.status, retryAfter);
  }

  return response.blob();
}

export function openPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const opened = window.open(url, '_blank', 'noopener,noreferrer');

  if (!opened) {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}
