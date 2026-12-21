# Implementation Plan: Web 发布、日志轮转与版本关联（L4）

**Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支） | **Date**: 2026-12-21 | **Spec**: [`spec.md`](spec.md)

**Input**: [`specs/016-logging-deployment/spec.md`](spec.md)、[`docs/structured-logging-design.md`](../../docs/structured-logging-design.md) §4、§6、§11（L4）、[`docs/logging-platform-design.md`](../../docs/logging-platform-design.md) §3–5、[`docs/Deployment.md`](../../docs/Deployment.md)、[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml)。

## Summary

在零新增 npm 依赖、零数据库变更、不改动 `@oryxjs/core`（避免与未提交的 L3 改动冲突）及不改动根目录 `docker-compose.yml` 的前提下，通过以下最小改造完成 L4：

1. **构建期固化实际镜像版本（`FR-001`–`FR-003`）**：仅在 `Dockerfile` 的最终 `runner` 阶段新增 `ARG APP_RELEASE=` 与 `ENV ORYX_RELEASE=${APP_RELEASE}`（不使 `pruner`/`builder` 缓存失效）；`apps/web/server/start.mjs` 与 `apps/web/src/server/logger.ts`（`webLogger`）启动时均经既有 `validateReleaseTag()` 校验并传入 `createLogger({ name: "oryxjs-web", ... })`；共享 `.env` 严禁写入 `ORYX_RELEASE`/`APP_RELEASE`。
2. **统一发布与回滚参数、日志轮转及优雅停机（`FR-004`–`FR-006`、`FR-008`、`FR-011`）**：在 `.github/workflows/deploy.yml` 与 `docs/Deployment.md` §3 手动回滚中统一使用 `docker stop --time 15` → `docker rm` 替换直接 `docker rm -f`，并在 `docker run` 显式配置 `--stop-timeout 15`、`--log-driver json-file`、`--log-opt max-size=20m`、`--log-opt max-file=5`，继续保持 `-p 127.0.0.1:3020:3000`、原挂载、`.env` 注入、不含 `DIRECT_URL` 及 `--restart unless-stopped`。
3. **CI 失败安全诊断（`FR-007`）**：新增 `.github/scripts/filter-ci-logs.jq`（fail-closed），`deploy.yml` 在健康检查失败时保留失败容器、最多读取末尾 200 行，并经该脚本仅投影受控 JSON 白名单字段、省略非 JSON 或异常行原文并输出省略计数（`jq` 不可用或执行失败时同样省略全部原文）。
4. **文档与契约测试 + 隔离演练（`FR-009`–`FR-010`）**：更新 `docs/Deployment.md` §3/§4（含按 `release` 查询示例、旧容器删除前导出提醒、回滚旧版说明与本地 Compose 独立提示）；扩展 `apps/web/src/server/deploy-config.test.ts` 并使用独立容器名/端口/临时目录在本地 Docker 完成 **A → B → A**、轮转、优雅停机与 CI 失败过滤演练。

> **新内部契约与依赖决策标记**：
> - **新内部部署契约**：新增镜像运行期环境变量 `ORYX_RELEASE`（来源仅限 `Dockerfile` `ARG APP_RELEASE` → `ENV ORYX_RELEASE`，仅由 `apps/web/server/start.mjs` 与 `apps/web/src/server/logger.ts` 读取）。不改变 HTTP API、数据库 Schema 或 `@oryxjs/core` 公共导出。详见 [`contracts/deployment-logging-contract.md`](contracts/deployment-logging-contract.md)。
> - **新 CI 辅助脚本**：新增 `.github/scripts/filter-ci-logs.jq`（仅依赖 GitHub Actions `ubuntu-latest` 与本机已有的 `jq` 1.6+，零 npm 依赖、不打包进 Docker 镜像）。
> - **零新增依赖 / 零阻断项**：无需安装新 npm 包、无需修改 `pnpm-lock.yaml` 或 `pnpm-workspace.yaml`、无需修改宪章或 ADR。

## Technical Context

**Language/Version**: Node.js `>=22.13`（容器镜像固定 `node:22.13.1-alpine3.20`），全仓 ESM（`"type": "module"`）；TypeScript `^7.0.2`；Bash / POSIX Shell（GitHub Actions `ubuntu-latest`）；`jq`（本地已实测 `jq-1.6`，脚本须兼容 `jq 1.6` 语法）

