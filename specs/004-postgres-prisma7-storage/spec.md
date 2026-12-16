# Feature Specification: PostgreSQL + Prisma 7 Database Foundation (Phase 1)

**Feature Branch**: `main` _(pending dedicated feature branch per `docs/Contributing.md`, e.g., `feat/postgres-prisma7-storage`)_ | **Feature Dir**: `specs/004-postgres-prisma7-storage`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "请用 /oryxjs-feature-dev 承接 docs/auth-and-database-design.md 的 Phase 1（数据库底座）开发"

**Upstream Design & Governance References** _(link-by-reference — single source of truth; details are not duplicated here)_:

- Upstream Design Document: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) — specifically §1 (`G1`, `G5`, §1.2 Out of Scope), §2 (Monorepo Package Boundaries), §4.1–§4.3 (Prisma 7 Schema, Env Contracts, Allowlist Pure Functions), §5.2 (Server-Only Barrier, Connection Pool & Graceful Shutdown), §8 (`Q1`, `Q4`, `Q5`), §9 (`TBD-2`), §10.1 (Test Stratification), and §10.3 (Phase 1 Slice).
- Project Constitution: [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) (v2.0.0 — Principle III, IV, V, VI, VII & Architecture Constraints).
- Architecture Decision Record: [`docs/adr/0001-postgresql-prisma7-persistence.md`](../../docs/adr/0001-postgresql-prisma7-persistence.md).

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Prisma 7 PostgreSQL Schema, Explicit Migration Workflow & Client Lifecycle (`@oryxjs/storage`) (Priority: P1) 🎯 MVP

As a developer building `oryxjs`, I want `@oryxjs/storage` (`packages/storage`) to provide the PostgreSQL + Prisma 7 persistence foundation (`User`, `Session`, `Account`, `Verification` tables), explicit versioned SQL migrations, a `@prisma/adapter-pg` + `pg` runtime client factory with non-production `globalThis` caching, `disconnectDb()` graceful shutdown, and a server-only runtime barrier, while keeping zero dependencies on React, TanStack, or Better Auth, so that Phase 2 authentication and future Agent kernel persistence share one governed database layer.

**Why this priority**: Establishes the core Phase 1 database schema, explicit migration discipline, and runtime lifecycle required before Better Auth or any database-backed feature can be built.

**Independent Test**: Can be independently verified via offline `prisma generate` + TypeScript compilation/unit tests (`db.test.ts`, `env.test.ts` validating server-only guard, lazy client lifecycle, and `DATABASE_URL` Zod validation without touching a live DB) and via `prisma migrate deploy` against a local PostgreSQL instance.

**Acceptance Scenarios**:

1. **Given** a fresh repository checkout with dependencies installed and no `DATABASE_URL` or `DIRECT_URL` set, **When** running `prisma generate`, `typecheck`, `build`, and offline unit tests in `@oryxjs/storage`, **Then** the Prisma 7 ESM client generates cleanly and all build/typecheck/unit-test checks pass without connecting to PostgreSQL.
2. **Given** a valid PostgreSQL `DATABASE_URL`, **When** calling `getDb()` or `createPrismaClient()` on the server, **Then** a `@prisma/adapter-pg`-backed `PrismaClient` is created (and cached on `globalThis` when `NODE_ENV !== "production"`), and calling `disconnectDb()` cleanly releases connections and resets the cached instance.
3. **Given** a browser-like environment where `typeof window !== "undefined"`, **When** the `@oryxjs/storage` database runtime entrypoint is imported, **Then** it throws an explicit server-only error immediately before touching any credentials or driver.

---

### User Story 2 - Email Allowlist Pure Functions & Database URL Validation Contracts (Priority: P2)

As a platform operator and downstream `@oryxjs/web` integrator, I want `@oryxjs/storage` to export zero-external-dependency email allowlist helpers (`parseAllowedEmails`, `isEmailAllowed`) and a Zod-validated PostgreSQL connection string parser (`databaseUrlSchema`, `parseDatabaseUrl`), so that auth admission checks and startup configuration validation are deterministic, case-insensitive, and free from secret leakage.

