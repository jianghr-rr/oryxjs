# Tasks: Docker & Tencent Cloud Deployment Synchronization (Phase 3)

**Input**: Design documents from `/specs/006-docker-tencent-deploy-sync/` and upstream [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) (§7, §8 `Q1`–`Q5`, §10.1–§10.3 Phase 3).

**Prerequisites**: `spec.md`, `plan.md`, `quickstart.md`, `checklists/requirements.md`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`US1`, `US2`, `US3`, `US4`)

---

## Phase 1: Setup (Baseline & Test-First Contract Harness)

**Purpose**: Verify H0 baseline (non-`main` branch, zero dependency changes) and create offline deployment contract tests ahead of/alongside config updates.

- [x] T001 Confirm non-`main` branch (`feat/docker-tencent-deploy-sync`), preserve existing commit state, and confirm zero changes needed in `pnpm-workspace.yaml` / `pnpm-lock.yaml`
- [x] T002 [US4] Create offline static contract test suite in `apps/web/src/server/deploy-config.test.ts` verifying `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`, `.env.example`, and `docs/Deployment.md` invariants

---

## Phase 2: User Story 1 - Prisma 7 & Auth-Ready Container Assets (Priority: P1) 🎯 MVP

**Goal**: Update `Dockerfile` to build `@oryxjs/storage` (Prisma 7 + `tsc`) and copy `/app/packages/storage/{node_modules,dist,package.json}` into the `node-app` runtime stage without runtime migrations, and complete auth environment templates in `.env.example` and `docker-compose.yml`.

**Independent Test**: `apps/web/src/server/deploy-config.test.ts` `Dockerfile` / `.env.example` assertions pass + local `docker build -t oryxjs:local .` succeeds.

- [x] T003 [P] [US1] Update `Dockerfile` Stage 2 (`builder`) to install `openssl`, ensure `pnpm --filter @oryxjs/web... build` builds `@oryxjs/storage` & `@oryxjs/core` before `@oryxjs/web`, and copy `/repo/packages/storage/{node_modules,dist,package.json}` to `/app/packages/storage/` in Stage 3 (`runner`) preserving pnpm symlinks and `node-app` (`1001:1001`) ownership without any runtime migration commands
- [x] T004 [P] [US1] Update `.env.example` to document `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_FROM`, `EMAIL_PASSWORD`, and `AUTH_ALLOWED_EMAILS` with safe empty/placeholder values and zero `VITE_` exposure
- [x] T005 [P] [US1] Update `docker-compose.yml` comments to document local `oryxjs` + `postgres` Compose usage (`postgres:5432` inside Compose vs `127.0.0.1:5432` host loopback for CLI migrations)

**Checkpoint**: Container build & local env templates align with `@oryxjs/storage` (Phase 1) and `@oryxjs/web` Better Auth (Phase 2).

---

## Phase 3: User Story 2 - GitHub Actions Secret Injection Without `DIRECT_URL` (Priority: P2)

**Goal**: Inject production database & Better Auth runtime secrets securely in `.github/workflows/deploy.yml` while excluding `DIRECT_URL` and keeping all Walking Skeleton security gates intact.

**Independent Test**: `python3` YAML parse + `apps/web/src/server/deploy-config.test.ts` workflow assertions pass.

- [x] T006 [US2] Update `Render .env from secrets` in `.github/workflows/deploy.yml` to map `ORYX_DATABASE_URL`, `ORYX_BETTER_AUTH_SECRET`, `ORYX_BETTER_AUTH_URL` (with `: "${VAR:?...}"` fail-fast validation) and optional/conditional `ORYX_GITHUB_CLIENT_ID`, `ORYX_GITHUB_CLIENT_SECRET`, `ORYX_EMAIL_FROM`, `ORYX_EMAIL_HOST`, `ORYX_EMAIL_PORT`, `ORYX_EMAIL_PASSWORD`, `ORYX_AUTH_ALLOWED_EMAILS`, while forbidding `DIRECT_URL` / `ORYX_DIRECT_URL` and preserving `umask 077`, `chmod 600`, `127.0.0.1:3020:3000`, `refs/heads/main`, `quality`, and `if: always()` cleanup
- [x] T007 [US2] Validate `.github/workflows/deploy.yml` with `python3` `yaml.safe_load_all`

---

## Phase 4: User Story 3 - Baota Nginx Template & Deployment Runbook Synchronization (Priority: P3)

**Goal**: Remove site-wide `auth_basic` from `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` and sync `docs/Deployment.md` with the 10 new Secrets, `DIRECT_URL` exclusion rule, and auth verification commands.

**Independent Test**: `apps/web/src/server/deploy-config.test.ts` Nginx + runbook assertions pass.

- [x] T008 [P] [US3] Update `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` to remove `auth_basic`, `auth_basic_user_file`, and `.htpasswd` instructions while preserving `location = /metrics { return 403; }`, `proxy_pass http://127.0.0.1:3020`, proxy headers, timeouts, and forced HTTPS setup comments
- [x] T009 [P] [US3] Update `docs/Deployment.md` to sync all GitHub Secrets (`TENCENT_SSH_*` + `ORYX_*` auth/DB vars), document explicit operator `DIRECT_URL="..." pnpm db:deploy` migrations (`DIRECT_URL` forbidden in server `.env` / CI secrets), sync Baota Nginx steps without `auth_basic`, and add `/api/v1/me` / `/console` smoke checks alongside existing rollback commands

