# Implementation Plan: Better Auth Authentication Loop & Linear Auth UI (Phase 2)

**Branch**: `feat/postgres-prisma7-storage` _(pending dedicated Phase 2 branch per `docs/Contributing.md`, e.g., `feat/web-auth-linear-ui`)_ | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from [`specs/005-web-auth-linear-ui/spec.md`](./spec.md) and upstream design [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) (Phase 2, `G2`–`G4`, `Q2`–`Q4`).

## Summary

Phase 2 delivers the end-to-end **Better Auth (GitHub OAuth + Passwordless Magic Link)** authentication loop, `/console` route guard, `requireAuthUser()` + `GET /api/v1/me` server defense-in-depth, optional `AUTH_ALLOWED_EMAILS` allowlist enforcement, and Linear dual-theme `/login` + `UserMenu` UI in `@oryxjs/web` (`apps/web`), plus an optional `userId?: string` field on `@oryxjs/core` `RequestContext`:

1. **Server Auth, SMTP & Shutdown (`apps/web/src/server/`, `server/start.mjs`)**: Lazy `getAuth()` (`prismaAdapter(getDb(), { provider: "postgresql" })`, 7d/1d sessions, `github`, `magicLink`, `tanstackStartCookies()` last, `AUTH_ALLOWED_EMAILS` hooks), `nodemailer` SMTP sender with HTML entity escaping & strict prod failure / dev `pino` logging, `/api/auth/$` route handler, and `disconnectDb()` on `SIGINT`/`SIGTERM`.
2. **Route & API Defense-in-Depth (`apps/web/src/lib/`, `server/`, `routes/`)**: Pure `sanitizeRedirectPath` (anti-Open-Redirect), `requireSession` (`beforeLoad` redirect guard on `/console`), `getSession` server fn, `requireAuthUser` + `GET /api/v1/me` returning `ApiResponse<MeResponseData>` (`401 UNAUTHORIZED` when signed out), while preserving `/`, `/health`, `/info`, and `/api/v1/ping`.
3. **Linear Dual-Theme UI (`apps/web/src/routes/login.tsx`, `components/layout/`)**: Linear-styled `/login` page (GitHub + Magic Link with 5 states + already-signed-in redirect) and SSR-safe `UserMenu` (`isPending` skeleton, login link, user display + `signOut()` + `router.invalidate()`) integrated into `Navbar` and `ConsoleShell`.
4. **Stratified Verification**: Offline Vitest unit suites inside `pnpm verify`, real-PG `auth.integration.test.ts` under `apps/web` `test:integration`, and live local server + browser checks across Dark/Light themes and `1440×900` / `390×844` viewports.

## Technical Context