**Why this priority**: Provides the domain-pure admission and env validation building blocks required by Phase 2 auth hooks and server startup, testable 100% offline with Vitest.

**Independent Test**: Can be independently verified with Vitest unit tests (`allowlist.test.ts`, `env.test.ts`) covering `undefined`/blank inputs, whitespace trimming, mixed-case email matching, missing `DATABASE_URL`, non-Postgres schemes, and ensuring error messages never leak raw connection credentials.

**Acceptance Scenarios**:

1. **Given** `AUTH_ALLOWED_EMAILS` is `undefined`, empty, or whitespace/commas only, **When** `parseAllowedEmails` is called, **Then** it returns `null` and `isEmailAllowed` returns `true` for any email.
2. **Given** `AUTH_ALLOWED_EMAILS=" Alice@Example.com , bob@oryx.dev , "`, **When** `isEmailAllowed` checks `"alice@example.com"` vs `"eve@example.com"`, **Then** it returns `true` for `"alice@example.com"` and `false` for `"eve@example.com"`.
3. **Given** a missing `DATABASE_URL` or non-PostgreSQL URL (e.g., `mysql://...` or `file:./dev.db`), **When** `parseDatabaseUrl` validates it, **Then** it throws an `OryxError` (`INTERNAL_ERROR`) whose message never contains the raw URL password or connection string.

---

### User Story 3 - Local Docker PostgreSQL Stack & Reproducible Database Integration Tests (Priority: P3)

As a contributor verifying schema migrations and relational constraints locally, I want `docker-compose.yml` to include a loopback-bound `postgres:16-alpine` service (without exposing `DIRECT_URL` to the `oryxjs` app container), `.env.example` and root `db:*` scripts to document and drive explicit migrations, and a dedicated Vitest integration test suite (`test:integration`) to verify real PostgreSQL CRUD, unique constraints, and cascade deletion, so that database behavior is proven against a real PostgreSQL engine rather than mocks alone.

**Why this priority**: Satisfies Constitution Principle VI (real environment verification separated from offline unit tests) and establishes reproducible local database onboarding for Phase 1–3.

**Independent Test**: Can be independently verified by starting `postgres` via Docker Compose, running `pnpm db:deploy`, and executing `pnpm --filter @oryxjs/storage test:integration` to observe migration, CRUD, unique constraint, and `onDelete: Cascade` assertions pass against PostgreSQL 16.

**Acceptance Scenarios**:

1. **Given** Docker Compose starts the `postgres` service, **When** `pnpm db:deploy` runs with `DIRECT_URL` pointing to `127.0.0.1:5432`, **Then** the committed SQL migration in `packages/storage/prisma/migrations/` creates `User`, `Session`, `Account`, and `Verification` cleanly and idempotently.
2. **Given** the migrated PostgreSQL database, **When** `pnpm --filter @oryxjs/storage test:integration` runs, **Then** records can be created and queried across all 4 models, duplicate `User.email` or `Session.token` values are rejected, and deleting a `User` cascades to `Session` and `Account` while leaving `Verification` unaffected.
3. **Given** `docker-compose.yml` is inspected, **When** checking the `oryxjs` application container environment, **Then** `DIRECT_URL` is NOT injected into the application container.

---

### Edge Cases

