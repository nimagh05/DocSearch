# Handoff: V2-07 — Collections Workspace Redesign (`CollectionsPage`)

- **Agent:** Antigravity
- **Branch:** `feature/v2-07-collections-ui` (merged into `main` via `--no-ff`)
- **Date:** 2026-12-29
- **Status:** Complete

## What Is Done

1. **Server-Side Search Support in API Client (`web/src/api/endpoints.ts`):**
   - Added optional fourth parameter `q?: string` to `collectionsApi.list(page = 1, pageSize = 20, signal?: AbortSignal, q?: string)`, preserving backward compatibility with existing callers (e.g., `ChatPage.tsx`).
   - Trims `q` and omits the query parameter entirely when undefined, empty, or whitespace-only, matching `GET /api/v1/collections?q=...` from `V2-01`.
2. **Centralized Persian Strings (`web/src/i18n/fa.ts`):**
   - Added `createDialogDescription`, `totalBadge`, `searchResultsBadge`, `createdAtLabel`, `clearSearch`, `searchEmptyTitle`, `searchEmptyDescription`, `sortLabel`, and `sortOptions` (`newest`, `name`, `documents`) under `fa.collections`.
   - Updated `openCollection` to «ورود به اسناد» and `askInCollection` to «پرسش از این مجموعه» to match V2-07.
3. **Create Collection Dialog (`web/src/features/collections/CreateCollectionDialog.tsx`):**
   - Built with Radix `Dialog` primitives (`web/src/components/ui/Dialog.tsx`), `Button`, and `ErrorAlert`.
   - Client-side validation (`name` required, max 200 chars; optional `description` textarea, max 2000 chars), inline API error handling (preserving user input), disabled controls and close guards while creating, and automatic form/error reset on close or success.
4. **Redesigned Collections Workspace (`web/src/pages/CollectionsPage.tsx`):**
   - Built with Tailwind CSS v4 (strict RTL logical utilities only), Lucide icons, and `web/src/components/ui/*` primitives (`Card`, `Badge`, `Button`, `Select`, `Skeleton`, `EmptyState`, `Dialog`).
   - Top header bar with title, compact total/search-results summary `Badge`, and primary "New Collection" button opening `CreateCollectionDialog`.
   - Server-side search input with 300ms debounce (resetting pagination to page 1 when `q` changes), instant clear-search button, and Radix `Select` sort control (Newest / Name / Document Count).
   - Responsive card grid with subtle border and hover elevation, role-tinted folder icon, `Owner`/`Editor`/`Viewer` `Badge`, document count, Jalali (`fa-IR-u-ca-persian`) formatted date wrapped in `<bdi dir="ltr">`, `<bdi>`-wrapped names/descriptions without `dir="auto"` on description blocks, and clear "Open Documents" / "Ask This Collection" links.
   - 6-card `Skeleton` grid while loading, distinct `EmptyState` views for empty workspace (New Collection CTA) vs. no search matches (Clear Search CTA), `ErrorAlert` with Retry (without showing empty state on error), and RTL-oriented pagination controls.
   - Guarded `finally` state update with `!signal?.aborted` and cleared stale items on load error.
5. **Tests (`web/src/test/CollectionsPage.test.tsx`):**
   - Expanded from 1 test to 7 tests covering `collectionsApi.list` `?q=` omitting/trimming, skeleton + badges + Jalali dates + action links + `<bdi>` RTL hygiene, Radix Dialog creation flow (validation, 409 API error, reset on cancel/reopen, success toast + refresh), debounced `?q=` search resetting from page 2 to page 1 + instant clear + search empty state, Radix `Select` sorting by document count and Persian name, empty workspace CTA, and fetch failure + retry.

## What Is Not Done (Intentional Scope Boundaries)

- Backend `GET /api/v1/collections` supports `page`, `pageSize`, and `q`, with fixed `CreatedAt` descending ordering (no server-side `sort` parameter). Sorting (`newest`, `name`, `documents`) therefore sorts the currently loaded page client-side.
- `web/src/styles/global.css` remains intact (removed in `V2-11`).
- `web/src/widget/**`, frozen files, `.env`, backend files, and `docsearch_v2_audit_and_upgrade_playbook.md` were not modified.
- Backend (`dotnet build` / `dotnet test`) was not run because no backend files changed.

## Verification Commands

```powershell
Set-Location web
npm run typecheck
npm test
npm run build
```

Observed results:
- `npm run typecheck`: exit 0
- `npm test`: `Test Files  13 passed (13)`, `Tests  69 passed (69)` (exit 0)
- `npm run build`: exit 0 (`dist/assets/index-BsKOfYWc.css 76.98 kB`, `dist/assets/index-Cvj1DqFJ.js 584.92 kB`)
- Directional Tailwind class & hardcoded Persian scan on `CollectionsPage.tsx` and `CreateCollectionDialog.tsx`: 0 hits
- UTF-8 BOM check on all 5 created/modified source files: `BOM=False`

## How to Continue

Start `V2-08 — Collection Detail Refactor & Multi-File Batch Upload (CollectionDetailPage)` on a new branch from `main`, continuing to use Tailwind CSS v4 strict RTL logical utilities and `web/src/components/ui/*` primitives.