**Primary Dependencies**: 复用现有 `@oryxjs/core`（已导出 `createLogger`、`validateReleaseTag`，底层 `pino: ^10.4.0`）、`@oryxjs/storage`、`srvx: ^1.0.8`、`zod: ^4.6.7`；**零新增依赖**

**Storage**: 无数据库或表结构变更（`packages/storage` 与 `prisma/migrations` 零改动）；宿主机 Docker 容器日志使用 `json-file` 驱动（建议上限 `20m × 5`）

**Testing**: `vitest: ^5.1.1`（静态部署契约测试 + `jq` 过滤器回归测试 + `start.mjs` 启动版本校验测试）；`biome: ^2.6.9`（`pnpm verify`）；隔离 Docker 演练（本地已实测 `Docker version 28.3.2`）

**Target Platform**: Linux 容器（生产为腾讯云 CVM 单机 Docker `docker run`，本地隔离演练为本机 Docker）；CI 运行器为 GitHub Actions `ubuntu-latest`

**Project Type**: 单仓 Monorepo 内的 Web 应用运行入口、容器构建定义、CI/CD 发布工作流与运维文档（`@oryxjs/web`）

**Performance Goals**: `APP_RELEASE` 仅置于 `Dockerfile` 最终 `runner` 阶段，**不失效** `pruner`/`builder` 依赖安装与编译缓存；优雅停机在正常空闲/轻负载下远小于 15s 完成；CI 失败过滤处理 200 行日志在毫秒级完成

**Constraints**: 严格遵守宪章 v2.0.0 与 ADR-0001；不得向运行时 `.env` 注入 `DIRECT_URL` 或 `ORYX_RELEASE`；不得在容器启动阶段执行数据库迁移；不得改动 `docker-compose.yml` 与 `packages/core/src/logger/*`；不得假设目标主机磁盘/内存或 `daemon.json` 未覆盖日志选项

**Scale/Scope**: 仅覆盖单机生产 Web 容器 `oryxjs` 的构建、自动发布、手动回滚、CI 失败诊断与隔离演练；不涉及 Loki/Grafana/Alloy、CLI、L3 Agent 运行日志、业务路由或真实云主机操作

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| 宪章原则 / 硬约束（v2.0.0）                                                | Pre-Design 核查 | Post-Design 复核 | 说明                                                                                                                     |
| -------------------------------------------------------------------------- | --------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| I. 单机内核优先（YAGNI）                                                   | PASS            | PASS             | 仅加构建元数据、Docker 轮转/停机参数与 `jq` 过滤脚本；不引入编排框架、监控栈或自动回滚                                   |
| II. ReAct 与工具执行统一掌控                                               | N/A（无变更）   | N/A（无变更）    | 不触及 Agent 内核与工具执行                                                                                              |
| III. 能力职责分离与单向依赖                                                | PASS            | PASS             | `apps/web/server/start.mjs` 仅单向复用 `@oryxjs/core` 既有导出 `createLogger` 与 `validateReleaseTag`；不改 `packages/*` |
| IV. 安全与密钥零容忍                                                       | PASS            | PASS             | CI 失败输出采用 fail-closed 白名单过滤；不把 `ORYX_RELEASE` 或新密钥写进命令行/镜像层；不暴露 `3020` 公网端口            |
| V. 审计与显式迁移（ADR-0001）                                              | PASS            | PASS             | 零 DB 变更、零运行时迁移、`.env` 与 `deploy.yml` 继续排除 `DIRECT_URL`                                                   |
| VI. 每个用户故事可演示、可检查                                             | PASS            | PASS             | 区分 Vitest 离线契约/过滤测试、本地隔离 Docker `A → B → A` 演练与待授权的生产主机核实                                    |
| VII. 规格、方案、任务与实现一致                                            | PASS            | PASS             | 全部 FR（`FR-001`–`FR-011`）均有明确设计位置与验证方式，且与 Clarify 结论 100% 对齐                                      |
| 技术栈约束（ESM / pnpm / Biome / Vitest / Pino / `pnpm verify` & `build`） | PASS            | PASS             | 零新增依赖、沿用 `pino`、禁裸 `console.log`；所有脚本与测试纳入 `pnpm verify`                                            |

**Gate 结论**：**PASS（无违规项，无需填报 Complexity Tracking 豁免）。**

---

## Project Structure

