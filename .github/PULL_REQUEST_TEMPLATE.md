## Summary

<!-- Briefly explain what changed and why. -->

## Related Issue / ADR

<!-- e.g. Closes #12, Implements ADR 0016, or N/A -->

## Changes

- 

## Verification Checklist

- [ ] `dotnet format --verify-no-changes`
- [ ] `dotnet build -warnaserror`
- [ ] `dotnet test --filter "Category!=RequiresOllama"`
- [ ] `web/`: `npm run typecheck && npm test && npm run build && npm run build:widget`
- [ ] Python (if touched): `pytest tools/extractor/tests` / `pytest eval/tests`
- [ ] No secrets, `.env`, or personal PDFs included
- [ ] No frozen files modified (`conformance/**`, `eval/questions.json`, `eval/pdfs/**`, `AGENTS.md`, `docs/SPEC-*.md`, `system.v1.txt`)
- [ ] UI changes verified with RTL logical CSS (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`), Light/Dark themes, and mobile layout (`390×844`)
- [ ] Documentation / `CHANGELOG.md` / ADR updated if behavior or configuration changed
