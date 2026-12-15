---

## description: "Task list for Web Linear Design System Foundation & Homepage Redesign (Phase 1)"

# Tasks: Web Linear Design System Foundation & Homepage Redesign (Phase 1)

**Input**: Design documents from [`specs/002-web-linear-design-system/`](./) and upstream [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) (Phase 1)

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `quickstart.md`

**Organization**: Tasks are grouped by user story (`US1`, `US2`, `US3`) so each story is an independently testable increment, with Vitest test tasks accompanying or preceding implementation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User Story label (`US1`, `US2`, `US3`) from [`spec.md`](./spec.md)
- All task descriptions specify exact repository file paths

---

## Phase 1: Setup (Dependencies, Branch & Test Harness)

**Purpose**: Prepare non-`main` branch (pending user confirmation), install approved pure JS/CSS frontend packages, verify TanStack Router `.d.ts` head script types, and configure `@oryxjs/web` Vitest runner + `cn` utility.

- [x] T001 Create/switch to feature branch `feat/web-linear-design-system` (preserving existing uncommitted files), install `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `lucide-react`, `clsx`, and `tailwind-merge` into `apps/web/package.json` (updating `pnpm-lock.yaml`, zero changes to `pnpm-workspace.yaml`), and inspect `node_modules/@tanstack/react-router` `.d.ts` for exact `head().scripts` signature
- [x] T002 [P] Create standalone Vitest configuration in `apps/web/vitest.config.ts` (`resolve.tsconfigPaths` + Node environment) and implement `cn` helper with unit tests in `apps/web/src/lib/cn.ts` and `apps/web/src/lib/cn.test.ts`

---

## Phase 2: User Story 1 - Dual-Theme Linear Foundation & No-Flash Theme Switching (Priority: P1) 🎯 MVP

**Goal**: Deliver the complete Dark/Light Linear semantic token system, offline self-hosted variable typography, Zod-validated theme state, and flicker-free `<head>` initialization wired into the root route.

**Independent Test**: `apps/web/src/lib/theme.test.ts` passes all Zod validation, storage fallback, and init-script safety assertions; `apps/web/src/styles/app.css` and `apps/web/src/routes/__root.tsx` typecheck and build cleanly via Vite/Tailwind CSS v4.

### Tests & Implementation for User Story 1

- [x] T003 [P] [US1] Write unit tests for `ThemePreferenceSchema` (`"dark" | "light" | "system"`), `ResolvedThemeSchema` (`"dark" | "light"`), invalid/throwing `localStorage` fallback, `matchMedia` resolution, and `getThemeInitScript()` allowlist safety in `apps/web/src/lib/theme.test.ts`
- [x] T004 [US1] Implement `THEME_STORAGE_KEY` (`"oryxjs-theme"`), Zod schemas, `parseThemePreference`, `resolveTheme`, `readStoredTheme`, `writeStoredTheme`, `applyThemeToDocument`, `getThemeInitScript`, `ThemeProvider`, and `useTheme` in `apps/web/src/lib/theme.ts` (depends on T001, T003)
- [x] T005 [P] [US1] Enable `css.parser.tailwindDirectives: true` in `biome.json` and implement self-hosted `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono` imports, `:root` geometry/scale/motion tokens, Retina `0.5px` `--border-hairline`, `[data-theme="dark"]` & `[data-theme="light"]` tokens, `@theme inline` mappings, base OpenType (`cv01`, `ss03`, `opsz`), and `prefers-reduced-motion` rules in `apps/web/src/styles/app.css`
- [x] T006 [US1] Update `apps/web/src/routes/__root.tsx` to inject `getThemeInitScript()` via `head().scripts`, wrap `<Outlet />` with `ThemeProvider`, add `suppressHydrationWarning` on `<html>`, and replace hardcoded `bg-neutral-950 text-neutral-100` on `<body>` with semantic `bg-bg-primary text-text-primary antialiased` (depends on T004, T005)

**Checkpoint**: User Story 1 (MVP foundation) is complete and independently verifiable.

---

## Phase 3: User Story 2 - Reusable Linear-Style UI Primitives & Glassmorphic Topbar (Priority: P2)

**Goal**: Deliver lightweight, theme-aware, keyboard-accessible UI primitives (`Button`, `Badge`, `StatusDot`, `BentoGrid`/`BentoCard`, `CodeInline`/`CodeBlock`, `EmptyState`/`ErrorState`/`Skeleton`, `ThemeToggle`) and landing shell (`Navbar`, `LandingShell`).

**Independent Test**: `apps/web/src/components/ui/ui.test.tsx` renders each primitive via `react-dom/server` `renderToStaticMarkup` and verifies semantic token classes, `disabled`/`aria-busy`/`aria-label` attributes, and variant rendering without hardcoded single-theme colors.

### Tests & Implementation for User Story 2

- [x] T007 [P] [US2] Write SSR markup and accessibility tests for `Button`, `Badge`, `StatusDot`, `BentoGrid`, `BentoCard`, `CodeInline`, `CodeBlock`, `EmptyState`, `ErrorState`, `Skeleton`, `ThemeToggle`, `Navbar`, and `LandingShell` in `apps/web/src/components/ui/ui.test.tsx`
- [x] T008 [P] [US2] Implement `Button` (`invert`/`secondary`/`primary`/`ghost` × `mini`/`small`/`default`/`large`, `active:scale-[0.97]`, `loading`/`disabled`) in `apps/web/src/components/ui/button.tsx`, `Badge` (`neutral`/`accent`/`success`/`warning`/`danger`) in `apps/web/src/components/ui/badge.tsx`, and `StatusDot` in `apps/web/src/components/ui/status-dot.tsx`
- [x] T009 [P] [US2] Implement `BentoGrid` / `BentoCard` (`gap-px bg-border-translucent-strong` hairline grid) in `apps/web/src/components/ui/bento.tsx`, `CodeInline` / `CodeBlock` in `apps/web/src/components/ui/code-block.tsx`, and `EmptyState` / `ErrorState` / `Skeleton` in `apps/web/src/components/ui/feedback.tsx`
- [x] T010 [US2] Implement `ThemeToggle` in `apps/web/src/components/ui/theme-toggle.tsx`, barrel exports in `apps/web/src/components/ui/index.ts`, fixed glassmorphic `Navbar` in `apps/web/src/components/layout/navbar.tsx`, and `LandingShell` in `apps/web/src/components/layout/landing-shell.tsx` (depends on T004, T008, T009)

**Checkpoint**: User Story 2 primitives and layout shell are complete and independently verifiable.

---

## Phase 4: User Story 3 - Homepage (`/`) Linear Redesign & Observability Endpoint Preservation (Priority: P3)

**Goal**: Redesign the root homepage (`/`) with Linear landing density while preserving `/health`, `/info`, `/metrics`, and `GET /api/v1/ping` contracts untouched.

**Independent Test**: `apps/web/src/routes/index.test.tsx` passes assertions for `/health`, `/info`, `/metrics`, and `/api/v1/ping` presence plus zero single-theme hardcoded classes; existing endpoints return unchanged HTTP responses.

### Tests & Implementation for User Story 3

- [x] T011 [P] [US3] Write homepage rendering & regression tests verifying `/health`, `/info`, `/metrics`, and `/api/v1/ping` references and absence of hardcoded `bg-neutral-950`/`text-white` in `apps/web/src/routes/index.test.tsx`
- [x] T012 [US3] Redesign `apps/web/src/routes/index.tsx` using `LandingShell`, `StatusDot` runtime badge, two-tone Hero heading, `invert`/`secondary` CTA row, 3-column `BentoGrid` observability cards (`/health`, `/info`, `/metrics`), and `/api/v1/ping` `CodeBlock` while keeping server routes untouched (depends on T006, T010, T011)

**Checkpoint**: All Phase 1 user stories (`US1`, `US2`, `US3`) are complete and testable.

---

## Phase 5: Final Phase - Full Quality Gates, Invariant Audit, Verification & Review

**Purpose**: Run package and repository-wide gates, verify the 10 global invariants, execute HTTP/browser acceptance checks (kept strictly separate from automated mocks), review diff, and record DoD evidence.

- [x] T013 Run package and monorepo gates: `pnpm --filter @oryxjs/web typecheck && pnpm --filter @oryxjs/web test && pnpm --filter @oryxjs/web build`, plus full `pnpm verify` (`biome check` → `typecheck` → `test` → `audit`) and `pnpm build`
- [x] T014 Run 10-invariant grep self-audit across `packages/` and `apps/` (`shell: true`, bare `console.*`, `@ts-ignore`/`@ts-expect-error`, `as any`, reverse `react`/`@tanstack` deps in `packages/*`, `.skip`/`.only`, legacy `.oryxos` identifiers, plaintext secrets)
- [x] T015 Execute local server smoke (`curl` on `/health`, `/info`, `/metrics`, `/api/v1/ping?echo=ok`) and browser verification at `1440×900` & `390×844` (Dark/Light themes, reload persistence, zero external font requests)
- [x] T016 Run code review (`open-code-review-delegate`), fix hydration flicker guard in `apps/web/src/lib/theme.ts`, re-run `pnpm verify` and `pnpm build`, update Validation Results in `specs/002-web-linear-design-system/tasks.md`, and emit the 6-evidence DoD + Reviewer Summary

---

## Dependencies & Execution Order

- **Phase 1 (`T001` → `T002`)** blocks all implementation; `T002` can run in parallel once `T001` dependencies are installed.
- **US1 (`T003`, `T005` [P] → `T004` → `T006`)**: Foundation for all dual-theme styling and SSR `<head>` injection.
- **US2 (`T007`, `T008`, `T009` [P] → `T010`)**: Depends on `T004` (`useTheme` for `ThemeToggle`) and `T002` (`cn`).
- **US3 (`T011` [P] → `T012`)**: Depends on `T006` (`__root.tsx`) and `T010` (`LandingShell`, `ui/`).
- **Phase 5 (`T013` → `T014` → `T015` → `T016`)**: Runs after all US1–US3 implementation tasks complete.

### MVP Scope Recommendation

- Minimum viable slice is **Phase 1 + Phase 2 (`US1`: `T001`–`T006`)**, establishing dual-theme tokens, self-hosted fonts, and zero-FOUC theme infrastructure; full Phase 1 deliverable completes through **Phase 4 (`T012`)** and **Phase 5 (`T013`–`T016`)**.

---

## Validation Results

- **全量门禁（自动化）**：
  - `pnpm verify`（`biome check .` 78 files + `turbo typecheck` 8/8 tasks + `turbo test` + `pnpm audit --audit-level=high`）：PASS（详见最终验证运行结果）
  - `pnpm build`（7/7 tasks，含 `@oryxjs/web` Vite client + SSR 构建及 `.woff2` 字体打包）：PASS
- **自动化单测（Vitest，Node + `react-dom/server` + Mock 存储）**：
  - [x] `apps/web/src/lib/cn.test.ts`（2 tests）
  - [x] `apps/web/src/lib/theme.test.ts`（7 tests）
  - [x] `apps/web/src/components/ui/ui.test.tsx`（3 tests）
  - [x] `apps/web/src/routes/index.test.tsx`（2 tests）
  - [x] 全仓既有测试：`@oryxjs/core`（2 tests）、`@oryxjs/cli`（1 test）无回归
- **代码评审（`open-code-review-delegate`）**：
  - 审查覆盖率 18/18 reviewable files（100%）；发现并修复 1 个 Medium 水合首帧主题覆盖隐患（`apps/web/src/lib/theme.ts` 增加 `isHydrated` 守卫与 `useMemo`）。
- **本地生产服务 HTTP 冒烟 + 浏览器实测（与自动化单测严格分层）**：
  - [x] `NODE_ENV=production HOST=127.0.0.1 PORT=3011 node apps/web/server/start.mjs` 实测 `/health`、` /info`、`/metrics`、`/api/v1/ping?echo=ok`、`/` SSR HTML 全返回 200 且契约不变
  - [x] 内置浏览器实测 `http://127.0.0.1:3011/`：`1440×900` 与 `390×844` 零横向溢出、Dark ↔ Light 顶栏切换与刷新持久化正常、全部 5 项资源（含 `inter` / `jetbrains-mono` `.woff2`）均来自 `127.0.0.1:3011`（0 外部字体请求）、0 控制台报错
  - [ ] 人工补充核验项（未通过自动化/浏览器沙箱读取）：`prefers-reduced-motion: reduce` 操作系统开关降级与手动 `Tab` 焦点环目视走查（建议用户在真实桌面浏览器复核）
