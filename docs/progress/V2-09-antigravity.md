# Handoff Note — V2-09 (Flagship AI Chat Experience)

- **Agent:** Antigravity
- **Branch:** `feature/v2-09-chat-experience` (merged into `main` via `--no-ff`)
- **Date:** 2026-12-29

## What Is Done

1. **Dependencies (`web/`):**
   - Installed `react-markdown@10.1.0` (MIT) and `remark-gfm@4.0.1` (MIT) — verified compatible with React `19.3.1` and TypeScript `~7.0.2`, `0 vulnerabilities`.
2. **API & SSE Streaming Layer (`web/src/api/`):**
   - Updated `types.ts` with `UpdateConversationRequest`, `AskStreamMetaDto`, `AskStreamDeltaDto`, `AskStreamDoneDto`, and `AskStreamErrorDto` matching `src/DocSearch.Application/Models/AskDtos.cs` and ADR 0013.
   - Updated `client.ts` to support `'PATCH'` and export `buildApiUrl` and `notifyUnauthorized`.
   - Added `conversationsApi.rename` (`PATCH /api/v1/conversations/{id}`) in `endpoints.ts`.
   - Mapped `llm.stream_interrupted` and conversation `title` validation errors in `errors.ts`.
   - Implemented `streamClient.ts` (`fetch` + `ReadableStream` SSE parser with `Authorization: Bearer`, `AbortController` + `readChunkWithAbort`, UTF-8 streaming decode, chunked/CRLF-safe frame parser, `meta`/`delta`/`done`/`error` lifecycle, comments/unknown-event ignoring, pre-stream `application/problem+json` error handling, and 401 unauthorized callback).
3. **Centralized Persian Strings (`web/src/i18n/fa.ts`):**
   - Added all V2-09 chat UI strings, starter prompts, rename labels, streaming/stopped/interrupted states, timing labels, and `fa.errors.streamInterrupted`.
4. **Layout & Tokens:**
   - Updated `--header-height` in `web/src/styles/tokens.css` from `60px` to `65px` to match `Layout` header (`64px` + `1px` border).
   - Added optional `fullHeight?: boolean` prop to `web/src/components/Layout.tsx` (defaults to `false`, leaving other pages unchanged).
5. **Modular Chat Components (`web/src/features/chat/`):**
   - `ChatSidebar.tsx`: collection picker with search and active count (`useId` + `aria-labelledby` for clean checkbox names), conversation history with title search, inline rename (`PATCH /api/v1/conversations/{id}`, validation, `Escape` cancel), and delete trigger.
   - `ChatMessage.tsx`: user/assistant message layout, streaming indicator, degraded/not-found/stopped/stream-interrupted states, copy-answer button, and subtle `embedRetrieveMs` / `llmMs` completion metadata.
   - `CitationRenderer.tsx`: safe `react-markdown` (default export) + `remark-gfm` renderer (no `rehype-raw`), horizontally scrollable tables, `dir="ltr"` fenced code blocks with copy button, blockquotes/lists, and Context-memoized interactive `[n]` / `[1][2]` / `[1, 2]` / `[1، 2]` citation chips (preserving DOM nodes and keyboard focus on highlight).
   - `SourceCard.tsx`: clean Tailwind source cards with highlight state, document title, page badge, section/score, snippet, and `onPreviewSource` hook ready for `V2-10` inline PDF preview.
   - `ChatComposer.tsx`: sticky bottom composer with removable active collection chips, auto-resize up to 6 lines, `Enter` send / `Shift+Enter` newline (IME-safe), character counter, and Stop Generation (`AbortController`) button while streaming.
   - `StarterPrompts.tsx`: 4 Persian academic starter prompt cards populating and focusing the composer.
6. **ChatPage (`web/src/pages/ChatPage.tsx`):**
   - Full-height workspace (`calc(100dvh - var(--header-height))`), desktop sidebar + mobile `Drawer`, independent scrolling, smooth auto-scroll when near bottom, and floating "Jump to latest" button.
   - Live SSE streaming (`meta` displays sources immediately, `delta` appends tokens, `done` finalizes text/citations/timings and adds new conversation to sidebar). Aborts cleanly on Stop, conversation switch, new chat, or unmount without leaving orphan conversations.
7. **Tests (`web/src/test/`):**
   - Added `streamClient.test.ts` (5 tests).
   - Updated `CitationText.test.tsx` (6 tests: kept 2 legacy `CitationText` widget tests + added 4 `CitationRenderer` tests).
   - Updated `ChatPage.test.tsx` (5 tests: SSE lifecycle, timings, starter prompts, `Enter` vs `Shift+Enter`, Stop Generation abort, Degraded/NotFound/429, inline rename `PATCH`, delete `ConfirmDialog`, mobile `Drawer`, removable chips).
   - Legacy `web/src/components/CitationText.tsx`, `web/src/components/SourceCard.tsx`, `web/src/widget/**`, and `web/src/styles/global.css` remain untouched.

## What Is Not Done

- Inline PDF preview drawer (`#page=N`) is deferred to `V2-10` (`SourceCard` already exposes `onPreviewSource`).
- Removal of legacy `global.css` is deferred to `V2-11`.
- Widget v2 sync is deferred to `V2-12`.
- Manual visual/browser check in Light/Dark modes, mobile viewport, and real backend SSE stream (not run in this session).

## Commands to Verify

```powershell
Set-Location web
npm run typecheck
npm test
npm run build
```

## Latest Verification Output

- `npm run typecheck`: exited `0` (0 errors)
- `npm test`: `Test Files  15 passed (15)` / `Tests  81 passed (81)`
- `npm run build`: exited `0` (`built in 1.35s`, `dist/assets/index-B2uzk6oS.css 99.71 kB`, `dist/assets/index-CmofTr-M.js 810.62 kB`)
- Note: Vite emitted its standard chunk-size warning (> 500 kB minified JS bundle) due to `react-markdown`/`remark-gfm` inside the main bundle; code-splitting is optional and outside V2-09 scope.

## How to Continue

- Proceed to `V2-10` (Inline PDF Viewer Drawer with Page Jump `#page=N`), connecting `ChatPage` to `onPreviewSource` on `ChatMessage` / `SourceCard`.
