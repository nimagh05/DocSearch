# 14. Admin Observability & Reindex Jobs Management API

Date: 2026-12-29  
Status: Accepted  
References: `docs/SPEC-DATA-AND-API.md` §1.1, §2.6; `docs/adr/0007-reindex-and-provider-swap.md`

---

## Context

Task `V2-04` completes the Admin API needed by the upcoming `/admin` dashboard by adding two read-only endpoints under `[Authorize(Roles = "Admin")]`:

1. `GET /api/v1/admin/stats` — system counts and safe active configuration summary.
2. `GET /api/v1/admin/reindex-jobs?page=1&pageSize=20` — paginated history of re-index jobs ordered newest first.

A contract conflict existed between the V2-04 playbook and the frozen `docs/SPEC-DATA-AND-API.md` §1.1 schema (and ADR 0007): the playbook listed `totalDocuments`, `processedDocuments`, `failedDocuments`, and `completedAt` on `GET /api/v1/admin/reindex-jobs`, whereas the `reindex_jobs` table and `ReindexJob` entity track chunk-level progress (`total_chunks`, `done_chunks`, `embedding_model`, `finished_at`) with no document-level counters.

---

## Decision

1. **Preserve the frozen chunk-level `reindex_jobs` schema (no DB migration):**
   - `GET /api/v1/admin/reindex-jobs?page=1&pageSize=20` returns `PagedResult<ReindexJobSummaryDto>` (`{ items, total, page, pageSize }`), reusing the existing `PagedResult<T>` contract from `DocumentDtos.cs`.
   - `page` is clamped to `>= 1` and `pageSize` is clamped to `1..100` (default `20`), matching `CollectionsController` and `DocumentsController`.
   - Results are ordered deterministically by `CreatedAt DESC, Id DESC`.
   - Each item exposes:
     `id`, `collectionId`, `collectionName`, `status`, `totalChunks`, `doneChunks`, `embeddingModel`, `createdAt`, `finishedAt`, `errorMessage`.
   - Existing `POST /api/v1/admin/collections/{id}/reindex` and `GET /api/v1/admin/reindex-jobs/{jobId}` remain untouched for full `/api/v1/*` backward compatibility.

2. **`GET /api/v1/admin/stats` contract:**
   - Returns `AdminStatsResponse` with:
     `totalUsers`, `totalCollections`, `totalDocuments`, `documentsByStatus`, `totalChunks`, `totalConversations`, `activeEmbeddingModel`, `chatProvider`, `ocrMode`.
   - `documentsByStatus` is serialized via `IReadOnlyDictionary<string, int>` with exact PascalCase `DocumentStatus` enum keys (`"Ready"`, `"Processing"`, `"Uploaded"`, `"Failed"`), always populated with `0` defaults even when no documents exist for a status.
   - `totalDocuments` is summed from the grouped status query so it is always consistent with `documentsByStatus`.
   - `ocrMode` uses `ExtractionOptions.EffectiveOcrMode.ToString()`.
   - No secrets, API keys, endpoints, emails, prompts, or document content are exposed.

3. **Security:**
   - Both endpoints live on `AdminController`, which carries `[Authorize(Roles = "Admin")]` at controller level, keeping full compatibility with `RouteAuthorizationReflectionTests`.
   - Unauthenticated callers receive `401 auth.unauthorized`; authenticated non-admin callers receive `403 auth.forbidden`.

---

## Consequences

- **Positive:**
  - Zero schema migration and zero deviation from the frozen `SPEC-DATA-AND-API.md` §1.1 contract or ADR 0007.
  - Consistent chunk-level progress fields across `GET /api/v1/admin/reindex-jobs/{jobId}` and `GET /api/v1/admin/reindex-jobs`.
  - Complete, secret-free observability snapshot for the `/admin` frontend task.
- **Note for subsequent V2 tasks:**
  - The `/admin` frontend task (`V2-10` or equivalent) must consume `totalChunks`, `doneChunks`, `embeddingModel`, and `finishedAt` rather than `totalDocuments` / `processedDocuments` / `failedDocuments` / `completedAt`.
  - ADR number `0014` is now assigned to this decision; the next ADR should start at `0015`.

---

## Alternatives

- **Add document-level counters via an EF Core migration:** Rejected because it modifies the frozen `SPEC-DATA-AND-API.md` §1.1 table and duplicates progress tracking alongside chunk-level counters.
- **Derive current collection document counts at query time:** Rejected because live collection counts do not represent the historical snapshot of what a past re-index job processed and would mislead operators.