- **Offline CI (`pnpm verify` / `pnpm build`)**: CI (`repo-guard.yml`) runs `pnpm verify` and `pnpm build` without a PostgreSQL server or `DATABASE_URL`/`DIRECT_URL`. Offline unit tests (`pnpm test`) MUST pass without a live DB, while real-DB tests live in `test:integration`.
- **Fresh checkout with gitignored generated client**: `packages/storage/src/generated/` is excluded from git and Biome; `build`, `typecheck`, and `test` in `@oryxjs/storage` MUST ensure `prisma generate` runs beforehand when needed.
- **Unset `DIRECT_URL` during `prisma generate`**: `packages/storage/prisma.config.ts` MUST read `process.env.DIRECT_URL ?? ""` so `prisma generate` succeeds without requiring a live connection string.
- **Malformed `DATABASE_URL` secret safety**: Validation failures MUST report structured/sanitized reasons without echoing credentials (`postgresql://user:password@host...`) in thrown messages or logs.
- **Repeated `disconnectDb()` and re-creation**: Calling `disconnectDb()` when no singleton exists MUST be a safe no-op; calling it after `getDb()` MUST close both the `PrismaClient` and underlying `pg.Pool` (if applicable) and allow a subsequent `getDb()` call to initialize cleanly.
- **Zero Phase 2/3 leakage**: Phase 1 MUST NOT modify `apps/web`, `apps/cli`, `packages/{core,provider,memory,tool}`, `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/`, or `docs/Deployment.md`, and MUST NOT pre-create Agent kernel tables (`llm_calls`, `tool_invocations`, `AgentSession`).

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: `@oryxjs/storage` MUST configure Prisma 7 (`prisma-client` generator outputting ESM TypeScript for `runtime = "nodejs"` into `packages/storage/src/generated/prisma`) with `datasource db { provider = "postgresql" }` and zero hardcoded connection URLs in `schema.prisma`.
- **FR-002**: `packages/storage/prisma/schema.prisma` MUST define the exact 4 Better Auth models (`User`, `Session`, `Account`, `Verification`), including `cuid()` defaults, `User.email` and `Session.token` `@unique` constraints, `onDelete: Cascade` foreign keys on `Session.userId` and `Account.userId`, and indexes on `Session(userId)`, `Account(userId)`, and `Verification(identifier)` per `docs/auth-and-database-design.md` §4.1.
- **FR-003**: `packages/storage/prisma.config.ts` MUST configure `schema`, `migrations.path`, and `datasource.url` reading `process.env.DIRECT_URL ?? ""` so `prisma generate` works offline while `prisma migrate dev` / `prisma migrate deploy` require `DIRECT_URL`.
- **FR-004**: `packages/storage/prisma/migrations/` MUST contain the committed initial explicit SQL migration generated from `schema.prisma`, with zero runtime `db push` or container auto-migration logic.
- **FR-005**: `@oryxjs/storage` MUST implement `databaseUrlSchema` and `parseDatabaseUrl` using Zod v4, accepting only non-empty `postgresql://` or `postgres://` URLs and throwing `OryxError` (`code: "INTERNAL_ERROR"`) with sanitized messages on invalid/missing input.
- **FR-006**: `@oryxjs/storage` MUST implement `createPrismaClient`, lazy `getDb`, and `disconnectDb` using `@prisma/adapter-pg` and `pg`, caching the singleton on `globalThis` when `NODE_ENV !== "production"`, and enforcing a top-level `typeof window !== "undefined"` server-only guard.
- **FR-007**: `@oryxjs/storage` MUST implement pure functions `parseAllowedEmails(raw)` and `isEmailAllowed(email, allowed)` in a zero-external-dependency module supporting comma splitting, whitespace trimming, case-insensitive comparison, and `null` (allow-all) when unset or empty.
- **FR-008**: `packages/storage/src/index.ts` MUST preserve `STORAGE_PACKAGE_INFO` and export all Phase 1 public APIs and Prisma model types (`User`, `Session`, `Account`, `Verification`, `PrismaClient`, `Prisma`) cleanly under ESM `NodeNext` (`verbatimModuleSyntax: true`).
- **FR-009**: `@oryxjs/storage` MUST strictly depend only on `@oryxjs/core`, Prisma 7 runtime packages (`@prisma/client`, `@prisma/adapter-pg`, `pg`), and `zod` (plus dev/type tools), with zero dependencies on `react`, `react-dom`, `@tanstack/*`, or `better-auth`.
- **FR-010**: Root `package.json` and `packages/storage/package.json` MUST expose explicit migration/generation scripts (`db:generate`, `db:migrate`, `db:deploy`), and `packages/storage` `build` / `typecheck` / `test` scripts MUST generate the Prisma client beforehand so CI passes from a clean checkout.
- **FR-011**: `.gitignore` and `biome.json` MUST exclude `packages/storage/src/generated`, and `pnpm-workspace.yaml` `allowBuilds` MUST record only the minimal build-script packages observed during `pnpm install` (`TBD-2`).
- **FR-012**: Root `docker-compose.yml` MUST add a `postgres:16-alpine` service bound only to `127.0.0.1:${POSTGRES_PORT:-5432}:5432` with healthcheck and named volume, without injecting `DIRECT_URL` into the `oryxjs` application service; `.env.example` MUST document `DATABASE_URL`, `DIRECT_URL` (CLI-only note), and optional `POSTGRES_*` placeholders.
- **FR-013**: Phase 1 MUST include offline Vitest unit tests (`env.test.ts`, `allowlist.test.ts`, `db.test.ts`) run by `pnpm verify`, and separate PostgreSQL integration tests (`storage.integration.test.ts`) run by `pnpm --filter @oryxjs/storage test:integration`.

