# Public Contracts: `@oryxjs/storage` (Phase 1)

**Feature**: `specs/004-postgres-prisma7-storage` | **Package**: `packages/storage` (`@oryxjs/storage`)

---

## 1. TypeScript Public API (`packages/storage/src/index.ts`)

### 1.1 Existing Package Metadata (Preserved)

- `STORAGE_PACKAGE_INFO: AppInfo` (`{ name: "@oryxjs/storage", version: "0.1.0" }`)

### 1.2 Environment Validation (`packages/storage/src/env.ts`)

- `databaseUrlSchema`: Zod v4 schema validating a non-empty PostgreSQL URL (`postgresql://` or `postgres://`) and parseable `new URL(...)`.
- `parseDatabaseUrl(raw: string | undefined): string`: Validates `raw` against `databaseUrlSchema`. On failure, throws `OryxError` (`code: "INTERNAL_ERROR"`) with a sanitized message that **never** includes the raw input or embedded credentials.

### 1.3 Email Allowlist Pure Functions (`packages/storage/src/allowlist.ts`)

- `parseAllowedEmails(raw: string | undefined): ReadonlySet<string> | null`
  - Zero external dependencies.
  - Returns `null` if `raw` is `undefined`, blank, or contains only whitespace/commas.
  - Otherwise returns a `ReadonlySet<string>` of trimmed, lowercased email strings.
- `isEmailAllowed(email: string, allowed: ReadonlySet<string> | null): boolean`
  - Returns `true` when `allowed === null`.
  - Otherwise checks `allowed.has(email.trim().toLowerCase())`.

### 1.4 Database Client & Lifecycle (`packages/storage/src/db.ts`)

- **Top-level runtime barrier**: Throws immediately if `typeof window !== "undefined"`.
- `CreatePrismaClientOptions`:
  - `connectionString?: string` (defaults to `process.env.DATABASE_URL` validated via `parseDatabaseUrl`)
  - `nodeEnv?: string` (defaults to `process.env.NODE_ENV`)
- `createPrismaClient(options?: CreatePrismaClientOptions): PrismaClient`:
  - Validates connection string via `parseDatabaseUrl`.
  - Creates `@prisma/adapter-pg` (`PrismaPg`) + `PrismaClient` (non-production logs `error` + `warn`; production logs `error` only; exact `PrismaPg` / `PrismaClient` constructor options verified against `.d.ts` before implementation).
- `getDb(options?: CreatePrismaClientOptions): PrismaClient`:
  - Lazily returns a singleton `PrismaClient`.
  - When `(options?.nodeEnv ?? process.env.NODE_ENV) !== "production"`, caches the instance on `globalThis` across HMR reloads.
- `disconnectDb(): Promise<void>`:
  - Gracefully disconnects the active singleton (`$disconnect()`) and clears module/global references; safe no-op when uninitialized.

### 1.5 Re-exported Prisma Types & Namespace

- `export { Prisma } from "./generated/prisma/client.js"` (for runtime error checks such as `Prisma.PrismaClientKnownRequestError`) and `export type { Account, PrismaClient, Session, User, Verification } from "./generated/prisma/client.js"`.

---

## 2. Package & Root Script Contracts

### `packages/storage/package.json`

- `build`: `prisma generate && tsc -p tsconfig.json`
- `typecheck`: `prisma generate && tsc -p tsconfig.typecheck.json --noEmit`
- `test`: `prisma generate && vitest run --config vitest.config.ts`
- `test:integration`: `prisma generate && vitest run --config vitest.integration.config.ts`
- `db:generate`: `prisma generate`
- `db:migrate`: `prisma migrate dev`
- `db:deploy`: `prisma migrate deploy`

### Root `package.json`

- `db:generate`: `pnpm --filter @oryxjs/storage db:generate`
- `db:migrate`: `pnpm --filter @oryxjs/storage db:migrate`
- `db:deploy`: `pnpm --filter @oryxjs/storage db:deploy`

---

## 3. Dependency Boundary Contract

- `@oryxjs/storage` `dependencies`: ONLY `@oryxjs/core`, `@prisma/client`, `@prisma/adapter-pg`, `pg`, `zod`.
- `@oryxjs/storage` MUST NOT depend on `react`, `react-dom`, `@tanstack/*`, or `better-auth`.
