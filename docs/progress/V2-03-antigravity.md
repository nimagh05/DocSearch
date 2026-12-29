# Handoff Note — V2-03 SSE Streaming Endpoint & Nginx SSE Config

- **Agent:** Antigravity
- **Date:** 2026-12-29
- **Branch:** `feature/v2-03-sse-streaming` (merged into `main` with `--no-ff`)
- **ADR:** `docs/adr/0013-sse-streaming-protocol.md`

## What Is Done
- Extended `src/DocSearch.Application/Abstractions/Contracts.cs`:
  - Added `AskStreamEvent` hierarchy (`AskStreamMetaEvent`, `AskStreamDeltaEvent`, `AskStreamDoneEvent`, `AskStreamErrorEvent`)
  - Added `IAsyncEnumerable<AskStreamEvent> AskStreamAsync(AskRequest request, CancellationToken ct)` to `IRagService`
- Extended `src/DocSearch.Application/Models/AskDtos.cs` with SSE wire DTOs (`AskStreamMetaDto`, `AskStreamDeltaDto`, `AskStreamDoneDto`, `AskStreamErrorDto`).
- Updated `src/DocSearch.Infrastructure/Rag/RagService.cs`:
  - Extracted shared `PrepareAskAsync`, `BuildChatInvocation`, and `FinalizeAnswer` helpers reused by both `AskAsync` and `AskStreamAsync`
  - Reuses V2-02's multi-turn helpers (`LoadConversationHistoryAsync`, `TryRewriteQuestionAsync`, and history-aware `BuildPrompt`) inside `AskStreamAsync`
  - Pre-allocates `effectiveConversationId = request.ConversationId ?? Guid.CreateVersion7()` so `meta` and `done` report the same ID while inserting the `Conversation` row only inside `CompleteAndPersistAsync` (no orphan rows on cancel or mid-stream error)
  - Emits direct `done` (`notFound: true`, no `meta`/`delta`) when pre-LLM gates trigger (`NoChunksRetrieved` / `LowSimilarity`)
  - Emits `meta` (candidate sources using `VectorScore`), streams non-empty `delta` chunks (suppressing leading whitespace before meaningful text), retries once before meaningful text on degraded failures, switches to `degraded: true` `done` if failure/timeout occurs before meaningful text or stream returns whitespace-only
  - Emits `error` (`code: "llm.stream_interrupted"`, generic detail) without retrying and without persisting the partial assistant turn if failure/timeout occurs after meaningful text
  - Rethrows caller `OperationCanceledException` without emitting `error`/`degraded` or persisting
  - Runs `IsModelRefusal` and `CitationParser.ParseAndValidate` (with `ModelWithoutCitations` fallback) before persisting and emitting final `done` with `embedRetrieveMs` and `llmMs`
- Updated `src/DocSearch.Api/Controllers/AskController.cs`:
  - Extracted shared `ValidateAndBuildAskRequest` and `ToSourceDtos`
  - Added `POST /api/v1/ask/stream` (`[Authorize]`, `[EnableRateLimiting("ask")]`)
  - Advances the enumerator once before disabling buffering and setting `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache`, and `X-Accel-Buffering: no`, ensuring 400/401/404/429 and pre-stream errors return standard RFC 7807 `application/problem+json`
  - Serializes SSE frames with `JsonNamingPolicy.CamelCase` and `JavaScriptEncoder.UnsafeRelaxedJsonEscaping` and flushes after every frame
  - Catches caller cancellations silently and unexpected post-start exceptions with a safe generic `event: error` (`server.error`)
- Updated `web/nginx.conf`:
  - Added `location = /api/v1/ask/stream` above `location /api/` with `proxy_buffering off;`, `proxy_cache off;`, `proxy_request_buffering off;`, `chunked_transfer_encoding on;`, `proxy_set_header Connection "";`, `proxy_read_timeout 300s;`, `proxy_send_timeout 300s;`, and security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`).
- Updated `tests/DocSearch.Api.Tests/Controllers/DevRetrievalControllerUnitTests.cs` (`StubRagService.AskStreamAsync`).
- Added 12 streaming unit/integration tests in `tests/DocSearch.Infrastructure.Tests/Rag/RagServiceTests.cs` and 8 API integration tests in `tests/DocSearch.Api.Tests/Controllers/AskControllerIntegrationTests.cs`.

## What Is Not Done / Notes
- `nginx:alpine` image was not cached locally, so `docker run --rm --pull=never ... nginx -t` could not execute (`NGINX_IMAGE_NOT_CACHED`); run `nginx -t` or `docker compose --profile full up --build web` once `nginx:alpine` is pulled.
- Frontend SSE consumer UI is out of scope for V2-03 (scheduled in `V2-09`).
- Live Gemini/Ollama streaming verification was not run (tests use fake/scripted providers per Golden Rule 14).
- Untracked `docsearch_v2_audit_and_upgrade_playbook.md` was left untouched and uncommitted.

## Verification Commands & Results
- `dotnet format --verify-no-changes` -> `FORMAT_EXIT=0`
- `dotnet build -warnaserror` -> `Build succeeded. 0 Warning(s) 0 Error(s)` (`BUILD_EXIT=0`)
- `dotnet test --filter "Category!=RequiresOllama" --no-build` -> `TEST_EXIT=0`:
  - `DocSearch.Application.Tests`: `Passed!  - Failed:     0, Passed:   213, Skipped:     0, Total:   213, Duration: 700 ms`
  - `DocSearch.Infrastructure.Tests`: `Passed!  - Failed:     0, Passed:   177, Skipped:     0, Total:   177, Duration: 45 s`
  - `DocSearch.Api.Tests`: `Passed!  - Failed:     0, Passed:    89, Skipped:     0, Total:    89, Duration: 54 s`
  - `DocSearch.Domain.Tests`: `No test matches the given testcase filter Category!=RequiresOllama`

## How To Continue
- Next recommended task: `V2-04 — Admin Observability & Reindex Management API`.
