# Research: Web Linear Design System Foundation & Homepage Redesign (Phase 1)

**Feature**: `002-web-linear-design-system` | **Date**: 2026-12-15

## 1. Decision: Early `<head>` No-Flash Theme Script via TanStack Router `head().scripts`

- **Decision**: Inject the synchronous pre-paint theme initialization script through `Route.head().scripts` in `apps/web/src/routes/__root.tsx` using a static pure-JS string returned by `getThemeInitScript()` in `apps/web/src/lib/theme.ts`.
- **Rationale**: TanStack Start renders `<HeadContent />` inside `<head>` on SSR before `<body>` paints. Using `head().scripts` avoids React's `dangerouslySetInnerHTML` (which triggers Biome's `lint/security/noDangerouslySetInnerHtml` recommendation) and guarantees `html[data-theme]` and `style.colorScheme` are set prior to first paint.
- **Verification Gate**: During `T001` implementation prep, verify the exact `scripts` entry shape in `node_modules/@tanstack/react-router` `.d.ts` before writing `apps/web/src/routes/__root.tsx`.
- **Alternatives Considered**: Reading `localStorage` only inside `useEffect` (rejected — causes Dark-to-Light flash on hard refresh); reading a cookie via custom server middleware (rejected for Phase 1 — unnecessary SSR header complexity when synchronous `<head>` script solves FOUC cleanly).

## 2. Decision: Dedicated `apps/web/vitest.config.ts` for Unit & SSR Markup Tests

- **Decision**: Add `apps/web/vitest.config.ts` with `test.environment = "node"` and Vite's built-in `resolve.tsconfigPaths: true` (matching `apps/web/vite.config.ts`), without including the `tanstackStart()` Vite plugin during unit test runs.
- **Rationale**: Root `vitest.config.ts` specifies `projects: ["packages/*", "apps/*"]`, and `apps/web/vite.config.ts` registers `tanstackStart()` which expects full TanStack Start router build context. A focused `apps/web/vitest.config.ts` lets `pnpm --filter @oryxjs/web test` and root `pnpm test` resolve `~/*` imports cleanly in Node.js.
- **Alternatives Considered**: Reusing `apps/web/vite.config.ts` directly in Vitest (risks plugin side effects during unit testing); adding `jsdom` + `@testing-library/react` (rejected to avoid extra test dependencies when `react-dom/server` `renderToStaticMarkup` plus pure TS unit tests cover Phase 1 logic and accessible markup).

## 3. Decision: Self-Hosted Variable Typography (`@fontsource-variable/*`)

- **Decision**: Bundle `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono` in `apps/web/package.json` and import them in `apps/web/src/styles/app.css` alongside CJK system fallback fonts.
- **Rationale**: Satisfies upstream decision `Q4` — reproduces Linear's optical sizing (`opsz`), `510/590/680` intermediate weights, and OpenType features (`cv01`, `ss03`, `tabular-nums`, `zero`) while remaining open-source (replacing commercial `Berkeley Mono`) and 100% functional in air-gapped Docker deployments (`docs/Deployment.md`).
- **Alternatives Considered**: External Google Fonts CDN (fails in offline/intranet deployments and leaks visitor requests); system-only font stack (loses `Inter Variable` `510/590` weight precision and consistent cross-OS monospace numerals).

## 4. Decision: Lightweight Hand-Crafted `ui/` Primitives + `lucide-react`

- **Decision**: Build 7 lightweight UI primitive modules under `apps/web/src/components/ui/` styled with `cn` (`clsx` + `tailwind-merge`) and semantic Tailwind CSS v4 tokens from `.agents/skills/oryxjs-ui-style/references/design-tokens.md`, using `lucide-react` (`strokeWidth={1.5}`) for icons.
- **Rationale**: Satisfies upstream decision `Q5` — delivers pixel-accurate Linear aesthetics (`gap-px` Bento hairlines, `inset` secondary highlights, `active:scale-[0.97]`, zero heavy shadows) with minimal bundle footprint, while deferring Radix/Base UI overlay primitives to Phase 2 when Dialog/Dropdown/Command Menu interactions are actually introduced.
- **Alternatives Considered**: Installing full `shadcn/ui` or `Ant Design` upfront (excessive boilerplate/bundle bloat for Phase 1).
