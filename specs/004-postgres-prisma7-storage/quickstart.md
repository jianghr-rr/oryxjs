# Quickstart Validation Guide: PostgreSQL + Prisma 7 Database Foundation (Phase 1)

**Feature**: `specs/004-postgres-prisma7-storage` | **Prerequisite**: Phase 1 implementation complete

---

## 1. Offline Verification (No Database Required)

Run these commands without `DATABASE_URL` or `DIRECT_URL` to confirm clean-checkout CI readiness:

```bash
pnpm --filter @oryxjs/storage db:generate
pnpm --filter @oryxjs/storage typecheck
pnpm --filter @oryxjs/storage test
pnpm --filter @oryxjs/storage build
pnpm verify
pnpm build
```

Expected: All commands exit `0`; `packages/storage/src/generated/prisma` is generated locally without connecting to PostgreSQL, and all unit tests (`env.test.ts`, `allowlist.test.ts`, `db.test.ts`) pass.

---

## 2. Real PostgreSQL 16 Verification (Docker Compose)

1. Start local PostgreSQL:

   ```bash
   docker compose up -d postgres
   ```
2. Apply explicit migrations using `DIRECT_URL` (CLI-only):

   ```bash
   DIRECT_URL="postgresql://app:app@127.0.0.1:5432/oryxjs" pnpm db:deploy
   ```
3. Run PostgreSQL integration tests:

   ```bash
   DATABASE_URL="postgresql://app:app@127.0.0.1:5432/oryxjs" \
     pnpm --filter @oryxjs/storage test:integration
   ```
4. Verify idempotent re-run of `pnpm db:deploy` (reports no pending migrations), then optionally clean up:

   ```bash
   docker compose stop postgres
   ```
