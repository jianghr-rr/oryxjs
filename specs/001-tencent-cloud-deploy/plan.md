# Implementation Plan: Tencent Cloud Single-Host Deployment Pipeline & Proxy Hardening (Phase 1)

**Branch**: `chore/deploy-baseline` (Spec Dir: `001-tencent-cloud-deploy`) | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from [`specs/001-tencent-cloud-deploy/spec.md`](./spec.md) and upstream design [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) (Phase 1).

## Summary

Phase 1 hardens the single-host Tencent Cloud deployment pipeline, provides a sanitized Baota (宝塔) Nginx reverse-proxy template, and synchronizes the operational deployment runbook without touching any `@oryxjs/*` package or app source code. Specifically:

1. Upgrade `.github/workflows/deploy.yml` with a pre-deploy `quality` job (`pnpm install --frozen-lockfile && pnpm verify`), `if: github.ref == 'refs/heads/main'` guards on both `quality` and `deploy` jobs, serialized concurrency (`deploy-oryxjs-tencent-cloud`), Tencent Cloud SSH credentials (`TENCENT_SSH_HOST`, optional `TENCENT_SSH_PORT` defaulting to `22`, `TENCENT_SSH_USER`, `TENCENT_SSH_KEY`), loopback container binding (`-p "127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}"`), and tarball exclusions for `./specs` and `./deploy`.
2. Add `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` enforcing `location = /metrics { return 403; }`, site-wide HTTP Basic Auth, `proxy_pass http://127.0.0.1:3020` with `X-Request-ID` and forwarded headers, and setup comments for forced HTTPS and `0640` `.htpasswd`.
3. Update `docs/Deployment.md` to eliminate the `EC2_*` and `-p 3020:3000` drift and incorporate the Tencent Cloud CVM Swap/disk, security group, `main`-only + `pnpm verify` gate, and Baota Nginx security baseline.

## Technical Context

**Language/Version**: GitHub Actions YAML, POSIX/Bash shell scripts inside workflow steps, Nginx configuration template, Markdown documentation; workspace toolchain runs on Node.js `>= 22.13` and `pnpm@11.5.2`.  
**Primary Dependencies**: Existing repository toolchain only (`pnpm@11.5.2`, `turbo@^2.11.13`, `@biomejs/biome@^2.6.9`, `typescript@^7.0.2`, `vitest@^5.1.1`); Docker BuildKit (`Dockerfile` unchanged) on target CVM; Python `PyYAML` (used by `.github/workflows/repo-guard.yml`).  
**Storage**: N/A in Phase 1 code changes (runtime container mounts `/opt/oryxjs/data:/app/.oryxjs` with `1001:1001`).  
**Testing**: `pnpm verify` (`biome check` → `turbo typecheck` → `turbo test` → `pnpm audit`), `pnpm build`, Python `yaml.safe_load_all` syntax validation on `.github/workflows/deploy.yml`, static contract/grep checks, and optional local Docker loopback smoke test (`127.0.0.1:3020:3000`) if Docker daemon is available.  
**Target Platform**: GitHub Actions `ubuntu-latest` runner → Tencent Cloud CVM Linux host (Docker + Baota Nginx).  
**Project Type**: Infrastructure/CI/CD pipeline & operational documentation slice inside a `pnpm + Turborepo` TypeScript monorepo.  
**Performance Goals**: Workflow healthcheck polling up to 60s (30 × 2s); Nginx proxy connect timeout `10s`, read timeout `60s`.  
**Constraints**: Zero new dependencies; zero modifications to `packages/*`, `apps/*`, `Dockerfile`, `docker-compose.yml`, or lockfiles; zero plaintext secrets, real IPs, or real domains in Git.  
**Scale/Scope**: Single-host deployment of `@oryxjs/web` Walking Skeleton (3 deliverable files + Spec Kit artifacts).

## Constitution Check

_GATE: Passed before design and re-verified for Phase 1 scope._

| Principle                               | Applicability & Compliance                                                                                                                                                                                                | Status |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| **I. 单机内核优先（YAGNI）**            | Keeps single-host Docker BuildKit + Nginx design; rejects GHCR/TCR, K8s, or premature Prometheus/Grafana deployment.                                                                                                      | PASS   |
| **II. ReAct 与工具执行自控**            | No changes to `packages/*` or `apps/*` runtime/agent loop.                                                                                                                                                                | PASS   |
| **III. 能力职责分离，契约与接口优先**   | No changes to package dependency graph; zero circular or reverse React/TanStack dependencies.                                                                                                                             | PASS   |
| **IV. 工具操作受控，安全与密钥零容忍**  | Enforces `127.0.0.1:3020:3000` loopback binding, `/metrics` `403`, site-wide Basic Auth + forced HTTPS template, `umask 077` `.env` (`0600`) via `--env-file`, and `if: always()` runner cleanup; zero hardcoded secrets. | PASS   |
| **V. 审计与持久化可恢复**               | Preserves `/opt/oryxjs/data:/app/.oryxjs` (`1001:1001`) volume mapping and `sha-<7>` image tags for rollback without auto-wiping failed containers.                                                                       | PASS   |
| **VI. 每个用户故事都可演示、可检查**    | Separates automated/local verification (`pnpm verify`, `pnpm build`, YAML & static checks, optional local Docker smoke) from Phase 2 live Tencent Cloud Scenarios 1–4.                                                    | PASS   |
| **VII. 规格、方案、任务与实现保持一致** | Links `spec.md`, `plan.md`, and `tasks.md` directly to `docs/tencent-cloud-deployment-design.md` as SSOT.                                                                                                                 | PASS   |

