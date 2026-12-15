---

## description: "Task list for Tencent Cloud Single-Host Deployment Pipeline & Proxy Hardening (Phase 1)"

# Tasks: Tencent Cloud Single-Host Deployment Pipeline & Proxy Hardening (Phase 1)

**Input**: Design documents from `/specs/001-tencent-cloud-deploy/` and upstream [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md)

**Prerequisites**: `plan.md` (required), `spec.md` (required for user stories), `quickstart.md`

**Organization**: Tasks are grouped by user story to enable independent implementation and verification of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (`US1`, `US2`, `US3`)
- All task descriptions include exact repository file paths

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm H0 baseline and prepare target directory without altering existing uncommitted files

- [x] T001 Verify H0 workspace baseline (`git status --short`, non-`main` branch `chore/deploy-baseline`) and prepare target directory `deploy/tencent-cloud/nginx/`

---

## Phase 2: User Story 1 - Hardened Tencent Cloud GitHub Actions Deployment Pipeline (Priority: P1) 🎯 MVP

**Goal**: Enforce pre-deploy `pnpm verify`, `main`-only execution on both jobs, serialized concurrency, Tencent Cloud SSH secrets with optional custom port, loopback-only container binding (`127.0.0.1:3020:3000`), and guaranteed runner secret cleanup in `.github/workflows/deploy.yml`.

**Independent Test**: Validate `.github/workflows/deploy.yml` with Python `yaml.safe_load_all` and static contract checks (`quality` job running `pnpm verify`, `if: github.ref == 'refs/heads/main'` on both jobs, `deploy-oryxjs-tencent-cloud` concurrency, `TENCENT_SSH_*` secrets with default port `22`, `127.0.0.1:3020:3000` loopback binding, zero `EC2_*` references, and `if: always()` cleanup).

### Implementation & Verification for User Story 1

- [x] T002 [US1] Add `quality` job (`if: github.ref == 'refs/heads/main'`, `pnpm install --frozen-lockfile`, `pnpm verify`), add `needs: quality` and `if: github.ref == 'refs/heads/main'` to `deploy` job, and configure concurrency `group: deploy-oryxjs-tencent-cloud` (`cancel-in-progress: false`) in `.github/workflows/deploy.yml`
- [x] T003 [US1] Migrate SSH setup, remote invocation, and `if: always()` cleanup from `EC2_*` / `ec2` / `~/.ssh/ec2_key` to `TENCENT_SSH_HOST`, optional `TENCENT_SSH_PORT` (default `22`, numeric `1..65535` validation), `TENCENT_SSH_USER`, `TENCENT_SSH_KEY`, SSH alias `tencent`, and `~/.ssh/tencent_key` in `.github/workflows/deploy.yml`
- [x] T004 [US1] Enforce loopback port binding `-p "127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}"` in `docker run` and exclude `./specs` and `./deploy` from `/tmp/oryxjs-build-context.tgz` in `.github/workflows/deploy.yml`
- [x] T005 [US1] Validate `.github/workflows/deploy.yml` YAML syntax with `python3` (`yaml.safe_load_all`) and run static contract assertions (no `EC2_`, `127.0.0.1:` binding present, `refs/heads/main` guard on both jobs, `pnpm verify` in `quality`, `deploy-oryxjs-tencent-cloud` concurrency)

**Checkpoint**: User Story 1 (MVP) is complete and independently verifiable on `.github/workflows/deploy.yml`.

---

## Phase 3: User Story 2 - Reusable Sanitized Baota Nginx Reverse-Proxy Template (Priority: P2)

**Goal**: Provide a committed, secret-free Baota Nginx reverse-proxy template blocking `/metrics` with `403`, enforcing site-wide HTTP Basic Auth, proxying to `http://127.0.0.1:3020` with `X-Request-ID` and forwarded headers, and documenting forced HTTPS and `0640` `.htpasswd` setup.