### Documentation (this feature)

```text
specs/016-logging-deployment/
├── spec.md                                 # 需求规格（已完成 Clarify）
├── checklists/
│   └── requirements.md                     # 规格质量清单（16/16 通过）
├── plan.md                                 # 本文件
├── research.md                             # Phase 0 决策与备选方案
├── data-model.md                           # Phase 1 配置与日志元数据模型（无 DB 表）
├── contracts/
│   └── deployment-logging-contract.md      # Phase 1 镜像/部署/回滚/CI 过滤契约
└── quickstart.md                           # Phase 1 隔离环境与离线验证指引
```

### Source Code (repository root) — 本批拟变更与复用路径

```text
Dockerfile                                  # [MODIFY] Stage 3 runner 新增 ARG APP_RELEASE= 与 ENV ORYX_RELEASE=${APP_RELEASE}（及 OCI version label）
.github/
├── scripts/
│   └── filter-ci-logs.jq                   # [NEW]    CI 健康检查失败末尾日志 fail-closed 白名单过滤脚本（兼容 jq 1.6）
└── workflows/
    └── deploy.yml                          # [MODIFY] build-arg 传 APP_RELEASE；docker stop --time 15 + docker rm；docker run 加 --stop-timeout 15 与 json-file 20m×5；失败日志改走 filter-ci-logs.jq
apps/web/
├── server/
│   └── start.mjs                           # [MODIFY] 从 process.env.ORYX_RELEASE 经 validateReleaseTag() 读取并传给 createLogger({ name: "oryxjs-web", ... })
└── src/
    └── server/
        ├── logger.ts                       # [MODIFY] webLogger 同样经 validateReleaseTag(process.env.ORYX_RELEASE) 接线（覆盖 api_error）
        ├── deploy-config.test.ts           # [MODIFY] 扩展 Dockerfile / deploy.yml / docs/Deployment.md 契约断言
        ├── release-logger.test.ts          # [NEW]    webLogger 行为测试与 start.mjs 传参契约测试
        └── filter-ci-logs.test.ts          # [NEW]    .github/scripts/filter-ci-logs.jq 合成样本实跑测试（需 jq）
docs/
└── Deployment.md                           # [MODIFY] 同步 §1.5/§3/§4：统一回滚参数、优雅停机、旧容器删除前导出提醒、按 release 查询、禁手动写 ORYX_RELEASE、Compose 独立提醒

# 明确复用、不修改：
packages/core/src/logger/logger.ts          # [REUSE ONLY] 已有 CreateLoggerOptions.release 与 protectedFields（L3 有未提交改动，严禁碰触）
packages/core/src/logger/sanitize-log.ts    # [REUSE ONLY] 已有 validateReleaseTag()（L3 有未提交改动，严禁碰触）
docker-compose.yml                          # [OUT OF SCOPE] FR-011 Q4 已确认不修改
packages/storage/**                         # [OUT OF SCOPE] 零数据库变更
```

**Structure Decision**: 全部改动收敛在部署层（`Dockerfile`、`.github/workflows/deploy.yml`、`.github/scripts/filter-ci-logs.jq`、`docs/Deployment.md`）、Web 生产日志入口（`apps/web/server/start.mjs`、`apps/web/src/server/logger.ts`）和部署/过滤测试（`apps/web/src/server/deploy-config.test.ts`、`release-logger.test.ts`、`filter-ci-logs.test.ts`）。依赖方向严格保持：`apps/web` → `@oryxjs/core`（单向）；`.github/workflows/deploy.yml` → `.github/scripts/filter-ci-logs.jq` + `Dockerfile`（单向）。

---

## Key Design Decisions

### 1. 自动发布与手动回滚参数对照表（`FR-004`、`FR-005`、`FR-006`、`SC-003`）

