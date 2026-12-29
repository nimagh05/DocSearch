# Handoff Note — V2-10 (Inline PDF Viewer Drawer with Page Jump `#page=N`)

- **Agent:** Antigravity
- **Branch:** `feature/v2-10-pdf-preview-drawer` (merged into `main` via `--no-ff`)
- **Date:** 2026-12-29

## What Is Done

1. **API Client (`web/src/api/endpoints.ts`):**
   - Added `DownloadFileOptions` (`{ inline?: boolean; signal?: AbortSignal }`) and updated `documentsApi.downloadFile(id, optionsOrSignal?)` to append `?inline=true` when `inline: true` (matching `GET /api/v1/documents/{id}/file?inline=true` in `DocumentsController`).
   - Kept existing `downloadFile(id)` and `downloadFile(id, signal)` call signatures backward-compatible.
2. **Centralized Persian Strings (`web/src/i18n/fa.ts`):**
   - Added `fa.chat.sourceCard.previewInDocument` (`'مشاهده در سند'`) for v2 chat source cards while leaving `fa.chat.sourceCard.openPdf` intact for the legacy/widget `SourceCard`.
   - Added `fa.pdfPreview` covering title, description, page badge, section label, collapsible cited snippet labels, New Tab/Download actions, loading status, DocumentsTable preview button label/tooltip, and iframe title.
3. **Inline PDF Viewer Drawer (`web/src/features/chat/PdfPreviewDrawer.tsx`):**
   - Built on `Drawer` (`side="end"`, `w-full max-w-none lg:w-1/2 lg:max-w-[50vw]`, strict RTL logical utilities).
   - Fetches PDFs as `Blob` with `Authorization: Bearer` via `documentsApi.downloadFile(documentId, { inline: true, signal })`, ensuring `application/pdf` MIME type when empty/generic.
   - Maintains a component-scoped bounded in-memory LRU `Blob` cache (`MAX_CACHED_BLOBS = 5`, `MAX_CACHE_BYTES = 50 MiB`), cleared on unmount to avoid cross-session leakage and redundant downloads when switching citations within the same document.
   - Builds Object URLs and renders `<iframe key="${documentId}-${validPage ?? 0}" src="${blobUrl}#page=${validPage}&view=FitH">` (or `#view=FitH` when no page is given) so switching pages within the same document reliably navigates without re-fetching.
   - Revokes Object URLs via `URL.revokeObjectURL` on close, document switch, and unmount, and handles popup-blocked fallback cleanly when opening in a new tab.
   - Includes header with `<bdi>` filename, page badge, `sectionTitle`, "Open in New Tab" (with `#page=N&view=FitH` when present) and "Download PDF" buttons, collapsible cited snippet verification box (expanded by default when present), loading skeleton, and `ErrorAlert` with retry.
4. **Chat & Collections Integration:**
   - `web/src/features/chat/SourceCard.tsx`: displays `'مشاهده در سند'` with `FileSearch` icon when `onPreviewSource` is provided; made `onOpenPdf` / `isDownloading` optional.
   - `web/src/features/chat/ChatMessage.tsx`: made `onOpenSourcePdf` / `downloadingSourceKey` optional and forwards `onPreviewSource`.
   - `web/src/pages/ChatPage.tsx`: wired `PdfPreviewDrawer` to `onPreviewSource` (highlighting the active citation), closes preview on new/switch/deleted active conversation, and removed superseded inline download/error state.
   - `web/src/features/collections/DocumentsTable.tsx` & `web/src/pages/CollectionDetailPage.tsx`: added optional `onPreviewDocument` icon button (`FileSearch`, with tooltip) on `Ready` and `Uploaded` documents opening `PdfPreviewDrawer` without a page jump (`#view=FitH`).
5. **Tests (`web/src/test/`):**
   - Added `PdfPreviewDrawer.test.tsx` (5 tests).
   - Added 1 test in `ChatPage.test.tsx` covering `"مشاهده در سند"` -> `?inline=true` -> `#page=12&view=FitH` -> revoke on close.
   - Added 1 test in `CollectionDetailPage.test.tsx` covering icon visibility on `Ready`/`Uploaded` vs `Failed`, `?inline=true`, `#view=FitH`, and revoke on close.

## What Is Not Done

- Legacy `web/src/styles/global.css` removal is deferred to `V2-11`.
- Widget v2 sync (`web/src/widget/**`) is deferred to `V2-12`.
- Manual browser verification across Chrome/Edge/Firefox PDF viewers, Light/Dark modes, mobile viewport, and real backend PDFs was not run in this session.
- `dotnet build` / `dotnet test` were not run because this task touched `web/` and docs only.

## Commands to Verify

```powershell
Set-Location web
npm run typecheck
npm test
npm run build
```

## Latest Verification Output

- `npm run typecheck`: exited `0` (0 errors)
- `npm test`: `Test Files  16 passed (16)` / `Tests  88 passed (88)`
- `npm run build`: exited `0` (`built in 1.26s`, `dist/assets/index-BAo5ec83.css 100.38 kB`, `dist/assets/index-BHARol0S.js 818.39 kB`)
- Note: Vite emitted its standard chunk-size warning (> 500 kB minified JS bundle) unchanged from V2-09.

## How to Continue

- Proceed to `V2-11` (Admin Dashboard, System Health Page & Legacy CSS Removal).
