# Phase 0 Research: Web 发布、日志轮转与版本关联（L4）

**Feature**: [`specs/016-logging-deployment/spec.md`](spec.md)\
**Date**: 2026-12-21\
**Status**: 全部关键决策已基于现仓源码核实并收敛，无未决阻断项。

## 1. 镜像版本 `release` 的注入位置与层缓存策略

- **Decision**: 在 `Dockerfile` 最终 `runner` 阶段的 `COPY` 之后、`USER node-app` 之前新增 `ARG APP_RELEASE=`、`ENV ORYX_RELEASE=${APP_RELEASE}` 与 `LABEL org.opencontainers.image.version="${APP_RELEASE}"`；`.github/workflows/deploy.yml` 构建时传入 `--build-arg "APP_RELEASE=sha-${SHORT_SHA}"`；`apps/web/server/start.mjs` 通过 `@oryxjs/core` 已导出的 `validateReleaseTag(process.env.ORYX_RELEASE)` 读取并传给 `createLogger({ name: "oryxjs-web", ...(release ? { release } : {}) })`。
- **Rationale**:
  - 符合 Clarify Q1（Option A）：版本随镜像固化，回滚到任意旧镜像天然带回其构建时的真实版本（早于 L4 的旧镜像自动省略 `release`），不需要在 `/opt/oryxjs/.env` 维护可变版本值。
  - 将 `ARG`/`ENV` 放在 `runner` 尾部、`COPY` 之后，保证每次 commit SHA 变化**不会**使 `pruner`、`builder` (`pnpm install` / `build`) 以及 `runner` 的 `COPY` 文件层缓存失效，保护腾讯云单机 BuildKit 构建速度。
  - 复用已提交于 `7ba1b9d` 的 `validateReleaseTag()` 与 `PROTECTED_CONTEXT_KEYS`，零改动 `packages/core/src/logger/*`（规避与 L3 未提交改动冲突）。
  - Docker `--env-file` 在运行时会覆盖镜像内 `ENV`，因此必须在 `deploy.yml` 禁止渲染 `ORYX_RELEASE`/`APP_RELEASE` 进 `oryxjs.env`，并在 `docs/Deployment.md` 提示运维不要手工写入 `/opt/oryxjs/.env`。
- **Alternatives considered**:
  - **在 `builder` 或 `runner` 顶部声明 `ARG APP_RELEASE`**：每次构建 SHA 不同会导致后续所有层缓存失效，显著拖慢云主机本地构建，已拒绝。
  - **通过 `.env` 或 `docker run -e` 传入**：手动回滚容易漏传或误用新版 `.env` 导致版本错标，已在 Q1 拒绝。
  - **读取 `package.json` 的 `version`**：仓库固定 `0.1.0`，无法区分每次发布的 commit 版本，已拒绝。

## 2. 优雅停机超时与容器替换顺序

- **Decision**: 替换与手动回滚统一先执行 `docker container inspect` 判存；若存在则依次 `docker stop --time 15 oryxjs`、`docker rm oryxjs`（去掉 `-f`）；`docker run` 显式加 `--stop-timeout 15`。
- **Rationale**:
  - 现仓核实：`apps/web/server/start.mjs` 第 75 行固定 `SHUTDOWN_TIMEOUT_MS = 10_000`，处理 `SIGINT`/`SIGTERM` 时依次执行 `server.close()` → `disconnectDb()` → `server_stopped` → `process.exit(0)`（超时则记 `server_shutdown_timeout` 并 `exit(1)`）。
  - Docker `docker stop` 默认超时也是 `10s`，直接与 `SHUTDOWN_TIMEOUT_MS = 10_000` 竞态，可能提前发送 `SIGKILL` 截断关闭日志。采用 Clarify Q2（Option A）的 `15s`（留 5s 缓冲）并在自然退出后移除，兼顾日志完整性与最小停机窗口。
  - 同时在 `docker run` 设置 `--stop-timeout 15`，使宿主重启或运维手工执行 `docker stop oryxjs` 时也沿用相同 15s 缓冲。
  - 对已停止/异常退出的容器，Docker `docker stop` 返回退出码 `0`，随后 `docker rm` 正常移除；若 `docker stop` 或 `docker rm` 因 daemon 错误返回非 `0`，`set -euo pipefail` 立即中止并保留现场。
- **Alternatives considered**:
  - **保留 `docker rm -f`**：直接发送 `SIGKILL`，应用无法执行 `server.close()`/`disconnectDb()` 或输出 `server_stopped`，已在 Q2 拒绝。
  - **`docker stop --time 20` + 退出后 `sleep 2`**：拉长异常时的停机窗口且本批无外部采集器需要尾部等待，已在 Q2 拒绝。

## 3. Docker 日志驱动与轮转建议值

