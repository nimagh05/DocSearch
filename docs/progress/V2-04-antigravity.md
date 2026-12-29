# Handoff Note — V2-04 Admin Observability & Reindex Management API

- **Agent:** Antigravity
- **Date:** 2026-12-29
- **Branch:** `feature/v2-04-admin-api` (merged into `main` with `--no-ff`)
- **ADR:** `docs/adr/0014-admin-observability-and-reindex-jobs-api.md`

## What Is Done
- Resolved playbook vs. frozen schema conflict with the human before coding:
  - Kept the frozen chunk-level `reindex_jobs` schema (`docs/SPEC-DATA-AND-API.md` §1.1 / ADR 0007) with no DB migration (`id`, `collectionId`, `collectionName`, `status`, `totalChunks`, `doneChunks`, `embeddingModel`, `createdAt`, `finishedAt`, `errorMessage`).
  - Serialized `documentsByStatus` with exact PascalCase `DocumentStatus` enum keys (`Ready`, `Processing`, `Uploaded`, `Failed`) via `IReadOnlyDictionary<string, int>`.
- Added `docs/adr/0014-admin-observability-and-reindex-jobs-api.md` (note: next ADR should start at `0015`, as `0014` is now assigned here).
- Extended `src/DocSearch.Application/Models/AdminModels.cs` with `ReindexJobSummaryDto` and `AdminStatsResponse` (existing `ReindexJobResponse` and `ReindexJobStatusResponse` unchanged).
- Extended `src/DocSearch.Application/Abstractions/Contracts.cs` (`IReindexService.ListJobsAsync(int page, int pageSize, CancellationToken ct)` returning `PagedResult<ReindexJobSummaryDto>`).
- Implemented `ReindexService.ListJobsAsync` in `src/DocSearch.Infrastructure/Reindex/ReindexService.cs` (`AsNoTracking`, `page >= 1`, `pageSize` clamped `1..100`, ordered by `CreatedAt DESC, Id DESC`, projected with `Collection.Name`).
- Extended `src/DocSearch.Api/Controllers/AdminController.cs` (retaining controller-level `[Authorize(Roles = "Admin")]` and keeping existing endpoints untouched):
  - `GET /api/v1/admin/stats` — returns `totalUsers`, `totalCollections`, `totalDocuments`, `documentsByStatus` (`Ready`, `Processing`, `Uploaded`, `Failed`, always initialized to `0`), `totalChunks`, `totalConversations`, `activeEmbeddingModel`, `chatProvider`, `ocrMode` (`ExtractionOptions.EffectiveOcrMode.ToString()`).
  - `GET /api/v1/admin/reindex-jobs?page=1&pageSize=20` — returns `PagedResult<ReindexJobSummaryDto>`.
- Added integration tests:
  - `AdminControllerIntegrationTests.Get_Stats_Requires_Admin_And_Returns_Expected_Counts_And_Config`
  - `AdminControllerIntegrationTests.List_ReindexJobs_Requires_Admin_And_Returns_Paged_Jobs_Ordered_By_CreatedAt_Desc`
  - `ReindexServiceIntegrationTests.ListJobsAsync_Orders_By_CreatedAt_Desc_Then_Id_Desc_And_Clamps_Pagination`

## What Is Not Done / Notes
- No EF Core migration was required or added.
- No `web/` changes were part of V2-04. When implementing the `/admin` UI, consume `totalChunks`, `doneChunks`, `embeddingModel`, and `finishedAt` (not `totalDocuments`/`processedDocuments`/`failedDocuments`/`completedAt`).
- Untracked `docsearch_v2_audit_and_upgrade_playbook.md` was left untouched and uncommitted.
- `dotnet list package --vulnerable` and manual Swagger/Scalar UI inspection were not run in this session.

## Verification Commands & Results
- `dotnet format --verify-no-changes` -> `FORMAT_EXIT=0`
- `dotnet build -warnaserror` -> `Build succeeded. 0 Warning(s) 0 Error(s)` (`BUILD_EXIT=0`)
- `dotnet test --filter "Category!=RequiresOllama" --no-build` -> `TEST_EXIT=0`:
  - `DocSearch.Application.Tests`: `Passed!  - Failed:     0, Passed:   213, Skipped:     0, Total:   213, Duration: 988 ms`
  - `DocSearch.Infrastructure.Tests`: `Passed!  - Failed:     0, Passed:   178, Skipped:     0, Total:   178, Duration: 51 s`
  - `DocSearch.Api.Tests`: `Passed!  - Failed:     0, Passed:    91, Skipped:     0, Total:    91, Duration: 1 m 3 s`
  - `DocSearch.Domain.Tests`: `No test matches the given testcase filter Category!=RequiresOllama`

## How To Continue
- Next recommended task: `V2-05 — Frontend Foundation: Tailwind CSS v4, Radix UI, Lucide & Theme System [PLAN-FIRST]` (note: assign ADR `0015` instead of `0014`).