---

## Final Phase: Full Gates, Local Container Smoke, Invariants & DoD Delivery

- [x] T010 Run `pnpm --filter @oryxjs/web test` and inspect `apps/web/src/server/deploy-config.test.ts` pass output
- [x] T011 Run full repository verification `pnpm verify` (`biome check` → `turbo typecheck` → `turbo test` → `pnpm audit`) and `pnpm build`
- [ ] T012 Execute local Docker verification (`docker build -t oryxjs:local .` + container smoke run bound to `127.0.0.1:3020:3000` against local Docker Postgres verifying `/health`, `/info`, `/metrics`, `/api/v1/ping?echo=ok`, `/api/v1/me` `401`, `/console` redirect to `/login`) and clean up temporary smoke container after verification _(Blocked locally: Docker daemon at `unix:///Users/jianghaoran/.docker/run/docker.sock` is not running; left unverified for local Docker Desktop start or CI/server BuildKit run)_
- [x] T013 Run 10-invariant grep self-check (`.agents/skills/oryxjs-feature-dev/references/invariants-and-gates.md`) across `packages/` and `apps/`
- [x] T014 Run `open-code-review-delegate` (`ocr delegate preview` / `ocr delegate rule` or full diff review), fix any valid Critical/High/Medium findings, and re-run `pnpm verify` + `pnpm build` if any file changes
- [x] T015 Populate `Validation Results` in `specs/006-docker-tencent-deploy-sync/tasks.md` strictly separating automated/local container verification vs remote Tencent Cloud/Baota manual checks, and present the 3-part Reviewer summary (without auto-committing or pushing)

---

## Dependencies & Execution Order

- `T001` → `T002` (contract test harness first) → `T003`, `T004`, `T005`, `T006`, `T008`, `T009` can proceed in parallel across disjoint files → `T007` → `T010`–`T015`.
- **Fixed Soft Stop**: Stop here after generating `specs/006-docker-tencent-deploy-sync/` and wait for user confirmation before executing `T002`–`T015`.

---

## Validation Results _(populated in Step 7)_

- **全量门禁**：
  - `env -u DATABASE_URL -u DIRECT_URL pnpm verify`：`biome check`（147 files，0 errors）/ `turbo typecheck`（9/9 tasks）/ `turbo test`（9/9 tasks，含 `@oryxjs/web` 14 files 48 tests 与 `deploy-config.test.ts` 5/5）/ `pnpm audit`（0 known vulnerabilities）— **PASS**
  - `env -u DATABASE_URL -u DIRECT_URL pnpm build`：7/7 packages built — **PASS**
- **代码评审**：`ocr delegate preview --format json` + `ocr delegate rule --format json` + 全量 `git diff` 逐文件评审（12/12 files reviewed，100% coverage，0 Critical / 0 High / 0 Medium 缺陷）。
- **自动化验证（静态契约 / YAML / 10 条不变量）**：
  - [x] `apps/web/src/server/deploy-config.test.ts`（5/5 tests）：`Dockerfile`（`openssl` + `@oryxjs/storage` 构建与拷贝、非 root `node-app`、无运行时迁移）、`.github/workflows/deploy.yml`（10 个 `ORYX_*` Secrets、3 个必填前置校验、禁用 `DIRECT_URL`/`EC2_`、`127.0.0.1` 回环、`umask 077`/`chmod 600`、`if: always()` 清理）、`oryxjs-baota-vhost.conf.tpl`（无 `auth_basic`、保留 `/metrics` `403`）、`.env.example` 与 `docs/Deployment.md` 一致性全部通过。
  - [x] `.github/workflows/deploy.yml` Python `yaml.safe_load_all` 语法校验通过（`YAML OK`）。
  - [x] 10 条全局不变量 grep 自查通过（0 新增违例；仅既有自动生成 `apps/web/src/routeTree.gen.ts` 含 TanStack Router 生成的 `as any`）。
- **本地容器冒烟 & 真实生产验收（未实测项严格分层）**：
  - [ ] `T012` 本地 Docker 构建与容器冒烟（`docker build -t oryxjs:local .` + 本地 Postgres 容器联调）— **未在本次会话实测**（本机 Docker Desktop daemon 未启动：`unix:///Users/jianghaoran/.docker/run/docker.sock` 不可连；待启动 Docker 后执行）。
  - [ ] 合入 `main` 触发腾讯云 `Deploy oryxjs` 自动部署（验证云主机 `docker build` 成功、`127.0.0.1:3020` 健康且 `/opt/oryxjs/.env` 不含 `DIRECT_URL`）。
  - [ ] 宝塔 Nginx 按模板移除全站 `auth_basic` 并重载后，验证公网 `https://<your-domain>/login`、GitHub OAuth 回调、QQ SMTP 魔法链接登录、`/console` 守卫、`/api/v1/me` 与 `/metrics` `403`。
