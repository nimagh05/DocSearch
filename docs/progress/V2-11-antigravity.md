# Handoff Note — V2-11 (Admin Dashboard, System Health Page & Legacy CSS Removal)

- **Agent:** Antigravity
- **Branch:** `feature/v2-11-admin-dashboard` (merged into `main` via `--no-ff`)
- **Date:** 2026-12-29

## What Is Done

1. **API Contracts & Health Endpoint Parsing (`web/src/api/types.ts`, `web/src/api/endpoints.ts`):**
   - Added TypeScript contracts matching `AdminController.cs`, `AdminModels.cs`, `HealthCheckResponseWriter.cs`, and ADR 0014:
     - `AdminStatsResponse` with PascalCase `documentsByStatus` keys (`Ready`, `Processing`, `Uploaded`, `Failed`), `totalUsers`, `totalCollections`, `totalDocuments`, `totalChunks`, `totalConversations`, `activeEmbeddingModel`, `chatProvider`, `ocrMode`.
     - `ReindexJobStatus` (`'Queued' | 'Running' | 'Completed' | 'Failed'`), `ReindexJobStatusResponse`, and chunk-level `ReindexJobSummaryDto` (`id`, `collectionId`, `collectionName`, `status`, `totalChunks`, `doneChunks`, `embeddingModel`, `createdAt`, `finishedAt`, `errorMessage`).
     - `HealthStatus`, `HealthCheckEntry`, and `HealthReadyResponse`.
   - Added `adminApi.getStats`, `adminApi.listReindexJobs`, `adminApi.getReindexJob`, `adminApi.startReindex` (alias to `adminApi.reindexCollection`), and `adminApi.getHealthReady` (gracefully parsing valid health-report JSON on both HTTP `200` and `503` while throwing `ApiError` on network/non-health failures).
2. **Centralized Persian Strings (`web/src/i18n/fa.ts`):**
   - Added `fa.admin` covering page header, unauthorized redirect toast, health cards/statuses, system stats/config labels, and reindex controls/confirmation/table/polling labels. Zero hardcoded Persian UI strings in components.
3. **Admin Dashboard & Route Guard (`web/src/pages/AdminPage.tsx`, `web/src/features/admin/`, `web/src/components/ProtectedRoute.tsx`, `web/src/App.tsx`):**
   - `HealthStatusGrid.tsx`: renders ordered live cards for `database` (`PostgreSQL + pgvector`), `embedding` (`Ollama` + active model when available), and `extractor` (`PyMuPDF + OCR`) with green/amber/red status indicators, overall health badge, latency, `<bdi dir="ltr">` error descriptions, last-checked timestamp, and "بررسی مجدد" button.
   - `SystemStatsCards.tsx`: renders KPI tiles for users, collections, documents, chunks, and conversations, PascalCase `documentsByStatus` breakdown badges, and active configuration badges (`activeEmbeddingModel`, `chatProvider`, `ocrMode`).
   - `ReindexJobsTable.tsx`: collection selector (Radix `Select`) + "شروع بازنمایه" button with `ConfirmDialog` (`variant="primary"`), paginated recent jobs table displaying chunk-level progress bars (`doneChunks / totalChunks`), `embeddingModel`, Jalali timestamps, expandable error details, and live polling badge.
   - `AdminPage.tsx`: coordinates initial parallel loads and automatic 2-second polling via `window.setTimeout` while any job is `Queued` or `Running`; automatically stops polling and silently refreshes stats when active jobs finish.
   - `ProtectedRoute.tsx` & `App.tsx`: added `/admin` route guarded with `requiredRole="Admin"`; authenticated non-admin users are redirected to `/collections` with a single unauthorized error toast (StrictMode-safe ref guard) without mounting `AdminPage` or calling `/api/v1/admin/*`.
4. **Legacy CSS Removal (`web/src/styles/global.css` deleted):**
   - Deleted `web/src/styles/global.css`, removed its import and `@layer legacy` shims from `web/src/styles/app.css` (adding minimal `@layer base` rules and `@keyframes fadeInUp`), and removed obsolete legacy `--color-*` tokens and `.dark` legacy remaps from `web/src/styles/tokens.css` (retaining `--header-height`, `--font-sans`, `--font-mono`, and the V2 semantic tokens).
   - Migrated `ErrorAlert.tsx`, `Toast.tsx`, `ConfirmDialog.tsx` (with optional `busyLabel`), `ProtectedRoute.tsx`, `StatusBadge.tsx`, `CustomSelect.tsx`, `FileDrop.tsx`, and `DegradedBanner.tsx` to Tailwind CSS v4 (strict RTL logical utilities + semantic Light/Dark tokens).
   - Retained existing `widget.css` semantic hook classes (`.alert`, `.alert-error`, `.alert-warning`, `.btn`, etc.) on `ErrorAlert.tsx` and `DegradedBanner.tsx` alongside Tailwind utilities so `<docsearch-widget>` Shadow DOM styling remains intact until `V2-12`.
   - Kept `web/src/widget/**`, `web/src/components/CitationText.tsx`, `web/src/components/SourceCard.tsx`, frozen files, `.env`, and `docsearch_v2_audit_and_upgrade_playbook.md` untouched.
5. **Tests (`web/src/test/AdminPage.test.tsx`):**
   - Added 7 tests covering non-admin redirect + unauthorized toast, unauthenticated redirect to `/login`, 503 Unhealthy/Degraded health cards + Check Again refresh, stats cards + PascalCase `documentsByStatus` + active config badges, starting Reindex with confirmation dialog (cancel + confirm) + chunk progress + error toggle, 2-second polling from `Queued` -> `Running` -> `Completed` with stats refresh and polling stop, and non-health 500 error handling.

## What Is Not Done

- Widget v2 sync (`web/src/widget/**`, `CitationText.tsx`, `components/SourceCard.tsx`) is deferred to `V2-12`.
- Manual visual QA in a real browser (Light/Dark modes, mobile viewport, live PostgreSQL/Ollama/Extractor health checks, and real Reindex job execution) was not run in this session.
- `dotnet build` / `dotnet test` were not run because this task modified `web/` and docs only.

## Commands to Verify

```powershell
Set-Location web
npm run typecheck
npm test
npm run build
npm run build:widget
```

## Latest Verification Output

- `npm run typecheck`: exited `0` (0 errors)
- `npm test`: `Test Files  17 passed (17)` / `Tests  95 passed (95)`
- `npm run build`: exited `0` (`built in 1.31s`, `dist/assets/index-DZ5ynhTN.css 72.61 kB │ gzip: 12.11 kB`, `dist/assets/index-By7j9unu.js 848.12 kB │ gzip: 250.98 kB`) — CSS bundle dropped from `100.38 kB` (V2-10) to `72.61 kB` after deleting `global.css`
- `npm run build:widget`: exited `0` (`built in 224ms`, `dist-widget/docsearch-widget.js 291.12 kB │ gzip: 88.69 kB`)
- Note: Vite emitted its standard chunk-size warning (> 500 kB minified JS bundle) unchanged from previous V2 tasks.

## How to Continue

- Proceed to `V2-12` (Embeddable Widget `<docsearch-widget>` v2 Sync & Final Release Verification).
