# Implementation Plan: Web Linear Design System Foundation & Homepage Redesign (Phase 1)

**Branch**: `feat/web-linear-design-system` (to be created upon user confirmation; currently `main`, Spec Dir: `specs/002-web-linear-design-system`) | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from [`specs/002-web-linear-design-system/spec.md`](./spec.md) and upstream design [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) (Phase 1).

## Summary

Phase 1 delivers the Linear-inspired dual-theme (`dark` / `light`) design foundation, offline self-hosted variable typography, flicker-free theme initialization, reusable lightweight UI primitives, and the redesigned `/` homepage strictly inside `@oryxjs/web` (`apps/web`):

1. **Dual-Theme Design Tokens & Self-Hosted Fonts**: Import `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono` in `apps/web/src/styles/app.css`, define full `[data-theme="dark"]` and `[data-theme="light"]` tokens (surface steps, Retina `0.5px` / `1px` hairlines, four-level text, Indigo accents, inverted CTAs, semantic statuses, OpenType features, and `prefers-reduced-motion`), and map them via Tailwind CSS v4 `@theme inline`.
2. **Zod-Validated No-Flash Theme Engine**: Implement `apps/web/src/lib/theme.ts` (`ThemePreferenceSchema`, `ResolvedThemeSchema`, storage helpers with privacy-mode fallback, `getThemeInitScript()`, `ThemeProvider`, and `useTheme`) and wire early `<head>` script injection plus `ThemeProvider` into `apps/web/src/routes/__root.tsx`.
3. **Lightweight UI Primitives & Landing Layout**: Implement `apps/web/src/lib/cn.ts`, `apps/web/src/components/ui/*` (`Button`, `Badge`, `BentoGrid`/`BentoCard`, `StatusDot`, `CodeInline`/`CodeBlock`, `EmptyState`/`ErrorState`/`Skeleton`, `ThemeToggle`), and `apps/web/src/components/layout/*` (`Navbar`, `LandingShell`) using `lucide-react` (`strokeWidth={1.5}`) and theme-aware semantic classes.
4. **Homepage (`/`) Redesign**: Upgrade `apps/web/src/routes/index.tsx` to Linear landing density (runtime status pill, two-tone Hero, `invert`/`secondary` CTAs, 3-column `gap-px` Bento observability grid, and `CodeBlock` quick check snippet) while keeping `/health`, `/info`, `/metrics`, and `GET /api/v1/ping` untouched.

## Technical Context

