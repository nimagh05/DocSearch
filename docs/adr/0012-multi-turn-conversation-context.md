# ADR 0012: Multi-Turn Conversation Memory and Contextualized Query Rewriting

- **Status:** Accepted
- **Date:** 2026-12-29
- **Tasks:** V2-02
- **Extends:** `docs/SPEC-PERSIAN-AND-RAG.md` (§7.2 note on chat history in v1)
- **Preserves:** ADR 0011 (`system.v1.txt` SHA-256 hash and single-turn evaluation parity)

---

## 1. Context & Motivation

In v1, `RagService.AskAsync` persisted user and assistant turns in the `messages` table when given a `ConversationId`, but never loaded prior messages during retrieval or prompt construction. Follow-up questions such as «برای کارشناسی ارشد چطور؟» or «تبصره آن چیست؟» were therefore embedded and searched in isolation, frequently falling below the similarity threshold or producing `NotFound` responses.

At the same time, v1 single-turn evaluation (`eval/`, ADR 0010/0011) relies on `system.v1.txt` remaining unchanged and on zero added latency or prompt drift when `ConversationId` is `null`.

---

## 2. Decision

### 2.1 Strict Single-Turn Parity
- When `AskRequest.ConversationId` is `null`, `RagService.AskAsync` skips both conversation history loading and query rewriting completely.
- `PromptBuilder.BuildPrompt` produces byte-for-byte identical `SystemPrompt` and `UserPrompt` output when `history` is `null` or empty.
- `src/DocSearch.Application/Prompts/system.v1.txt` is **not modified**.

### 2.2 History Window and Ordering
- When `ConversationId` has a value (after the existing user ownership check returning `404` for non-owners) and `Rag:MaxHistoryTurns > 0`, `RagService` queries the most recent `MaxHistoryTurns * 2` rows from `messages` using `AsNoTracking()`:
  - Excludes rows where `Degraded == true`.
  - Orders by `CreatedAt DESC, Id DESC` (deterministic tie-break using UUIDv7 when timestamps collide on Windows clocks), takes `MaxHistoryTurns * 2`, then reverses in memory to chronological ascending order.
- Each message is truncated in `PromptBuilder` to `Rag:HistoryMaxCharsPerMessage` characters (default `500`, surrogate-pair safe, appending `…`), skipping empty or whitespace-only entries.
- Inline citation brackets (`[1]`, `[1, 2]`, `[1، 2]`) are stripped from prior `Assistant` turns when formatted for history so obsolete numbering from previous retrievals cannot confuse citations against the current turn's `[1..k]` excerpts.
- `Rag:MaxContextTokens` continues to budget `CONTEXT` excerpts only; conversation history is independently bounded by `MaxHistoryTurns * 2 * HistoryMaxCharsPerMessage`.
- Existing `ix_messages_conv` index on `(conversation_id, created_at)` serves the query; no database migration is required.

### 2.3 Best-Effort Contextualized Query Rewriting
- When `history.Count > 0` and `Rag:EnableQueryRewrite` is `true`, `RagService` performs a single-attempt (no retry loop) call to `IChatClient` using the embedded `rewrite.v1.txt` prompt (`Temperature = 0`, `MaxOutputTokens = 160`).
- Timeout is capped at `min(Rag:QueryRewriteTimeoutSeconds, Ai:Chat:TimeoutSeconds)` (default `QueryRewriteTimeoutSeconds = 5`, range `1..30`).
- Caller cancellation (`ct.IsCancellationRequested`) rethrows `OperationCanceledException`.
- Any other exception, timeout, or invalid rewrite output falls back silently to the original `request.Question` and logs a structured warning containing metadata only (never question or history text).
- Rewrite output validation collapses whitespace to a single line, trims wrapping quotes (`"`, `'`, `«`, `»`), and rejects outputs that are empty, shorter than `3` characters, longer than `500` characters, or contain the normalized `RagConstants.PersianRefusalCorePhrase` (preventing refusals or `FakeChatClient` responses without `[1]` from poisoning retrieval).
- Only `IRetriever.RetrieveAsync` receives the rewritten standalone query. Both `PromptBuilder` (final answer prompt) and `messages` persistence keep the user's original question.

### 2.4 Configuration Additions (`RagOptions`)
- `MaxHistoryTurns` (default `4`, range `0..20`)
- `EnableQueryRewrite` (default `true`)
- `HistoryMaxCharsPerMessage` (default `500`, range `50..4000`)
- `QueryRewriteTimeoutSeconds` (default `5`, range `1..30`)

---

## 3. Consequences

**Positive**
- Follow-up questions in multi-turn conversations resolve pronouns and elliptic references for both retrieval and answer generation.
- Zero regression, zero extra DB queries, and zero extra LLM calls on single-turn `/api/v1/ask` and `eval/` runs.
- Fully backward-compatible with `/api/v1/*`, `system.v1.txt` hashing, and `FakeChatClient`.
- Degrades gracefully if the rewrite call fails or times out.

**Negative / Trade-offs**
- Multi-turn calls with `EnableQueryRewrite = true` incur one extra lightweight LLM call (bounded by `QueryRewriteTimeoutSeconds`).
- Slightly larger prompt token count on multi-turn calls (bounded by `MaxHistoryTurns * 2 * HistoryMaxCharsPerMessage`).
- Non-degraded `NotFound` assistant replies remain in history as specified (`!m.Degraded`), which preserves topic context across follow-up clarifications.

---

## 4. Alternatives Considered

1. **Concatenating previous questions directly into the embedding query:** simpler and zero LLM latency, but degrades dense similarity and hybrid FTS precision on topic switches.
2. **Sending native multi-turn `ChatMessage` arrays to `IChatClient`:** rejected for v2-02 because it requires altering `system.v1.txt` and breaks the single `CONTEXT`/`QUESTION` boundary that isolates untrusted excerpts and simplifies evaluation.
3. **Catching only `IsDegradedException` during rewrite:** rejected because query rewriting is strictly optional; catching any non-caller-cancellation exception prevents a rewrite-only quirk from failing the user's ask request.
