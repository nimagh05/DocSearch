# Handoff Note — V2-12 (Embeddable Widget `<docsearch-widget>` v2 Sync & Final Release Verification)

- **Agent:** Antigravity
- **Branch:** `feature/v2-12-widget-and-release` (merged into `main` via `git merge --no-ff`)
- **Date:** 2026-12-29

## What Is Done

1. **V2 Light & Dark Design Tokens & Reactive `theme` Attribute (`web/src/widget/widget.css`, `web/src/widget/docsearch-widget.tsx`):**
   - Replaced legacy widget palette tokens in `web/src/widget/widget.css` with DocSearch V2 Light and Dark design tokens (`--bg-canvas`, `--bg-surface`, `--bg-subtle`, `--text-primary`, `--text-muted`, `--border-default`, `--brand-primary`, `--brand-accent`, `--status-danger`, `--status-warning`) scoped inside Shadow DOM (`:host` with `all: initial`).
   - Added `:host([theme='light'])`, `:host([theme='dark'])`, `.ds-widget-root[data-theme='dark']`, and `@media (prefers-color-scheme: dark)` targeting `:host(:not([theme='light']))` so explicit `light`/`dark` always overrides OS preference while `"auto"` (default/omitted/invalid) follows `prefers-color-scheme: dark`.
   - Replaced hardcoded RGBA values in `.alert-footer`, `.alert-trace-badge`, and `@keyframes citationPulse` with theme-aware custom properties; added styling for streaming status indicator (`.ds-widget-stream-status`, `.ds-widget-stream-dot`), Stop button (`.btn-stop`), and stopped notice (`.ds-widget-stopped-note`).
   - Added reactive `theme` (`"light" | "dark" | "auto"`, default `"auto"`) and `stream` (`boolean`, default `true`) observed attributes and pre-upgradeable properties to `DocSearchWidgetElement`, including safe `window.matchMedia('(prefers-color-scheme: dark)')` change-listener setup and teardown on mode change/disconnect, updating `data-theme-mode` and `data-theme` on `.ds-widget-root`.
   - Preserved Shadow DOM isolation, private in-memory `#token`, and zero `localStorage`/`sessionStorage`/`dangerouslySetInnerHTML`/CDN references across `web/src/widget/**` and `web/widget-demo.html` (and verified `0` `localStorage`/`sessionStorage` hits in the compiled `dist-widget/docsearch-widget.js`).

2. **Optional SSE Streaming & Graceful Fallback (`web/src/widget/widgetClient.ts`, `web/src/widget/DocSearchWidgetApp.tsx`):**
   - Implemented self-contained `createWidgetSseParser`, `isAbortError`, and `widgetAskStream` in `web/src/widget/widgetClient.ts` (without importing `streamClient.ts`/`tokenStorage.ts`, preventing any `sessionStorage` reference from entering the widget bundle).
   - Supports split UTF-8 Persian chunks, CRLF/CR/LF normalization, comment lines (`:`), ignoring unknown future event types, and `meta` / `delta` / `done` / `error` events.
   - Automatically falls back to `POST /api/v1/ask` when `/api/v1/ask/stream` returns HTTP `405`, non-domain HTTP `404` (empty/HTML/routing 404 on older backends), or HTTP `200` with a non-`text/event-stream` `Content-Type`. Does **not** double-request when a v2 backend explicitly returns domain `404` (`rag.invalid_scope` or `"None of the requested collections"`).
   - Updated `DocSearchWidgetApp.tsx` with streaming status text (`fa.chat.retrievingStatus` / `fa.chat.streamingStatus`), incremental citation/source rendering, Stop button (`fa.chat.stopGenerating`) wired to `AbortController` preserving partial streamed content with `fa.chat.generationStopped`, mid-stream error reporting (`fa.errors.streamInterrupted`), and premature stream-close warning (`fa.chat.streamInterruptedTitle`).
   - Reused existing centralized Persian strings from `web/src/i18n/fa.ts` with zero hardcoded Persian UI strings in widget TypeScript/TSX files.

3. **Interactive Theme Demo (`web/widget-demo.html`):**
   - Added interactive `روشن` / `تاریک` / `خودکار` (`light` / `dark` / `auto`) segmented theme controls with `aria-pressed` state and a live `theme="..."` badge above `<docsearch-widget>` while retaining conflicting host CSS rules to demonstrate Shadow DOM isolation.

