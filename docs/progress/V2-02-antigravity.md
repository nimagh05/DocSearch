# Handoff Note — V2-02 Multi-Turn Conversation Memory & Query Contextualization

- **Agent:** Antigravity
- **Date:** 2026-12-29
- **Branch:** `feature/v2-02-multi-turn-rag` (merged into `main` with `--no-ff`)
- **ADR:** `docs/adr/0012-multi-turn-conversation-context.md`

## What Is Done
- Added multi-turn settings to `RagOptions` (`src/DocSearch.Application/Options/AppOptions.cs`) and surfaced defaults in `src/DocSearch.Api/appsettings.json`:
  - `MaxHistoryTurns = 4` (`[Range(0, 20)]`)
  - `EnableQueryRewrite = true`
  - `HistoryMaxCharsPerMessage = 500` (`[Range(50, 4000)]`)
  - `QueryRewriteTimeoutSeconds = 5` (`[Range(1, 30)]`)
- Added `ConversationHistoryMessage(MessageRole Role, string Content)` in `src/DocSearch.Application/Abstractions/Contracts.cs`.
- Added embedded prompt resource `src/DocSearch.Application/Prompts/rewrite.v1.txt` (leaving `system.v1.txt` completely untouched to preserve ADR 0011 SHA-256 hash).
- Extended `IPromptBuilder` / `PromptBuilder` with:
  - `BuildPrompt(..., history, maxHistoryCharsPerMessage = 500)` overload (default interface implementation for backward compatibility)
  - `BuildRewritePrompt(...)` overload (default interface implementation)
  - Shared embedded-resource loader (`_promptCache` keyed by `"{kind}.{version}"`)
  - Byte-for-byte identical v1 output when `history` is null/empty
  - Framed `CONVERSATION_HISTORY` block before `CONTEXT` and `QUESTION` (untrusted, reference-only, does not consume `maxContextTokens`)
  - Surrogate-safe truncation, blank-entry skipping, and stripping of stale `[n]` / `[1, 2]` / `[1، 2]` citation brackets from prior `Assistant` messages only
- Updated `src/DocSearch.Infrastructure/Rag/RagService.cs`:
  - Skips history loading and query rewriting completely when `ConversationId == null` or `MaxHistoryTurns == 0`
  - After existing ACL + conversation ownership check (`404` for non-owners), loads latest `MaxHistoryTurns * 2` non-degraded messages (`!m.Degraded`) ordered by `CreatedAt DESC, Id DESC`, then reversed to chronological order (`AsNoTracking()`)
  - Runs single-attempt best-effort query rewrite when `history.Count > 0 && EnableQueryRewrite`, with timeout capped at `min(QueryRewriteTimeoutSeconds, Ai:Chat:TimeoutSeconds)`, `Temperature = 0`, `MaxOutputTokens = 160`
  - Validates rewritten output (single-line collapsed, quote-trimmed, length 3–500, rejects normalized refusal phrase so refusals and `FakeChatClient` cannot poison retrieval)
  - Rethrows caller `OperationCanceledException`; falls back to original `request.Question` on timeout or any non-caller-cancellation exception, logging metadata only (no question/history text)
  - Passes rewritten/fallback query to `IRetriever.RetrieveAsync`, keeps original `request.Question` in `BuildPrompt` and persisted `messages`
- Added unit and integration tests across `OptionsValidationTests.cs`, `PromptBuilderTests.cs`, `RagServiceTests.cs`, and `AskControllerIntegrationTests.cs`.

## What Is Not Done / Notes
- No EF Core migration was required (`messages` table and `ix_messages_conv` index already exist).
- No `web/` changes were part of V2-02.
- Live Gemini/Ollama multi-turn quality verification was not run (tests use fake/stub providers per Golden Rule 14).
- Untracked `docsearch_v2_audit_and_upgrade_playbook.md` was left untouched and uncommitted.

## Verification Commands & Results
- `dotnet build -warnaserror` -> `Build succeeded. 0 Warning(s) 0 Error(s)`
- `dotnet format --verify-no-changes` -> exit code `0`
- `dotnet test --filter "Category!=RequiresOllama" --no-build`:
  - `DocSearch.Application.Tests`: `Passed!  - Failed:     0, Passed:   213, Skipped:     0, Total:   213, Duration: 2 s`
  - `DocSearch.Infrastructure.Tests`: `Passed!  - Failed:     0, Passed:   165, Skipped:     0, Total:   165, Duration: 55 s`
  - `DocSearch.Api.Tests`: `Passed!  - Failed:     0, Passed:    81, Skipped:     0, Total:    81, Duration: 1 m 4 s`
  - `DocSearch.Domain.Tests`: `No test matches the given testcase filter Category!=RequiresOllama`

## How To Continue
- Next recommended task: `V2-03 — SSE Streaming Endpoint (POST /api/v1/ask/stream) & Nginx SSE Config [PLAN-FIRST]`.
- Note for V2-03: reuse `LoadConversationHistoryAsync`, `TryRewriteQuestionAsync`, and `BuildPrompt(..., history, ...)` inside `AskStreamAsync` so streaming inherits multi-turn conversation memory cleanly.
