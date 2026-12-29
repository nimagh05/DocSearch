# Handoff: V2-05 — Frontend Foundation (Tailwind CSS v4, Radix UI, Lucide & Theme System)

- **Agent:** Antigravity
- **Branch:** `feature/v2-05-ui-foundation` (merged into `main` via `--no-ff`)
- **Date:** 2026-12-29
- **Status:** Complete
- **ADR:** `docs/adr/0015-frontend-tailwind-v4-and-radix-ui.md`

## What Is Done

1. **Packages installed in `web/`** (verified compatible with React 19.3.1, Vite 8.3.8, TypeScript 7.0.2, Vitest 5.1.1; 0 npm audit vulnerabilities):
   - Dev: `tailwindcss@4.3.5` (MIT), `@tailwindcss/vite@4.3.5` (MIT)
   - Prod: `lucide-react@1.96.0` (ISC), `@radix-ui/react-dialog@1.3.8` (MIT), `@radix-ui/react-dropdown-menu@2.3.3` (MIT), `@radix-ui/react-select@2.5.3` (MIT), `@radix-ui/react-tooltip@1.5.3` (MIT), `@radix-ui/react-tabs@1.2.8` (MIT), `clsx@2.1.1` (MIT), `tailwind-merge@3.7.3` (MIT)
2. **Vite & Tailwind CSS v4 layer setup:**
   - Added `tailwindcss()` plugin in `web/vite.config.ts`.
   - Created `web/src/styles/app.css` with exact compiled cascade order `@layer properties` < `@layer theme` < `@layer base` (Preflight) < `@layer legacy` (unmodified `global.css` + temporary `p`/`ul` & 4 `.dark` compatibility overrides) < `@layer components` < `@layer utilities`.
   - Updated `web/src/main.tsx` to import `./styles/app.css`.
   - Extended `web/src/styles/tokens.css` with Section 3.1 Light/Dark tokens (`--bg-canvas`, `--bg-surface`, `--bg-subtle`, `--text-primary`, `--text-muted`, `--border-default`, `--brand-primary`, `--brand-accent`, `--status-danger`, `--status-warning`) plus temporary `.dark` remaps for legacy `--color-*` tokens (preserving all Light values and `--text-xs..--text-2xl` font-size vars).
3. **Zero-FOUC Theme System:**
   - Added synchronous inline `<head>` script in `web/index.html` reading `docsearch_theme` from `localStorage` and resolving `system` via `matchMedia`.
   - Created `web/src/theme/ThemeContext.tsx` (`ThemeProvider`, `useTheme`, `THEME_STORAGE_KEY`) supporting `light | dark | system`, live `matchMedia` updates, cross-tab `storage` sync, safe storage error handling, and no `localStorage` write on initial mount.
   - Wrapped `web/src/App.tsx` with `<ThemeProvider>` and `<TooltipProvider delayDuration={300}>`.
4. **Utilities & UI Primitives:**
   - Created `web/src/lib/cn.ts`.
   - Created 9 RTL-first, `focus-visible:ring-2` accessible primitives in `web/src/components/ui/`: `Button.tsx`, `Card.tsx`, `Badge.tsx`, `Dialog.tsx`, `Drawer.tsx`, `Select.tsx`, `Tooltip.tsx`, `Skeleton.tsx`, `EmptyState.tsx`.
5. **Tests:**
   - Added `web/src/test/ThemeContext.test.tsx` (7 tests).
   - Added `web/src/test/uiPrimitives.test.tsx` (7 tests).

## What Is Not Done (Intentional Scope Boundaries)

- Existing pages (`Layout`, `LoginPage`, `CollectionsPage`, `CollectionDetailPage`, `ChatPage`) and legacy components were not migrated yet; they will migrate in `V2-06` through `V2-11`.
- `web/src/styles/global.css` and the temporary `@layer legacy` shims in `app.css` / `.dark` legacy remaps in `tokens.css` remain until `V2-11`.
- `web/src/widget/**` and `web/vite.widget.config.ts` were intentionally left untouched.
- `@radix-ui/react-dropdown-menu` and `@radix-ui/react-tabs` are installed ready for `V2-06+` with no wrapper files added yet.

## Verification Commands

```powershell
Set-Location web
npm run typecheck
npm test
npm run build
npm run build:widget
```

Observed results:
- `npm run typecheck`: exit 0
- `npm test`: `Test Files 12 passed (12)`, `Tests 55 passed (55)`
- `npm run build`: exit 0 (`dist/assets/index-BCA_r9Hu.css 55.52 kB`, `dist/assets/index-BPUGU3j-.js 372.05 kB`)
- `npm run build:widget`: exit 0 (`dist-widget/docsearch-widget.js 277.34 kB`)

## How to Continue

Start `V2-06 — App Shell, Navigation & Modern Auth Experience (Layout & LoginPage)` on a new branch from `main`, reusing `ThemeContext`, `cn`, `lucide-react`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-tabs`, and `web/src/components/ui/*`.
