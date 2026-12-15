# Implementation Plan: Web Linear Console Shell & Real Node Observability Console (Phase 2)

**Branch**: `feat/web-linear-design-system` (Spec Dir: `specs/003-web-console-shell`) | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from [`specs/003-web-linear-design-system` / `specs/003-web-console-shell/spec.md`](./spec.md) and upstream design [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) (Phase 2, `TBD-1` & `TBD-2`).

## Summary

Phase 2 builds the high-density Linear Console primitives, responsive `ConsoleShell` layout, and `/console` real node observability console strictly inside `@oryxjs/web` (`apps/web`) with **zero new third-party dependencies**:

1. **Zero-Dependency Console Primitives (`apps/web/src/components/ui/`)**: Implement `DataList` / `DataListRow` / `KeyValueList`, accessible `Tabs` (keyboard arrow navigation), `AuditLogBlock` (line-numbered monospace payload/log inspector), and native HTML `<dialog>`-based `Dialog` & `Drawer` (SSR-safe `useEffect` sync, `Escape` & backdrop dismissal).
2. **Responsive `ConsoleShell` (`apps/web/src/components/layout/console-shell.tsx`)**: Fixed desktop `240px` sidebar (`bg-bg-panel`), `56px` hairline topbar (`bg-header-bg`) with `ThemeToggle` and mobile `Drawer` trigger, clearly separating active observability views (`节点概览`, `接口探测`, `指标观测`) from disabled/read-only upcoming kernel modules (`Agents`, `Sessions`, `Memory`, `Tools`, `Audit`).
3. **Zod-Validated Node Observability Client & `/console` Route**: Implement `apps/web/src/lib/console-api.ts` (Zod validation on `/health`, `/info`, `/api/v1/ping`; `AbortSignal` support; real `x-trace-id` and latency measurement; Prometheus exposition parser) and wire `apps/web/src/routes/console.tsx` with `@tanstack/react-query`, interactive ping probing, keyword metric filtering, and `Dialog` detail view.
4. **Homepage & Topbar Navigation Integration**: Add Chinese `/console` links (`控制台` / `进入控制台`) to `Navbar`, `LandingShell`, and `/` `HomePage` while preserving all existing endpoints untouched.

## Technical Context

**Language/Version**: TypeScript (ESM, `Node.js >= 22.13`, `typescript@^7.0.2`), React `19.3.1`, Tailwind CSS v4 `^4.3.5`.  
**Primary Dependencies**: Existing `@oryxjs/web` stack only (`@tanstack/react-start`, `@tanstack/react-router`, `@tanstack/react-query`, `lucide-react`, `zod`, `clsx`, `tailwind-merge`); **zero new dependencies**.  
**Storage**: Client memory / TanStack Query cache only; zero SQLite schema or `.oryxjs/` workspace file changes.  
**Testing**: Vitest (`^5.1.1`) in `apps/web/vitest.config.ts` (Node + `react-dom/server` `renderToStaticMarkup` + mocked `fetch`), Biome (`^2.6.9`), `tsc --noEmit`, `pnpm verify`, `pnpm build`, plus live browser & HTTP verification.  
**Target Platform**: Browser UI served by `@oryxjs/web` (`TanStack Start` + `srvx`).  
**Constraints**: `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`; Biome `noConsole: "error"` and `noExplicitAny: "error"`; zero fabricated operational data; `packages/*`, `apps/cli`, `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` untouched.  
**Scale/Scope**: Phase 2 delivers 4 new UI primitive modules, `ConsoleShell`, `console-api.ts`, `/console` route, navigation links on `/`, and automated unit tests strictly within `apps/web`.

## Constitution Check

_GATE: Passed before design and re-verified for Phase 2 scope._

| Principle                               | Applicability & Compliance                                                                                                                                                            | Status |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| **I. 单机内核优先（YAGNI）**            | Scopes `/console` strictly to real existing node observability endpoints; marks unbuilt kernel modules as read-only placeholders without pre-building fake multi-tenant/workflow UIs. | PASS   |
| **II. ReAct 与工具执行自控**            | Zero changes to `packages/*` or ReAct loop.                                                                                                                                           | PASS   |
| **III. 能力职责分离，契约与接口优先**   | Keeps all React/TanStack UI code inside `apps/web`; `packages/*` remain untouched with zero reverse dependencies.                                                                     | PASS   |
| **IV. 工具操作受控，安全与密钥零容忍**  | Console queries only existing read/ping routes; zero secrets in frontend code or payloads; safe `<dialog>` rendering with zero `innerHTML`.                                           | PASS   |
| **V. 审计与持久化可恢复**               | Strictly displays real measured latency, HTTP status, and `x-trace-id` from `/api/v1/ping` and `/health`; zero fabricated metrics or mock rows masquerading as real data.             | PASS   |
| **VI. 每个用户故事都可演示、可检查**    | Separates automated Vitest tests (mock `fetch` + SSR markup) + `pnpm verify` + `pnpm build` from live server + browser inspection of `/console`.                                      | PASS   |
| **VII. 规格、方案、任务与实现保持一致** | Links `spec.md`, `plan.md`, `data-model.md`, `quickstart.md`, and `tasks.md` directly to `docs/web-linear-design-system.md` Phase 2 and Phase 1 baseline.                             | PASS   |

