# Implementation Plan: PostgreSQL + Prisma 7 Database Foundation (Phase 1)

**Branch**: `main` _(pending dedicated feature branch per `docs/Contributing.md`, e.g., `feat/postgres-prisma7-storage`)_ | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from [`specs/004-postgres-prisma7-storage/spec.md`](./spec.md) and upstream design [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) (Phase 1, `G1`, `G5`, `Q1`, `Q4`, `Q5`, `TBD-2`).

## Summary

Phase 1 delivers the **PostgreSQL + Prisma 7 (`@prisma/adapter-pg` + `pg`)** database foundation in `@oryxjs/storage` (`packages/storage`), local Docker Compose PostgreSQL 16 orchestration, explicit migration workflow, pure domain/env helpers, and dual-layer Vitest coverage:

1. **Prisma 7 Schema & Explicit Migrations (`packages/storage/prisma/`)**: Define `User`, `Session`, `Account`, and `Verification` with Prisma 7 ESM `prisma-client` generator (`runtime = "nodejs"`, `output = "../src/generated/prisma"`), configure `prisma.config.ts` reading `process.env.DIRECT_URL ?? ""`, and commit the initial SQL migration under `prisma/migrations/`.
2. **Runtime Client & Pure Helpers (`packages/storage/src/`)**: Implement `parseDatabaseUrl` (`env.ts`, Zod v4, sanitized `OryxError`), `parseAllowedEmails` / `isEmailAllowed` (`allowlist.ts`, zero external deps), and `createPrismaClient` / lazy `getDb` / `disconnectDb` (`db.ts`, top-level `typeof window !== "undefined"` guard, non-production `globalThis` cache), re-exporting Prisma model types cleanly from `index.ts`.
3. **Docker Compose & Scripts**: Add `postgres:16-alpine` to `docker-compose.yml` (bound to `127.0.0.1`, zero `DIRECT_URL` on app container), document env placeholders in `.env.example`, exclude `packages/storage/src/generated` in `.gitignore` & `biome.json`, and wire `db:generate` / `db:migrate` / `db:deploy` scripts.
4. **Stratified Testing**: Run offline unit tests (`env.test.ts`, `allowlist.test.ts`, `db.test.ts`) inside `pnpm verify`, and isolate real PostgreSQL 16 integration tests (`storage.integration.test.ts`) under `test:integration`.

## Technical Context