4. **Tests (`web/src/test/DocSearchWidget.test.tsx`):**
   - Updated `:host` token assertions to verify v2 Light/Dark tokens and `@media (prefers-color-scheme: dark)` rules alongside the existing zero-CDN/zero-storage source scan.
   - Pinned existing non-streaming `/api/v1/ask` tests to `stream="false"`.
   - Added tests covering reactive `theme="light" | "dark" | "auto"` + `matchMedia` dark-mode changes + invalid value normalization + listener teardown, SSE `meta`/`delta`/`done` streaming with split UTF-8 Persian bytes + Stop button (`AbortController`) preserving partial text, fallback to `/api/v1/ask` on `404`/`405`/non-SSE (and no fallback on domain collection-not-found `404`), and mid-stream `event: error` + premature stream closure.

5. **Untouched Files:**
   - Frozen files (`conformance/**`, `eval/**`, `AGENTS.md`, `docs/SPEC-*.md`), `system.v1.txt`, `.env`, and `docsearch_v2_audit_and_upgrade_playbook.md` were not modified.

## Full Final Release Verification Output

- `dotnet format --verify-no-changes`: exited `0`
- `dotnet build -warnaserror`: exited `0` (`Build succeeded. 0 Warning(s), 0 Error(s)`)
- `dotnet test --filter "Category!=RequiresOllama" --no-build`: exited `0`
  - `DocSearch.Domain.Tests.dll`: no `.cs` test files (`No test matches the given testcase filter`)
  - `DocSearch.Application.Tests.dll`: `Passed!  - Failed:     0, Passed:   213, Skipped:     0, Total:   213, Duration: 611 ms`
  - `DocSearch.Infrastructure.Tests.dll`: `Passed!  - Failed:     0, Passed:   178, Skipped:     0, Total:   178, Duration: 46 s`
  - `DocSearch.Api.Tests.dll`: `Passed!  - Failed:     0, Passed:    91, Skipped:     0, Total:    91, Duration: 59 s`
- `web/`:
  - `npm run typecheck`: exited `0`
  - `npm test`: exited `0` (`Test Files  17 passed (17)`, `Tests  99 passed (99)`)
  - `npm run build`: exited `0` (`dist/index.html 1.25 kB │ gzip: 0.61 kB`, `dist/assets/index-H-LroQ2y.css 72.86 kB │ gzip: 12.14 kB`, `dist/assets/index-CDyhE1Cw.js 848.12 kB │ gzip: 250.98 kB`, `built in 1.11s`)
  - `npm run build:widget`: exited `0` (`dist-widget/docsearch-widget.js 304.10 kB │ gzip: 91.51 kB`, `304105` bytes, `built in 192ms`)
  - Compiled widget bundle storage check (`Select-String localStorage|sessionStorage`): `0` matches
- Python extractor tests (`.venv\Scripts\python.exe -m pytest tools/extractor/tests`): exited `0` (`20 passed, 1 skipped, 1 warning in 16.59s`; skipped test: `tools\extractor\tests\test_extractor.py:344: Tesseract binary not installed on host/PATH`)

## What Is Not Done (Left to Human Before Tagging `v2.0.0`)

- `docker compose --profile full up --build -d` and black-box `pytest conformance` end-to-end check.
- Optional `[Trait("Category","RequiresOllama")]` live Ollama integration tests (excluded by the filter above).
- Real-browser visual inspection of `web/widget-demo.html` across Light / Dark / Auto themes (including OS theme switching, Shadow DOM isolation, CORS, live SSE streaming, and Stop button).
- Creating git tag `v2.0.0` and pushing `main` + tags to remote (explicitly left to the human).

## Commands to Verify

```powershell
dotnet format --verify-no-changes
dotnet build -warnaserror
dotnet test --filter "Category!=RequiresOllama"
Set-Location web; npm run typecheck; npm test; npm run build; npm run build:widget; Set-Location ..
.\.venv\Scripts\python.exe -m pytest tools/extractor/tests
```

## How to Continue

- Run `docker compose --profile full up --build -d` and `pytest conformance`, inspect `web/widget-demo.html` in a real browser across Light/Dark/Auto themes, then tag `v2.0.0` and push when satisfied.