| 参数 / 行为      | 自动发布（`.github/workflows/deploy.yml`）                                                                        | 手动回滚（`docs/Deployment.md` §3）                                        | 说明                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 目标镜像         | `oryxjs:sha-${SHORT_SHA}`（构建时 `--build-arg "APP_RELEASE=sha-${SHORT_SHA}"`）                                  | `oryxjs:sha-<old_sha7>`（使用既有保留镜像，不重建）                        | 唯一允许随目标变化的参数                                               |
| 替换前操作       | 若容器存在：`docker stop --time 15 oryxjs` → `docker rm oryxjs`                                                   | 如需留档先导出日志；再 `docker stop --time 15 oryxjs` → `docker rm oryxjs` | 替代 `docker rm -f`；停止后自然退出再移除                              |
| `--name`         | `oryxjs`                                                                                                          | `oryxjs`                                                                   | 一致                                                                   |
| `--stop-timeout` | `15`                                                                                                              | `15`                                                                       | 比应用 `SHUTDOWN_TIMEOUT_MS=10_000` 多 5s 缓冲，覆盖日常 `docker stop` |
| `--log-driver`   | `json-file`                                                                                                       | `json-file`                                                                | 确保 `docker logs` 与后续 Alloy 可读                                   |
| `--log-opt`      | `max-size=20m`、`max-file=5`                                                                                      | `max-size=20m`、`max-file=5`                                               | 起步建议值（约 100 MB 单容器上限，不等同于固定天数）                   |
| `-p`             | `127.0.0.1:3020:3000`                                                                                             | `127.0.0.1:3020:3000`                                                      | 仅绑定回环地址                                                         |
| `-v`             | `/opt/oryxjs/data:/app/.oryxjs`                                                                                   | `/opt/oryxjs/data:/app/.oryxjs`                                            | 沿用原挂载                                                             |
| `--env-file`     | `/opt/oryxjs/.env`（不含 `DIRECT_URL`、`ORYX_RELEASE`）                                                           | `/opt/oryxjs/.env`（不含 `DIRECT_URL`、`ORYX_RELEASE`）                    | 沿用原凭据注入方式                                                     |
| `--restart`      | `unless-stopped`                                                                                                  | `unless-stopped`                                                           | 一致                                                                   |
| 版本来源         | 镜像内 `ENV ORYX_RELEASE`（来自 `ARG APP_RELEASE`）                                                               | 目标旧镜像自带 `ENV ORYX_RELEASE`（早于 L4 则自然省略）                    | 禁止在 `.env` 或 `-e` 传可变版本                                       |
| 健康检查         | 轮询 `http://127.0.0.1:3020/health`（30 × 2s）；失败保留现场并经 `.github/scripts/filter-ci-logs.jq` 输出安全摘要 | `curl -fsS http://127.0.0.1:3020/health` 并核对日志 `release`              | 均不自动回滚                                                           |

### 2. 实际镜像标签到 `release` 的校验与注入（`FR-001`–`FR-003`）

- **构建期注入**：`Dockerfile` Stage 3 `runner` 在 `ENV PORT=3000` 之后追加：

  ```dockerfile
  ARG APP_RELEASE=
  ENV ORYX_RELEASE=${APP_RELEASE}
  LABEL org.opencontainers.image.version="${APP_RELEASE}"
  ```

  放在最终 `runner` 阶段尾部且位于 `COPY` 之前或之后？（放在 `COPY` 之后、`USER node-app` 之前最优，连 `COPY` 层缓存也不会随 commit SHA 变更而失效！）
- **运行时校验**：`apps/web/server/start.mjs` 使用已导出的 `validateReleaseTag(process.env.ORYX_RELEASE)`（规则 `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`，与 L1/L2 完全一致）；仅当返回合法非空字符串时传入 `createLogger({ name: "oryxjs-web", release })`；缺失、空串、超长或含非法字符时省略 `release`，不报错不阻塞启动。
- **防覆盖与防漂移**：`createLogger` 已将 `release` 纳入 `PROTECTED_CONTEXT_KEYS`，业务日志或入站请求无法覆盖；`deploy.yml` 严禁将 `ORYX_RELEASE` 或 `APP_RELEASE` 写入 `oryxjs.env`；`docs/Deployment.md` 警示不得手工写入 `/opt/oryxjs/.env`（防止 `--env-file` 覆盖镜像内 `ENV`）。
- **向后兼容**：本地无 `--build-arg` 构建（默认空）省略 `release`；回滚到早于 L4 的旧镜像时，旧镜像不读 `ORYX_RELEASE`，正常运行并省略 `release`。

### 3. 优雅停机超时与异常处理（`FR-006`）

