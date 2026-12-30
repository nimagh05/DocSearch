# Contributing to DocSearch

Thank you for your interest in contributing to **DocSearch**. This guide describes the local environment, repository conventions, verification commands, and rules that keep the codebase green and reproducible.

---

## Prerequisites

- **.NET SDK 10.0.x** (pinned by `global.json`)
- **Node.js 24 LTS** (for `web/` SPA and `<docsearch-widget>`)
- **Python 3.11+** with a virtual environment at `.venv` (for `tools/extractor` and `eval/` tests)
- **Docker Desktop** (for PostgreSQL 16 + `pgvector`, Testcontainers integration tests, and the full Compose stack)
- **Ollama** running on the host (CPU-only recommended on constrained machines) with `bge-m3` for manual live testing — automated tests use Fake providers and do not require Ollama.

---

## Branching & Commit Conventions

- Never commit directly to `main`. Create a focused branch from `main`, e.g.:
  - `feature/<short-name>`
  - `fix/<short-name>`
  - `docs/<short-name>`
- Follow [Conventional Commits](https://www.conventionalcommits.org/):
  - Types: `feat`, `fix`, `test`, `docs`, `refactor`, `chore`, `ci`
  - Examples:
    - `feat(rag): support multi-turn query rewriting`
    - `fix(citations): preserve multiline markdown in CitationParser`
    - `docs(readme): refresh v2.0.0 architecture and screenshots`
- Keep changes focused and minimal. Do not introduce heavy new dependencies or deviate from core contracts without an Architecture Decision Record (`docs/adr/NNNN-title.md`).
- Use **UTF-8 without BOM** for all files and avoid hardcoded Windows path separators (`\`) in code.

---

## Local Verification Commands (PowerShell)

Run the checks relevant to your change (all checks below must pass before merging):

```powershell
# 1. .NET formatting, strict build, and unit + Testcontainers integration tests
dotnet format --verify-no-changes
dotnet build -warnaserror
dotnet test --no-build --filter "Category!=RequiresOllama"

# 2. Check for vulnerable NuGet packages
dotnet list package --vulnerable --include-transitive

# 3. Frontend typecheck, unit/component tests, SPA build, and widget build
Set-Location web
npm run typecheck
npm test
npm run build
npm run build:widget
Set-Location ..

# 4. Python extractor sidecar tests
.\.venv\Scripts\python.exe -m pytest tools/extractor/tests -v

# 5. Python evaluation unit tests & lint (when touching eval/)
.\.venv\Scripts\python.exe -m pyflakes eval/
.\.venv\Scripts\python.exe -m pytest eval/tests -v
```

*(Automated tests must never call external AI APIs like Gemini or OpenAI. Live Ollama tests must be tagged with `[Trait("Category","RequiresOllama")]`.)*

---

## Frozen Files & Secret Hygiene

To preserve benchmark comparability and thesis integrity, **do not modify** the following files in regular pull requests unless explicitly agreed with the maintainer:

- `conformance/**`
- `eval/questions.json` and `eval/pdfs/**`
- `AGENTS.md` and `docs/SPEC-*.md`
- `src/DocSearch.Application/Prompts/system.v1.txt`

**Secrets & privacy rules:**
- Never commit `.env`, API keys, JWT signing keys, passwords, or real user PDFs. Only `.env.example` belongs in git.
- Never log document text, prompts, API keys, JWTs, or passwords at `Information` level or above.

---

## UI & RTL Guidelines

- All user-facing Persian strings belong in `web/src/i18n/fa.ts` (never scattered inline).
- Use **logical Tailwind CSS utilities** (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `border-s`, `border-e`, `text-start`, `text-end`) so RTL (`dir="rtl"`) and mixed LTR (`<bdi>`) layouts remain aligned.
- Verify changes in both **Light** and **Dark** themes and on a narrow mobile viewport (`390×844`).
- Keep `web/src/widget/**` free of `localStorage`, `sessionStorage`, and external CDN references.

---

## Pull Requests & Licensing

- Fill out `.github/PULL_REQUEST_TEMPLATE.md` and list exact test results.
- By contributing, you agree that your contributions to the main repository are licensed under the [MIT License](LICENSE). Note that the isolated `tools/extractor` HTTP sidecar depends on PyMuPDF (`AGPL-3.0`) per [ADR 0002](docs/adr/0002-pdf-extractor-and-embedding-model.md).
