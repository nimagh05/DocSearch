# V2-01 Handoff Note — Backend Bug Fixes, Search & Quality Hardening

**Branch:** `feature/v2-01-backend-fixes`
**Agent:** Antigravity
**Date:** 2026-12-29

## What is done
1. **User `DisplayName` (B-01):**
   - Added `[MaxLength(120)] public string? DisplayName { get; set; }` to `src/DocSearch.Infrastructure/Identity/ApplicationUser.cs`.
   - Added optional `string? DisplayName = null` to `CurrentUserResponse` in `src/DocSearch.Application/Models/AuthModels.cs`.
   - Updated `AuthController.Register` to trim, normalize whitespace-only values to `null`, reject values > 120 chars with `400 validation.failed`, and persist `DisplayName`.
   - Updated `AuthController.GetCurrentUser` (`GET /api/v1/auth/me`) to return `user.DisplayName`.
   - Generated EF Core migration `20261229170005_AddUserDisplayName` (nullable `character varying(120)` column on `AspNetUsers`, normalized to UTF-8 without BOM + LF).
2. **Inline PDF streaming (B-04):**
   - Added optional `[FromQuery] bool inline = false` to `DocumentsController.DownloadFile` (`GET /api/v1/documents/{id}/file`).
   - When `inline=true`, sets `Content-Disposition: inline; filename=...; filename*=UTF-8''...` via `Microsoft.Net.Http.Headers.ContentDispositionHeaderValue.SetHttpFileName(document.FileName)` and returns `File(stream, "application/pdf", enableRangeProcessing: true)`.
   - Default (`inline=false`) preserves existing attachment download behavior.
3. **Server-side search & conversation rename (B-07):**
   - Added optional `[FromQuery] string? q = null` to `GET /api/v1/collections` (wildcard-escaped `EF.Functions.ILike` on `Name` and `Description`, applied before `CountAsync`).
   - Added optional `[FromQuery] string? q = null` to `GET /api/v1/collections/{collectionId}/documents` (wildcard-escaped `EF.Functions.ILike` on `FileName`, applied before `CountAsync`).
   - Added `UpdateConversationRequest(string? Title)` DTO in `src/DocSearch.Application/Models/AskDtos.cs`.
   - Added `PATCH /api/v1/conversations/{id:guid}` in `ConversationsController`: owner check first (`404` for missing or other users' conversations), then trimmed title length validation `1..100` (`400 validation.failed`), returns `ConversationSummaryDto`.
4. **`IngestionWorker` startup guards (B-05):**
   - Injected `IConfiguration` into `IngestionWorker` and added `SkipStartupDbSeeding` and `Database.CanConnectAsync` guards mirroring `ReindexWorker`.
5. **Extractor lock separation (B-06):**
   - Replaced `_extraction_lock` in `tools/extractor/app/main.py` with `_pymupdf_lock = threading.Lock()` (held only for PyMuPDF open/validate/read/per-page render/close) and `_ocr_semaphore = threading.BoundedSemaphore(1)` (wrapping Tesseract OCR outside `_pymupdf_lock`, with strict lock order `_ocr_semaphore -> _pymupdf_lock`).
   - Added `_open_validated_pdf` helper and explicit `img.close()` cleanup per page.
6. **Compose bind host hardening (B-09):**
   - Updated `docker-compose.yml` `api` and `web` port mappings to `${BIND_HOST:-127.0.0.1}:${API_PORT:-5000}:8080` and `${BIND_HOST:-127.0.0.1}:${WEB_PORT:-5173}:80`.
   - Added `BIND_HOST=127.0.0.1` to `.env.example`.
7. **Tests added:**
   - `AuthControllerIntegrationTests.Register_With_DisplayName_Returns_Trimmed_DisplayName_On_Me`
   - `AuthControllerIntegrationTests.Register_With_DisplayName_Exceeding_120_Chars_Returns_400`
   - `DocumentsControllerIntegrationTests.Get_Document_File_Default_Returns_Attachment_ContentDisposition`
   - `DocumentsControllerIntegrationTests.Get_Document_File_Inline_True_Returns_Inline_ContentDisposition_With_Utf8_FileName`
   - `DocumentsControllerIntegrationTests.List_Documents_Filters_By_SearchQuery_CaseInsensitive_And_Escapes_Wildcards`
   - `CollectionsControllerIntegrationTests.List_Collections_Filters_By_Name_And_Description_CaseInsensitive_And_Escapes_Wildcards`
   - `AskControllerIntegrationTests.Patch_Conversation_Updates_Title_For_Owner`
   - `AskControllerIntegrationTests.Patch_Conversation_Another_Users_Conversation_Returns_404`
   - `AskControllerIntegrationTests.Patch_Conversation_Invalid_Title_Returns_400`
   - `IngestionWorkerTests.ExecuteAsync_WhenSkipStartupDbSeedingIsTrue_SkipsScopeAndDatabaseAccess`
   - `test_extract_not_blocked_while_ocr_running`
   - `test_ocr_semaphore_serializes_concurrent_ocr_calls`
   - `test_ocr_multipage_renders_each_page_independently`

## What is NOT verified yet
- **Docker Desktop was not running** during this session (`npipe:////./pipe/dockerDesktopLinuxEngine` unavailable), so `[Trait("Category", "Integration")]` Testcontainers tests (including the 9 new API integration tests and the `AddUserDisplayName` migration execution against PostgreSQL 16) were compiled cleanly but **not executed**.
- `test_ocr_endpoint_scanned_sample_real_tesseract` was skipped because Tesseract is not installed on the Windows host.

## How to continue / Commands to run
1. Start Docker Desktop, then run the full integration suite:
   ```powershell
   dotnet test --filter "Category=Integration"
   ```
2. Verify applying the new migration on your local dev database (after loading `.env` via `scripts/load-env.ps1`):
   ```powershell
   .\scripts\load-env.ps1
   dotnet ef database update -p src/DocSearch.Infrastructure -s src/DocSearch.Api
   ```
3. Run non-Docker checks again if making changes:
   ```powershell
   dotnet build -warnaserror
   dotnet test --no-build --filter "Category!=Integration&Category!=RequiresOllama"
   dotnet format --verify-no-changes --no-restore
   .\.venv\Scripts\python.exe -m pytest tools/extractor/tests
   ```
4. Next task: `V2-02 — Multi-Turn Conversation Memory & Query Contextualization [PLAN-FIRST]` (start in a new conversation).
