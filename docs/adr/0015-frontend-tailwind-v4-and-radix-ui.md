# 15. Frontend Foundation: Tailwind CSS v4, Radix UI, Lucide & Theme System

Date: 2026-12-29  
Status: Accepted  
References: `AGENTS.md` §1 (rules 6, 9, 11); `docs/CONVENTIONS.md` §6; `docsearch_v2_audit_and_upgrade_playbook.md` §2, §3.1, `V2-05`

---

## Context

Task `V2-05` establishes the DocSearch v2 frontend foundation in `web/` before migrating pages (`V2-06` through `V2-11`). The existing v1 frontend uses a single hand-maintained `web/src/styles/global.css` (1,824 lines) with Light-mode-only custom properties in `web/src/styles/tokens.css`, hand-rolled SVG icons, and custom `ConfirmDialog` / `CustomSelect` components.

Adding a utility CSS framework and accessible primitives must satisfy project constraints:
- Full compatibility with the installed `web/` stack (`react ^19.3.1`, `react-dom ^19.3.1`, `vite ^8.3.8`, `typescript ~7.0.2`, `vitest ^5.1.1`).
- Permissive open-source licenses and lightweight bundle/build footprint (dev machine has 12 GB RAM, no GPU; Docker image builds in `node:24-alpine`).
- Zero breaking changes to existing v1 pages until `V2-06`..`V2-11` migrate them and `V2-11` removes `global.css`.
- Zero external CDN dependencies (self-hosted `Vazirmatn` remains local in `web/public/fonts/`).
- Full RTL (`dir="rtl"`), keyboard accessibility, and Light / Dark / System theming without Flash of Unstyled Content (FOUC).
- Complete isolation from the embeddable Shadow DOM widget (`web/src/widget/**`).

---

## Decision

1. **Install the following npm packages in `web/`:**

   | Package | Type | Version | License |
   | --- | --- | --- | --- |
   | `tailwindcss` | dev | `4.3.5` | MIT |
   | `@tailwindcss/vite` | dev | `4.3.5` | MIT |
   | `lucide-react` | prod | `1.96.0` | ISC |
   | `@radix-ui/react-dialog` | prod | `1.3.8` | MIT |
   | `@radix-ui/react-dropdown-menu` | prod | `2.3.3` | MIT |
   | `@radix-ui/react-select` | prod | `2.5.3` | MIT |
   | `@radix-ui/react-tooltip` | prod | `1.5.3` | MIT |
   | `@radix-ui/react-tabs` | prod | `1.2.8` | MIT |
   | `clsx` | prod | `2.1.1` | MIT |
   | `tailwind-merge` | prod | `3.7.3` | MIT |

   All licenses are permissive (9 MIT, 1 ISC for `lucide-react`, which is MIT-equivalent and explicitly recorded here for accuracy). `@tailwindcss/vite` explicitly declares `vite: "^5.2.0 || ^6 || ^7 || ^8"` and uses the Oxide/LightningCSS engine without PostCSS config overhead, keeping Vite 8 builds fast. `@radix-ui/*` packages are tree-shakeable, unstyled, WAI-ARIA compliant, React 19 compatible, and support `dir="rtl"` natively.

2. **Isolate legacy `global.css` with CSS Cascade Layers:**
   - `web/src/styles/app.css` declares `@layer theme, base, legacy, components, utilities;` before importing `tailwindcss`, `fonts.css`, `tokens.css`, and `./global.css` inside `layer(legacy)`.
   - Unlayered CSS would always override `@layer utilities` in CSS Cascade Layers, which would let `global.css`'s `button { color: inherit }`, `a { color }`, and `:focus-visible` rules clobber Tailwind utilities on new `src/components/ui/*` primitives.
   - Placing `global.css` inside `@layer legacy` lets it override Tailwind Preflight (`@layer base`) for untouched v1 pages while allowing Tailwind utilities (`@layer utilities`) to win cleanly on new components.
   - Two minimal Preflight restorations (`p { margin-block: 1em; }` and `ul { list-style-type: disc; }`) and temporary `.dark` overrides for the 4 hardcoded light backgrounds in `global.css` live inside `@layer legacy` in `app.css` and will be removed together with `global.css` in `V2-11`.

3. **Zero-FOUC Theme System & Dual Design Tokens:**
   - `tokens.css` preserves all legacy `--color-*` and font-size `--text-*` variables while adding v2 semantic tokens (`--bg-canvas`, `--bg-surface`, `--bg-subtle`, `--text-primary`, `--text-muted`, `--border-default`, `--brand-primary`, `--brand-accent`, `--status-danger`, `--status-warning`) with `.dark` overrides and Tailwind v4 `@theme inline` bindings (`canvas`, `surface`, `subtle`, `fg`, `muted`, `border`, `brand`, `brand-accent`, `danger`, `warning`).
   - Dark mode uses `@custom-variant dark (&:where(.dark, .dark *));` controlled by `docsearch_theme` (`light | dark | system`) via a synchronous inline `<head>` script in `web/index.html` and `web/src/theme/ThemeContext.tsx`.
   - `ThemeProvider` only writes to `localStorage` when `setTheme` is called (never on initial mount), keeping `localStorage` clean when the user has not explicitly overridden the theme.
   - If a strict `Content-Security-Policy` header is added to `web/nginx.conf` in the future, the inline `<head>` script must be allow-listed with a SHA-256 hash or nonce.

4. **Shared UI Primitives & Widget Isolation:**
   - `web/src/components/ui/` provides `Button`, `Card`, `Badge`, `Dialog`, `Drawer` (built on `@radix-ui/react-dialog` with logical `start`/`end` sides), `Select`, `Tooltip`, `Skeleton`, and `EmptyState`.
   - Components use logical RTL classes exclusively (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `border-s`, `border-e`, `text-start`, `text-end`), `focus-visible:ring-2` rings, and Persian strings exclusively from `web/src/i18n/fa.ts`.
   - `web/src/widget/**` and `web/vite.widget.config.ts` remain untouched to preserve Shadow DOM encapsulation and zero-`localStorage` widget guarantees.

---

## Consequences

- **Positive:**
  - Modern, accessible, RTL-native UI foundation with fast Vite 8 builds and minimal bundle impact.
  - Zero-FOUC Light / Dark / System mode working across tabs.
  - Existing v1 pages and widget continue functioning and passing tests while pages migrate incrementally in `V2-06`..`V2-11`.
- **Negative / Trade-offs:**
  - Temporary dual token definitions and a small `.dark` compatibility override block in `app.css` exist until `V2-11` deletes `global.css`.
  - `lucide-react` carries an `ISC` license rather than `MIT` (functionally equivalent permissive license; no copyleft obligations).
  - The inline theme script in `web/index.html` must be accounted for if CSP headers are tightened later.

---

## Alternatives

- **Tailwind CSS v3 + PostCSS:** Rejected due to slower build pipeline, extra `postcss.config.js` / `tailwind.config.js` boilerplate, and weaker Vite 8 integration compared to `@tailwindcss/vite` v4.
- **Unlayered `global.css` alongside Tailwind v4:** Rejected because unlayered element rules (`button`, `a`, `:focus-visible`) defeat `@layer utilities`, forcing fragile `!important` overrides across new UI components.
- **Runtime CSS-in-JS (MUI / Chakra / Emotion):** Rejected due to larger bundle size, runtime styling overhead, heavier dependency tree, and tighter coupling compared to Tailwind v4 + unstyled Radix UI primitives.
