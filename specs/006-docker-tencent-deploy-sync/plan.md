# Implementation Plan: Docker & Tencent Cloud Deployment Synchronization (Phase 3)

**Branch**: `feat/docker-tencent-deploy-sync` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from [`specs/006-docker-tencent-deploy-sync/spec.md`](./spec.md) and upstream design [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) (§7, §8 `Q1`–`Q5`, §10.1–§10.3 Phase 3).

## Summary

Phase 3 synchronizes the Docker container build, GitHub Actions CI/CD deployment workflow, Baota Nginx reverse-proxy template, local Compose/`.env.example` templates, and operator deployment guide with the PostgreSQL + Prisma 7 storage layer (Phase 1) and Better Auth + Linear UI auth layer (Phase 2):

1. **Container Build (`Dockerfile`, `.env.example`, `docker-compose.yml`)**: Add `openssl` in `Dockerfile` Stage 2 (`builder`), compile `@oryxjs/web...` (ensuring `@oryxjs/storage` `prisma generate && tsc` completes first), copy `/app/packages/storage/{node_modules,dist,package.json}` to Stage 3 (`runner`) preserving pnpm relative symlinks, expand `.env.example` with auth/SMTP/allowlist keys, and document Compose host-vs-container Postgres addressing.
2. **GitHub Actions Secrets & Safe Injection (`.github/workflows/deploy.yml`)**: Validate required runtime secrets (`ORYX_DATABASE_URL`, `ORYX_BETTER_AUTH_SECRET`, `ORYX_BETTER_AUTH_URL`) and conditionally write configured `ORYX_GITHUB_*`, `ORYX_EMAIL_*`, and `ORYX_AUTH_ALLOWED_EMAILS` into `0600` `oryxjs.env` (`umask 077`), strictly excluding `DIRECT_URL` / `ORYX_DIRECT_URL` while keeping all Walking Skeleton security guards (`refs/heads/main`, `quality`, `127.0.0.1:3020:3000`, `if: always()` cleanup).
3. **Baota Proxy & Runbook (`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`, `docs/Deployment.md`)**: Remove site-wide `auth_basic` / `.htpasswd` directives (leaving `/metrics` `403` and forced HTTPS intact) and synchronize `docs/Deployment.md` with the 10 new Secrets, explicit operator `DIRECT_URL="..." pnpm db:deploy` migrations, and auth smoke endpoints.
4. **Offline Deployment Contract Suite (`apps/web/src/server/deploy-config.test.ts`)**: Enforce all static container, CI secret, Nginx, and runbook invariants inside Vitest (`pnpm verify`).

## Technical Context