### Key Entities

- **User**: Primary authenticated identity (`id`, `name`, `email` unique, `emailVerified`, `image`, `createdAt`, `updatedAt`) owning `Session[]` and `Account[]`.
- **Session**: Database-backed login session (`id`, `expiresAt`, `token` unique, `ipAddress`, `userAgent`, `userId`, `createdAt`, `updatedAt`) cascading on `User` deletion.
- **Account**: Linked OAuth/credential account (`id`, `accountId`, `providerId`, tokens/expiries, `scope`, `password`, `userId`, `createdAt`, `updatedAt`) cascading on `User` deletion.
- **Verification**: Short-lived verification token (`id`, `identifier`, `value`, `expiresAt`, `createdAt`, `updatedAt`) indexed by `identifier`.
- **AllowedEmailSet**: Normalized `ReadonlySet<string> | null` parsed from `AUTH_ALLOWED_EMAILS`.
- **DatabaseConnectionConfig**: Validated PostgreSQL connection string contract (`DATABASE_URL` for runtime pool, `DIRECT_URL` for CLI migrations only).

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: `pnpm --filter @oryxjs/storage db:generate` succeeds offline without `DATABASE_URL` or `DIRECT_URL` set, producing ESM TypeScript types compiled cleanly by `tsc`.
- **SC-002**: `pnpm db:deploy` applies the initial committed SQL migration cleanly and idempotently against local Docker `postgres:16-alpine`, creating all 4 tables, indexes, and foreign-key cascades.
- **SC-003**: Offline unit tests (`env.test.ts`, `allowlist.test.ts`, `db.test.ts`) pass 100% under `pnpm verify` with zero database dependency.
- **SC-004**: Integration tests (`storage.integration.test.ts`) pass 100% against local Docker `postgres:16-alpine` via `pnpm --filter @oryxjs/storage test:integration`.
- **SC-005**: Full repository `pnpm verify` (`biome check` → `typecheck` → `test` → `audit`) and `pnpm build` pass with zero errors, zero skipped tests, and zero `@ts-ignore` / `as any` / `console.*` / reverse-dependency violations.
- **SC-006**: `apps/web`, `apps/cli`, `packages/{core,provider,memory,tool}`, `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/`, and `docs/Deployment.md` remain completely unmodified in Phase 1.

---

## Assumptions

- Constitution v2.0.0 ([`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)) and [`docs/adr/0001-postgresql-prisma7-persistence.md`](../../docs/adr/0001-postgresql-prisma7-persistence.md) govern this feature slice.
- Docker Engine / Docker Compose is available locally to run `postgres:16-alpine` for migration generation (`prisma migrate dev`) and `test:integration` verification.
- Exact `pnpm-workspace.yaml` `allowBuilds` entries (`TBD-2` in `docs/auth-and-database-design.md`) will be observed empirically when installing Prisma 7 packages after user approval.
