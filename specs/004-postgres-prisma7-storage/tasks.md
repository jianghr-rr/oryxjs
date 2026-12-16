---

## description: "Actionable, dependency-ordered tasks for PostgreSQL + Prisma 7 Database Foundation (Phase 1)"

# Tasks: PostgreSQL + Prisma 7 Database Foundation (Phase 1)

**Input**: Design documents from `/specs/004-postgres-prisma7-storage/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/storage-public-api.md](./contracts/storage-public-api.md), [quickstart.md](./quickstart.md)  
**Upstream Reference**: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) (Phase 1)

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Maps task to User Story (`US1`, `US2`, `US3`) for traceability
- Exact file paths are specified in every task

---

## Phase 1: Setup (Dependencies, Workspace & Lint/Git Exclusions)

**Purpose**: Install approved Phase 1 dependencies, lock minimal `allowBuilds`, configure TypeScript/Vitest/Biome/Git exclusions, and expose `db:*` scripts.

- [x] T001 Install `@prisma/client`, `@prisma/adapter-pg`, `pg`, `zod` (`dependencies`) and `prisma`, `@types/pg`, `@types/node`, `dotenv` (`devDependencies`) in `packages/storage/package.json` and update `pnpm-lock.yaml` (requires user Soft Gate #1 confirmation)
- [x] T002 Observe `pnpm install` build-script output (`TBD-2`) and update `pnpm-workspace.yaml` `allowBuilds` strictly with the minimal required Prisma packages (if any)
- [x] T003 [P] Configure `packages/storage/package.json` scripts (`build`, `typecheck`, `test`, `test:integration`, `db:generate`, `db:migrate`, `db:deploy`) and root `package.json` passthrough scripts (`db:generate`, `db:migrate`, `db:deploy`)
- [x] T004 [P] Update `packages/storage/tsconfig.json` (exclude `**/*.test.ts` and `**/*.integration.test.ts` from `dist/` build) and create `packages/storage/tsconfig.typecheck.json` (`noEmit: true` across `src/**/*.ts`)
- [x] T005 [P] Create `packages/storage/vitest.config.ts` (unit suite excluding `*.integration.test.ts`) and `packages/storage/vitest.integration.config.ts` (real-PG integration suite)
- [x] T006 [P] Exclude `packages/storage/src/generated` in `.gitignore` and `biome.json` (`files.includes`)

---

## Phase 2: Foundational (Prisma 7 Schema, Config & Local Postgres)

**Purpose**: Establish the Prisma 7 PostgreSQL schema, CLI config, local Docker PostgreSQL service, and generate client `.d.ts` before writing TypeScript runtime code.

**⚠️ CRITICAL**: No User Story runtime implementation can begin until `prisma generate` succeeds and `.d.ts` API signatures are verified in `node_modules`.

- [x] T007 Create `packages/storage/prisma/schema.prisma` with Prisma 7 `prisma-client` ESM generator (`output = "../src/generated/prisma"`, `moduleFormat = "esm"`, `runtime = "nodejs"`), `datasource db { provider = "postgresql" }`, and the 4 core models (`User`, `Session`, `Account`, `Verification`) with exact fields, `@unique` constraints, `onDelete: Cascade` relations, and indexes per `data-model.md`
- [x] T008 [P] Create `packages/storage/prisma.config.ts` configuring `schema`, `migrations.path`, and `datasource.url` via `process.env.DIRECT_URL ?? ""`
- [x] T009 [P] Update root `docker-compose.yml` to add `postgres` (`postgres:16-alpine`, `127.0.0.1:${POSTGRES_PORT:-5432}:5432`, `pg_isready` healthcheck, named volume `oryxjs-postgres-data`, zero `DIRECT_URL` passed to `oryxjs` app container) and update `.env.example` with local `DATABASE_URL`, CLI-only `DIRECT_URL`, and `POSTGRES_*` placeholders
- [x] T010 Run `pnpm --filter @oryxjs/storage db:generate` offline (no DB env vars) and inspect `.d.ts` definitions in `node_modules/@prisma/adapter-pg` and `packages/storage/src/generated/prisma/` before writing `db.ts`

**Checkpoint**: Prisma 7 ESM client generates cleanly offline and real `.d.ts` signatures are verified.

---

## Phase 3: User Story 1 - Prisma 7 PostgreSQL Schema, Explicit Migration Workflow & Client Lifecycle (Priority: P1) 🎯 MVP

**Goal**: Deliver `parseDatabaseUrl`, `createPrismaClient`, lazy `getDb`, `disconnectDb` with browser-import barrier and non-production `globalThis` caching, plus the committed initial SQL migration verified via `prisma migrate deploy`.

**Independent Test**: Offline Vitest unit tests (`env.test.ts`, `db.test.ts`) pass without PostgreSQL, and `pnpm db:deploy` creates all 4 tables idempotently on local Docker `postgres:16-alpine`.

### Tests for User Story 1 (Written before/alongside implementation)

- [x] T011 [P] [US1] Write Vitest unit tests in `packages/storage/src/env.test.ts` covering valid `postgresql://`/`postgres://` URLs, missing `DATABASE_URL`, invalid schemes (`mysql://`, `file:`), malformed URLs, and verifying thrown `OryxError` messages never leak raw credentials
- [x] T012 [P] [US1] Write Vitest unit tests in `packages/storage/src/db.test.ts` covering top-level `typeof window !== "undefined"` server-only error guard, missing/invalid `DATABASE_URL` rejection, lazy `getDb()` singleton caching on `globalThis` in non-production vs non-caching in `production`, and `disconnectDb()` cleanup & no-op safety