**Independent Test**: Inspect `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` for all required security directives and confirm zero real IPs, domains, or credentials.

### Implementation & Verification for User Story 2

- [x] T006 [P] [US2] Create sanitized Baota Nginx reverse-proxy template in `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` with `location = /metrics { return 403; }`, site-wide HTTP Basic Auth (`auth_basic` & `auth_basic_user_file`), `proxy_pass http://127.0.0.1:3020`, `X-Request-ID` & standard proxy headers, timeouts (`10s` / `60s`), and header comments covering forced HTTPS and `.htpasswd` (`0640`) setup
- [x] T007 [US2] Run static verification on `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` (confirm required directives present and zero real IPs, domains, or credentials)

**Checkpoint**: User Story 2 is complete and independently verifiable.

---

## Phase 4: User Story 3 - Synchronized Single-Host & Tencent Cloud Deployment Runbook (Priority: P3)

**Goal**: Align `docs/Deployment.md` with `.github/workflows/deploy.yml` and `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` by migrating `EC2_*` references to `TENCENT_SSH_*`, fixing the rollback command to `-p 127.0.0.1:3020:3000`, and documenting `main`-only + `pnpm verify` gates, CVM memory/Swap checks, security group rules, and Baota HTTPS/Basic Auth/`/metrics` 403 baseline.

**Independent Test**: Verify `docs/Deployment.md` contains zero legacy `EC2_*` or `-p 3020:3000` occurrences and accurately links to `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` and `docs/tencent-cloud-deployment-design.md`.

### Implementation & Verification for User Story 3

- [x] T008 [P] [US3] Update `docs/Deployment.md` to sync `TENCENT_SSH_*` Secrets (including optional `TENCENT_SSH_PORT`), fix manual rollback command to `-p 127.0.0.1:3020:3000`, document `main`-only + `pnpm verify` gates, CVM memory/Swap (`free -h && df -h`, >=2GB RAM + 2GB Swap, >=10GB disk) & security group (`80`/`443`/SSH only, forbid `3020`), and Baota HTTPS + Basic Auth + `/metrics` 403 referencing `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`
- [x] T009 [US3] Run static consistency check on `docs/Deployment.md` (zero `EC2_*` or `-p 3020:3000` leftovers, accurate links to template and design doc)

**Checkpoint**: All Phase 1 user stories (US1, US2, US3) are independently verified and consistent.

---

## Final Phase: Polish, Full Gates & Delivery

**Purpose**: Full repository verification, optional local container smoke check, 10-invariant audit, code review, and 6-evidence DoD delivery

- [x] T010 Run full repository quality gates (`pnpm verify` and `pnpm build`) at repository root and confirm all checks pass
- [x] T011a Fix `Dockerfile` Stage 2 (`builder`) to copy `/repo/tsconfig.base.json` from `pruner` before `pnpm --filter @oryxjs/web... build` so `turbo prune` builds can resolve `../../tsconfig.base.json`
- [x] T011 Run local Docker loopback smoke test (`docker build -t oryxjs:local .` + `docker run --rm -p 127.0.0.1:3020:3000` probing `/health`, `/info`, `/metrics`, `/api/v1/ping?echo=ok`) if Docker daemon is available locally; otherwise explicitly record as unverified remaining local/manual item
- [x] T012 Run 10-invariant grep self-check (`.agents/skills/oryxjs-feature-dev/references/invariants-and-gates.md`) and sensitive-file / secret scan check across modified and newly created files
- [x] T013 Perform code review (`open-code-review-delegate` if available, else file-by-file `git diff` review), fix any valid Critical/High/Medium findings, and re-run `pnpm verify` + `pnpm build` if any files changed
- [x] T014 Record 6-evidence DoD validation results in `specs/001-tencent-cloud-deploy/tasks.md` and deliver 3-part Reviewer summary

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: `T001` starts immediately.
- **User Story 1 (Phase 2, P1 MVP)**: `T002` → `T003` → `T004` → `T005` sequentially edit and verify `.github/workflows/deploy.yml` (depends on `T001`).
- **User Story 2 (Phase 3, P2)**: `T006` → `T007` create and verify `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`; independent of US1 once `T001` creates `deploy/tencent-cloud/nginx/`.
- **User Story 3 (Phase 4, P3)**: `T008` → `T009` update and verify `docs/Deployment.md`; references the exact file path from `T006` and secret names from `T003`.
- **Final Phase**: `T010`–`T014` run after Phases 2–4 complete.

