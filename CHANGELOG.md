# Changelog

All notable changes to **DocSearch** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- CI `web` job now runs `npm run build:widget` to catch embeddable widget build regressions.
- CI `conformance` job updates `dotnet-ef` from `10.0.13` to `10.0.16` to match `Directory.Packages.props`.
- Added repository governance files (`CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, issue templates, pull request template, and Dependabot configuration).

## [2.0.0] - 2026-12-30

### Added
- **Modern RTL UI Foundation (ADR 0015):** Migrated the React 19 frontend to **Tailwind CSS v4** (`@tailwindcss/vite`), **Radix UI** accessible primitives, and **Lucide** icons with logical RTL CSS utilities (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`).
- **Zero-FOUC Light / Dark / System Theme:** Added semantic design tokens and an inline theme initializer (`docsearch_theme`) with live cross-tab synchronization and zero flash of unstyled content.
- **SSE Streaming Endpoint (ADR 0013):** Added additive `POST /api/v1/ask/stream` streaming `meta`, `delta`, `done`, and `error` Server-Sent Events with pre-stream RFC 7807 `ProblemDetails` error handling and unbuffered Nginx proxy configuration (`proxy_buffering off`, `X-Accel-Buffering: no`).
- **Multi-Turn Conversation Memory & Query Rewriting (ADR 0012):** Added conversation history windowing (`Rag:MaxHistoryTurns`, `Rag:HistoryMaxCharsPerMessage`) and best-effort contextualized query rewriting (`Rag:EnableQueryRewrite`, `Rag:QueryRewriteTimeoutSeconds`) while keeping single-turn evaluation parity and `system.v1.txt` untouched.
- **Inline PDF Preview Drawer:** Added `PdfPreviewDrawer` with `#page=N` page jumping, LRU blob caching, `%PDF-` magic-byte and non-empty payload validation, and `GET /api/v1/documents/{id}/file?inline=true`.
- **Multi-File Batch PDF Upload:** Added batch drag-and-drop PDF upload on collection detail pages with per-file progress tracking and live ingestion status polling.
- **Admin Observability Dashboard (ADR 0014):** Added `/admin` dashboard with service health cards, system statistics, and paginated re-index jobs backed by `GET /api/v1/admin/stats` and `GET /api/v1/admin/reindex-jobs`.
- **Embeddable Widget v2:** Synced `<docsearch-widget>` Shadow DOM tokens with v2 Light/Dark palettes, added reactive `theme="light | dark | auto"` (following `prefers-color-scheme` in `auto` mode), optional `stream="true | false"` SSE streaming with Stop abort and automatic fallback to `POST /api/v1/ask`, and interactive theme controls in `web/widget-demo.html`.
- **User Profile Display Name:** Persisted optional `DisplayName` on `ApplicationUser` (accepted on registration, returned by `GET /api/v1/auth/me`).
- **Search & Conversation Management APIs:** Added server-side `?q=` filtering on `GET /api/v1/collections` and `GET /api/v1/collections/{collectionId}/documents`, plus `PATCH /api/v1/conversations/{id}` to rename conversations.

### Fixed
- **Multiline Markdown Preservation in `CitationParser`:** Normalized CRLF/CR endings, replaced `\s{2,}` with horizontal-only collapsing, preserved table alignment separators and fenced code blocks, and collapsed excess blank lines without flattening Markdown headings, tables, or nested lists.
- **Markdown Pre-Normalization in `CitationRenderer`:** Added fence-aware block normalization to separate GFM pipe tables and single-newline lists cleanly without lazy continuation merging.
- **Mobile `ConfirmDialog` Stacking & Focus:** Refactored `ConfirmDialog` to use a Radix `Dialog` portal (`z-[90]`/`z-[100]`) so confirmations render above mobile drawers (`z-50`).
- **NuGet Vulnerability Remediation:** Enabled `CentralPackageTransitivePinningEnabled=true`, upgraded ASP.NET Core / EF Core / Identity packages and explicitly pinned `Microsoft.Bcl.Cryptography` to `10.0.16` (`NU1902`/`NU1903`), and aligned `Microsoft.IdentityModel.Tokens` and `System.IdentityModel.Tokens.Jwt` to `8.19.2`.
- **Ingestion & Extractor Hardening:** Added `IngestionWorker` startup recovery guards and split Python extractor dependencies into `requirements.txt` (runtime) and `requirements-dev.txt` (testing).
- **Conversation Title Normalization:** Collapsed whitespace runs (`\r`, `\n`, `\t`, spaces) before truncating auto-generated conversation titles to 60 characters.
- **Nginx SSE Header Cleanup:** Removed duplicate security `add_header` directives from `location = /api/v1/ask/stream` in `web/nginx.conf`.
- **Loopback-Default Container Bindings:** Added `BIND_HOST` (default `127.0.0.1`) for `api` and `web` ports in `docker-compose.yml`.
- **RTL, Numeral, and Accessibility Polish:** Aligned `<bdi>` labels flush right in RTL containers, refined mobile header avatar pill padding, formatted chunk/OCR counts with Persian numerals, localized OCR mode badges, and improved toast live-region and duration handling.

### Removed
- Deleted legacy 1,824-line `web/src/styles/global.css` after completing the migration of all pages and shared components to Tailwind CSS v4 and Radix UI.

## [1.0.0] - 2026-11-26

### Added
- Initial B.Sc. final thesis release (`T00`–`T20`): Clean Architecture `.NET 10` Web API (`Domain`, `Application`, `Infrastructure`, `Api`) with versioned `/api/v1` REST endpoints, OpenAPI + Scalar docs, and RFC 7807 `ProblemDetails`.
- **Hybrid Persian Legal-Aware RAG:** PyMuPDF HTTP sidecar extraction (`tools/extractor`), header/footer cleaning, legal structure chunking (`فصل`, `ماده`, `تبصره`), PostgreSQL 16 + `pgvector` HNSW dense search (`bge-m3`, 1024 dims), PostgreSQL `simple` FTS, and canonical `ArticleKeys` fused via Reciprocal Rank Fusion (RRF).
- **Selective OCR:** `Extraction:OcrMode` (`Off` | `Defective` | `Always`) routing scanned and CMap/ToUnicode font-corrupted Persian PDFs to Tesseract (`fas+eng`).
- **Security & Operations:** ASP.NET Core Identity + JWT Bearer auth, SQL-enforced per-collection ACLs (`Viewer`, `Editor`, `Owner`, plus global `Admin`), two-layer rate limiting (`429 Retry-After`), strict CORS allow-list, `Network:TrustedProxyCidrs`, resumable collection re-indexing, and graceful degraded retrieval-only mode.
- **Frontend & Widget v1:** RTL React + Vite + TypeScript SPA with self-hosted `Vazirmatn` font, clickable `[n]` citations, and Shadow DOM `<docsearch-widget>` Web Component.
- **Evaluation, Conformance & ADRs:** Reproducible Stage 1 & Stage 2 evaluation harness (`eval-dataset-v2.2`), frozen pytest conformance suite, GitHub Actions CI, Docker Compose stack, and ADRs `0001`–`0011`.

[Unreleased]: https://github.com/nimagh05/DocSearch/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/nimagh05/DocSearch/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/nimagh05/DocSearch/releases/tag/v1.0.0
