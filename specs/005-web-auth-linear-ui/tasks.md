# Tasks: Better Auth Authentication Loop & Linear Auth UI (Phase 2)

**Input**: Design documents from `/specs/005-web-auth-linear-ui/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/auth-api-and-ui.md](./contracts/auth-api-and-ui.md), [quickstart.md](./quickstart.md)  
**Upstream Reference**: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) (Phase 2)

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Maps task to User Story (`US1`, `US2`, `US3`) for traceability
- Exact file paths are specified in every task

---

## Phase 1: Setup (Dependencies, Test Stratification & `.d.ts` Verification)

**Purpose**: Install approved `@oryxjs/web` dependencies, verify `allowBuilds`, split unit vs PG integration Vitest configs, and inspect real `.d.ts` signatures before coding.

- [x] T001 Install `@oryxjs/storage` (`workspace:*`), `better-auth` (`^1.6.15`), `nodemailer` (`^8.0.10`) in `dependencies` and `@types/nodemailer` (`^6.4.15`) in `devDependencies` in `apps/web/package.json` and update `pnpm-lock.yaml` (requires user Soft Gate #1 confirmation)
- [x] T002 Observe `pnpm install` build-script output and verify `pnpm-workspace.yaml` `allowBuilds` needs zero unnecessary additions
- [x] T003 [P] Update `apps/web/vitest.config.ts` to exclude `src/**/*.integration.test.{ts,tsx}`, create `apps/web/vitest.integration.config.ts`, and add `"test:integration"` script in `apps/web/package.json`
- [x] T004 Inspect `.d.ts` definitions in `node_modules/better-auth` (`index`, `adapters/prisma`, `plugins`, `tanstack-start`, `react`, `api`) and `node_modules/@types/nodemailer` before implementing server/client auth modules (depends on T001)

---

## Phase 2: Foundational (Core Context, Pure Guards & SMTP Mailer)

**Purpose**: Establish shared pure utilities, optional `@oryxjs/core` `RequestContext.userId`, and strict SMTP delivery with unit test coverage before assembling Better Auth routes and UI.

**⚠️ CRITICAL**: Better Auth server assembly and routes depend on `email.ts`, `redirect.ts`, and `require-session.ts`.

- [x] T005 [P] Add optional `readonly userId?: string` to `RequestContext` and `runWithRequestContext` in `packages/core/src/context/request-context.ts`, and add Vitest coverage in `packages/core/src/index.test.ts`; rebuild `@oryxjs/core` (`pnpm --filter @oryxjs/core build`)
- [x] T006 [P] Write Vitest unit tests in `apps/web/src/lib/redirect.test.ts` covering safe paths, `//evil.com`, `https://`, `\r`/`\n`, and non-string fallbacks
- [x] T007 [P] Implement pure `sanitizeRedirectPath` in `apps/web/src/lib/redirect.ts` (depends on T006 test contract)
- [x] T008 [P] Write Vitest unit tests in `apps/web/src/lib/require-session.test.ts` covering null session redirect to `/login?redirect=...` and authenticated session passthrough
- [x] T009 [P] Implement pure `requireSession` in `apps/web/src/lib/require-session.ts` (depends on T008 test contract)
- [x] T010 [P] Write Vitest unit tests in `apps/web/src/server/email.test.ts` covering browser guard, HTML entity escaping (`&`, `"`, `'`, `<`, `>`), Mock SMTP transport, strict `NODE_ENV=production` error when SMTP incomplete, and `NODE_ENV=development` `webLogger` fallback (zero `console.log`)
- [x] T011 Implement server-only `escapeHtml`, `parseSmtpConfig`, and `sendMagicLinkEmail` in `apps/web/src/server/email.ts` (depends on T004, T010)

**Checkpoint**: Foundational pure guards, `@oryxjs/core` context extension, and SMTP mailer pass offline unit tests.

---

## Phase 3: User Story 1 - Better Auth Core, GitHub OAuth + Magic Link SMTP & Allowlist Interception (Priority: P1) 🎯 MVP

**Goal**: Mount Better Auth at `/api/auth/$` with PostgreSQL Prisma adapter, 7d/1d sessions, `AUTH_ALLOWED_EMAILS` dual interception, and graceful DB pool shutdown.

**Independent Test**: `pnpm --filter @oryxjs/web test:integration` executes `auth.integration.test.ts` against Docker `postgres:16-alpine` verifying allowlist interception (`sendMagicLink` + `databaseHooks`) and session persistence.

- [x] T012 [US1] Implement server-only lazy `getAuth()` and `createAuth()` in `apps/web/src/server/auth.ts` (`prismaAdapter(getDb(), { provider: "postgresql" })`, 7d/1d session, GitHub OAuth, `magicLink`, `tanstackStartCookies()` strictly last, `AUTH_ALLOWED_EMAILS` dual interception) (depends on T004, T011)
- [x] T013 [P] [US1] Create Better Auth catch-all API route in `apps/web/src/routes/api/auth/$.ts` mounting `GET` and `POST` via `getAuth().handler(request)` (depends on T012)
- [x] T014 [P] [US1] Wire `disconnectDb()` from `@oryxjs/storage` into `SIGINT`/`SIGTERM` graceful shutdown inside `apps/web/server/start.mjs`
- [x] T015 [US1] Write and run real PostgreSQL 16 integration tests in `apps/web/src/server/auth.integration.test.ts` verifying `AUTH_ALLOWED_EMAILS` blocking on `sendMagicLink` and `databaseHooks` (`user.create.before` / `session.create.before`) plus valid session creation against Docker `postgres:16-alpine` (depends on T012)