## Project Structure

### Documentation (this feature)

```text
specs/001-tencent-cloud-deploy/
├── spec.md                      # Phase 1 specification (link-by-reference to upstream design)
├── checklists/
│   └── requirements.md          # Spec quality validation checklist
├── plan.md                      # This implementation plan
├── quickstart.md                # Local Phase 1 & Phase 2 verification quickstart
└── tasks.md                     # Dependency-ordered tasks & DoD validation record
```

### Source Code & Assets (repository root)

```text
.github/workflows/
└── deploy.yml                   # [MODIFY] Hardened Tencent Cloud CI/CD pipeline

Dockerfile                       # [MODIFY] Copy root tsconfig.base.json in Stage 2 (builder)

deploy/
└── tencent-cloud/
    └── nginx/
        └── oryxjs-baota-vhost.conf.tpl  # [NEW] Sanitized Baota Nginx reverse-proxy template

docs/
└── Deployment.md                # [MODIFY] Synchronized runbook (TENCENT_SSH_*, loopback, Baota, Swap)
```

**Structure Decision**: Phase 1 touches only CI workflow, Nginx template under `deploy/tencent-cloud/nginx/`, deployment documentation in `docs/Deployment.md`, and the 1-line `Dockerfile` Stage 2 `tsconfig.base.json` fix. All runtime source packages (`packages/*`) and apps (`apps/web`, `apps/cli`) remain untouched.

## oryxjs 实施专项约束（Step 4 必齐五段）

### 1. 技术栈与约束

- **Workspace 运行时与工具链**：Node.js `>= 22.13` + 全仓 ESM（`"type": "module"`）+ `tsconfig.base.json`（`strict`、`noUncheckedIndexedAccess`、`noImplicitOverride`、`verbatimModuleSyntax`）+ Zod v4 + Biome + Vitest + SQLite 显式 `.sql` 迁移（本期均保持原样不动，并通过 `pnpm verify` 与 `pnpm build` 验证全仓基线未退化）。
- **CI/CD 与文件格式约束**：
  - `.github/workflows/deploy.yml` 必须通过 Python `yaml.safe_load_all` 语法检查（与 `.github/workflows/repo-guard.yml` 一致），且不得触发 `repo-guard.yml` 的敏感文件/大文件/冲突标记检查。
  - Shell 脚本内严格启用 `set -euo pipefail` 与 `umask 077`，对 `TENCENT_SSH_PORT` 执行合法端口校验（`1..65535`），避免变量未加引号导致拆词或注入。
  - `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` 仅使用脱敏占位符（不含真实公网 IP、域名或凭据）。

### 2. 包落位与文件清单

| 路径                                                       | 变更类型   | 所属包 / 层              | 职责与边界说明                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | ---------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/deploy.yml`                             | `[MODIFY]` | CI/CD 运维流水线         | 增加 `quality` (`pnpm verify`) 前置 job、`refs/heads/main` 双 job 守卫、`deploy-oryxjs-tencent-cloud` 并发组、`TENCENT_SSH_*`（含可选端口）与 `tencent` SSH 别名、`-p "127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}"` 回环绑定、tar 包排除 `./specs` 与 `./deploy` |
| `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`   | `[NEW]`    | 运维反代配置模板         | 宝塔 Nginx 标准脱敏配置模板：`location = /metrics { return 403; }`、全站 `auth_basic`、`proxy_pass http://127.0.0.1:3020`、`X-Request-ID` 与标准代理头、超时与强制 HTTPS / `.htpasswd` (`0640`) 注释                                                           |
| `docs/Deployment.md`                                       | `[MODIFY]` | 运维文档                 | 同步 `TENCENT_SSH_*` Secrets、修正回滚命令 `-p 127.0.0.1:3020:3000`、补充 `main` + `pnpm verify` 门禁说明、CVM 内存/Swap (`free -h && df -h`) 与安全组规范（禁放 `3020`）、宝塔 HTTPS/Basic Auth/`/metrics` 403 说明                                           |
| `specs/001-tencent-cloud-deploy/*`                         | `[NEW]`    | Spec Kit 治理产物        | `spec.md`、`checklists/requirements.md`、`plan.md`、`quickstart.md`、`tasks.md`                                                                                                                                                                                |
| `Dockerfile`                                               | `[MODIFY]` | 容器构建                 | Stage 2 (`builder`) 补齐 `COPY --from=pruner /repo/tsconfig.base.json ./tsconfig.base.json`，修复 `turbo prune` 缺失根配置导致的 `TS5083` 构建失败                                                                                                             |
| `packages/*`, `apps/web`, `apps/cli`, `docker-compose.yml` | **无改动** | 核心包 / 应用 / 本地编排 | 零修改；无循环依赖、无反向依赖 React / TanStack                                                                                                                                                                                                                |