**Language/Version**: TypeScript (ESM, `Node.js >= 22.13`, `typescript@^7.0.2`), React `19.3.1`, CSS (Tailwind CSS v4 `^4.3.5`).  
**Primary Dependencies**: Existing `@oryxjs/web` stack (`@tanstack/react-start@^1.169.7`, `@tanstack/react-router@^1.170.46`, `@tanstack/react-query@^5.108.4`, `zod@^4.6.7`, `vite@^8.3.8`, `@tailwindcss/vite@^4.3.5`); **proposed new pure JS/CSS frontend dependencies** pending soft-gate approval: `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `lucide-react`, `clsx`, `tailwind-merge`.  
**Storage**: Browser `localStorage` key `oryxjs-theme` only (client preference); zero SQLite schema or `.oryxjs/` workspace file changes.  
**Testing**: Vitest (`^5.1.1`) in `apps/web/vitest.config.ts` (Node environment + `react-dom/server` `renderToStaticMarkup` + mocked `localStorage`/`matchMedia`, zero new test dependencies), Biome (`^2.6.9`), `tsc --noEmit`, `pnpm verify`, `pnpm build`, plus separate browser visual/network verification.  
**Target Platform**: Browser UI served by `@oryxjs/web` (`TanStack Start` + `srvx` on Node.js `>= 22.13`).  
**Project Type**: Frontend design system & landing page slice inside a `pnpm + Turborepo` TypeScript monorepo.  
**Performance Goals**: Zero-FOUC synchronous `<head>` theme resolution prior to first paint; zero external font CDN requests; smooth `150ms–200ms` transitions disabled under `prefers-reduced-motion: reduce`.  
**Constraints**: `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`; Biome `noConsole: "error"` and `noExplicitAny: "error"`; `packages/*` and `apps/cli` untouched; commercial `Berkeley Mono` prohibited.  
**Scale/Scope**: Phase 1 scope covers design tokens, theme infrastructure, 7 core UI primitive modules, 2 layout modules, `__root.tsx`, `index.tsx`, and unit test suites strictly within `apps/web`.

## Constitution Check

_GATE: Passed before design and re-verified for Phase 1 scope._

| Principle                               | Applicability & Compliance                                                                                                                                                                    | Status |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| **I. 单机内核优先（YAGNI）**            | Limits Phase 1 to design tokens, dual-theme plumbing, core primitives, and `/` homepage; defers Phase 2 Console & overlays; no multi-tenant/SSO/white-label bloat.                            | PASS   |
| **II. ReAct 与工具执行自控**            | Zero changes to `packages/*` or ReAct/tool orchestration.                                                                                                                                     | PASS   |
| **III. 能力职责分离，契约与接口优先**   | Keeps all React/TanStack/Tailwind code isolated inside `apps/web`; `packages/*` remain untouched with zero reverse dependencies.                                                              | PASS   |
| **IV. 工具操作受控，安全与密钥零容忍**  | `<head>` init script uses strict literal allowlist (`"dark" \| "light" \| "system"`) without `eval` or `innerHTML`; self-hosted fonts avoid external requests; zero secrets in frontend code. | PASS   |
| **V. 审计与持久化可恢复**               | No SQLite or server workspace mutations; client preference is non-critical UI state with safe fallback.                                                                                       | PASS   |
| **VI. 每个用户故事都可演示、可检查**    | Separates Vitest automated markup/logic tests + `pnpm verify` + `pnpm build` from browser visual, FOUC, and offline-font verification.                                                        | PASS   |
| **VII. 规格、方案、任务与实现保持一致** | Links `spec.md`, `plan.md`, `data-model.md`, `quickstart.md`, and `tasks.md` directly to `docs/web-linear-design-system.md` as SSOT.                                                          | PASS   |

## Five Required Implementation Details (`/oryxjs-feature-dev` Step 4)

### 1. 技术栈与编码约束

- **Runtime & Module System**: Node.js `>= 22.13`, ESM (`"type": "module"`). Within `apps/web`, `tsconfig.json` uses `"module": "ESNext"`, `"moduleResolution": "Bundler"`, `"jsx": "react-jsx"`, and `"~/*": ["./src/*"]` path mapping while inheriting `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, and `verbatimModuleSyntax` from `tsconfig.base.json`.
- **Runtime Validation**: `localStorage` reads in `apps/web/src/lib/theme.ts` MUST be validated via Zod v4 (`ThemePreferenceSchema`, `ResolvedThemeSchema`) with safe fallback to `"system"`/`"dark"` on malformed or inaccessible storage.
- **Lint & Formatting**: Biome (`biome.json`) enforces `noConsole: "error"`, `noExplicitAny: "error"`, double quotes, semicolons, 2-space indent, and organized imports.
- **Styling Rules**: All styles MUST follow [`.agents/skills/oryxjs-ui-style/SKILL.md`](../../.agents/skills/oryxjs-ui-style/SKILL.md) — semantic Tailwind v4 tokens only (`bg-bg-primary`, `text-text-primary`, etc.), zero single-theme `neutral-*` / `text-white` hardcoding, and `lucide-react` `strokeWidth={1.5}`.

### 2. Monorepo 包落位与文件清单

- **Dependency Graph Check**: `packages/*` (`core`, `provider`, `memory`, `tool`, `storage`) and `apps/cli` have **0 changes**. No circular dependencies and no reverse dependencies on `react` or `@tanstack/*` are introduced.

| Action     | Path                                               | Purpose                                                                                                                                                                  |
| ---------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `[MODIFY]` | `biome.json`                                       | Enable `css.parser.tailwindDirectives: true` for Tailwind CSS v4 `@theme inline` syntax                                                                                  |
| `[MODIFY]` | `apps/web/package.json`                            | Add 5 pure JS/CSS dependencies (`@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `lucide-react`, `clsx`, `tailwind-merge`)                           |
| `[MODIFY]` | `pnpm-lock.yaml`                                   | Updated lockfile matching `apps/web/package.json`                                                                                                                        |
| `[NEW]`    | `apps/web/vitest.config.ts`                        | Standalone Vitest config for `@oryxjs/web` resolving `~/*` without triggering TanStack Start's Vite server plugin                                                        |
| `[MODIFY]` | `apps/web/src/styles/app.css`                      | Self-hosted font imports, `:root` geometry/scale/motion tokens, `[data-theme="dark"\|"light"]` variables, `@theme inline` mapping, base OpenType & reduced-motion rules  |
| `[NEW]`    | `apps/web/src/lib/cn.ts`                           | `cn(...inputs)` helper combining `clsx` and `tailwind-merge`                                                                                                             |
| `[NEW]`    | `apps/web/src/lib/cn.test.ts`                      | Unit tests for `cn` class merging & conflict resolution                                                                                                                  |
| `[NEW]`    | `apps/web/src/lib/theme.ts`                        | Zod schemas (`ThemePreferenceSchema`, `ResolvedThemeSchema`), storage/DOM helpers, `getThemeInitScript()`, `ThemeProvider`, `useTheme`                                   |
| `[NEW]`    | `apps/web/src/lib/theme.test.ts`                   | Unit tests for Zod validation, fallback on invalid/throwing `localStorage`, `matchMedia` resolution, and init script safety                                              |
| `[NEW]`    | `apps/web/src/components/ui/button.tsx`            | `Button` (`invert`, `secondary`, `primary`, `ghost` × `mini`, `small`, `default`, `large`, `loading`, `disabled`, `active:scale-[0.97]`)                                 |
| `[NEW]`    | `apps/web/src/components/ui/badge.tsx`             | `Badge` (`neutral`, `accent`, `success`, `warning`, `danger`)                                                                                                            |
| `[NEW]`    | `apps/web/src/components/ui/status-dot.tsx`        | `StatusDot` (`green`, `blue`, `yellow`, `orange`, `red`, optional subtle pulse respecting reduced motion)                                                                |
| `[NEW]`    | `apps/web/src/components/ui/bento.tsx`             | `BentoGrid` (`gap-px bg-border-translucent-strong`) & `BentoCard` (with hairline arrow affordance)                                                                       |
| `[NEW]`    | `apps/web/src/components/ui/code-block.tsx`        | `CodeInline` & `CodeBlock` (`JetBrains Mono`, `tabular-nums`, optional header/status bar)                                                                                |
| `[NEW]`    | `apps/web/src/components/ui/feedback.tsx`          | `EmptyState`, `ErrorState`, and `Skeleton`                                                                                                                               |
| `[NEW]`    | `apps/web/src/components/ui/theme-toggle.tsx`      | Accessible topbar `ThemeToggle` cycling/toggling Dark ↔ Light (with clear `aria-label` & `lucide-react` icons)                                                           |
| `[NEW]`    | `apps/web/src/components/ui/index.ts`              | Barrel export for `@oryxjs/web` UI primitives                                                                                                                            |
| `[NEW]`    | `apps/web/src/components/ui/ui.test.tsx`           | Vitest SSR (`renderToStaticMarkup`) & accessibility/semantic-class tests for UI primitives                                                                               |
| `[NEW]`    | `apps/web/src/components/layout/navbar.tsx`        | Fixed glassmorphic `Navbar` (`backdrop-blur-[20px]`, hairline border, brand mark, nav pills, `ThemeToggle`)                                                              |
| `[NEW]`    | `apps/web/src/components/layout/landing-shell.tsx` | `LandingShell` wrapper with `Navbar`, `max-w-[1280px]` main container, and hairline footer                                                                               |
| `[MODIFY]` | `apps/web/src/routes/__root.tsx`                   | Inject `getThemeInitScript()` via `head().scripts`, wrap app in `ThemeProvider`, replace hardcoded `bg-neutral-950 text-neutral-100` with semantic classes               |
| `[MODIFY]` | `apps/web/src/routes/index.tsx`                    | Redesign `/` with `LandingShell`, status pill, two-tone Hero, action buttons, 3-col Bento endpoint grid (`/health`, `/info`, `/metrics`), and `/api/v1/ping` `CodeBlock` |
| `[NEW]`    | `apps/web/src/routes/index.test.tsx`               | Regression & markup tests verifying endpoint links (`/health`, `/info`, `/metrics`, `/api/v1/ping`) and absence of hardcoded single-theme classes                        |

### 3. 10 条全局不变量防线

| Invariant                       | Phase 1 Guardrail                                                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. ReAct 自控**               | Not touched (no agent loop code modified).                                                                                                                                                       |
| **2. Provider 显式映射**        | Not touched (no provider code modified).                                                                                                                                                         |
| **3. Monorepo 包边界**          | All changes isolated to `apps/web`; `packages/*` and `apps/cli` untouched; zero reverse React/TanStack deps.                                                                                     |
| **4. Sandbox 与防注入**         | No Shell/File/HTTP tool IO; `<head>` theme script uses strict allowlist literals without `eval` or `innerHTML`.                                                                                  |
| **5. 密钥零泄漏**               | Zero API keys, tokens, or `.env` values in UI components, examples, or test fixtures.                                                                                                            |
| **6. 审计与 SQLite 迁移**       | Not touched (zero SQLite changes).                                                                                                                                                               |
| **7. `AsyncLocalStorage` 透传** | Existing server handlers (`http.ts`, `logger.ts`, `metrics.ts`) untouched.                                                                                                                       |
| **8. TS 严格性与 ESM + Zod**    | `strict` + `noUncheckedIndexedAccess` + `verbatimModuleSyntax`; zero `any`/`@ts-ignore`; `localStorage` input validated via Zod `ThemePreferenceSchema`.                                         |
| **9. 结构化日志与 HTTP 信封**   | Zero bare `console.log`/`warn`/`error` in `apps/web/src/*`; `/api/v1/ping` and observability routes untouched.                                                                                   |
| **10. 验收分层与反作弊**        | Automated Vitest unit/markup tests + `pnpm verify` + `pnpm build` reported strictly separate from browser Dark/Light/FOUC/offline-font verification; zero `.skip`/`.only` or relaxed assertions. |

### 4. 测试与验收分层

- **Automated Verification (Vitest + Toolchain Gates)**:
  - `apps/web/src/lib/cn.test.ts` — class merge & Tailwind conflict override;
  - `apps/web/src/lib/theme.test.ts` — Zod validation, invalid/throwing `localStorage` fallback, `system` + `matchMedia` resolution, init script safety checks;
  - `apps/web/src/components/ui/ui.test.tsx` — SSR markup & `aria-*` / `disabled` / semantic token classes across `Button`, `Badge`, `BentoGrid`/`BentoCard`, `StatusDot`, `CodeInline`/`CodeBlock`, `EmptyState`/`ErrorState`/`Skeleton`, `ThemeToggle`;
  - `apps/web/src/routes/index.test.tsx` — `/` renders `/health`, `/info`, `/metrics`, `/api/v1/ping` references and zero hardcoded `bg-neutral-950`/`text-white`;
  - Full gates: `pnpm --filter @oryxjs/web typecheck && pnpm --filter @oryxjs/web test && pnpm --filter @oryxjs/web build`, `pnpm verify`, and `pnpm build`.
- **Browser / Manual Verification (Explicitly Separate)**:
  - Production/dev server HTTP smoke on `/health`, `/info`, `/metrics`, `/api/v1/ping`;
  - Real browser inspection at `1440×900` and `390×844` in both Dark and Light modes, hard-refresh zero-FOUC check, DevTools Network check confirming 0 external font requests, keyboard `Tab` focus ring check, and `prefers-reduced-motion: reduce` check.

### 5. 新增依赖与原生构建说明

| Package (`apps/web`)                  | Category                                 | Native Build Script? | `pnpm-workspace.yaml` `allowBuilds` Change? |
| ------------------------------------- | ---------------------------------------- | -------------------- | ------------------------------------------- |
| `@fontsource-variable/inter`          | Self-hosted variable sans font CSS/woff2 | No                   | None                                        |
| `@fontsource-variable/jetbrains-mono` | Self-hosted variable mono font CSS/woff2 | No                   | None                                        |
| `lucide-react`                        | 1.5px stroke SVG icon components         | No                   | None                                        |
| `clsx`                                | Conditional className utility            | No                   | None                                        |
| `tailwind-merge`                      | Tailwind v4 class conflict resolution    | No                   | None                                        |

> **Soft Gate Notice**: Dependency installation (`pnpm add` / `pnpm install`) updates `apps/web/package.json` and `pnpm-lock.yaml` and requires explicit user confirmation at the Step 5 soft stop before execution.

## Project Structure

### Documentation (this feature)

```text
specs/002-web-linear-design-system/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── tasks.md
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
apps/web/
├── package.json
├── vitest.config.ts
└── src/
    ├── lib/
    │   ├── cn.ts
    │   ├── cn.test.ts
    │   ├── theme.ts
    │   └── theme.test.ts
    ├── styles/
    │   └── app.css
    ├── components/
    │   ├── layout/
    │   │   ├── landing-shell.tsx
    │   │   └── navbar.tsx
    │   └── ui/
    │       ├── badge.tsx
    │       ├── bento.tsx
    │       ├── button.tsx
    │       ├── code-block.tsx
    │       ├── feedback.tsx
    │       ├── index.ts
    │       ├── status-dot.tsx
    │       ├── theme-toggle.tsx
    │       └── ui.test.tsx
    └── routes/
        ├── __root.tsx
        ├── index.tsx
        └── index.test.tsx
```

**Structure Decision**: All Phase 1 runtime, styling, component, and test artifacts reside exclusively in `apps/web`, preserving the existing `packages/*` and `apps/cli` architecture.

## Complexity Tracking

No Constitution violations; table intentionally omitted.
