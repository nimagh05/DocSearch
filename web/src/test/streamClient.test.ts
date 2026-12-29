import { describe, expect, it, vi } from 'vitest';
import { setUnauthorizedHandler } from '../api/client';
import { ApiError } from '../api/errors';
import { isAbortError, streamAsk } from '../api/streamClient';
import { tokenStorage } from '../auth/tokenStorage';

function seedToken(token = 'jwt-stream-token') {
  tokenStorage.setSession({
    accessToken: token,
    expiresAtUtc: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    roles: ['User'],
  });
}

function createByteStream(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
        await Promise.resolve();
      }
      controller.close();
    },
  });
}

describe('streamAsk SSE client', () => {
  it('parses split/chunked SSE frames including split UTF-8 Persian bytes, CRLF, comments, and emits meta -> delta -> done', async () => {
    seedToken();
    const encoder = new TextEncoder();

    const fullPayload = [
      ': heartbeat comment\r\n\r\n',
      'event: unknown_future\r\n',
      'data: {"ignored":true}\r\n\r\n',
      'event: meta\r\n',
      'data: {"conversationId":"conv-1","sources":[{"index":1,"documentId":"doc-1","fileName":"aein.pdf","page":5,"sectionTitle":"ماده ۵","snippet":"سقف ۲۰ واحد","score":0.88}]}\r\n\r\n',
      'event: delta\r\n',
      'data: {"text":"سقف مجاز "}\r\n\r\n',
      'event: delta\r\n',
      'data: {"text":"۲۰ واحد است [1]."}\r\n\r\n',
      'event: done\r\n',
      'data: {"conversationId":"conv-1","answer":"سقف مجاز ۲۰ واحد است [1].","notFound":false,"degraded":false,"sources":[{"index":1,"documentId":"doc-1","fileName":"aein.pdf","page":5,"sectionTitle":"ماده ۵","snippet":"سقف ۲۰ واحد","score":0.88}],"embedRetrieveMs":142,"llmMs":530}\r\n\r\n',
    ].join('');

    // Slice into tiny 7-byte pieces so multi-byte UTF-8 Persian chars, CRLF, and frames split mid-token.
    const bytes = encoder.encode(fullPayload);
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i += 7) {
      chunks.push(bytes.slice(i, i + 7));
    }

    let capturedInit: RequestInit | undefined;
    let capturedUrl = '';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(createByteStream(chunks), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      });
    });

    const events: string[] = [];
    let metaConvId: string | null = null;
    let combinedDelta = '';
    let donePayload: { embedRetrieveMs: number; llmMs: number; answer: string | null } | null =
      null;

    await streamAsk(
      { question: 'سقف واحد چیست؟', collectionIds: ['col-1'] },
      {
        onMeta: (meta) => {
          events.push('meta');
          metaConvId = meta.conversationId;
        },
        onDelta: (delta) => {
          events.push('delta');
          combinedDelta += delta.text;
        },
        onDone: (done) => {
          events.push('done');
          donePayload = done;
        },
      },
    );

    expect(capturedUrl).toMatch(/\/api\/v1\/ask\/stream$/);
    expect(capturedInit?.method).toBe('POST');
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer jwt-stream-token');
    expect(headers.Accept).toContain('text/event-stream');

    expect(events).toEqual(['meta', 'delta', 'delta', 'done']);
    expect(metaConvId).toBe('conv-1');
    expect(combinedDelta).toBe('سقف مجاز ۲۰ واحد است [1].');
    expect(donePayload).toMatchObject({
      answer: 'سقف مجاز ۲۰ واحد است [1].',
      embedRetrieveMs: 142,
      llmMs: 530,
    });
  });

  it('handles degraded and notFound terminal done events cleanly', async () => {
    seedToken();
    const encoder = new TextEncoder();

    const notFoundSse =
      'event: done\ndata: {"conversationId":"c-nf","answer":"«یافت نشد»","notFound":true,"degraded":false,"sources":[],"embedRetrieveMs":90,"llmMs":0}\n\n';
    const degradedSse =
      'event: meta\ndata: {"conversationId":"c-deg","sources":[{"index":1,"documentId":"d1","fileName":"r.pdf","page":2,"sectionTitle":null,"snippet":"متن","score":0.71}]}\n\nevent: done\ndata: {"conversationId":"c-deg","answer":null,"notFound":false,"degraded":true,"sources":[{"index":1,"documentId":"d1","fileName":"r.pdf","page":2,"sectionTitle":null,"snippet":"متن","score":0.71}],"embedRetrieveMs":110,"llmMs":0}\n\n';

    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      call += 1;
      const body = call === 1 ? notFoundSse : degradedSse;
      return new Response(createByteStream([encoder.encode(body)]), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    const onDone1 = vi.fn();
    await streamAsk({ question: 'سوال نامرتبط', collectionIds: ['c1'] }, { onDone: onDone1 });
    expect(onDone1).toHaveBeenCalledWith(
      expect.objectContaining({ notFound: true, degraded: false, sources: [] }),
    );

    const onMeta2 = vi.fn();
    const onDone2 = vi.fn();
    await streamAsk(
      { question: 'سوال در حالت قطعی', collectionIds: ['c1'] },
      { onMeta: onMeta2, onDone: onDone2 },
    );
    expect(onMeta2).toHaveBeenCalledTimes(1);
    expect(onDone2).toHaveBeenCalledWith(
      expect.objectContaining({ notFound: false, degraded: true, answer: null }),
    );
  });

  it('invokes onError and stops reading on mid-stream error event', async () => {
    seedToken();
    const encoder = new TextEncoder();
    const stream = createByteStream([
      encoder.encode('event: delta\ndata: {"text":"بخش اول"}\n\n'),
      encoder.encode(
        'event: error\ndata: {"code":"llm.stream_interrupted","detail":"The response stream was interrupted."}\n\n',
      ),
      encoder.encode('event: done\ndata: {"conversationId":"c1","answer":"ignored","notFound":false,"degraded":false,"sources":[],"embedRetrieveMs":1,"llmMs":2}\n\n'),
    ]);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );

    const onDelta = vi.fn();
    const onError = vi.fn();
    const onDone = vi.fn();

    await streamAsk(
      { question: 'تست خطای میان استریم', collectionIds: ['c1'] },
      { onDelta, onError, onDone },
    );

    expect(onDelta).toHaveBeenCalledWith({ text: 'بخش اول' });
    expect(onError).toHaveBeenCalledWith({
      code: 'llm.stream_interrupted',
      detail: 'The response stream was interrupted.',
    });
    expect(onDone).not.toHaveBeenCalled();
  });

  it('throws parsed ApiError for pre-stream problem+json errors and triggers unauthorized handler on 401', async () => {
    seedToken();
    const unauthorizedMock = vi.fn();
    setUnauthorizedHandler(unauthorizedMock);

    try {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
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
                'Retry-After': '30',
              },
            },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              status: 401,
              code: 'auth.unauthorized',
              detail: 'Invalid token.',
              traceId: 'trace-401',
            }),
            {
              status: 401,
              headers: { 'Content-Type': 'application/problem+json' },
            },
          ),
        );

      await expect(
        streamAsk({ question: 'سوال اول', collectionIds: ['c1'] }),
      ).rejects.toSatisfy((err: unknown) => {
        return (
          err instanceof ApiError &&
          err.status === 429 &&
          err.code === 'rate.limited' &&
          err.retryAfterSeconds === 30 &&
          err.traceId === 'trace-429'
        );
      });

      await expect(
        streamAsk({ question: 'سوال دوم', collectionIds: ['c1'] }),
      ).rejects.toSatisfy((err: unknown) => err instanceof ApiError && err.status === 401);
      expect(unauthorizedMock).toHaveBeenCalledTimes(1);
    } finally {
      setUnauthorizedHandler(null);
    }
  });

  it('aborts cleanly mid-stream via AbortController without wrapping in ApiError', async () => {
    seedToken();
    const encoder = new TextEncoder();
    const controller = new AbortController();

    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(encoder.encode('event: delta\ndata: {"text":"آغاز "}\n\n'));
      },
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );

    const deltas: string[] = [];
    await expect(
      streamAsk(
        { question: 'تست توقف استریم', collectionIds: ['c1'] },
        {
          signal: controller.signal,
          onDelta: (delta) => {
            deltas.push(delta.text);
            controller.abort();
          },
        },
      ),
    ).rejects.toSatisfy((err: unknown) => isAbortError(err));

    expect(deltas).toEqual(['آغاز ']);
  });
});
