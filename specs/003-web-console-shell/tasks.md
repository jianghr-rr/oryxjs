---

## description: "Task list for Web Linear Console Shell & Real Node Observability Console (Phase 2)"

# Tasks: Web Linear Console Shell & Real Node Observability Console (Phase 2)

**Input**: Design documents from [`specs/003-web-console-shell/`](./) and upstream [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) (Phase 2)

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `quickstart.md`

**Organization**: Tasks are grouped by user story (`US1`, `US2`, `US3`) so each slice is independently testable, with Vitest unit tests accompanying or preceding implementation. **Zero new third-party dependencies are required.**

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User Story label (`US1`, `US2`, `US3`) from [`spec.md`](./spec.md)
- All task descriptions include exact repository file paths

---

## Phase 1: User Story 1 - High-Density Console Primitives & Responsive Console Shell (Priority: P1) 🎯 MVP

**Goal**: Deliver zero-dependency Linear Console primitives (`DataList`, `DataListRow`, `KeyValueList`, `Tabs`, `AuditLogBlock`, native `<dialog>` `Dialog` & `Drawer`) and responsive `ConsoleShell` (`240px` desktop sidebar, `56px` topbar, mobile drawer, Chinese UI copy, dual-theme tokens).

**Independent Test**: `apps/web/src/components/ui/console-ui.test.tsx` renders all Phase 2 primitives and `ConsoleShell` via `react-dom/server` `renderToStaticMarkup`, verifying semantic token classes, ARIA/keyboard attributes, and zero hardcoded single-theme utility classes.

### Tests & Implementation for User Story 1

- [x] T001 [P] [US1] Write SSR markup and accessibility unit tests for `DataList`, `DataListRow`, `KeyValueList`, `Tabs`, `AuditLogBlock`, `Dialog`, `Drawer`, and `ConsoleShell` in `apps/web/src/components/ui/console-ui.test.tsx`
- [x] T002 [P] [US1] Implement `DataList`, `DataListRow`, and `KeyValueList` in `apps/web/src/components/ui/data-list.tsx` and accessible keyboard-navigable `Tabs` in `apps/web/src/components/ui/tabs.tsx`
- [x] T003 [P] [US1] Implement line-numbered filterable `AuditLogBlock` in `apps/web/src/components/ui/audit-log-block.tsx` and SSR-safe native `<dialog>` `Dialog` & `Drawer` in `apps/web/src/components/ui/dialog.tsx`
- [x] T004 [US1] Export new Phase 2 primitives from `apps/web/src/components/ui/index.ts` and implement responsive `ConsoleShell` (fixed `240px` sidebar with active observability items + read-only `敬请期待` placeholders, `56px` topbar with `ThemeToggle`, and mobile `Drawer`) in `apps/web/src/components/layout/console-shell.tsx` (depends on T002, T003)

**Checkpoint**: User Story 1 (MVP high-density primitives & shell) is complete and independently verifiable.

---

## Phase 2: User Story 2 - Real Node Observability Console (`/console`) & Live Data Client (Priority: P2)

**Goal**: Implement Zod-validated live node observability fetchers (`/health`, `/info`, `/metrics`, `/api/v1/ping`), Prometheus exposition parser, and the `/console` route (`节点概览`, `接口探测`, `指标观测`) with zero fabricated operational data.

**Independent Test**: `apps/web/src/lib/console-api.test.ts` and `apps/web/src/routes/-console.test.tsx` pass all validation, error-handling, parser, and markup assertions without modifying backend routes.

### Tests & Implementation for User Story 2

- [x] T005 [P] [US2] Write unit tests for `fetchHealthSnapshot`, `fetchAppInfoSnapshot`, `fetchPrometheusMetrics`, `parsePrometheusMetrics`, and `probeApiPing` (Zod validation, HTTP error mapping, `x-trace-id` header extraction, `AbortSignal` forwarding) in `apps/web/src/lib/console-api.test.ts`
- [x] T006 [US2] Implement Zod schemas (`HealthSnapshotSchema`, `AppInfoSnapshotSchema`, `PingApiResponseSchema`), `AbortSignal`-aware fetchers, latency/traceId capture, and `parsePrometheusMetrics` in `apps/web/src/lib/console-api.ts` (depends on T005)
- [x] T007 [P] [US2] Write SSR markup tests for `ConsolePage` (verifying 3 observability section views, honest `敬请期待` placeholders, and zero single-theme hardcoded classes) in `apps/web/src/routes/-console.test.tsx`
- [x] T008 [US2] Implement `/console` route (`ConsolePage`) in `apps/web/src/routes/console.tsx` with TanStack Query live fetching, `节点概览` / `接口探测` / `指标观测` views, interactive `/api/v1/ping` probe form + `AuditLogBlock`, metric keyword filter + `Dialog` detail view, and regenerate `apps/web/src/routeTree.gen.ts` via build (depends on T004, T006, T007)

**Checkpoint**: User Story 2 (`/console` real node observability) is complete and independently verifiable.

---

## Phase 3: User Story 3 - Homepage & Navigation Integration for `/console` (Priority: P3)

**Goal**: Add Chinese `/console` entry links (`控制台` / `进入控制台`) to `Navbar`, `LandingShell`, and `/` `HomePage`, preserving all existing `/health`, `/info`, `/metrics`, and `/api/v1/ping` endpoints intact.

