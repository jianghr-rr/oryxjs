# Feature Specification: Docker & Tencent Cloud Deployment Synchronization (Phase 3)

**Feature Branch**: `feat/docker-tencent-deploy-sync` | **Feature Dir**: `specs/006-docker-tencent-deploy-sync`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "请用 /oryxjs-feature-dev 承接 docs/auth-and-database-design.md 的 Phase 3（Docker 与腾讯云部署同步）开发"

**Upstream Design & Governance References** _(link-by-reference — single source of truth; details are not duplicated here)_:

- Upstream Design Document: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) — specifically §1 (`G5`), §2, §4.2, §5.2, §6.1, §7 (Docker & Tencent Cloud Deployment Security), §8 (`Q1`, `Q2`, `Q4`, `Q5`), §9 (`TBD-1`, `TBD-3`), §10.1–§10.3 (Phase 3 Slice).
- Preceding Specs:
  - [`specs/001-tencent-cloud-deploy/spec.md`](../001-tencent-cloud-deploy/spec.md) (baseline `Dockerfile`, `.github/workflows/deploy.yml`, Baota Nginx template, `docs/Deployment.md`).
  - [`specs/004-postgres-prisma7-storage/spec.md`](../004-postgres-prisma7-storage/spec.md) (`@oryxjs/storage` PostgreSQL + Prisma 7 client, `.env.example`, `docker-compose.yml`).
  - [`specs/005-web-auth-linear-ui/spec.md`](../005-web-auth-linear-ui/spec.md) (`@oryxjs/web` Better Auth + SMTP + `/console` guard + `/api/v1/me`).
- Project Constitution: [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) (v2.0.0 — Principles IV, V, VI, VII & PostgreSQL/Prisma 7 `DIRECT_URL` separation constraint).

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Prisma 7 & Auth-Ready Container Build (`Dockerfile`, `.env.example`, `docker-compose.yml`) (Priority: P1) 🎯 MVP

As a self-hosted `oryxjs` operator, I want the production `Dockerfile` to build `@oryxjs/storage` (generating the Prisma 7 client and compiling `dist/`) before building `@oryxjs/web`, copy `/app/packages/storage/{node_modules,dist,package.json}` alongside `/app/packages/core` and `/app/node_modules` into the `node-app` runtime stage while preserving pnpm symlinks, and never run automatic migrations at container startup, alongside complete `.env.example` and `docker-compose.yml` auth documentation, so that the containerized `@oryxjs/web` server starts cleanly and connects to PostgreSQL in production and local Docker environments.

**Why this priority**: Without copying `@oryxjs/storage` build artifacts and workspace symlinks in `Dockerfile`, the container fails immediately on startup when `apps/web/server/start.mjs` imports `@oryxjs/storage` (`disconnectDb()` and `getDb()`).

**Independent Test**: Verified by static contract assertions in `apps/web/src/server/deploy-config.test.ts` and a real local `docker build -t oryxjs:local .` + `docker run` container smoke test against local Docker PostgreSQL 16 (probing `/health`, `/info`, `/metrics`, `/api/v1/ping?echo=ok`, `/api/v1/me` `401`, and `/console` redirect to `/login`).

**Acceptance Scenarios**:

1. **Given** `Dockerfile` multi-stage build runs `turbo prune --scope=@oryxjs/web --docker` and builds in `builder`, **When** `pnpm --filter @oryxjs/web... build` runs, **Then** `builder` includes `openssl`, compiles `@oryxjs/core` and `@oryxjs/storage` (Prisma 7 `prisma generate` + `tsc`) before `@oryxjs/web`, and `runner` copies `/app/packages/storage/{node_modules,dist,package.json}` preserving pnpm symlinks.
2. **Given** the `runner` stage starts via `CMD ["node", "server/start.mjs"]`, **When** inspecting `Dockerfile`, **Then** it runs as non-root `node-app` (`1001:1001`) without invoking `prisma migrate`, `prisma db push`, or holding `DIRECT_URL`.
3. **Given** `.env.example` and `docker-compose.yml` are read by an operator for local self-hosting, **When** inspecting the documented environment variables, **Then** all Better Auth, GitHub OAuth, SMTP, and `AUTH_ALLOWED_EMAILS` keys are documented with safe placeholder/empty values and zero real credentials.

---

### User Story 2 - GitHub Actions Production Secret Injection Without `DIRECT_URL` (Priority: P2)

As a `oryxjs` maintainer, I want `.github/workflows/deploy.yml` to validate and inject the runtime database and authentication secrets (`ORYX_DATABASE_URL`, `ORYX_BETTER_AUTH_SECRET`, `ORYX_BETTER_AUTH_URL`, and optional/configured `ORYX_GITHUB_*`, `ORYX_EMAIL_*`, `ORYX_AUTH_ALLOWED_EMAILS`) into the server `.env` file (`chmod 600` via `umask 077`) while strictly omitting `DIRECT_URL` and preserving `main`-only `quality` gating, `127.0.0.1:3020:3000` loopback binding, and `if: always()` runner secret cleanup, so that CI/CD deploys the authenticated web service safely to Tencent Cloud CVM.