**Language/Version**: TypeScript (`typescript@^7.0.2`), ESM (`"type": "module"`, `NodeNext`), Node.js `>= 22.13` (local `v24.4.1`).  
**Primary Dependencies**: Existing `@oryxjs/core` (`workspace:*`), plus new Phase 1 packages in `@oryxjs/storage` (awaiting user Soft Gate #1 approval): `@prisma/client@7.8.0`, `@prisma/adapter-pg@7.8.0`, `pg@^8.21.0`, `zod@^4.6.7`, and dev/types `prisma@^7.8.0`, `@types/pg@^8.20.0`, `@types/node@^26.6.7`, `dotenv@^16.4.5`.  
**Storage**: PostgreSQL 16 (`postgres:16-alpine` via Docker Compose locally; external managed PG in production) + Prisma 7 explicit SQL migrations; `.oryxjs/` workspace filesystem untouched.  
**Testing**: Vitest (`^5.1.1`) split into offline unit suite (`vitest.config.ts`) and real-PG integration suite (`vitest.integration.config.ts`), plus Biome (`^2.6.9`), `tsc --noEmit`, `pnpm verify`, and `pnpm build`.  
**Target Platform**: Node.js server runtime (`packages/storage`); zero Browser/Edge runtime target.  
**Project Type**: Monorepo internal library package (`@oryxjs/storage`) + root Docker Compose / script wiring.  
**Constraints**: `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`, Biome `noConsole: "error"` & `noExplicitAny: "error"`, zero React/TanStack/Better Auth dependencies in `@oryxjs/storage`, zero runtime `db push` or container auto-migration, zero `DIRECT_URL` inside app container.  
**Scale/Scope**: Strictly Phase 1 (`packages/storage` + root `package.json`, `pnpm-workspace.yaml`, `biome.json`, `.gitignore`, `docker-compose.yml`, `.env.example`); zero changes to `apps/web`, `apps/cli`, `packages/{core,provider,memory,tool}`, `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/`, or `docs/Deployment.md`.

## Constitution Check

_GATE: Checked against `.specify/memory/constitution.md` (v2.0.0) and `docs/adr/0001-postgresql-prisma7-persistence.md`._

| Principle                               | Applicability & Compliance                                                                                                                                                                                                | Status |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| **I. 单机内核优先（YAGNI）**            | Delivers only the 4 Better Auth core tables and persistence primitives needed next; zero premature multi-tenant, RBAC, or unscheduled Agent kernel tables.                                                                | PASS   |
| **II. ReAct 与工具执行自控**            | Zero changes to `packages/{core,provider,memory,tool}` or ReAct loop.                                                                                                                                                     | PASS   |
| **III. 能力职责分离，契约与接口优先**   | Keeps PostgreSQL/Prisma 7 encapsulated inside `@oryxjs/storage`; depends only on `@oryxjs/core`, Prisma runtime, `pg`, and `zod`; zero dependencies on React, TanStack, or Better Auth; zero circular dependencies.       | PASS   |
| **IV. 工具操作受控，安全与密钥零容忍**  | `parseDatabaseUrl` validates via Zod v4 without leaking connection credentials; `db.ts` enforces browser import barrier; `.env` remains gitignored; `DIRECT_URL` excluded from app container.                             | PASS   |
| **V. 分阶段落实审计，持久化结果可恢复** | Strictly follows Constitution v2.0.0: PostgreSQL + Prisma 7 explicit SQL migrations in `packages/storage/prisma/migrations/`, applied only via explicit `prisma migrate deploy` (no `db push` or container auto-migrate). | PASS   |
| **VI. 每个用户故事都可演示、可检查**    | Separates offline Vitest unit tests (`pnpm verify`) from real PostgreSQL 16 `prisma migrate deploy` + `test:integration` assertions.                                                                                      | PASS   |
| **VII. 规格、方案、任务与实现保持一致** | `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`, and `tasks.md` link directly to `docs/auth-and-database-design.md` Phase 1.                                                          | PASS   |

## Five Required Implementation Details (`/oryxjs-feature-dev` Step 4)

### 1. 技术栈与约束

- **Runtime & Module System**: Node.js `>= 22.13`, ESM (`"type": "module"`), `tsconfig.base.json` (`strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`, `moduleResolution: "NodeNext"` — relative imports use `.js`).
- **ORM & Driver**: Prisma 7 (`prisma-client` ESM generator, `runtime = "nodejs"`) + `@prisma/adapter-pg` + `pg`, explicit SQL migrations under `packages/storage/prisma/migrations/`.
- **Validation & Lint**: Zod v4 (`^4.6.7`) for `DATABASE_URL` validation; Biome (`noConsole: "error"`, `noExplicitAny: "error"`, generated client excluded in `biome.json`); Vitest (`^5.1.1`) for unit & integration suites.

### 2. Monorepo 包落位与文件清单

- **Dependency Direction Check**: `@oryxjs/storage` → `@oryxjs/core` (acyclic; zero `react` / `@tanstack/*` / `better-auth` imports). `apps/web`, `apps/cli`, `packages/{core,provider,memory,tool}` have **0 changes**.

| Action     | Path                                               | Purpose                                                                                                |
| ---------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `[MODIFY]` | `packages/storage/package.json`                    | Add Prisma 7 / `pg` / `zod` deps and `db:*`, `build`, `typecheck`, `test`, `test:integration` scripts  |
| `[MODIFY]` | `packages/storage/tsconfig.json`                   | Exclude `src/**/*.test.ts` and `src/**/*.integration.test.ts` from `dist/` build                       |
| `[NEW]`    | `packages/storage/tsconfig.typecheck.json`         | Strict `noEmit` typecheck covering all `src/**/*.ts` including tests                                   |
| `[NEW]`    | `packages/storage/vitest.config.ts`                | Offline unit test config (`src/**/*.test.ts`, excluding `*.integration.test.ts`)                       |
| `[NEW]`    | `packages/storage/vitest.integration.config.ts`    | Real PostgreSQL integration test config (`src/**/*.integration.test.ts`)                               |
| `[NEW]`    | `packages/storage/prisma.config.ts`                | Prisma 7 CLI config reading `process.env.DIRECT_URL ?? ""`                                             |
| `[NEW]`    | `packages/storage/prisma/schema.prisma`            | Prisma 7 `prisma-client` ESM generator + `User`, `Session`, `Account`, `Verification` models           |
| `[NEW]`    | `packages/storage/prisma/migrations/*`             | Committed initial explicit SQL migration (`migration_lock.toml` + `0001_init/migration.sql`)           |
| `[NEW]`    | `packages/storage/src/env.ts`                      | `databaseUrlSchema` and `parseDatabaseUrl` (Zod v4 + sanitized `OryxError`)                            |
| `[NEW]`    | `packages/storage/src/env.test.ts`                 | Offline unit tests for `parseDatabaseUrl` (valid, missing, non-PG, secret redaction)                   |
| `[NEW]`    | `packages/storage/src/allowlist.ts`                | Pure functions `parseAllowedEmails` & `isEmailAllowed` (zero external deps)                            |
| `[NEW]`    | `packages/storage/src/allowlist.test.ts`           | Offline unit tests for allowlist normalization, case-insensitivity, and empty semantics                |
| `[NEW]`    | `packages/storage/src/db.ts`                       | Server-only guard, `createPrismaClient`, lazy `getDb` with non-prod `globalThis` cache, `disconnectDb` |
| `[NEW]`    | `packages/storage/src/db.test.ts`                  | Offline unit tests for browser guard, missing/bad URL error, dev vs prod caching, `disconnectDb`       |
| `[NEW]`    | `packages/storage/src/storage.integration.test.ts` | Real PostgreSQL integration suite (CRUD, unique constraints, `onDelete: Cascade`, `disconnectDb`)      |
| `[MODIFY]` | `packages/storage/src/index.ts`                    | Preserve `STORAGE_PACKAGE_INFO` and export Phase 1 public APIs & Prisma model types                    |
| `[MODIFY]` | `package.json`                                     | Add root `db:generate`, `db:migrate`, `db:deploy` passthrough scripts                                  |
| `[MODIFY]` | `pnpm-workspace.yaml`                              | Update `allowBuilds` only if observed necessary during `pnpm install` (`TBD-2`)                        |
| `[MODIFY]` | `pnpm-lock.yaml`                                   | Lockfile updated by `pnpm install`                                                                     |
| `[MODIFY]` | `biome.json`                                       | Add `"!packages/storage/src/generated"` to `files.includes`                                            |
| `[MODIFY]` | `.gitignore`                                       | Ignore `packages/storage/src/generated/`                                                               |
| `[MODIFY]` | `docker-compose.yml`                               | Add `postgres:16-alpine` service (`127.0.0.1` binding, healthcheck, volume, no app `DIRECT_URL`)       |
| `[MODIFY]` | `.env.example`                                     | Document `DATABASE_URL`, CLI-only `DIRECT_URL`, and local `POSTGRES_*` variables                       |

### 3. 10 条全局不变量防线

| Invariant                     | Phase 1 Guardrail                                                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. ReAct 自控**             | Not touched.                                                                                                                                                   |
| **2. Provider 显式映射**      | Not touched.                                                                                                                                                   |
| **3. Monorepo 包边界**        | Strictly contained in `@oryxjs/storage` + root config; zero imports of `react`, `@tanstack/*`, or `better-auth`.                                               |
| **4. Sandbox 与防注入**       | Parameterized Prisma queries only; zero raw SQL string concatenation or `shell: true`.                                                                         |
| **5. 密钥零泄漏**             | `parseDatabaseUrl` never echoes raw connection strings; `DIRECT_URL` excluded from app container; `.env` remains gitignored.                                   |
| **6. 审计与显式迁移**         | Explicit Prisma 7 SQL migrations in `packages/storage/prisma/migrations/`; zero runtime `db push` or container auto-migrate.                                   |
| **7. 异步卫生与取消**         | `disconnectDb()` awaits `$disconnect()` cleanly; zero floating promises.                                                                                       |
| **8. TS 严格性与 ESM + Zod**  | `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`; `.js` relative ESM imports; Zod v4 validates `DATABASE_URL`; zero `any`/`@ts-ignore`.            |
| **9. 结构化日志与 HTTP 信封** | Zero `console.*`; `parseDatabaseUrl` throws `OryxError`.                                                                                                       |
| **10. 验收分层与反作弊**      | Offline unit tests (`pnpm verify`) strictly separated from real PostgreSQL integration tests (`test:integration`); zero `.skip`/`.only` or relaxed assertions. |

### 4. 测试与验收分层

- **Automated Offline Verification (`pnpm verify` + `pnpm build`)**:
  - `packages/storage/src/env.test.ts`: `parseDatabaseUrl` accepts `postgresql://` / `postgres://`, rejects empty / wrong scheme / invalid URLs without echoing secrets.
  - `packages/storage/src/allowlist.test.ts`: `parseAllowedEmails` & `isEmailAllowed` cover `undefined`, blank, comma-only, whitespace, mixed-case, and denial cases.
  - `packages/storage/src/db.test.ts`: server-only `window` check, `getDb()` singleton & non-prod `globalThis` caching vs prod isolation, `disconnectDb()` cleanup.
  - Full `pnpm verify` (`biome check` → `typecheck` → `test` → `audit`) and `pnpm build` pass without a database.
- **Real PostgreSQL 16 Verification (Docker Compose — Explicitly Separate)**:
  - `docker compose up -d postgres` + `pnpm db:deploy` applies committed initial migration cleanly and idempotently.
  - `pnpm --filter @oryxjs/storage test:integration` verifies CRUD across `User`/`Session`/`Account`/`Verification`, unique constraints, `onDelete: Cascade`, and `disconnectDb()`.

### 5. 新增依赖与原生构建说明（Soft Gate #1 — Awaiting User Confirmation）

- **`packages/storage` `dependencies`**:
  - `@prisma/client` (`7.8.0`)
  - `@prisma/adapter-pg` (`7.8.0`)
  - `pg` (`^8.21.0`)
  - `zod` (`^4.6.7`)
- **`packages/storage` `devDependencies`**:
  - `prisma` (`^7.8.0`)
  - `@types/pg` (`^8.20.0`)
  - `@types/node` (`^26.6.7`)
  - `dotenv` (`^16.4.5`)
- **`pnpm-workspace.yaml` `allowBuilds` (`TBD-2`)**:
  - Under `pnpm@11.5.2`, `allowBuilds` currently permits only `esbuild: true`. After user approval, run `pnpm install` and update `allowBuilds` strictly with the minimal package list (if any) required by Prisma 7 build scripts.

## Project Structure

### Documentation (this feature)

```text
specs/004-postgres-prisma7-storage/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── tasks.md
├── checklists/
│   └── requirements.md
└── contracts/
    └── storage-public-api.md
```

### Source Code (repository root)

```text
packages/storage/
├── prisma/
│   ├── schema.prisma
│   └── migrations/
│       ├── migration_lock.toml
│       └── <timestamp>_init/migration.sql
├── prisma.config.ts
├── package.json
├── tsconfig.json
├── tsconfig.typecheck.json
├── vitest.config.ts
├── vitest.integration.config.ts
└── src/
    ├── generated/prisma/   (gitignored & Biome-ignored)
    ├── allowlist.ts
    ├── allowlist.test.ts
    ├── env.ts
    ├── env.test.ts
    ├── db.ts
    ├── db.test.ts
    ├── storage.integration.test.ts
    └── index.ts
```

**Structure Decision**: Phase 1 isolates all schema, migration, client lifecycle, env validation, and email allowlist helpers inside `packages/storage` (`@oryxjs/storage`), paired with root `docker-compose.yml`, `.env.example`, `package.json`, `pnpm-workspace.yaml`, `biome.json`, and `.gitignore` wiring.

## Complexity Tracking

No Constitution violations; table intentionally omitted.