**Independent Test**: Updated `apps/web/src/components/ui/ui.test.tsx` and `apps/web/src/routes/index.test.tsx` pass assertions for `/console` links alongside all Phase 1 endpoint checks.

### Implementation & Tests for User Story 3

- [x] T009 [US3] Add Chinese `/console` navigation links (`控制台` / `进入控制台`) in `apps/web/src/components/layout/navbar.tsx`, `apps/web/src/components/layout/landing-shell.tsx`, and `apps/web/src/routes/index.tsx` (depends on T008)
- [x] T010 [US3] Update `apps/web/src/components/ui/ui.test.tsx` and `apps/web/src/routes/index.test.tsx` to assert `/console` link presence alongside existing endpoint and semantic-token checks (depends on T009)

**Checkpoint**: All Phase 2 user stories (`US1`, `US2`, `US3`) are complete and testable.

---

## Phase 4: Final Phase - Gates, Invariant Audit, Live Verification, Code Review & DoD

**Purpose**: Run full repository quality gates, verify the 10 global invariants, test `/console` live against the local production server in the built-in browser, perform code review, and record DoD evidence.

- [x] T011 Run `./node_modules/.bin/biome check --write` on changed files, followed by full `pnpm verify` (`biome check` → `typecheck` → `test` → `audit`) and `pnpm build`
- [x] T012 Run 10-invariant grep self-audit across `packages/` and `apps/` (`shell: true`, bare `console.*`, `@ts-ignore`/`@ts-expect-error`, `as any` excluding generated `routeTree.gen.ts`, reverse `react`/`@tanstack` deps in `packages/*`, `.skip`/`.only`, legacy `.oryxos` identifiers, plaintext secrets)
- [x] T013 Restart local production server (`HOST=127.0.0.1 PORT=3000 NODE_ENV=production node apps/web/server/start.mjs`) and verify `/` → `/console` in the built-in browser (`1440×900` & `390×844`, Dark/Light themes, live `/health`/`/info`/`/metrics` data, interactive `/api/v1/ping` probe, metric `Dialog`, mobile `Drawer`, 0 console errors)
- [x] T014 Run code review via `open-code-review-delegate`, fix nested ternaries & `/info` error state label in `apps/web/src/routes/console.tsx`, and re-run `pnpm verify` & `pnpm build`
- [x] T015 Update `specs/003-web-console-shell/tasks.md` checkboxes and `## Validation Results` (separating automated tests from live server/browser checks), and emit the 6-evidence DoD + Reviewer Summary

---

## Dependencies & Execution Order

- **US1 (`T001`, `T002`, `T003` [P] → `T004`)**: Foundation high-density primitives and `ConsoleShell`.
- **US2 (`T005` → `T006`, `T007` [P] → `T008`)**: Real node observability client & `/console` route.
- **US3 (`T009` → `T010`)**: Connects `/` homepage and navbar to `/console`.
- **Phase 4 (`T011` → `T015`)**: Final gates, invariants, live verification, review, and DoD closure.

---

## Validation Results

- **全量门禁（自动化，最终编辑后复跑）**：
  - `pnpm verify`（`biome check .` 95 files + `turbo typecheck` 8/8 tasks + `turbo test` + `pnpm audit --audit-level=high`）：PASS
  - `pnpm build`（7/7 tasks，含 `@oryxjs/web` Vite client + SSR 构建及 `routeTree.gen.ts` 路由生成）：PASS
- **自动化单测（Vitest，Node + `react-dom/server` + Mock `fetch`）**：
  - [x] `apps/web/src/lib/console-api.test.ts`（5 tests）
  - [x] `apps/web/src/components/ui/console-ui.test.tsx`（3 tests）
  - [x] `apps/web/src/routes/-console.test.tsx`（2 tests）
  - [x] Phase 1 既有单测同步全绿：`cn.test.ts`（2）、`theme.test.ts`（7）、`ui.test.tsx`（3）、`index.test.tsx`（2）；`@oryxjs/core`（2）、`@oryxjs/cli`（1）
- **代码评审（`open-code-review-delegate`）**：
  - 覆盖全部 Phase 2 新增/修改代码文件；修复 `apps/web/src/routes/console.tsx` 中嵌套三元表达式及 `/info` 错误态标题仍显示「读取中...」的瑕疵后复跑全量门禁。
- **本地生产服务 + 浏览器端到端实测（与自动化单测严格分层）**：
  - [x] 内置浏览器实测 `http://127.0.0.1:3000/` → 点击「进入控制台」进入 `/console`：`/health`（`OK` · `在线`）、`/info`（`oryxjs@0.1.0`）、`/metrics`（`27 组指标` · `86 条采样行`）全部真实返回 `200`
  - [x] 交互式 `/api/v1/ping?echo=phase2` 探测实测返回 `HTTP 200`、真实延迟 `20.9 ms`、真实 `traceId` 与格式化 JSON
  - [x] `指标观测` 关键词过滤 + 点击打开原生 `<dialog>` 详情 + 关闭正常；Dark ↔ Light 切换与 `390×844` 移动端 `Drawer` 开关正常、0 横向溢出、0 控制台/网络报错
  - [ ] 人工补充核验项：建议用户在浏览器中亲自体验 `ArrowLeft`/`ArrowRight` 切换 `Tabs`、按 `Escape` 关闭 `<dialog>` 弹窗以及断网/错误态重试表现
