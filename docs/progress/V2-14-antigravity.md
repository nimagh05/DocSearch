# V2-14 CitationParser Multiline Fix & v2.0.0 Release — Handoff Note

**Branch:** `feature/v2-14-citation-parser-multiline` (merged into `main` with `--no-ff`)
**Tag:** `v2.0.0`
**Status:** Done

## What is done

1. **Fixed Markdown flattening bug in `src/DocSearch.Application/Prompts/CitationParser.cs` (`CleanUpDanglingPunctuation`):**
   - Normalized `\r\n` and `\r` line endings to `\n` before line-based processing.
   - Replaced `\s{2,}` (which previously matched newlines and CRLF, flattening Markdown blocks into single lines) with horizontal-only collapsing (`[ \t]{2,}` → `" "`), preserving leading indentation on every line (nested lists and indented code blocks).
   - Replaced space-before-punctuation cleanup with `[ \t]+([.،:])` so newlines are never eaten, and skipped that replacement on GFM table separator rows (`TableSeparatorLineRegex`) so alignment markers like `| :---: |` and `| ---: |` stay intact.
   - Added CommonMark-aware fenced code block tracking (backtick and tilde fences, rejecting backtick info strings containing `` ` ``) so lines inside code fences keep indentation, internal/trailing spaces, blank lines, empty brackets, and punctuation verbatim.
   - Collapsed 3+ consecutive blank lines (`\n{3,}`) outside code fences down to `\n\n`, while keeping single `\n` and double `\n\n` intact.
   - Kept public method name `ParseAndValidate` (the prompt referred to `ParseAndFilter`; no signature was changed).
2. **Added 6 unit tests in `tests/DocSearch.Application.Tests/Prompts/CitationParserTests.cs`:**
   - `ParseAndValidate_MultiLineMarkdownWithHeadingsTableRuleAndLists_PreservesStructure`
   - `ParseAndValidate_CrLfAndCrLineEndings_NormalizedToLfWithoutFlattening`
   - `ParseAndValidate_ExcessiveBlankLines_CollapsedToDoubleNewlineWhilePreservingSingleAndDouble`
   - `ParseAndValidate_FencedCodeBlocks_PreservesIndentationInternalSpacesAndBlankLines`
   - `ParseAndValidate_PunctuationBeforeOrAfterNewline_DoesNotEatLineBreaks`
   - `ParseAndValidate_InvalidCitationsInTableAndNestedList_PreservesRowsAndIndentation`
3. **Verification:**
   - `dotnet format --verify-no-changes` → exit 0
   - `dotnet build -warnaserror` → `Build succeeded. 0 Warning(s) 0 Error(s)`
   - `dotnet test --filter "Category!=RequiresOllama" --no-build` →
     - `DocSearch.Application.Tests`: `Passed! - Failed: 0, Passed: 219, Skipped: 0, Total: 219`
     - `DocSearch.Infrastructure.Tests`: `Passed! - Failed: 0, Passed: 182, Skipped: 0, Total: 182`
     - `DocSearch.Api.Tests`: `Passed! - Failed: 0, Passed: 91, Skipped: 0, Total: 91`
     - `DocSearch.Domain.Tests`: no tests matched filter
   - Rebuilt and restarted `api` (`docker compose --profile full up -d --build api`); `GET http://127.0.0.1:5000/health/ready` returned HTTP `200` (`database`, `extractor`, `embedding` all `Healthy`).
   - Verified live on `http://127.0.0.1:5173/chat` with temporary account `v214.verify@example.com`, temporary collection `V2-14 Markdown Verify`, and `tests/TestData/persian-sample.pdf`:
     - `POST /api/v1/ask/stream` returned HTTP `200` (`AskCompleted: ElapsedMs=8498, EmbedRetrieveMs=1306, LlmMs=5905, RetrievedCount=3, BestScore=0.685, NotFound=False, Degraded=False, NoAnswerReason=None`).
     - Rendered real HTML `<h4>` (intentional `h3`→`h4` mapping in `web/src/features/chat/CitationRenderer.tsx`), `<table>` (`thead`, `tbody`, 6 `tr` [1 header + 5 body], 2 `th`, 10 `td`), `<ol>` (3 `li`), 10 inline citation pills (`[1]`, `[2]`), and 2 source cards with no raw Markdown leaks.
     - Cleaned up both temporary conversations (`HTTP 204`), the temporary collection (`HTTP 204`), and the stored PDF file (`2026/12/01a2c3e866b3776db537b5f36628037e.pdf`); signed out.
4. **Release:**
   - Merged `feature/v2-14-citation-parser-multiline` into `main` with `--no-ff`.
   - Stopped containers with `docker compose --profile full stop` (preserving `dbdata` and `filedata` volumes).
   - Tagged `v2.0.0` and pushed `main` + tags to `origin`.

## Known limitations / notes

- `BracketRegex()` still runs across the full input (including inside fenced code blocks); modifying citation-bracket matching inside code fences was out of scope for this task.
- Temporary test user `v214.verify@example.com` was signed out after deleting its conversations and collection; the account record remains in PostgreSQL because there is no self-delete UI endpoint and the DB was not edited directly.
- `docsearch_v2_audit_and_upgrade_playbook.md` remains untracked and uncommitted.
