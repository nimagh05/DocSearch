# V2-08 — Collection Detail Refactor & Multi-File Batch Upload

- **Agent:** Antigravity
- **Branch:** `feature/v2-08-collection-detail-and-batch-upload`
- **Status:** Complete & merged into `main`

## What is done
- Added `ReindexJobResponse` to `web/src/api/types.ts` matching `POST /api/v1/admin/collections/{id}/reindex` (`AdminController.cs`).
- Updated `documentsApi.list` in `web/src/api/endpoints.ts` to accept optional `q?: string` (trimmed and omitted when blank/whitespace), and added `adminApi.reindexCollection`.
- Centralized all new V2-08 Persian strings under `fa.collectionDetail` in `web/src/i18n/fa.ts` (tabs, search, queue statuses, drawer metadata, reindex button/toast).
- Extracted modular collection detail components under `web/src/features/collections/`:
  - `collectionMeta.ts` — shared constants, badge variants, byte/date formatters, `isNonTerminal`.
  - `CollectionHeader.tsx` — collection metadata, role badge, "Ask This Collection" CTA, inline metadata edit/delete actions, and Admin-only "Reindex" shortcut button calling `adminApi.reindexCollection`.
  - `BatchFileDrop.tsx` — multi-file PDF drag-and-drop & `<input multiple>`, per-file validation (`.pdf`, non-empty, max 50 MB), strict sequential upload queue with per-file progress bar, error/success states, and continuation after failures.
  - `DocumentsTable.tsx` — debounced 300ms server-side `?q=` search + Radix `Select` status filter (`all` mapped to `''`), RTL logical Tailwind table, pagination, failed-row error hint badges, and row click to open detail drawer.
  - `DocumentDetailDrawer.tsx` — Radix `Drawer` displaying pages, chunk count, OCR pages, processed timestamp, detailed translated error callout with collapsible technical detail, and Open PDF / Download PDF / Reprocess / Delete actions.
  - `MembersPanel.tsx` — Owner-only member management panel with Radix `Select` for add/inline role editing, sole-owner and multi-owner self-row protections, and rollback on `409 collection.owner_protected`.
  - `useCollectionDetailData.ts` — decoupled collection/members loading, filtered document fetching (without full-page skeleton flicker), failed-detail prefetch, status polling (`1500ms`, max 3 errors), document/collection/member mutation handlers, and `ConfirmDialog` state.
- Refactored `web/src/pages/CollectionDetailPage.tsx` from 1,228 lines to 217 lines using Radix UI `@radix-ui/react-tabs` (`forceMount` on Documents tab so active uploads continue when switching tabs) and the extracted modules. Closing `DocumentDetailDrawer` before opening `ConfirmDialog` prevents Radix focus-trap/overlay contention.
- Updated `web/src/test/CollectionDetailPage.test.tsx` and added `web/src/test/BatchFileDrop.test.tsx`.

## Verification commands run
In `web/`:
- `npm run typecheck` -> exit `0`
- `npm test` -> `Test Files  14 passed (14)`, `Tests  73 passed (73)` (exit `0`)
- `npm run build` -> `✓ built in 1.01s` (exit `0`)

## Not done / notes
- `web/src/styles/global.css` and `web/src/components/FileDrop.tsx` were intentionally kept intact (legacy CSS removal is scheduled for `V2-11`).
- Backend tests were not run because only frontend files were changed (`V2-01` and `V2-04` already implemented `?q=` and `reindex` APIs).
- Manual browser verification (light/dark mode, real multi-file upload against running backend, PDF preview in new tab, keyboard navigation) remains for the human.
- Existing Vite chunk-size warning (>500 kB minified JS bundle) remains unchanged; route-level code splitting is outside V2-08 scope.

## Recommended next task
- `V2-09 — Flagship AI Chat Experience (ChatPage)`