- **Decision**: 在生产 `deploy.yml` 与 `docs/Deployment.md` §3 手动回滚命令中统一显式指定 `--log-driver json-file --log-opt max-size=20m --log-opt max-file=5`（单容器约 100 MB）。
- **Rationale**:
  - 对齐 `docs/logging-platform-design.md` §5 建议起步值，确保 `docker logs` 及后续 L5/L6 Alloy 均可读取。
  - 明确区分“建议容量上限（约 100 MB）”与“实际保留时长 / 目标宿主磁盘预算”——真实保留时长取决于写入速率，目标宿主机 `/etc/docker/daemon.json` 是否覆盖该选项及可用磁盘仍列为生产接入前外部核实项（PC-5）。
  - 隔离演练时由于写入 20m × 5 耗时耗盘，演练使用相同参数语义的缩小阈值（例如 `max-size=1m max-file=3`）验证真实 Docker `json-file` 轮转行为，再单独核对 `20m × 5` 参数与契约测试。
- **Alternatives considered**:
  - **`local` 驱动**：虽然压缩更好，但需核实与后续 L5/L6 Docker Engine 日志 API 及 Alloy 兼容性；设计文档已明确统一 `json-file`，保持一致。
  - **仅靠 `/etc/docker/daemon.json`**：容器级显式声明可防止宿主机未配置默认上限导致单容器无界增长，且让自动发布与手动回滚参数完全可见、可测试。

## 4. CI 失败诊断过滤方案（fail-closed）

- **Decision**: 新增 `.github/scripts/filter-ci-logs.jq`（兼容 `jq 1.6`），`deploy.yml` 的 `Wait for health on server` 失败分支在 runner 端用 `jq -Rc -s -f .github/scripts/filter-ci-logs.jq` 过滤远端回传的 `docker logs --tail=200 "${CONTAINER_NAME}" 2>&1`；若 `jq` 不可用或过滤脚本退出非 0，**不打印任何原始日志行**（fail-closed），仅输出固定省略提示。
- **Rationale**:
  - 符合 Clarify Q3（Option A）：只输出合法 JSON 对象中的受控白名单标量字段（`time`、`level`、`name`、`module`、`event`、`release`、`traceId`、`method`、`path`、`status`、`durationMs`、`code`、`signal`、`timeoutMs`、`host`、`port`、`nodeEnv`、`reason`、`err: {type, code}` 以及符合固定事件名格式的 `msg`），丢弃其他全部键（如 `url`、`email`、`to`、`stack`、`cause`、`err.summary` 等）。
  - 兼容 `jq 1.6`（本地已实测 `jq-1.6`，避免使用 `jq 1.7`-only 语法）且无需在 `deploy` job 额外执行 `setup-node`。
  - `.github/scripts/filter-ci-logs.jq` 独立于 Docker 构建上下文（`deploy.yml` `tar` 打包不必包含它），但在 `actions/checkout@v4` 后直接存在于 runner 工作区，并可由 Vitest 通过 `execFileSync("jq", ...)` 直接执行单测验证真实脚本行为。
- **Alternatives considered**:
  - **内联 shell/jq 字符串写在 YAML 中**：难阅读、易出现引号转义 bug、难以在 Vitest 中直接针对真实文件做回归测试，已拒绝。
  - **Node.js 过滤脚本**：需要在 `deploy` job 增加 `setup-node` 步骤或要求远端容器正常运行（启动崩溃时容器内 node 可能已不可用），复杂度高于 `jq`。
  - **原样打印 `docker logs --tail=200`**：无法拦截启动前崩溃或第三方 Prisma 非 JSON 行里的敏感信息，已在 Q3 拒绝。

## 5. 本地 Compose 边界与工作区隔离

- **Decision**: 不改动根目录 `docker-compose.yml`（Clarify Q4 = Option A）；不改动 `packages/core/src/logger/*`（L3 未提交改动）；不改动 `packages/storage/**`、`apps/cli/**`、`docs/structured-logging-design.md` 等无关文件。
- **Rationale**:
  - 线上发布链路不经过 `docker-compose.yml`；最小改动面可降低回归风险。
  - L3（`015-agent-runtime-logging`）正有未提交修改在 `packages/core/src/logger/logger.ts` 与 `sanitize-log.ts`，本批直接复用其已提交的 `createLogger` 与 `validateReleaseTag` 导出即可，零冲突风险。

## 6. 隔离环境实测方案（无真实 DB/生产依赖）

- **Decision**: 本机 Docker（已实测 `28.3.2`）使用独立容器名 `oryxjs-l4-rehearsal`、独立回环端口 `127.0.0.1:13020:3000`、临时挂载目录 `/tmp/oryxjs-l4-rehearsal-*` 与纯合成环境变量（`DATABASE_URL` 为占位连接串，仅验证启动、`/health`、`/api/v1/ping`、`/api/v1/me` 未登录或错误响应、优雅停机、版本切换与轮转），演练结束立即清理测试容器、临时目录与临时标签。
- **Rationale**:
  - 检查 `apps/web/src/routes/health.ts` / 启动器行为即可在无真实外部 DB 时验证 `/health`（或若需确认 `/health` 是否探测 DB，将在实施与演练时实测并在 `quickstart.md` 中区分无 DB 占位与可选本地 `postgres`）。
  - 严格隔离，绝不触碰已有 `oryxjs` 容器、3000/3020 端口或任何生产凭据。