### Parallel Opportunities

- `T002`–`T004` (US1 in `.github/workflows/deploy.yml`), `T006` (US2 in `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`), and `T008` (US3 in `docs/Deployment.md`) touch disjoint files and can be authored in parallel after `T001`.

### Suggested MVP Scope

- **MVP = User Story 1 (`T001`–`T005`)**: Fixes the critical CI/CD security & release-gate gaps in `.github/workflows/deploy.yml`.

---

## Validation Results _(populated in Step 7)_

- **全量门禁**：`pnpm verify`（`biome check` 54 files 0 errors / `turbo typecheck` 8/8 tasks / `turbo test` 8/8 tasks: `@oryxjs/core` 2 tests + `@oryxjs/cli` 1 test / `pnpm audit` 0 vulnerabilities）+ `pnpm build`（7/7 tasks）— PASS
- **代码评审**：`ocr delegate preview` + `ocr delegate rule` + 逐文件 `git diff` 与新增文件全量评审 — 0 Critical / 0 High / 0 Medium 缺陷（`T011` 过程中额外定位并修复 `Dockerfile` Stage 2 缺失 `tsconfig.base.json` 导致的 `TS5083` 阻断）
- **自动化验证（静态契约 / YAML / 10 条不变量 / 本地容器冒烟）**：
  - [x] `.github/workflows/deploy.yml` Python `yaml.safe_load_all` 语法校验与全部静态契约断言通过（`quality` 前置 `pnpm verify`、`refs/heads/main` 双 job 守卫、`deploy-oryxjs-tencent-cloud` 并发组、`TENCENT_SSH_*` 含端口默认 `22` 与范围校验、`127.0.0.1:3020:3000`、`./specs` 与 `./deploy` 排除、`if: always()` 清理）
  - [x] `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` 与 `docs/Deployment.md` 静态一致性、脱敏与链接校验通过（0 `EC2_*`、0 `-p 3020:3000`、0 敏感密钥/真实 IP/域名）
  - [x] 10 条全局不变量 grep 自查（无新增 `shell: true` / 裸 `console` / `@ts-ignore` / `as any` / 反向依赖 / `.skip` / `.only` / `.oryxos` 遗留）与 123 个文件 JSON/YAML/秘密扫描通过
  - [x] 本地容器冒烟：`docker build -t oryxjs:local .` 构建成功；`docker run -d -p 127.0.0.1:3020:3000 ... oryxjs:local`（`docker port` 确认仅绑定 `127.0.0.1:3020`），`GET /health`、`GET /info`、`GET /metrics`、`GET /api/v1/ping?echo=ok` 与 `GET /` 均返回 `200`（验证后已清理容器）
- **真实环境 / 人工验收（Phase 2 腾讯云，与自动化严格分层）**：
  - [ ] Scenario 1: 非 `main` 分支触发 `Deploy oryxjs` 均显示 skipped
  - [ ] Scenario 2: 合入 `main` 自动发布且 `ss -lntp | grep 3020` 仅见 `127.0.0.1:3020`
  - [ ] Scenario 3: 公网 HTTPS + Basic Auth (`401`/`200`) 与 `/metrics` (`403` vs 本机 `200`)
  - [ ] Scenario 4: `/opt/oryxjs/data` 持久化与旧 `sha-<old_sha7>` 镜像回滚