- 应用内部 `apps/web/server/start.mjs` 已有 `SHUTDOWN_TIMEOUT_MS = 10_000`（`SIGTERM` → `server_stopping` → `server.close()` → `disconnectDb()` → `server_stopped` → `process.exit(0)`；超时则 `server_shutdown_timeout` → `process.exit(1)`）。
- 容器替换前先 `docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1` 检查存在性：
  - **存在**：先执行 `docker stop --time 15 "${CONTAINER_NAME}"`（给予 10s 内部清理 + 5s 缓冲，覆盖正常退出与 `server_shutdown_timeout` 落盘；若容器已处于 `exited`/`created` 状态，`docker stop` 会直接返回 `0`），再执行 `docker rm "${CONTAINER_NAME}"`（不加 `-f`）。
  - **异常处理**：若 `docker stop` 或 `docker rm` 失败（如 Docker daemon 异常），`set -euo pipefail` 立即中止而不盲目启动冲突容器，保留现场交由运维处理。若启动新容器后 `/health` 失败，仍保留失败容器现场供人工排查，不自动回滚。
  - **首次部署（容器不存在）**：跳过停止与删除，直接 `docker run`。

### 4. CI 失败安全诊断与 fail-closed 回退（`FR-007`）

- `deploy.yml` `Build and run on server` 优先使用 `ssh tencent KEY=VAL ... bash -s <<'EOF'`（带引号 heredoc，避免未转义变量在 runner 端误展开）。
- `deploy.yml` `Wait for health on server` 将**健康轮询与状态采集**和**日志拉取与过滤**拆为两条独立的 `ssh` 调用：
  1. 轮询 `http://127.0.0.1:${HOST_PORT}/health`（30 × 2s）；在第 30 次失败时，远端仅打印精确锚定容器的非敏感运行元数据（`docker ps -a --filter "name=^/${CONTAINER_NAME}$" --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.RunningFor}}"` 及 `docker inspect --format 'exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' "${CONTAINER_NAME}"`），以退出码 `1` 返回；
  2. runner 捕获轮询失败后，再发起独立 `ssh` 调用（其 stdout **仅**包含 `docker logs --tail=200 "${CONTAINER_NAME}" 2>&1`，不混杂轮询进度行或 `docker ps`），并在 **runner 侧**管道送入 `jq -Rc -s -f .github/scripts/filter-ci-logs.jq`；
  3. **Fail-closed**：若 runner 上 `jq` 缺失、过滤器脚本失败或退出码非 0，**不打印任何原始容器日志**，仅打印固定提示（`{"diagnostic":"ci_log_filter_summary","omittedLines":"all","reason":"filter_unavailable_or_failed"}`）并保持 job 失败退出码 `1`。
- 过滤脚本严格遵守白名单投影与计数（详见 [`contracts/deployment-logging-contract.md`](contracts/deployment-logging-contract.md) §4），确保敏感样本与非 JSON 原文零输出。

### 5. 失败回退与兼容策略

- **部署前失败（`quality` / `build` / `docker stop` 失败）**：不触及已运行容器或明确停在现场报错。
- **新容器 `/health` 失败**：保留新容器现场、CI 只输出过滤后摘要；运维按 `docs/Deployment.md` §3 登录受控终端排查或手动回滚至 `oryxjs:sha-<old_sha7>`。
- **回滚至早于 L4 的旧镜像**：镜像可正常启动，旧日志无 `release`；文档注明不可据此判定回滚失败。
- **旧容器删除不可逆边界**：`docs/Deployment.md` §3 与 §4 醒目标注——本批不承诺跨版本历史留存，旧容器删除前如需保留日志须先单独导出。

### 6. FR 到设计位置映射表