**Language/Version**: TypeScript (`typescript@^7.0.2`), ESM (`"type": "module"`), Node.js `>= 22.13`, React `19.3.1`, Tailwind CSS v4 `^4.3.5`.  
**Primary Dependencies**: Existing `@oryxjs/web` stack + new Phase 2 deps (awaiting user Soft Gate #1 confirmation): `@oryxjs/storage` (`workspace:*`), `better-auth` (`^1.6.15`), `nodemailer` (`^8.0.10`), and dev `@types/nodemailer` (`^6.4.15`).  
**Storage**: Reuses Phase 1 `@oryxjs/storage` PostgreSQL + Prisma 7 (`User`, `Session`, `Account`, `Verification`); zero new DB tables or migrations in Phase 2.  
**Testing**: Vitest (`^5.1.1`) split into offline unit suite (`vitest.config.ts`) and real-PG integration suite (`vitest.integration.config.ts`), plus Biome (`^2.6.9`), `tsc --noEmit`, `pnpm verify`, `pnpm build`, and live browser inspection.  
**Target Platform**: Browser + Node.js SSR/API server served by `@oryxjs/web` (`TanStack Start` + `srvx`).  
**Constraints**: `strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, Biome `noConsole: "error"` & `noExplicitAny: "error"`, zero React/TanStack/Better Auth in `packages/*`, zero hardcoded single-theme colors, zero `VITE_` secrets, zero Phase 3 deployment changes.  
**Scale/Scope**: Strictly Phase 2 (`apps/web` + optional `userId` on `@oryxjs/core` `RequestContext`); zero changes to `packages/{storage,provider,memory,tool}`, `apps/cli`, `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/`, or `docs/Deployment.md`.

## Constitution Check

_GATE: Checked against `.specify/memory/constitution.md` (v2.0.0) and `docs/adr/0001-postgresql-prisma7-persistence.md`._

| Principle                               | Applicability & Compliance                                                                                                                                                                                                                    | Status |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| **I. 单机内核优先（YAGNI）**            | Delivers only GitHub + Magic Link + optional `AUTH_ALLOWED_EMAILS`; strictly excludes multi-tenancy, RBAC, password resets, and enterprise SSO.                                                                                               | PASS   |
| **II. ReAct 与工具执行自控**            | Zero changes to `packages/{provider,memory,tool}` or ReAct loop.                                                                                                                                                                              | PASS   |
| **III. 能力职责分离，契约与接口优先**   | Keeps all Better Auth, SMTP, TanStack Start, and React UI inside `@oryxjs/web`; `@oryxjs/storage` and `@oryxjs/core` keep zero reverse dependencies on React/TanStack/Better Auth.                                                            | PASS   |
| **IV. 工具操作受控，安全与密钥零容忍**  | Server-only runtime guards on `auth.ts`, `email.ts`, `require-auth.ts`; zero `VITE_` secrets; HTML entity escaping on magic-link URLs; `sanitizeRedirectPath` blocks Open Redirects; prod missing SMTP throws cleanly without logging tokens. | PASS   |
| **V. 分阶段落实审计，持久化结果可恢复** | Reuses Phase 1 PostgreSQL + Prisma 7 database sessions; zero runtime `db push` or schema mutations; `disconnectDb()` drains pools on shutdown.                                                                                                | PASS   |
| **VI. 每个用户故事都可演示、可检查**    | Separates offline Vitest unit tests (`pnpm verify`), real Docker PostgreSQL 16 integration tests (`test:integration`), live local server/browser checks, and manual external GitHub OAuth / SMTP checks.                                      | PASS   |
| **VII. 规格、方案、任务与实现保持一致** | `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`, and `tasks.md` link directly to `docs/auth-and-database-design.md` Phase 2.                                                                              | PASS   |

## Five Required Implementation Details (`/oryxjs-feature-dev` Step 4)

### 1. 技术栈与约束

- **Runtime & Module System**: Node.js `>= 22.13`, ESM (`"type": "module"`), `tsconfig.base.json` (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`). `@oryxjs/core` uses `.js` relative imports (`NodeNext`); `apps/web` uses `~/*` tsconfig paths + Vite/TanStack Start bundler resolution.
- **Validation & Lint**: Zod v4 (`^4.6.7`) for env/SMTP/`meResponseDataSchema`/login form inputs; Biome (`noConsole: "error"`, `noExplicitAny: "error"`); `oryxjs-ui-style` semantic tokens (`bg-bg-primary`, `bg-bg-panel`, `text-text-primary`, `border-border-translucent-strong`, `bg-button-invert`) across Dark and Light themes.

### 2. Monorepo 包落位与文件清单

- **Dependency Direction Check**: `@oryxjs/web` → `@oryxjs/core` & `@oryxjs/storage` (acyclic). `@oryxjs/core` gains only optional `userId?: string` on `RequestContext` with zero new dependencies. `@oryxjs/storage`, `packages/{provider,memory,tool}`, `apps/cli`, `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/`, `docs/Deployment.md` have **0 changes**.

| Action     | Path                                                | Purpose                                                                                                                          |
| ---------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `[MODIFY]` | `packages/core/src/context/request-context.ts`      | Add optional `readonly userId?: string` to `RequestContext` & `runWithRequestContext`                                            |
| `[MODIFY]` | `packages/core/src/index.test.ts`                   | Verify optional `userId` propagation in `AsyncLocalStorage` without breaking existing calls                                      |
| `[MODIFY]` | `apps/web/package.json`                             | Add `@oryxjs/storage`, `better-auth`, `nodemailer`, `@types/nodemailer`, and `test:integration` script                           |
| `[MODIFY]` | `pnpm-lock.yaml`                                    | Updated lockfile after `pnpm install`                                                                                            |
| `[MODIFY]` | `apps/web/vitest.config.ts`                         | Exclude `src/**/*.integration.test.{ts,tsx}` from offline unit test run                                                          |
| `[NEW]`    | `apps/web/vitest.integration.config.ts`             | Real PostgreSQL integration test config (`src/**/*.integration.test.ts`)                                                         |
| `[NEW]`    | `apps/web/src/lib/redirect.ts`                      | Pure `sanitizeRedirectPath` helper blocking Open Redirects                                                                       |
| `[NEW]`    | `apps/web/src/lib/redirect.test.ts`                 | Unit tests for safe paths, `//evil.com`, `https://`, `\r\n`, non-string fallbacks                                                |
| `[NEW]`    | `apps/web/src/lib/require-session.ts`               | Pure isomorphic `requireSession` route guard helper                                                                              |
| `[NEW]`    | `apps/web/src/lib/require-session.test.ts`          | Unit tests for null redirect vs authenticated session passthrough                                                                |
| `[NEW]`    | `apps/web/src/server/email.ts`                      | Server-only `nodemailer` sender with HTML escaping, prod strict fail, dev `webLogger` fallback                                   |
| `[NEW]`    | `apps/web/src/server/email.test.ts`                 | Unit tests for HTML escaping, Mock SMTP delivery, prod error, dev logger without `console`                                       |
| `[NEW]`    | `apps/web/src/server/auth.ts`                       | Server-only lazy `getAuth()` / `createAuth()` with Prisma adapter, GitHub, Magic Link, `tanstackStartCookies()`, allowlist hooks |
| `[NEW]`    | `apps/web/src/server/auth.integration.test.ts`      | Real PostgreSQL 16 integration tests for `AUTH_ALLOWED_EMAILS` hooks & session persistence                                       |
| `[NEW]`    | `apps/web/src/routes/api/auth/$.ts`                 | Better Auth catch-all `/api/auth/$` handler                                                                                      |
| `[NEW]`    | `apps/web/src/server/session.ts`                    | `getSession` TanStack Start server function reading request headers                                                              |
| `[NEW]`    | `apps/web/src/server/require-auth.ts`               | Server-only `requireAuthUser()` throwing `OryxError("UNAUTHORIZED")` + `meResponseDataSchema`                                    |
| `[NEW]`    | `apps/web/src/routes/api/v1/me.ts`                  | Protected `GET /api/v1/me` returning `ApiResponse<MeResponseData>` or `401`                                                      |
| `[NEW]`    | `apps/web/src/routes/api/v1/-me.test.ts`            | Unit tests for `401 UNAUTHORIZED` and `200` sanitized user envelope                                                              |
| `[NEW]`    | `apps/web/src/lib/auth-client.ts`                   | Browser Better Auth client (`createAuthClient` + `magicLinkClient()`)                                                            |
| `[NEW]`    | `apps/web/src/components/layout/user-menu.tsx`      | SSR-safe Linear `UserMenu` (`isPending` skeleton, login entry, user info + sign-out + `router.invalidate()`)                     |
| `[NEW]`    | `apps/web/src/components/layout/user-menu.test.tsx` | Unit tests for `UserMenu` pending, signed-out, and signed-in states across themes                                                |
| `[NEW]`    | `apps/web/src/routes/login.tsx`                     | Linear dual-theme `/login` page (GitHub + Magic Link + states + `beforeLoad` redirect)                                           |
| `[NEW]`    | `apps/web/src/routes/-login.test.tsx`               | Unit tests for `/login` markup, semantic tokens, and auth UI states                                                              |
| `[MODIFY]` | `apps/web/src/routes/console.tsx`                   | Add `beforeLoad` session guard (`getSession` → `requireSession`)                                                                 |
| `[MODIFY]` | `apps/web/src/components/layout/navbar.tsx`         | Integrate `UserMenu` cleanly beside `ThemeToggle`                                                                                |
| `[MODIFY]` | `apps/web/src/components/layout/console-shell.tsx`  | Integrate `UserMenu` cleanly in console topbar                                                                                   |
| `[MODIFY]` | `apps/web/server/start.mjs`                         | Call `disconnectDb()` during `SIGINT`/`SIGTERM` shutdown                                                                         |
| `[MODIFY]` | `apps/web/src/routeTree.gen.ts`                     | Regenerated by `vite build` / TanStack Start to register `/login`, `/api/auth/$`, `/api/v1/me`                                   |

### 3. 10 条全局不变量防线

| Invariant                             | Phase 2 Guardrail                                                                                                                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. ReAct 自控**                     | Not touched.                                                                                                                                                                                         |
| **2. Provider 显式映射**              | Not touched.                                                                                                                                                                                         |
| **3. Monorepo 包边界**                | Auth/UI code strictly inside `apps/web`; `packages/*` have zero React/TanStack/Better Auth dependencies.                                                                                             |
| **4. Sandbox 与防注入**               | HTML entity escaping on magic-link URLs; `sanitizeRedirectPath` blocks Open Redirects; zero `shell: true` or `dangerouslySetInnerHTML`.                                                              |
| **5. 密钥零泄漏**                     | Server-only guards on `auth.ts`/`email.ts`/`require-auth.ts`; zero `VITE_` secrets; prod missing SMTP throws without logging magic links.                                                            |
| **6. 审计与显式迁移**                 | Zero Prisma schema changes; reuses Phase 1 tables; `disconnectDb()` cleans pool on shutdown.                                                                                                         |
| **7. `AsyncLocalStorage` 与异步卫生** | `GET /api/v1/me` uses `withApiHandler`; optional `RequestContext.userId` available for downstream audit; zero floating promises.                                                                     |
| **8. TS 严格性与 ESM + Zod**          | `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`; Zod validates SMTP, env, login form, `/api/v1/me`; zero `any`/`@ts-ignore`.                                                            |
| **9. 结构化日志与 HTTP 信封**         | Zero bare `console.*` (`webLogger` only in dev email fallback); `/api/v1/me` returns `ApiResponse` + `OryxError`.                                                                                    |
| **10. 验收分层与反作弊**              | Offline unit tests (`pnpm verify`), Docker PG integration tests (`test:integration`), live local server checks, and manual real GitHub OAuth / SMTP checks strictly separated; zero `.skip`/`.only`. |

### 4. 测试与验收分层

- **Automated Offline Verification (`pnpm verify` + `pnpm build`)**:
  - `@oryxjs/core` `index.test.ts` (optional `userId` propagation)
  - `apps/web`: `redirect.test.ts`, `require-session.test.ts`, `email.test.ts`, `-me.test.ts`, `user-menu.test.tsx`, `-login.test.tsx`, plus existing `ui.test.tsx`, `index.test.tsx`, `-console.test.tsx`, `console-api.test.ts`
  - Full `pnpm verify` (`biome check` → `typecheck` → `test` → `audit`) + `pnpm build` with zero DB/Auth/SMTP env vars
- **Real PostgreSQL 16 Verification (Docker Compose)**:
  - `pnpm --filter @oryxjs/web test:integration` verifying `AUTH_ALLOWED_EMAILS` `sendMagicLink` + `databaseHooks` against migrated `postgres:16-alpine`
- **Live Local Server & Browser Verification**:
  - Run `@oryxjs/web` against local Docker PG verifying `/console` → `/login?redirect=%2Fconsole` redirect, `GET /api/v1/me` `401`, public routes `200`, and `/login` + `Navbar` Dark/Light dual-theme layout at `1440×900` & `390×844`
- **Manual Real-Environment Checks (External Credentials Required — Strictly Separate)**:
  - Real GitHub OAuth App callback & real QQ/163 SMTP magic-link delivery

### 5. 新增依赖与原生构建说明（Soft Gate #1 — Awaiting User Confirmation）

- **`apps/web` `dependencies`**:
  - `@oryxjs/storage` (`workspace:*`)
  - `better-auth` (`^1.6.15`)
  - `nodemailer` (`^8.0.10`)
- **`apps/web` `devDependencies`**:
  - `@types/nodemailer` (`^6.4.15`)
- **`pnpm-workspace.yaml` `allowBuilds`**:
  - No new native build scripts expected; verify empirically during `pnpm install` and do not add unnecessary packages.

## Project Structure

### Documentation (this feature)

```text
specs/005-web-auth-linear-ui/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── tasks.md
├── checklists/
│   └── requirements.md
└── contracts/
    └── auth-api-and-ui.md
```

### Source Code (repository root)

```text
packages/core/src/
├── context/request-context.ts   (optional userId?)
└── index.test.ts

apps/web/
├── package.json
├── vitest.config.ts
├── vitest.integration.config.ts
├── server/start.mjs             (disconnectDb on shutdown)
└── src/
    ├── lib/
    │   ├── auth-client.ts
    │   ├── redirect.ts
    │   ├── redirect.test.ts
    │   ├── require-session.ts
    │   └── require-session.test.ts
    ├── server/
    │   ├── auth.ts
    │   ├── auth.integration.test.ts
    │   ├── email.ts
    │   ├── email.test.ts
    │   ├── require-auth.ts
    │   └── session.ts
    ├── components/layout/
    │   ├── console-shell.tsx
    │   ├── navbar.tsx
    │   ├── user-menu.tsx
    │   └── user-menu.test.tsx
    └── routes/
        ├── api/auth/$.ts
        ├── api/v1/me.ts
        ├── api/v1/-me.test.ts
        ├── -login.test.tsx
        ├── console.tsx
        ├── login.tsx
        └── routeTree.gen.ts
```

**Structure Decision**: Phase 2 keeps all auth, SMTP, guard, and UI logic inside `apps/web`, with only a minimal backwards-compatible optional `userId` field on `@oryxjs/core` `RequestContext`.

## Complexity Tracking

No Constitution violations; table intentionally omitted.