## Five Required Implementation Details (`/oryxjs-feature-dev` Step 4)

### 1. 技术栈与编码约束

- **Runtime & Module System**: ESM, `apps/web/tsconfig.json` (`strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, `~/*` path mapping).
- **Runtime Validation**: All JSON payloads returned by `/health`, `/info`, and `/api/v1/ping` MUST pass Zod v4 schemas in `apps/web/src/lib/console-api.ts`; malformed responses fail explicitly.
- **Lint & Formatting**: Biome (`biome.json` with `tailwindDirectives: true`) enforces `noConsole: "error"`, `noExplicitAny: "error"`, and a11y rules (explicit `type="button"`, accessible roles/labels on tabs and dialogs).
- **Styling Rules**: Strictly reuse Phase 1 semantic tokens from `apps/web/src/styles/app.css` and `.agents/skills/oryxjs-ui-style/SKILL.md`, with Chinese UI copy throughout.

### 2. Monorepo 包落位与文件清单

- **Dependency Graph Check**: `packages/*` and `apps/cli` have **0 changes**. Zero new npm dependencies.

| Action     | Path                                               | Purpose                                                                                                                                                     |
| ---------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[NEW]`    | `apps/web/src/lib/console-api.ts`                  | Zod-validated fetchers for `/health`, `/info`, `/metrics`, `/api/v1/ping` with `AbortSignal`, latency/traceId capture, and Prometheus parser                |
| `[NEW]`    | `apps/web/src/lib/console-api.test.ts`             | Unit tests covering Zod success/failure, non-200 HTTP errors, Prometheus parsing, traceId extraction, and `AbortSignal` forwarding                          |
| `[NEW]`    | `apps/web/src/components/ui/data-list.tsx`         | High-density `DataList`, `DataListRow` (`h-10`), and `KeyValueList` primitives                                                                              |
| `[NEW]`    | `apps/web/src/components/ui/tabs.tsx`              | Accessible `Tabs` with `tablist`/`tab`/`tabpanel` semantics and left/right arrow keyboard support                                                           |
| `[NEW]`    | `apps/web/src/components/ui/audit-log-block.tsx`   | Line-numbered monospace log/JSON inspector with optional keyword filter and status badge                                                                    |
| `[NEW]`    | `apps/web/src/components/ui/dialog.tsx`            | Native `<dialog>`-backed `Dialog` and mobile `Drawer` (SSR-safe `useEffect` sync, `Escape` and backdrop close)                                              |
| `[MODIFY]` | `apps/web/src/components/ui/index.ts`              | Export new Phase 2 UI primitives                                                                                                                            |
| `[NEW]`    | `apps/web/src/components/ui/console-ui.test.tsx`   | SSR markup & accessibility tests for Phase 2 UI primitives and `ConsoleShell`                                                                               |
| `[NEW]`    | `apps/web/src/components/layout/console-shell.tsx` | Responsive `ConsoleShell` (`240px` desktop sidebar, `56px` hairline topbar, mobile `Drawer`, active observability items + read-only upcoming module badges) |
| `[NEW]`    | `apps/web/src/routes/console.tsx`                  | `/console` route integrating TanStack Query live observability (`节点概览`, `接口探测`, `指标观测`) and metric detail `Dialog`                              |
| `[NEW]`    | `apps/web/src/routes/-console.test.tsx`            | SSR markup tests for `ConsolePage` (prefixed with `-` to exclude cleanly from TanStack Router route scanning)                                               |
| `[MODIFY]` | `apps/web/src/routeTree.gen.ts`                    | Auto-regenerated by Vite / TanStack Start build to register `/console`                                                                                      |
| `[MODIFY]` | `apps/web/src/components/layout/navbar.tsx`        | Add `控制台` (`/console`) link to primary navbar                                                                                                            |
| `[MODIFY]` | `apps/web/src/components/layout/landing-shell.tsx` | Add `控制台` (`/console`) link to landing footer                                                                                                            |
| `[MODIFY]` | `apps/web/src/routes/index.tsx`                    | Add primary/secondary `/console` entry CTA (`进入控制台`) in hero actions                                                                                   |
| `[MODIFY]` | `apps/web/src/components/ui/ui.test.tsx`           | Assert `/console` link in `Navbar` and `LandingShell`                                                                                                       |
| `[MODIFY]` | `apps/web/src/routes/index.test.tsx`               | Assert `/console` link in `HomePage`                                                                                                                        |

### 3. 10 条全局不变量防线

| Invariant                     | Phase 2 Guardrail                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **1. ReAct 自控**             | Not touched.                                                                                                                         |
| **2. Provider 显式映射**      | Not touched.                                                                                                                         |
| **3. Monorepo 包边界**        | Strictly contained in `apps/web`; zero changes to `packages/*` or `apps/cli`.                                                        |
| **4. Sandbox 与防注入**       | Read-only observability HTTP calls only; zero `innerHTML`/`eval`; native `<dialog>` text rendering.                                  |
| **5. 密钥零泄漏**             | Zero credentials/secrets in client fetches, samples, or logs.                                                                        |
| **6. 审计与真实状态**         | Zero fabricated Agent/Session/Memory rows; latencies, statuses, and `x-trace-id` reflect actual HTTP responses only.                 |
| **7. 异步卫生与取消**         | All `console-api` fetchers accept and pass `AbortSignal` from TanStack Query or user probes.                                         |
| **8. TS 严格性与 ESM + Zod**  | `strict` + `noUncheckedIndexedAccess`; zero `any`/`@ts-ignore`; Zod validation on `/health`, `/info`, `/api/v1/ping` JSON responses. |
| **9. 结构化日志与 HTTP 信封** | Zero bare `console.*` in `apps/web/src/*`; `/api/v1/ping` server envelope parsed cleanly via Zod.                                    |
| **10. 验收分层与反作弊**      | Automated Vitest tests (mock `fetch` + SSR markup) separated from live production server + browser inspection of `/console`.         |

### 4. 测试与验收分层

- **Automated Verification (Vitest + Gates)**:
  - `apps/web/src/lib/console-api.test.ts`: Zod validation, HTTP error mapping, Prometheus text parser, `x-trace-id` extraction, `AbortSignal` forwarding;
  - `apps/web/src/components/ui/console-ui.test.tsx`: `DataList`, `Tabs`, `AuditLogBlock`, `Dialog`, `Drawer`, `ConsoleShell` SSR markup, accessibility attributes, semantic tokens;
  - `apps/web/src/routes/-console.test.tsx`: `/console` view rendering, honest upcoming placeholders, zero single-theme hardcoding;
  - Updated `ui.test.tsx` & `index.test.tsx` verifying `/console` entry links;
  - Full `pnpm verify` + `pnpm build`.
- **Live Server & Browser Verification (Explicitly Separate)**:
  - Live `http://127.0.0.1:3000/console` inspection in built-in browser at `1440×900` and `390×844` across Dark & Light themes: live `/health`/`/info`/`/metrics` data loading, interactive `GET /api/v1/ping` custom echo probe, metric filtering & `Dialog` inspection, mobile `Drawer` open/Esc close, and zero console/page errors.

### 5. 新增依赖与原生构建说明

**Zero new dependencies** (`TBD-2` confirmed). `apps/web/package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` remain completely unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/003-web-console-shell/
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
apps/web/src/
├── lib/
│   ├── console-api.ts
│   └── console-api.test.ts
├── components/
│   ├── layout/
│   │   ├── console-shell.tsx
│   │   ├── landing-shell.tsx
│   │   └── navbar.tsx
│   └── ui/
│       ├── audit-log-block.tsx
│       ├── console-ui.test.tsx
│       ├── data-list.tsx
│       ├── dialog.tsx
│       ├── index.ts
│       ├── tabs.tsx
│       └── ui.test.tsx
└── routes/
    ├── -console.test.tsx
    ├── console.tsx
    ├── index.test.tsx
    ├── index.tsx
    └── routeTree.gen.ts (auto-generated)
```

**Structure Decision**: Phase 2 extends `apps/web` cleanly using existing libraries and Phase 1 design tokens, without modifying `packages/*` or `apps/cli`.

## Complexity Tracking

No Constitution violations; table intentionally omitted.
