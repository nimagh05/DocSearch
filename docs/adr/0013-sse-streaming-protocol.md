# ADR 0013: SSE Streaming Protocol for `POST /api/v1/ask/stream`

- **Status:** Accepted
- **Date:** 2026-12-29
- **Tasks:** V2-03
- **Extends:** `docs/SPEC-DATA-AND-API.md` (additive endpoint; `/api/v1/ask` unchanged), ADR 0012 (reuses multi-turn history loading and query rewriting)

---

## 1. Context & Motivation

`POST /api/v1/ask` waits for the full LLM response, citation validation, and persistence before returning a single JSON payload. On CPU-only embedding hosts or slower upstream chat models, users see no feedback until generation completes.

DocSearch v2 adds an additive Server-Sent Events (SSE) endpoint, `POST /api/v1/ask/stream`, so clients can display retrieved sources immediately after retrieval and render tokens incrementally while preserving the exact v1 contract, ACL enforcement, multi-turn conversation memory (ADR 0012), refusal detection, citation validation, and degraded-mode guarantees.

---

## 2. Decision

### 2.1 Additive Endpoint & Pre-Stream Error Semantics
- Add `POST /api/v1/ask/stream` on `AskController`, inheriting `[ApiVersion("1.0")]`, `[Authorize]`, and `[EnableRateLimiting("ask")]`.
- `POST /api/v1/ask` remains completely unchanged (including `X-Timing-*` headers gated by `Diagnostics:ExposeTimings`).
- Validation (`400`), authentication (`401`), rate limiting (`429`), ACL collection checks (`404`), foreign `ConversationId` ownership checks (`404`), and unexpected errors occurring **before** the first SSE event is produced run prior to committing SSE headers and therefore return standard RFC 7807 `application/problem+json` via `GlobalExceptionHandler`.
- In `AskController.AskStream`, this is guaranteed by acquiring the `IAsyncEnumerable<AskStreamEvent>` enumerator and awaiting its first `MoveNextAsync()` before calling `DisableBuffering()`, setting `Content-Type: text/event-stream; charset=utf-8`, or writing any bytes.

### 2.2 SSE Headers, Framing, and JSON Encoding
Once streaming begins:
- `StatusCode = 200`
- `Content-Type: text/event-stream; charset=utf-8`
- `Cache-Control: no-cache`
- `X-Accel-Buffering: no`
- Each frame follows WHATWG SSE format and is flushed immediately:
  ```
  event: <eventType>
  data: <single-line-camelCase-json>

  ```
- JSON payloads use `JsonNamingPolicy.CamelCase` with `JavaScriptEncoder.UnsafeRelaxedJsonEscaping` so Persian UTF-8 text streams natively without `\uXXXX` expansion while quotes, backslashes, `\r`, and `\n` remain escaped (preserving single-line `data:` framing). Note: SSE consumers must parse `data:` with `JSON.parse` and render text safely (plain text or escaped markdown), never injecting raw unescaped HTML.

### 2.3 Event Schema
| Event | JSON Payload | When Emitted |
|---|---|---|
| `meta` | `{ "conversationId": "<guid>", "sources": [SourceCitationDto] }` | Immediately after retrieval and prompt build (before LLM streaming starts). Candidate `sources` use `VectorScore` (not RRF `FusedScore`). Skipped when pre-LLM `NotFound` triggers. |
| `delta` | `{ "text": "<chunk>" }` | Each non-empty text chunk from `IChatClient.GetStreamingResponseAsync`. Leading whitespace-only chunks before meaningful text are held back only from triggering the post-text error boundary; empty/null text updates are skipped. |
| `done` | `{ "conversationId": "<guid>", "answer": "<cleaned\|null>", "notFound": <bool>, "degraded": <bool>, "sources": [SourceCitationDto], "embedRetrieveMs": <long>, "llmMs": <long> }` | Terminal success, `NotFound`, or pre-text `Degraded` event. Contains the post-processed answer after `IsModelRefusal` and `CitationParser.ParseAndValidate` (or `null` when `degraded: true`) and final validated sources. |
| `error` | `{ "code": "<string>", "detail": "<string>" }` | Terminal event for failures occurring **after** streaming has started (`llm.stream_interrupted` on mid-stream LLM error/timeout after meaningful text, or `server.error` for unexpected post-start exceptions). Never leaks exception messages, stack traces, or internal paths. |