**Language/Version**: Docker (`dockerfile:1.7`, Node `22.13.1-alpine3.20`, pnpm `11.5.2`, turbo `2.11.13`), GitHub Actions YAML, Nginx config, Markdown, and TypeScript (`typescript@^7.0.2`) + Vitest (`^5.1.1`) for static contract assertions.  
**Primary Dependencies**: Zero new runtime or dev dependencies (`pnpm-workspace.yaml` and `pnpm-lock.yaml` remain untouched).  
**Storage**: Production uses external managed PostgreSQL (`ORYX_DATABASE_URL` pooled runtime URL only); local smoke tests use Docker Compose `postgres:16-alpine` (`127.0.0.1:5432`) with explicit `pnpm db:deploy` run outside container startup.  
**Testing**: Vitest offline contract test (`apps/web/src/server/deploy-config.test.ts`), `python3` YAML `yaml.safe_load_all` validation, `pnpm verify`, `pnpm build`, and local `docker build` + `docker run` loopback smoke test against local Docker PostgreSQL 16.  
**Target Platform**: Linux Alpine container (`node:22.13.1-alpine3.20`, UID/GID `1001`) deployed on Tencent Cloud CVM behind Baota Nginx.  
**Constraints**: `strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, Biome `noConsole: "error"`, zero real domains/IPs/credentials in repo, zero `DIRECT_URL` in container or GitHub Deploy Secrets, zero runtime `prisma migrate`.  
**Scale/Scope**: Strictly Phase 3 deployment/ops files + 1 offline Vitest contract test (`apps/web/src/server/deploy-config.test.ts`).

## Constitution Check

_GATE: Checked against `.specify/memory/constitution.md` (v2.0.0) and `docs/adr/0001-postgresql-prisma7-persistence.md`._

| Principle                               | Applicability & Compliance                                                                                                                                             | Status |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| **I. 单机内核优先（YAGNI）**            | Single-host BuildKit + `127.0.0.1:3020:3000` container; no multi-node orchestration or runtime migration hooks.                                                        | PASS   |
| **II. ReAct 与工具执行自控**            | Zero changes to `packages/{core,provider,memory,tool}`.                                                                                                                | PASS   |
| **III. 能力职责分离，契约与接口优先**   | Contract test lives in `apps/web/src/server/deploy-config.test.ts`; zero reverse dependencies or edits in `packages/*`.                                                | PASS   |
| **IV. 工具操作受控，安全与密钥零容忍**  | `umask 077` / `chmod 600` `.env`, `--env-file` injection, `if: always()` cleanup, `/metrics` `403`, `127.0.0.1:3020` loopback, zero `VITE_` or committed secrets.      | PASS   |
| **V. 分阶段落实审计，持久化结果可恢复** | `DIRECT_URL` strictly separated from container runtime & GitHub Deploy Secrets; schema migrations remain explicit operator CLI (`pnpm db:deploy`).                     | PASS   |
| **VI. 每个用户故事都可演示、可检查**    | Verified via offline Vitest assertions (`pnpm verify`), YAML lint, local `docker build` + container smoke check, and strictly separated Tencent Cloud/Baota checklist. | PASS   |
| **VII. 规格、方案、任务与实现保持一致** | `spec.md`, `plan.md`, `quickstart.md`, and `tasks.md` link cleanly to `docs/auth-and-database-design.md` Phase 3.                                                      | PASS   |

## Five Required Implementation Details (`/oryxjs-feature-dev` Step 4)

### 1. 技术栈与约束

- **Container & Runtime**: `node:22.13.1-alpine3.20`, `pnpm@11.5.2`, `turbo@2.11.13`, `openssl` in Stage 2 (`builder`), ESM monorepo symlink preservation (`/app/node_modules`, `/app/packages/core`, `/app/packages/storage`, `/app/apps/web`) in Stage 3 (`runner`) under non-root `node-app` (`1001:1001`).
- **CI/CD & Test Stack**: GitHub Actions `quality` (`pnpm verify`) + `deploy` (`refs/heads/main` only), TypeScript `strict` + `noUncheckedIndexedAccess` + `verbatimModuleSyntax` + Biome + Vitest for `apps/web/src/server/deploy-config.test.ts`.

### 2. Monorepo 包落位与文件清单

- **Dependency Direction Check**: Zero changes to `packages/*` source, `package.json`, `pnpm-workspace.yaml`, or `pnpm-lock.yaml`. `apps/web/src/server/deploy-config.test.ts` uses only `node:fs` and `node:path` + `vitest`.

| Action     | Path                                                     | Purpose                                                                                                                                              |
| ---------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[NEW]`    | `apps/web/src/server/deploy-config.test.ts`              | Offline Vitest contract tests for `Dockerfile`, `deploy.yml`, `oryxjs-baota-vhost.conf.tpl`, `.env.example`, and `docs/Deployment.md`                |
| `[MODIFY]` | `Dockerfile`                                             | Install `openssl` in `builder`; verify `@oryxjs/storage` build order and copy `/app/packages/storage/{node_modules,dist,package.json}` into `runner` |
| `[MODIFY]` | `.github/workflows/deploy.yml`                           | Add required/conditional `ORYX_*` DB & Auth secrets in `Render .env from secrets`, forbid `DIRECT_URL`, preserve all baseline security guards        |
| `[MODIFY]` | `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` | Remove `auth_basic`, `auth_basic_user_file`, and `.htpasswd` instructions while preserving HTTPS, `/metrics` `403`, and proxy headers                |
| `[MODIFY]` | `.env.example`                                           | Add documented placeholders for `BETTER_AUTH_*`, `GITHUB_*`, `EMAIL_*`, and `AUTH_ALLOWED_EMAILS`                                                    |
| `[MODIFY]` | `docker-compose.yml`                                     | Add clear comments on local Postgres Compose network hostname (`postgres:5432`) vs host loopback (`127.0.0.1:5432`) and full-stack container usage   |
| `[MODIFY]` | `docs/Deployment.md`                                     | Sync GitHub Secrets table, explicit `DIRECT_URL="..." pnpm db:deploy` runbook, updated Baota Nginx guidance, and auth smoke endpoints                |

### 3. 10 条全局不变量防线

| Invariant                           | Phase 3 Guard Point                                                                                                                                                                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **#3 Package Boundary**             | Zero edits to `packages/*`; `@oryxjs/web` test reads repo files read-only via `node:fs`.                                                                                                                                                                                             |
| **#5 Zero Secret Exposure**         | No real domains, IPs, passwords, tokens, or `VITE_` auth keys in `.env.example`, `deploy.yml`, `oryxjs-baota-vhost.conf.tpl`, `docs/Deployment.md`, or tests; `DIRECT_URL` banned from container/CI secrets; `.env` written with `umask 077` & `chmod 600` + `if: always()` cleanup. |
| **#6 Explicit Migrations Only**     | Zero `prisma migrate deploy` / `prisma db push` in `Dockerfile` or `server/start.mjs`; explicitly documented as manual `DIRECT_URL="..." pnpm db:deploy`.                                                                                                                            |
| **#8–#9 TypeScript & Biome**        | `deploy-config.test.ts` passes strict `tsc --noEmit` & Biome (`noConsole: "error"`, `noExplicitAny: "error"`).                                                                                                                                                                       |
| **#10 Verification Stratification** | Strictly separates offline Vitest assertions (`pnpm verify`), local `docker build` + container smoke test, and remote Tencent Cloud / Baota / external provider checks.                                                                                                              |

### 4. 测试与验收分层

1. **Offline Automated Verification (`pnpm verify` + `pnpm build`)**:
   - `apps/web/src/server/deploy-config.test.ts` (Vitest): asserts `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`, `.env.example`, and `docs/Deployment.md` invariants without network/Docker.
   - `python3` `yaml.safe_load_all` syntax validation on `.github/workflows/deploy.yml`.
2. **Local Container Smoke Check (with Local Docker PostgreSQL 16)**:
   - `docker build -t oryxjs:local .` (verifying `turbo prune`, `pnpm install --frozen-lockfile`, `@oryxjs/storage` `prisma generate && tsc`, and `@oryxjs/web` build offline of DB credentials).
   - `docker run -d` bound to `127.0.0.1:3020:3000` wired to local `oryxjs-postgres`, verifying `/health`, `/info`, `/metrics`, `/api/v1/ping?echo=ok` (`200`), `/api/v1/me` (`401 UNAUTHORIZED`), and `/console` redirect to `/login?redirect=%2Fconsole`.
3. **Manual / Real-Environment Production Acceptance (Outside Local Workspace)**:
   - Merge PR to `main` → verify GitHub Actions `quality` + `deploy` pass and inject `0600` `/opt/oryxjs/.env` without `DIRECT_URL`.
   - Remove legacy `auth_basic` lines on Baota Nginx (`oryxjs.curlyhair.cn`) and verify public HTTPS `/login`, GitHub OAuth callback, QQ SMTP Magic Link, `/console`, `/api/v1/me`, and `/metrics` `403`.

### 5. 原生依赖与锁文件说明

Zero new npm packages or native build approvals (`pnpm-workspace.yaml` and `pnpm-lock.yaml` remain completely unchanged). `Dockerfile` adds Alpine system package `openssl` in Stage 2 (`builder`) for Prisma CLI compatibility.
