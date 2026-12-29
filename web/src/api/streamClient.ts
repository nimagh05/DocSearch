import { tokenStorage } from '../auth/tokenStorage';
import { fa } from '../i18n/fa';
import { buildApiUrl, notifyUnauthorized } from './client';
import { ApiError, parseProblemDetailsPayload, parseRetryAfter } from './errors';
import type {
  AskRequestDto,
  AskStreamDeltaDto,
  AskStreamDoneDto,
  AskStreamErrorDto,
  AskStreamMetaDto,
} from './types';

export type AskStreamEvent =
  | { type: 'meta'; data: AskStreamMetaDto }
  | { type: 'delta'; data: AskStreamDeltaDto }
  | { type: 'done'; data: AskStreamDoneDto }
  | { type: 'error'; data: AskStreamErrorDto };

export interface StreamAskOptions {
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

function parseSseEvent(eventType: string, rawData: string, status: number): AskStreamEvent | null {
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

export function createSseParser(onEvent: (event: AskStreamEvent) => void, status = 200) {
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

    const parsedEvent = parseSseEvent(eventType, rawData, status);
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
        // Defer a trailing lone '\r' until the next chunk arrives in case it precedes '\n'.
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

export async function streamAsk(
  payload: AskRequestDto,
  options: StreamAskOptions = {},
): Promise<void> {
  const { signal, onMeta, onDelta, onDone, onError } = options;

  const headers: Record<string, string> = {
    Accept: 'text/event-stream, application/problem+json',
    'Content-Type': 'application/json',
  };

  let tokenAttached = false;
  const token = tokenStorage.getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    tokenAttached = true;
  }

  let response: Response;
  try {
    response = await fetch(buildApiUrl('/api/v1/ask/stream'), {
      method: 'POST',
      headers,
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

  if (response.status === 401 && tokenAttached) {
    notifyUnauthorized();
  }

  if (!response.ok) {
    const rawError = await response.text();
    const retryAfter =
      response.status === 429 ? parseRetryAfter(response.headers.get('Retry-After')) : undefined;
    throw parseProblemDetailsPayload(rawError, response.status, retryAfter);
  }

  const handleEvent = (event: AskStreamEvent) => {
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

  const parser = createSseParser(handleEvent, response.status);

  if (!response.body) {
    const fallbackText = await response.text();
    if (signal?.aborted) {
      throw createAbortError();
    }
    parser.push(fallbackText);
    parser.finish();
    return;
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
          return;
        }
      }
    }

    const tail = decoder.decode();
    if (tail) {
      parser.push(tail);
    }
    parser.finish();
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