### Implementation for User Story 1

- [x] T013 [P] [US1] Implement `databaseUrlSchema` and `parseDatabaseUrl` in `packages/storage/src/env.ts` using Zod v4 and `@oryxjs/core` `OryxError` (`code: "INTERNAL_ERROR"`) with sanitized messages
- [x] T014 [US1] Implement `createPrismaClient`, lazy `getDb`, and `disconnectDb` in `packages/storage/src/db.ts` using `@prisma/adapter-pg` and `pg`, top-level `window` guard, and non-production `globalThis` caching (depends on T010, T013); verify `env.test.ts` and `db.test.ts` pass
- [x] T015 [US1] Start local `postgres` via `docker compose up -d postgres`, generate and commit the initial explicit SQL migration under `packages/storage/prisma/migrations/` via `prisma migrate dev --name init`, and verify idempotent re-run of `pnpm db:deploy`

**Checkpoint**: US1 MVP is functional — initial SQL migration is committed and client lifecycle unit tests pass offline.

---

## Phase 4: User Story 2 - Email Allowlist Pure Functions & Package Exports (Priority: P2)

**Goal**: Deliver zero-external-dependency email allowlist helpers (`parseAllowedEmails`, `isEmailAllowed`) and complete ESM public exports from `@oryxjs/storage`.

**Independent Test**: `allowlist.test.ts` passes offline under Vitest, and `@oryxjs/storage` builds and typechecks cleanly with `STORAGE_PACKAGE_INFO` and all Phase 1 exports intact.

### Tests for User Story 2

- [x] T016 [P] [US2] Write Vitest unit tests in `packages/storage/src/allowlist.test.ts` covering `undefined`, empty string, whitespace/comma-only input returning `null` (allow-all), trimming, case-insensitive matching, and explicit allow/deny outcomes

### Implementation for User Story 2

- [x] T017 [P] [US2] Implement zero-external-dependency pure functions `parseAllowedEmails` and `isEmailAllowed` in `packages/storage/src/allowlist.ts`; verify `allowlist.test.ts` passes
- [x] T018 [US2] Update `packages/storage/src/index.ts` preserving `STORAGE_PACKAGE_INFO` and exporting `env`, `allowlist`, `db` APIs plus `export type` Prisma model types (`Account`, `Prisma`, `PrismaClient`, `Session`, `User`, `Verification`) (depends on T013, T014, T017)

**Checkpoint**: Offline `pnpm --filter @oryxjs/storage typecheck`, `test`, and `build` all pass cleanly.

---

## Phase 5: User Story 3 - Real PostgreSQL Integration Test Suite (Priority: P3)

**Goal**: Prove schema constraints, CRUD operations, unique keys, and `onDelete: Cascade` behavior against a real PostgreSQL 16 engine via `test:integration`.

**Independent Test**: `pnpm --filter @oryxjs/storage test:integration` executes against Docker `postgres:16-alpine` and passes all assertions without mocks.

- [x] T019 [US3] Write real-PostgreSQL integration test suite in `packages/storage/src/storage.integration.test.ts` covering `User`/`Session`/`Account`/`Verification` create/read, unique `User.email` and `Session.token` rejection, `User` deletion cascading to `Session` & `Account` while keeping `Verification` independent, and `disconnectDb()` teardown (depends on T015, T018)
- [x] T020 [US3] Run `pnpm --filter @oryxjs/storage test:integration` against migrated local Docker `postgres:16-alpine` and verify all integration assertions pass

**Checkpoint**: All 3 user stories are implemented and verified across offline unit tests and real PostgreSQL 16 integration tests.

---

## Phase 6: Polish, Gates & DoD Closure

**Purpose**: Cross-artifact verification, full-repo engineering gates, 10-invariant self-audit, code review, and 6-evidence DoD report.