**Why this priority**: Production deployment on Tencent Cloud requires all runtime auth and pooled database environment variables while obeying Constitution v2.0.0 security boundaries.

**Independent Test**: Verified via Python `yaml.safe_load_all` syntax validation and automated contract tests in `apps/web/src/server/deploy-config.test.ts` inspecting `.github/workflows/deploy.yml`.

**Acceptance Scenarios**:

1. **Given** `.github/workflows/deploy.yml` renders `oryxjs.env` during the `deploy` job, **When** `ORYX_DATABASE_URL`, `ORYX_BETTER_AUTH_SECRET`, or `ORYX_BETTER_AUTH_URL` is missing, **Then** the step fails fast with an explicit error before attempting SSH transfer or container replacement.
2. **Given** `ORYX_GITHUB_CLIENT_ID`, `ORYX_GITHUB_CLIENT_SECRET`, `ORYX_EMAIL_FROM`, `ORYX_EMAIL_HOST`, `ORYX_EMAIL_PORT`, `ORYX_EMAIL_PASSWORD`, and `ORYX_AUTH_ALLOWED_EMAILS` are configured in GitHub Secrets, **When** `Render .env from secrets` executes, **Then** each non-empty variable is written cleanly into `0600` `oryxjs.env` without echoing secret values, and `DIRECT_URL` / `ORYX_DIRECT_URL` never appears in `oryxjs.env` or workflow steps.
3. **Given** existing walking-skeleton safety gates in `.github/workflows/deploy.yml`, **When** reviewing workflow triggers and remote `docker run`, **Then** `if: github.ref == 'refs/heads/main'` on `quality` and `deploy`, `pnpm verify`, `127.0.0.1:3020:3000`, `deploy-oryxjs-tencent-cloud` concurrency, and `if: always()` cleanup remain intact.

---

### User Story 3 - Baota Nginx Template & Deployment Runbook Synchronization (Priority: P3)

As a `oryxjs` operator, I want `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` to remove site-wide `auth_basic` / `auth_basic_user_file` so Better Auth OAuth callbacks and `/login` work seamlessly (while retaining forced HTTPS guidance, `location = /metrics { return 403; }`, and forwarding headers), and I want `docs/Deployment.md` synchronized with the new Secrets, explicit external `DIRECT_URL="..." pnpm db:deploy` migration steps, and updated auth verification commands, so that documentation and proxy configuration match runtime behavior.

**Why this priority**: Leaving site-wide `auth_basic` on Baota Nginx would break GitHub OAuth callbacks and public `/health` or `/login` routes, and stale docs would mislead operators on `DIRECT_URL` and Secrets.

**Independent Test**: Verified by automated static assertions in `apps/web/src/server/deploy-config.test.ts` checking `oryxjs-baota-vhost.conf.tpl` and `docs/Deployment.md` against security and consistency invariants.

**Acceptance Scenarios**:

1. **Given** `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`, **When** applied to Baota Nginx, **Then** `auth_basic`, `auth_basic_user_file`, and `.htpasswd` instructions are absent, while `location = /metrics { return 403; }`, `proxy_pass http://127.0.0.1:3020`, proxy headers, timeouts, and forced HTTPS comments remain present without hardcoded domains, IPs, or credentials.
2. **Given** `docs/Deployment.md`, **When** reviewed by an operator, **Then** it lists all production GitHub Secrets (marking `DIRECT_URL` as strictly excluded from Secrets and server `.env`), documents manual `DIRECT_URL="..." pnpm db:deploy` migration before schema releases, reflects the updated Baota template without `auth_basic`, and preserves manual rollback (`-p 127.0.0.1:3020:3000`).

---

### User Story 4 - Automated Deployment & Security Contract Tests (Priority: P3)

As a `oryxjs` developer, I want offline Vitest contract tests covering `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`, `.env.example`, and `docs/Deployment.md`, so that `pnpm verify` permanently guards against accidental reintroduction of `auth_basic`, `DIRECT_URL` leaks into production `.env`, missing `@oryxjs/storage` `Dockerfile` copies, or `VITE_` secret exposure.

**Why this priority**: Ensures static deployment configuration invariants remain enforced in CI on every PR (`pnpm verify`).

**Independent Test**: `pnpm --filter @oryxjs/web test` and `pnpm verify` execute `apps/web/src/server/deploy-config.test.ts` offline without Docker or network access.

---

### Edge Cases