### 3. 10 条全局不变量防线

| 不变量                                    | 本期守卫点与验证方式                                                                                                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. ReAct 自控与禁用 SDK 自动工具执行**  | 不改动 `packages/*` / `apps/*` 源码，既有逻辑不变；由 `pnpm verify` 回归护航                                                                                                                                        |
| **2. Provider 显式映射**                  | 不改动 `packages/provider` 或配置契约，既有逻辑不变                                                                                                                                                                 |
| **3. Monorepo 包边界与依赖方向**          | **主动守卫**：不向 `packages/*` 或 `apps/*` 引入任何改动；运行 `invariants-and-gates.md` grep 确认无反向依赖 React / TanStack                                                                                       |
| **4. Sandbox 前置与参数数组防注入**       | 不改动运行时工具代码；workflow 中仅受控 CI/SSH 脚本，变量严格加双引号并对 `TENCENT_SSH_PORT` 做正则整数校验                                                                                                         |
| **5. 密钥零泄漏**                         | **主动守卫**：所有密钥仅走 GitHub Secrets → runner `umask 077` `.env` → `--env-file`；`if: always()` 清理 `oryxjs.env` / `~/.ssh/tencent_key` / `~/.ssh/config` / tarball；Nginx 模板与文档零真实 IP/域名/密钥/口令 |
| **6. 审计真实落库与 SQLite 显式迁移**     | 不改动 `packages/storage` 与 SQLite schema                                                                                                                                                                          |
| **7. `AsyncLocalStorage` 透传与异步卫生** | 不改动运行时上下文；Nginx 模板透传 `X-Request-ID` 支撑请求链路追踪                                                                                                                                                  |
| **8. TypeScript 严格性与 ESM 规范**       | 不新增 TS 代码；全仓执行 `pnpm verify`（`biome check` + `typecheck`）确保零退化                                                                                                                                     |
| **9. 结构化日志与统一 HTTP 响应信封**     | 不改动 `apps/web/server/start.mjs` 与 API 路由；`ORYX_LOG_LEVEL` 仍通过 `.env` 注入                                                                                                                                 |
| **10. 验收分层与反作弊**                  | **主动守卫**：严格区分「仓库/本地自动化验证」与「Phase 2 腾讯云真实环境人工验收」；如本地无 Docker daemon，明确记为未验证项，绝不虚报通过                                                                           |

### 4. 测试与验收分层

1. **仓库与本地自动化验证（Phase 1 必跑）**：
   - `pnpm verify`（`biome check` → `turbo typecheck` → `turbo test` → `pnpm audit`）；
   - `pnpm build`（全仓构建验证）；
   - `python3` 使用 `yaml.safe_load_all` 校验 `.github/workflows/deploy.yml` 合法性；
   - 静态契约检查：验证 `.github/workflows/deploy.yml`、`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` 与 `docs/Deployment.md` 无 `EC2_` / `-p 3020:3000` 遗留、无真实密钥/IP/域名，且包含全部必需安全指令；
   - 10 条不变量 grep 一键自查（`invariants-and-gates.md`）。
2. **本地容器冒烟（环境依赖，Phase 1 条件执行）**：
   - 若本机存在可用 Docker daemon：`docker build -t oryxjs:local .` 并运行 `docker run --rm -p 127.0.0.1:3020:3000`，验证 `/health`、`/info`、`/metrics`、`/api/v1/ping?echo=ok` 返回 `200`；若本机无可用 Docker daemon，如实登记为待人工/环境验证项。
3. **腾讯云真实环境人工验收（Phase 2，不在 Phase 1 自动化范围内）**：
   - 详见 [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §10.1 场景 1–4（非 `main` 分支触发 skip、`main` 自动发布与 `ss -lntp | grep 3020` 仅见 `127.0.0.1:3020`、公网 HTTPS + Basic Auth `401`/`200` 与 `/metrics` `403`、`/opt/oryxjs/data` 持久化与旧镜像回滚）。

### 5. 原生依赖与锁文件说明

- 本期 **不新增任何第三方 npm/pnpm 依赖**；
- `package.json`、`apps/*/package.json`、`packages/*/package.json`、`pnpm-workspace.yaml`（`allowBuilds`）与 `pnpm-lock.yaml` 均保持原样不变（其中工作区已有的 `chore/deploy-baseline` 未提交改动按 H0 纪律完整保留）。

## Complexity Tracking

> No Constitution Check violations; table intentionally empty.
