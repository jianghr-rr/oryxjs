# Quickstart Validation Guide: Better Auth Loop & Linear UI (Phase 2)

**Feature**: `specs/005-web-auth-linear-ui` | **Prerequisite**: Phase 1 Docker PostgreSQL migrated + Phase 2 implemented

---

## 1. Offline Verification (No PostgreSQL, SMTP, or GitHub Required)

```bash
env -u DATABASE_URL -u DIRECT_URL pnpm verify
env -u DATABASE_URL -u DIRECT_URL pnpm build
```

Expected: `biome check .`, `turbo run typecheck`, `turbo run test` (core + web + storage unit suites), `pnpm audit --audit-level=high`, and `turbo run build` all pass cleanly.

---

## 2. Real PostgreSQL 16 Auth Hook Integration Tests

```bash
docker compose up -d postgres
DIRECT_URL="postgresql://oryxjs:oryxjs@127.0.0.1:5432/oryxjs" pnpm db:deploy
DATABASE_URL="postgresql://oryxjs:oryxjs@127.0.0.1:5432/oryxjs" \
  pnpm --filter @oryxjs/web test:integration
```

Expected: `auth.integration.test.ts` verifies `AUTH_ALLOWED_EMAILS` interception (`sendMagicLink` + `databaseHooks.user.create.before` / `session.create.before`) and session persistence against real PostgreSQL 16.

---

## 3. Live Local Server & Browser Verification

Start `@oryxjs/web` locally with local PostgreSQL + dummy dev `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL`:

1. Visit `/console` unauthenticated → redirects to `/login?redirect=%2Fconsole` without flashing console UI.
2. Probe `GET /api/v1/me` unauthenticated → returns HTTP `401` (`code: "UNAUTHORIZED"`, `x-trace-id` header).
3. Probe `GET /`, `/health`, `/info`, `/api/v1/ping?echo=ok` → all return HTTP `200 OK`.
4. Inspect `/login` and `/` in Dark & Light themes at `1440×900` and `390×844` → zero console errors, zero horizontal overflow.

---

## 4. Manual Real-Environment Checks (External Credentials Required)

- [ ] Real GitHub OAuth App authorization & `/api/auth/callback/github` round-trip
- [ ] Real QQ / 163 SMTP magic-link email delivery & `/api/auth/magic-link/verify` login
