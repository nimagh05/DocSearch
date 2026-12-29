# V2-13 QA Fixes — Handoff Note

**Branch:** `feature/v2-13-qa-fixes` (merged into `main` with `--no-ff`, not pushed or tagged)
**Status:** Done

## What is done

1. **NuGet security upgrade & clean Docker build (`Directory.Packages.props`):**
   - Enabled `CentralPackageTransitivePinningEnabled=true`.
   - Upgraded `Microsoft.AspNetCore.Identity.EntityFrameworkCore` and aligned `Microsoft.AspNetCore.*` / `Microsoft.EntityFrameworkCore.Design` / `Microsoft.Extensions.*` (`10.0.13` → `10.0.16`).
   - Explicitly pinned `Microsoft.Bcl.Cryptography` to `10.0.16` (addressing `GHSA-jhxf-6qff-p2jg` / `NU1903`).
   - Aligned `Microsoft.IdentityModel.Tokens` and `System.IdentityModel.Tokens.Jwt` (`8.6.1` → `8.19.2`) to resolve `NU1109` downgrade warnings under transitive pinning.
   - Kept `TreatWarningsAsErrors` and `NuGetAudit` enabled.
2. **Radix `ConfirmDialog` (`web/src/components/ConfirmDialog.tsx`, `web/src/components/ui/Dialog.tsx`):**
   - Refactored `ConfirmDialog` to use Radix `Dialog` portal (`overlayClassName="z-[90]"`, content `z-[100]`) so confirmations render above mobile Radix `Drawer`s (`z-50`) and properly manage modal focus and background hiding.
3. **Markdown pre-normalization (`web/src/features/chat/CitationRenderer.tsx`):**
   - Replaced regex splitting with a fence-aware (` ``` ` / `~~~`, including unclosed streaming fences) block normalizer that separates GFM pipe tables lacking a blank line before/after, separates single-newline ordered (`1. `, `2. `) and unordered (`* `, `- `) lists, and prevents CommonMark lazy continuation from merging distinct lists separated by a heading ending in `:` / `：`.
4. **PDF preview payload validation (`web/src/features/chat/PdfPreviewDrawer.tsx`, `web/src/api/errors.ts`, `web/src/i18n/fa.ts`):**
   - Validated `blob.size > 0` and `%PDF-` magic header bytes before caching or creating an Object URL.
   - Added localized Persian error states (`emptyPdfError`, `invalidPdfError`) with retry + Download / Open in New Tab fallbacks.
5. **UI, RTL, Accessibility, Nginx, & Backend Title Polish:**
   - `SourceCard.tsx`: moved `rounded-lg bg-subtle/60 px-2.5 py-2` to a wrapper `<div>` around the `line-clamp-3` `<p>`.
   - `Layout.tsx`, `BrandMark.tsx`, `ChatSidebar.tsx`, `CollectionsPage.tsx`: fixed mobile header avatar pill padding (`p-1 sm:h-9 sm:py-0.5 sm:ps-1 sm:pe-2`) and wrapped `<bdi>` elements inside `text-start` containers so LTR subtitles, emails, and Latin collection names align flush right in RTL.
   - `ProtectedRoute.tsx` & `Toast.tsx`: added optional `durationMs`, defaulted error toasts to `5000ms` (passed explicitly from `ProtectedRoute`), deduplicated active identical toasts, kept `aria-live="polite"` mounted continuously, and used `role="alert"` for error toasts.
   - `web/nginx.conf`: removed duplicate `X-Content-Type-Options`, `Referrer-Policy`, and `X-Frame-Options` `add_header` directives from `location = /api/v1/ask/stream`.
   - `ReindexJobsTable.tsx`: rendered `aria-valuemax={1}` with localized labels (`بدون قطعه` / `بدون قطعه (به‌روز)`) when `totalChunks === 0`.
   - `DocumentDetailDrawer.tsx`, `SystemStatsCards.tsx`, `LoginPage.tsx`, `fa.ts`: formatted `chunkCount` and `ocrPages` with Persian numerals, localized OCR modes (`Off`, `Never`, `Defective`, `Always`), and added dedicated `registerSubtitle`.
   - `DocumentsTable.tsx`, `ChatSidebar.tsx`, `ChatComposer.tsx`: added `id`/`name` attributes to search/filter/rename/composer inputs.
   - `RagService.cs` & `ChatPage.tsx`: normalized runs of whitespace (`\r`, `\n`, `\t`, spaces) to single spaces before truncating auto-generated conversation titles to 60 chars.
6. **Tests updated/added:**
   - `tests/DocSearch.Infrastructure.Tests/Rag/RagServiceTests.cs` (`BuildConversationTitle_NormalizesWhitespace`, `BuildConversationTitle_CollapsesWhitespaceBeforeTruncatingTo60Chars`).
   - `web/src/test/CitationText.test.tsx`, `web/src/test/PdfPreviewDrawer.test.tsx`, `web/src/test/AdminPage.test.tsx`.
   - Fixed jsdom/undici `Response(new Blob(...))` byte encoding (`new TextEncoder().encode(...)`) in `PdfPreviewDrawer.test.tsx`, `ChatPage.test.tsx`, and `CollectionDetailPage.test.tsx`, and updated `CollectionDetailPage.test.tsx` assertions for Persian numerals.

## What is not done

- Not pushed to `origin` and no release tag created (per instructions).
- Manual live-browser QA pass against rebuilt Docker stack (`api` + `web`) pending human verification.

## Verification commands run

- `dotnet restore`
- `dotnet list src/DocSearch.Api/DocSearch.Api.csproj package --vulnerable --include-transitive` → 0 vulnerable packages
- `dotnet format --verify-no-changes` → exit 0
- `dotnet build -warnaserror --no-restore` → `Build succeeded. 0 Warning(s) 0 Error(s)`
- `dotnet test --filter "Category!=RequiresOllama" --no-build` → Application `213/213`, Infrastructure `182/182`, Api `91/91` (0 failed)
- `docker compose --profile full build api` → `Image docsearch-api Built` (exit 0)
- `npm run typecheck`, `npm test` (`17/17` files, `102/102` tests), `npm run build`, `npm run build:widget` (in `web/`) → all exit 0

## How to continue

1. Rebuild and restart the full stack if testing live (`docker compose --profile full up -d --build`).
2. Manually spot-check the QA items listed in the V2-13 report at desktop and `390×844` mobile viewports.
3. Push `main` and tag only when ready.