### 2.4 Conversation ID Pre-Allocation & Persistence Rules
- After ACL and ownership checks pass, `RagService` sets `effectiveConversationId = request.ConversationId ?? Guid.CreateVersion7()` and tracks `isNewConversation = !request.ConversationId.HasValue`.
- `meta` and `done` therefore emit the exact same `conversationId`, while the new `Conversation` row is inserted into PostgreSQL only inside `CompleteAndPersistAsync` — preventing orphan empty conversations if the client cancels mid-stream.
- Multi-turn context reuses V2-02 helpers (`LoadConversationHistoryAsync`, `TryRewriteQuestionAsync`, and history-aware `PromptBuilder.BuildPrompt`) via a shared `PrepareAskAsync` method so streaming behaves identically to `/api/v1/ask`.

### 2.5 Refusal, Degraded Mode, Mid-Stream Errors, and Cancellation
- **Pre-LLM `NotFound` (`NoChunksRetrieved` or `LowSimilarity`):** persist immediately and emit `event: done` directly (no `meta`, no `delta`), respecting `Rag:ReturnSourcesWhenNotFound`.
- **Degraded before meaningful text:** if `IChatClient.GetStreamingResponseAsync` throws an `IsDegradedException` or times out **before** any non-whitespace text has been yielded, retry once after 200 ms (if timeout remains). If it still fails — or completes empty/whitespace — persist with `Degraded = true` and emit `event: done` with `answer: null`, `degraded: true`, and the retrieved `sources`.
- **Failure after meaningful text:** if an `IsDegradedException` or timeout occurs **after** non-whitespace text has already been yielded, do **not** retry (would duplicate streamed tokens) and do **not** persist the partial assistant turn (keeps multi-turn history clean). Emit `event: error` with `{ "code": "llm.stream_interrupted", "detail": "The response stream was interrupted before completion." }`.
- **Post-LLM refusal / citation validation:** run `IsModelRefusal` and `CitationParser.ParseAndValidate` (with `ModelWithoutCitations` fallback to all included chunks) on the accumulated text, persist, and send the final cleaned answer and renumbered sources in `event: done`.
- **Caller cancellation (`ct.IsCancellationRequested`):** rethrow `OperationCanceledException` without emitting `error`/`degraded` and without persisting partial turns; the controller exits cleanly.

### 2.6 Nginx Configuration
Add `location = /api/v1/ask/stream` above `location /api/` in `web/nginx.conf` with `proxy_buffering off;`, `proxy_cache off;`, `proxy_request_buffering off;`, `chunked_transfer_encoding on;`, `proxy_set_header Connection "";`, `proxy_read_timeout 300s;`, `proxy_send_timeout 300s;`, and security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`).

---

## 3. Consequences

**Positive**
- Fast time-to-first-source (`meta`) and time-to-first-token (`delta`) with zero breaking changes to `/api/v1/*`.
- Full parity with `/api/v1/ask` on ACL, multi-turn history/rewriting, refusal detection, citation cleanup, and `VectorScore` reporting.
- Clean HTTP error semantics (`application/problem+json`) before stream start and safe generic `event: error` after stream start.
- Clean multi-turn history (no orphan conversations on cancel and no corrupted truncated answers persisted).

**Negative / Trade-offs**
- Raw `delta` chunks may momentarily show unrenumbered `[n]` markers or a refusal phrase until `done` replaces the message with the validated, cleaned text and final `sources`.
- Adding `AskStreamAsync` directly to `IRagService` requires test stubs implementing `IRagService` to define it.

---

## 4. Alternatives Considered

1. **Returning `200 text/event-stream` immediately and emitting validation/ACL errors as `event: error`:** rejected because it breaks REST semantics and prevents HTTP clients from distinguishing 400/401/404/429 cleanly.
2. **Emitting `conversationId: null` in `meta` and creating a GUID only on persist:** rejected because clients cannot correlate the active stream to its conversation ID until `done`.
3. **Switching to `degraded: true` or persisting partial text after mid-stream failure:** rejected because discarding or saving truncated answers misleads users and pollutes subsequent multi-turn prompts.
4. **Adding a default no-op implementation on `IRagService`:** rejected in favor of explicit compile-time completeness across the sole production class (`RagService`) and sole test stub (`StubRagService`).