**Checkpoint**: US1 MVP is functional — `/api/auth/$` is mounted and Better Auth + allowlist hooks are verified against real PostgreSQL 16.

---

## Phase 4: User Story 2 - Route Guard (`/console`), Server Defense-in-Depth (`requireAuthUser`) & `GET /api/v1/me` (Priority: P2)

**Goal**: Protect `/console` via `beforeLoad`, expose `requireAuthUser()` and `GET /api/v1/me` returning `ApiResponse<MeResponseData>` (`401` when unauthenticated), and preserve all public routes.

**Independent Test**: Offline Vitest suite `-me.test.ts` verifies `401 UNAUTHORIZED` and `200` sanitized payload; `/console` redirects to `/login?redirect=/console` when unauthenticated.

### Tests for User Story 2

- [x] T016 [P] [US2] Write Vitest unit tests in `apps/web/src/routes/api/v1/-me.test.ts` verifying `GET /api/v1/me` returns HTTP `401` (`code: "UNAUTHORIZED"`, `x-trace-id`) when unauthenticated and HTTP `200` matching `meResponseDataSchema` when authenticated

### Implementation for User Story 2

- [x] T017 [P] [US2] Implement `getSession` TanStack Start server function in `apps/web/src/server/session.ts` reading request headers via `getRequest()` (depends on T012)
- [x] T018 [P] [US2] Implement server-only `requireAuthUser`, `AuthenticatedUser`, and `meResponseDataSchema` in `apps/web/src/server/require-auth.ts` throwing `OryxError("UNAUTHORIZED")` when signed out (depends on T012)
- [x] T019 [US2] Implement `GET /api/v1/me` in `apps/web/src/routes/api/v1/me.ts` using `withApiHandler` and `requireAuthUser` (depends on T016, T018); verify `-me.test.ts` passes
- [x] T020 [US2] Add `beforeLoad` authentication guard to `apps/web/src/routes/console.tsx` calling `getSession()` → `requireSession({ session, redirectTo: "/console" })` (depends on T009, T017)

**Checkpoint**: Protected `/console` route and `/api/v1/me` defense-in-depth are enforced and unit-tested.

---

## Phase 5: User Story 3 - Linear-Styled `/login` Page & `UserMenu` Integration (Priority: P3)

**Goal**: Deliver Linear dual-theme `/login` page (GitHub + Magic Link) and SSR-safe `UserMenu` integrated in `Navbar` and `ConsoleShell`.

**Independent Test**: Vitest SSR tests (`user-menu.test.tsx`, `-login.test.tsx`, plus existing `ui.test.tsx`, `index.test.tsx`, `-console.test.tsx`) pass with semantic tokens and zero single-theme hardcoding.

### Tests for User Story 3

- [x] T021 [P] [US3] Write Vitest unit tests in `apps/web/src/components/layout/user-menu.test.tsx` covering `isPending` skeleton, signed-out login link, signed-in user identity & sign-out button, and SSR rendering without `RouterProvider`
- [x] T022 [P] [US3] Write Vitest unit tests in `apps/web/src/routes/-login.test.tsx` covering GitHub OAuth CTA, Magic Link form, sent/error/forbidden states, and Linear dual-theme semantic tokens (zero `bg-neutral-950` / `text-white`)

### Implementation for User Story 3

- [x] T023 [P] [US3] Create browser Better Auth client in `apps/web/src/lib/auth-client.ts` exporting `authClient`, `signIn`, `signOut`, `useSession` (depends on T004)
- [x] T024 [US3] Create SSR-safe Linear `UserMenu` in `apps/web/src/components/layout/user-menu.tsx` (`isPending` skeleton, login link, user info + `signOut()` + `router.invalidate()`) (depends on T021, T023); integrate into `apps/web/src/components/layout/navbar.tsx` and `apps/web/src/components/layout/console-shell.tsx`
- [x] T025 [US3] Implement Linear dual-theme `/login` page in `apps/web/src/routes/login.tsx` (`validateSearch` + `sanitizeRedirectPath`, `beforeLoad` already-signed-in redirect, GitHub + Magic Link states) (depends on T007, T017, T022, T023)
- [x] T026 [US3] Verify `apps/web/src/routeTree.gen.ts` regenerates cleanly via `pnpm --filter @oryxjs/web build` and all unit tests (`user-menu.test.tsx`, `-login.test.tsx`, `ui.test.tsx`, `index.test.tsx`, `-console.test.tsx`) pass

**Checkpoint**: Complete `/login`, `/console`, `UserMenu`, and `/api/v1/me` flows pass offline unit suites and Vite SSR/client build.