- **No runtime schema migration**: Container image startup (`CMD ["node", "server/start.mjs"]`) MUST NOT run `prisma migrate deploy` or `prisma db push`.
- **`DIRECT_URL` exclusion**: Neither `Dockerfile` nor `.github/workflows/deploy.yml` may inject `DIRECT_URL` into the container image or `/opt/oryxjs/.env`.
- **Docker Compose host vs container Postgres connectivity**: Document clearly in `docker-compose.yml` / `docs/Deployment.md` how `oryxjs` container talks to `postgres:5432` on the Compose network whereas host CLI tools (`pnpm db:deploy`, `vitest`) connect via `127.0.0.1:5432`.
- **Offline CI build (`pnpm --filter @oryxjs/web... build` inside Docker `builder`)**: Must succeed with zero `DATABASE_URL` / `DIRECT_URL` / `BETTER_AUTH_SECRET` present during `docker build` (relying on `prisma.config.ts` fallback and lazy `getAuth()`/`getDb()`).
- **Zero unrequested app code or schema edits**: Phase 3 MUST NOT change `packages/*` source code, Prisma schema/migrations, `apps/web/src/{routes,components,lib}`, or `pnpm-lock.yaml`.

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: `Dockerfile` MUST install `openssl` in Stage 2 (`builder`), build `@oryxjs/web...` (covering `@oryxjs/core` and `@oryxjs/storage` Prisma 7 generation + TypeScript compilation), and copy `/repo/packages/storage/{node_modules,dist,package.json}` to `/app/packages/storage/` in Stage 3 (`runner`), preserving pnpm workspace symlinks and non-root `node-app` (`1001:1001`) execution without any runtime Prisma migration commands.
- **FR-002**: `.env.example` MUST include placeholder entries for all Phase 2 auth/SMTP/allowlist environment variables (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_FROM`, `EMAIL_PASSWORD`, `AUTH_ALLOWED_EMAILS`) without any `VITE_` prefix or real credentials.
- **FR-003**: `docker-compose.yml` MUST remain consistent with local PostgreSQL 16 loopback binding (`127.0.0.1:${POSTGRES_PORT:-5432}:5432`) and document local full-stack container usage with `.env`.
- **FR-004**: `.github/workflows/deploy.yml` MUST map `ORYX_DATABASE_URL`, `ORYX_BETTER_AUTH_SECRET`, `ORYX_BETTER_AUTH_URL` (fail-fast required), and optional/conditional `ORYX_GITHUB_CLIENT_ID`, `ORYX_GITHUB_CLIENT_SECRET`, `ORYX_EMAIL_FROM`, `ORYX_EMAIL_HOST`, `ORYX_EMAIL_PORT`, `ORYX_EMAIL_PASSWORD`, `ORYX_AUTH_ALLOWED_EMAILS` into `oryxjs.env` (`umask 077`, `chmod 600`) while strictly forbidding `DIRECT_URL` / `ORYX_DIRECT_URL` injection and preserving all existing branch/quality/loopback/cleanup guards.
- **FR-005**: `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` MUST remove site-wide `auth_basic` / `auth_basic_user_file` / `.htpasswd` guidance while retaining `location = /metrics { return 403; }`, `proxy_pass http://127.0.0.1:3020`, proxy headers (`Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Request-ID`), timeouts, and forced HTTPS setup comments without real domains/IPs/secrets.
- **FR-006**: `docs/Deployment.md` MUST document the updated Secrets table, explicit `DIRECT_URL="..." pnpm db:deploy` operator migration step (noting `DIRECT_URL` is forbidden on the app server), updated Baota Nginx baseline, and auth/liveness smoke checks while preserving rollback instructions (`-p 127.0.0.1:3020:3000`).
- **FR-007**: `apps/web/src/server/deploy-config.test.ts` MUST enforce FR-001 through FR-006 invariants offline during Vitest runs without network or Docker dependencies.
- **FR-008**: Verification MUST keep offline automated assertions (`pnpm verify` + `pnpm build`), local Docker build/container smoke checks (against local Docker Postgres 16), and real Tencent Cloud / Baota / Supabase / GitHub OAuth / QQ SMTP acceptance strictly separated.

### Out of Scope _(explicitly excluded from Phase 3)_

- Any changes to `packages/{core,storage,provider,memory,tool}`, `apps/cli`, Prisma schema/migrations, or `apps/web` runtime/UI source code (already delivered in Phases 1–2).
- Multi-instance container orchestration, Kubernetes/Swarm, or automated runtime/CI schema migration against Supabase (`DIRECT_URL` stays local operator CLI only).
- Live execution of GitHub Actions deploy or mutating remote Tencent Cloud CVM files during this development task.

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: `pnpm verify` (Biome, TypeScript typecheck, Vitest including `deploy-config.test.ts`, `pnpm audit`) and `pnpm build` pass with 0 errors.
- **SC-002**: `.github/workflows/deploy.yml` passes Python `yaml.safe_load_all` parsing and enforces required auth/DB secrets without exposing `DIRECT_URL`.
- **SC-003**: Local `docker build -t oryxjs:local .` succeeds offline-of-DB-secrets and `docker run` boots `@oryxjs/web` on `127.0.0.1:3020:3000`, returning expected HTTP responses for `/health`, `/info`, `/metrics`, `/api/v1/ping`, `/api/v1/me`, and `/console` (or recorded explicitly as unverified if Docker daemon/registry access blocks local execution).
- **SC-004**: 10 global invariants grep checks and `ocr delegate` code review report 0 Critical/High/Medium defects.