| FR     | 设计与改动位置                                                                                                    | 主要验证方式                                      |
| ------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| FR-001 | `Dockerfile`（`ARG`/`ENV`）、`apps/web/server/start.mjs`、`apps/web/src/server/logger.ts`（`validateReleaseTag`） | 单测 + 隔离 Docker A/B 实测                       |
| FR-002 | 复用 `packages/core/src/logger/logger.ts` `PROTECTED_CONTEXT_KEYS`；仅写 JSON 正文                                | `logger.test.ts`（既有）+ 契约检查                |
| FR-003 | `Dockerfile` 尾部固化、`deploy.yml` 禁写 `.env`、`docs/Deployment.md` 警示                                        | `deploy-config.test.ts` + 隔离 **A → B → A** 演练 |
| FR-004 | `deploy.yml` 与 `docs/Deployment.md` §3 统一参数对照表                                                            | `deploy-config.test.ts` 逐项断言                  |
| FR-005 | `deploy.yml` 与 `docs/Deployment.md` §3 `--log-driver json-file --log-opt max-size=20m --log-opt max-file=5`      | `deploy-config.test.ts` + 隔离容器轮转实测        |
| FR-006 | `deploy.yml` 与 `docs/Deployment.md` §3 `docker stop --time 15` + `--stop-timeout 15` + `docker rm`               | `deploy-config.test.ts` + 隔离停机日志完整度实测  |
| FR-007 | `.github/scripts/filter-ci-logs.jq`、`deploy.yml` 失败分支（fail-closed）                                         | Vitest 跑 `jq` 合成样本测试 + 隔离失败模拟        |
| FR-008 | `docs/Deployment.md` §3/§4 旧容器删除边界与导出提醒                                                               | `deploy-config.test.ts` 文档契约断言              |
| FR-009 | `docs/Deployment.md` §4 按 `release` 筛选示例、兼容旧日志与非 JSON 行                                             | 混合样本 `jq` 命令实测                            |
| FR-010 | [`quickstart.md`](quickstart.md) 隔离演练（独立名/端口/临时目录）                                                 | 本机 Docker 实测并单独记录（不连生产）            |
| FR-011 | 保持根目录 `docker-compose.yml` 零改动并在 `docs/Deployment.md` 提示两者独立                                      | `git diff` 确认零改动 + 文档断言                  |

### 7. 测试分层与人工验证

1. **自动化离线层（Vitest，纳入 `pnpm verify`）**：
   - `apps/web/src/server/deploy-config.test.ts`：
     - `Dockerfile` 断言（`runner` 阶段含 `ARG APP_RELEASE=`、`ENV ORYX_RELEASE=${APP_RELEASE}`、保留无迁移/`USER node-app`/`DIRECT_URL` 禁止）。
     - `deploy.yml` 断言（`--build-arg "APP_RELEASE=`、`docker stop --time 15`、`docker rm` 无 `-f`、`--stop-timeout 15`、`--log-driver json-file`、`max-size=20m`、`max-file=5`、`filter-ci-logs.jq` fail-closed、`oryxjs.env` 不含 `ORYX_RELEASE`/`APP_RELEASE`、保留既有 `main`-only/回环/`DIRECT_URL` 禁止）。
     - `start.mjs` release 注入静态/子进程验证（合法 `ORYX_RELEASE=sha-a1b2c3d` 输出 `release`；缺失/非法时省略 `release`；保留 `SHUTDOWN_TIMEOUT_MS = 10_000`）。
     - `filter-ci-logs.jq` 实跑断言（如本机无 `jq` 则显式失败或清晰注明？按本机已确认有 `jq 1.6` 且 CI `ubuntu-latest` 内置 `jq`，直接用 `execFileSync("jq", ...)` 实测合成敏感样本、合法 JSON、嵌套敏感键、非 JSON 行、非法 `err`、大对象截断等；0 敏感泄漏、精确 `omittedLines` 计数）。
     - `docs/Deployment.md` 断言（§3 参数与 `deploy.yml` 对齐、删除前导出提示、禁写 `ORYX_RELEASE` 进 `.env`、Compose 独立提醒、§4 按 `release` 筛选示例、早于 L4 旧版回滚说明）。
2. **本地隔离容器演练（非 Mock，详见 [`quickstart.md`](quickstart.md)）**：
   - 独立容器名 `oryxjs-l4-rehearsal`、独立回环端口 `127.0.0.1:13020:3000`、独立临时目录（无真实 DB/SMTP/密钥）。
   - 执行 **A (`sha-000000a`) → B (`sha-000000b`) → A (`sha-000000a`)** 切换、验证 `release`、验证 15s 优雅停机完整输出 `server_stopping` & `server_stopped`、使用小阈值（如 `max-size=1m max-file=3`）实测真实 Docker `json-file` 轮转可读、以及用合成敏感 + 非 JSON 日志流实测 `filter-ci-logs.jq`。
3. **待授权人工核实（不在本批执行）**：
   - 腾讯云宿主 Docker 默认日志驱动、`/etc/docker/daemon.json` 是否覆盖 `max-size`/`max-file`、磁盘/内存余量、替换停机窗口与真实 `main` 发布/回滚复核（对应 `spec.md` PC-5）。

## Complexity Tracking

> 无宪章违规项，无需填报豁免。