- [x] T021 Run `/speckit-analyze` consistency verification across `spec.md`, `plan.md`, `tasks.md`, and implemented files
- [x] T022 Run 10-invariant grep self-audit (verify zero `shell: true`, bare `console.*`, `@ts-ignore`, `as any`, `react`/`@tanstack`/`better-auth` imports in `packages/*`, `.skip`/`.only`, or `.oryxos` identifiers)
- [x] T023 Run full repository gates `pnpm verify` (`biome check` → `typecheck` → `test` → `audit`) and `pnpm build` (with no DB env vars to verify CI parity), plus package-level `@oryxjs/storage` checks
- [x] T024 Run code review via `open-code-review-delegate` (or file-by-file `git diff` review against Constitution v2.0.0 and `docs/auth-and-database-design.md` Phase 1) and resolve any Critical/High/Medium findings (re-running `pnpm verify` & `pnpm build` if code changes)
- [x] T025 Update `Validation Results` below in `specs/004-postgres-prisma7-storage/tasks.md` and present the 6-evidence DoD & 3-part Reviewer summary

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Starts only after user confirms Soft Gate #1 (new dependencies + `allowBuilds` + branch state).
- **Phase 2 (Foundational)**: Depends on Phase 1 completion — BLOCKS all user stories (`prisma generate` + `.d.ts` inspection required before TypeScript runtime code).
- **Phase 3 (US1 - P1 🎯 MVP)**: Depends on Phase 2 (`T010`).
- **Phase 4 (US2 - P2)**: `allowlist.ts` (`T016`–`T017`) can run in parallel with US1 once Phase 2 finishes; `index.ts` (`T018`) depends on US1 (`T013`, `T014`) and `T017`.
- **Phase 5 (US3 - P3)**: Depends on `T015` (migrated Docker Postgres) and `T018` (package exports).
- **Phase 6 (Polish & Gates)**: Depends on Phases 3–5 completion.

### Parallel Opportunities

- Phase 1: `T003`, `T004`, `T005`, `T006` can run in parallel after `T001`–`T002`.
- Phase 2: `T008` and `T009` can run in parallel with `T007`.
- Phase 3 & 4: `T011`, `T012`, `T013`, `T016`, `T017` can run in parallel after `T010` before `T014`/`T018`.

---

## Implementation Strategy

1. **MVP First**: Complete Phases 1–3 (`T001`–`T015`) to lock Prisma 7 schema, initial SQL migration, env validation, and client lifecycle.
2. **Incremental Pure Helpers & Exports**: Complete Phase 4 (`T016`–`T018`) for `AUTH_ALLOWED_EMAILS` helpers and clean ESM exports.
3. **Real Engine Validation & Full Gates**: Complete Phase 5 (`T019`–`T020`) against Docker `postgres:16-alpine` and Phase 6 (`T021`–`T025`) to achieve full 6-evidence DoD closure.

---

## Validation Results

- **全量门禁**：`env -u DATABASE_URL -u DIRECT_URL pnpm verify` — **PASS**（`biome check .` 检查 114 文件 0 问题；`turbo run typecheck` 8/8 成功；`turbo run test` 8/8 成功；`pnpm audit --audit-level=high` 0 高危/严重漏洞——已于 `pnpm-workspace.yaml` 为 `@prisma/config>effect` 配置 `^3.22.1` 覆盖修复 `GHSA-7589-6fvf-x4pw` 并锁定至 `effect@3.22.6`）。
- **全仓构建**：`env -u DATABASE_URL -u DIRECT_URL pnpm build` — **PASS**（`turbo run build` 7/7 成功）。
- **代码评审**：`ocr delegate preview --format json` + `ocr delegate rule --format json` 覆盖全部 18 个可评审 Phase 1 文件及增量测试/锁文件/文档，`git diff` 逐文件核查无 Critical/High/Medium 缺陷。
- **自动化验证（离线单元测试 / Mock，不依赖真实数据库）**：
  - [x] `packages/storage/src/allowlist.test.ts`（2/2 通过：`parseAllowedEmails` / `isEmailAllowed` 空值放行、去空白与大小写不敏感匹配）
  - [x] `packages/storage/src/env.test.ts`（3/3 通过：`parseDatabaseUrl` 协议校验、错误处理与密钥脱敏不回显）
  - [x] `packages/storage/src/db.test.ts`（4/4 通过：`globalThis.window` 浏览器拦截、错误 URL 拒绝、`globalThis` 开发缓存 vs 生产隔离、`disconnectDb()` 清理）
- **真实环境验收（Docker `postgres:16-alpine`，与离线单测严格分层）**：
  - [x] `docker compose up -d postgres` + `prisma migrate dev --name init` 生成初始迁移 `packages/storage/prisma/migrations/20261216021510_init/migration.sql`，随后 `pnpm db:deploy` 幂等复检通过（`1 migration found`, `No pending migrations to apply`）。
  - [x] `pnpm --filter @oryxjs/storage test:integration`（4/4 通过：四表 CRUD 与默认约束、`User.email`/`Session.token` 唯一索引、`User` 删除级联清理 `Session` 与 `Account` 且保留 `Verification`、`disconnectDb()` 后重连查询）。
  - [ ] 外部托管 PostgreSQL（如 Supabase）生产 `DATABASE_URL` / `DIRECT_URL` 联调与 Better Auth 登录接入（属 Phase 2 / Phase 3 范围，不在 Phase 1 范围）。
