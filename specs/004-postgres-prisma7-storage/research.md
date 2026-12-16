# Phase 0 Research: PostgreSQL + Prisma 7 Database Foundation (Phase 1)

**Feature**: `specs/004-postgres-prisma7-storage` | **Date**: 2026-12-16  
**Upstream Design**: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) (§4.1–§4.3, §5.2, §8 Q1/Q4/Q5, §9 TBD-2, §10.1, §10.3)

---

## R1: Prisma 7 ESM + TypeScript `NodeNext` + Offline CI Build/Verify Order

- **Decision**: Configure `@oryxjs/storage` scripts so `build` (`prisma generate && tsc -p tsconfig.json`), `typecheck` (`prisma generate && tsc -p tsconfig.typecheck.json --noEmit`), and `test` (`prisma generate && vitest run --config vitest.config.ts`) always ensure `src/generated/prisma` exists before `tsc` or `vitest` runs. Keep `packages/storage/prisma.config.ts` reading `process.env.DIRECT_URL ?? ""` rather than Prisma's throwing `env()` helper.
- **Rationale**: `.github/workflows/repo-guard.yml` runs `pnpm install --frozen-lockfile` → `pnpm verify` → `pnpm build` in CI without PostgreSQL or `.env` secrets, and `packages/storage/src/generated` is gitignored per design decision `C4`. Running `prisma generate` offline with `process.env.DIRECT_URL ?? ""` allows TypeScript compilation and offline unit tests to pass from a clean checkout without requiring database credentials.
- **Alternatives Considered**:
  - Checking generated Prisma files into git: rejected due to large generated churn, Biome exclusion complexity, and mismatch with `C4`.
  - Using `prisma/config`'s `env("DIRECT_URL")`: rejected because `prisma generate` in CI has no `DIRECT_URL` and would throw.

---

## R2: Lazy Singleton, Non-Prod `globalThis` Cache, and Server-Only Barrier

- **Decision**: Enforce `if (typeof window !== "undefined") throw new Error(...)` at module top level in `packages/storage/src/db.ts`. Expose `createPrismaClient()`, lazy `getDb()`, and `disconnectDb()` rather than eagerly instantiating `PrismaClient` at module import time. Cache the `getDb()` singleton on `globalThis` when `process.env.NODE_ENV !== "production"`.
- **Rationale**:
  1. Importing `@oryxjs/storage` in unit tests (e.g., `allowlist.test.ts` or `STORAGE_PACKAGE_INFO` checks) or during downstream builds when `DATABASE_URL` is unset MUST NOT fail at module evaluation time.
  2. Lazy `getDb()` keeps the `globalThis` hot-reload connection-pool safeguard from `tanstack-app/src/server/db.ts` while enabling deterministic unit testing of missing/invalid `DATABASE_URL`, production vs non-production caching, and `disconnectDb()` cleanup.
  3. During Step 6 implementation (prior to writing `db.ts`), we MUST inspect `node_modules/@prisma/adapter-pg` and `packages/storage/src/generated/prisma/client.ts` `.d.ts` files to verify exact `PrismaPg` / `PrismaClient` constructor options and pool teardown behavior (`pg.Pool` vs `connectionString`).
- **Alternatives Considered**:
  - Eager `export const db = ...` at top level: rejected because importing `@oryxjs/storage` in environments without `DATABASE_URL` (such as unit tests or build-time route tree generation) would crash on import.

---

## R3: Offline Unit Tests vs Real-PostgreSQL Integration Tests

- **Decision**: Separate `packages/storage/vitest.config.ts` (`include: ["src/**/*.test.ts"]`, `exclude: ["src/**/*.integration.test.ts"]`) executed by `pnpm test` / `pnpm verify` from `packages/storage/vitest.integration.config.ts` (`include: ["src/**/*.integration.test.ts"]`) executed explicitly by `pnpm --filter @oryxjs/storage test:integration` against local Docker `postgres:16-alpine`. Split `tsconfig.json` (excludes `**/*.test.ts` from `dist/`) and `tsconfig.typecheck.json` (typechecks all `src/**/*.ts`).
- **Rationale**: Matches `packages/core` (`tsconfig.json` vs `tsconfig.typecheck.json`) and `tanstack-app` (`test` vs `test:integration`). Ensures `pnpm verify` runs deterministically without Docker/PostgreSQL in CI, while real SQL migrations, unique constraints, and `onDelete: Cascade` are verified against real PostgreSQL 16 via `test:integration`.
- **Alternatives Considered**:
  - Skipping DB tests dynamically inside `pnpm test`: rejected by Constitution Principle VI and `oryxjs-feature-dev` anti-cheat rule (never treat skipped DB assertions as full passes; separate `test:integration` explicitly).

---

## R4: `pnpm@11.5.2` `allowBuilds` & Generated Code Exclusions (`TBD-2`)

- **Decision**: Exclude `packages/storage/src/generated` in both `.gitignore` and `biome.json` (`files.includes`), mirroring existing exclusions like `!**/dist` and `!**/routeTree.gen.ts`. Leave `pnpm-workspace.yaml` `allowBuilds` updates (`TBD-2`) to be observed empirically when running `pnpm add` / `pnpm install` after user approval, permitting only the minimal necessary packages.
- **Rationale**: Prisma 7 generates ESM client files into `src/generated/prisma` that should not be formatted/linted by Biome or committed to git, and `pnpm@11.5.2` blocks native/lifecycle build scripts unless explicitly listed in `allowBuilds`.

---

## R5: Local Docker PostgreSQL Topology & Credential Separation

- **Decision**: Add `postgres` (`postgres:16-alpine`) to root `docker-compose.yml` bound strictly to `127.0.0.1:${POSTGRES_PORT:-5432}:5432` with `pg_isready` healthcheck and named volume `oryxjs-postgres-data`. Keep the existing `oryxjs` service runnable standalone without injecting `DIRECT_URL` into container runtime environment variables. Update `.env.example` with local development `DATABASE_URL` and CLI-only `DIRECT_URL` placeholders.
- **Rationale**: Aligns with `docs/auth-and-database-design.md` Q5 and `tanstack-app/docker-compose.yml`, keeps local host port bound to loopback (`127.0.0.1`), enforces `DIRECT_URL` isolation from application containers, and defers `Dockerfile` / production `.github/workflows/deploy.yml` updates strictly to Phase 3.