---

## Phase 6: Polish, Gates, Browser Verification & DoD Closure

**Purpose**: Full-repo offline gates, real-PG integration test run, live local server & browser visual verification, 10-invariant audit, code review, and 6-evidence DoD report.

- [x] T027 Run 10-invariant grep self-audit + `/speckit-analyze` consistency verification against Constitution v2.0.0 and `docs/auth-and-database-design.md` Phase 2
- [x] T028 Run offline full-repo gates `env -u DATABASE_URL -u DIRECT_URL pnpm verify` (`biome check` → `typecheck` → `test` → `audit`) and `pnpm build`, plus real-PG `pnpm --filter @oryxjs/web test:integration` against Docker `postgres:16-alpine`
- [x] T029 Start local `@oryxjs/web` against Docker `postgres:16-alpine` and verify live HTTP behavior (`/console` 302 → `/login?redirect=%2Fconsole`, `/api/v1/me` `401`, `/`, `/health`, `/info`, `/api/v1/ping` `200`) plus built-in browser inspection across Dark/Light themes at `1440×900` and `390×844`
- [x] T030 Run code review via `open-code-review-delegate` across all Phase 2 files, fix any valid Critical/High/Medium findings (re-running gates if modified), populate `Validation Results` below, and present the 6-evidence DoD + 3-part Reviewer summary

---

## Dependencies & Execution Order

- **Phase 1 (Setup)**: Starts only after user confirms Soft Gate #1 (`apps/web` deps, `@oryxjs/core` optional `userId`, branch choice).
- **Phase 2 (Foundational)**: Depends on `T001` & `T004` (`.d.ts` inspection).
- **Phase 3 (US1 - P1 🎯 MVP)**: Depends on Phase 2 (`T011`).
- **Phase 4 (US2 - P2)**: Depends on Phase 2 (`T009`) & Phase 3 (`T012`).
- **Phase 5 (US3 - P3)**: Depends on Phase 1 (`T004`), Phase 2 (`T007`), and Phase 4 (`T017`).
- **Phase 6 (Polish & Gates)**: Depends on Phases 3–5 completion.

---

## Validation Results

- **全量门禁**：`env -u DATABASE_URL -u DIRECT_URL pnpm verify` — **PASS**（`biome check .` 141 文件 0 问题；`turbo run typecheck` 9/9 成功——已在 `turbo.json` 为 `@oryxjs/storage#{typecheck,test}` 配置 `dependsOn: ["build", "^build"]` 消除并发 `prisma generate` 竞态；`turbo run test` 全包通过；`pnpm audit --audit-level=high` 0 高危/严重漏洞——已将 `nodemailer` 升级至 `^10.0.13` / `10.6.7` 修复 3 项高危公告）。
- **全仓构建**：`env -u DATABASE_URL -u DIRECT_URL pnpm build` — **PASS**（`turbo run build` 7/7 成功）。
- **代码评审**：`ocr delegate preview --format json`（38 变更文件中 21 个可评审文件）+ `ocr delegate rule --format json` 与逐文件 `git diff` 核查，0 个 Critical/High/Medium 缺陷。
- **自动化验证（离线单元测试 / Mock，无数据库或 SMTP 依赖）**：
  - [x] `packages/core/src/index.test.ts`（3/3 通过：含可选 `userId` 上下文透传）
  - [x] `apps/web` 全量 13 个测试文件 / **43 个单元测试通过**（含 `redirect.test.ts` 3/3、`require-session.test.ts` 3/3、`email.test.ts` 6/6、`-me.test.ts` 2/2、`user-menu.test.tsx` 3/3、`-login.test.tsx` 2/2 及既有 `ui.test.tsx`、`index.test.tsx`、`-console.test.tsx`、`console-api.test.ts`、`theme.test.ts`、`cn.test.ts`）。
- **真实环境验收（Docker PostgreSQL 16 + 本地实跑与内置浏览器检查，与外部凭据严格分层）**：
  - [x] `pnpm --filter @oryxjs/web test:integration`（2/2 通过：`AUTH_ALLOWED_EMAILS` 在 `hooks.before` / `sendMagicLink` / `databaseHooks` 阻断未授权邮箱写 `Verification` 或建 `Session`，允许邮箱可完成验证建档）。
  - [x] 本地启动 `@oryxjs/web`（`http://127.0.0.1:3000` 连 Docker `postgres:16-alpine`）并经内置浏览器子代理核验：未登录访问 `/console` 跳 `/login?redirect=%2Fconsole`（不闪现控制台），`/login` 与 `/` 在 Dark / Light 主题及 `1440×900` / `390×844` 视口下对比度清晰、0 横向溢出、0 控制台错误；`GET /api/v1/me` 返回 `401 UNAUTHORIZED` + `x-trace-id`；`GET /health`、`/info`、`/api/v1/ping?echo=ok` 返回 `200`。
  - [ ] 真实 GitHub OAuth App 授权回调闭环（需外部 OAuth App 凭据）。
  - [ ] 真实 QQ / 163 SMTP 服务器下发魔法链接邮件与点击登录闭环（需外部 SMTP 授权码）。
