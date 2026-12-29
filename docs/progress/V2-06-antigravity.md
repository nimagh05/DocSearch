# Handoff: V2-06 — App Shell, Navigation & Modern Auth Experience (`Layout` & `LoginPage`)

- **Agent:** Antigravity
- **Branch:** `feature/v2-06-layout-and-auth-ui` (merged into `main` via `--no-ff`)
- **Date:** 2026-12-29
- **Status:** Complete

## What Is Done

1. **`displayName` Support & Centralized Persian Strings:**
   - Added optional `displayName?: string | null` to `CurrentUserResponse` in `web/src/api/types.ts`, matching `src/DocSearch.Application/Models/AuthModels.cs` (`GET /api/v1/auth/me`).
   - Updated `web/src/auth/AuthContext.tsx` to normalize whitespace-only `displayName` values to `null` (both after `authApi.me()` and on fallback login user creation) so UI consumers fall back cleanly to `user.email`.
   - Centralized all new Persian strings in `web/src/i18n/fa.ts` (`fa.nav.*`, `fa.theme.*`, `fa.auth.*`), updating nav labels to «مجموعه‌ها», «گفتگو و پرسش», and «پنل مدیریت».
2. **Reusable UI Components:**
   - Added `web/src/components/ui/DropdownMenu.tsx` wrapping `@radix-ui/react-dropdown-menu` with `dir="rtl"` defaults, Tailwind v4 tokens, `focus-visible:ring-2`, and RTL logical spacing.
   - Added `web/src/components/BrandMark.tsx` (DocSearch gradient icon badge with `FileSearch` + Persian `fa.appName` + `<bdi dir="ltr">DocSearch</bdi>`).
   - Added `web/src/components/ThemeToggle.tsx` supporting both `menu` (Radix `Tooltip` + `DropdownMenu` Light/Dark/System radio switcher) and `segmented` (3-button mobile Drawer control).
3. **Redesigned App Shell (`web/src/components/Layout.tsx`):**
   - Built with Tailwind CSS v4 strict RTL logical utilities (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `border-e`).
   - Sticky translucent glass header (`sticky top-0 backdrop-blur-md`) with `BrandMark`, skip-to-content link, desktop navigation links with Lucide icons (`FolderOpen`, `MessageSquareText`, and `Admin`-only `ShieldCheck` link to `/admin`), `ThemeToggle`, and RTL Radix `DropdownMenu` user menu (initials avatar handling Persian spacing and Latin/email fallback, `displayName` + email below when present, `Admin` badge when applicable, logout button).
   - Mobile `Drawer` (`side="start"`, below `768px`) containing user card, permitted nav links, segmented theme switcher, and logout action; closes automatically on route navigation and logout.
4. **Redesigned Auth Page (`web/src/pages/LoginPage.tsx`):**
   - Responsive split-screen layout on desktop (subtle academic gradient feature highlight panel covering semantic Persian search, exact page citations, smart OCR, and role-based security alongside the Login/Register card); single-column on mobile with the auth form rendered first.
   - Single `ThemeToggle` anchored in the corner on desktop and top row on mobile (zero duplicate controls).
   - Accessible `@radix-ui/react-tabs` (`dir="rtl"`) mode switcher (`login` / `register`).
   - Password show/hide toggle (`Eye` / `EyeOff`, Persian `aria-label`, `aria-pressed`) inside a `dir="ltr"` input wrapper so the toggle button never overlaps LTR password characters.
   - Register tab includes `displayName` (`maxLength={120}`) and a live 4-rule password checklist (min 10 chars, uppercase, lowercase, digit) updating on every keystroke with `CircleCheck` / `Circle` icons, `data-met`, and screen-reader status text.
5. **Tests & Test Config:**
   - Added `web/src/test/Layout.test.tsx` (4 tests).
   - Expanded `web/src/test/LoginPage.test.tsx` from 5 to 9 tests (password visibility toggle & reset, live 4-rule checklist, trimmed `displayName` registration payload, and login-page theme toggle).
   - Wrapped existing render helpers in `CollectionsPage.test.tsx`, `CollectionDetailPage.test.tsx`, and `ChatPage.test.tsx` with `<ThemeProvider>` and `<TooltipProvider delayDuration={0}>` to match `App.tsx`.
   - Set `testTimeout: 15000` in `web/vite.config.ts` after two existing multi-step tests (`ChatPage` 5104ms, `CollectionDetailPage` 5263ms) barely hit the 5000ms default under 13-worker parallel jsdom contention (isolated runs: 2434ms and 3870ms).

## What Is Not Done (Intentional Scope Boundaries)

- The `/admin` route itself is not implemented yet; clicking «پنل مدیریت» currently hits the fallback route until `V2-11`.
- `web/src/styles/global.css` remains intact (removed in `V2-11`).
- `CollectionsPage`, `CollectionDetailPage`, `ChatPage`, `ErrorAlert`, and `web/src/widget/**` were not modified.
- Backend (`dotnet build` / `dotnet test`) was not re-run because no backend files changed.

## Verification Commands

```powershell
Set-Location web
npm run typecheck
npm test
npm run build
```

Observed results:
- `npm run typecheck`: exit 0
- `npm test`: `Test Files  13 passed (13)`, `Tests  63 passed (63)` (exit 0)
- `npm run build`: exit 0 (`dist/assets/index-B83wBDAe.css 74.03 kB`, `dist/assets/index-EawG_dEy.js 547.06 kB`)
- Directional Tailwind class scan on V2-06 files: 0 physical `ml/mr/pl/pr/left/right` hits
- Hygiene scan on V2-06 files: 0 `TODO`/`FIXME`/`console.log`/empty `catch`/hardcoded Persian hits

## How to Continue

Start `V2-07 — Collections Workspace Redesign (CollectionsPage)` on a new branch from `main`, reusing `Layout`, `BrandMark`, `ThemeToggle`, `DropdownMenu`, and existing `web/src/components/ui/*` primitives.
