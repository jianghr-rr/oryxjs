# Tasks: Web 发布、日志轮转与版本关联（L4）

**Input**: [`spec.md`](spec.md)、[`plan.md`](plan.md)、[`research.md`](research.md)、[`data-model.md`](data-model.md)、[`contracts/deployment-logging-contract.md`](contracts/deployment-logging-contract.md)、[`quickstart.md`](quickstart.md)\
**Feature Dir**: `specs/016-logging-deployment`\
**Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支）\
**Prerequisites**: 宪章 `v2.0.0`、ADR-0001、L1/L2 已提交于 `7ba1b9d`（零数据库变更、零新增 npm 依赖、不改 `docker-compose.yml`、不碰触 L3 未提交改动 `packages/core/src/logger/*`）

> **重要说明**：
> - `apps/web` 生产进程存在 **两处** `createLogger({ name: "oryxjs-web" })` 实例：[`apps/web/server/start.mjs`](../../apps/web/server/start.mjs#L12)（生命周期与 HTTP 访问日志）与 [`apps/web/src/server/logger.ts`](../../apps/web/src/server/logger.ts#L3)（`webLogger`，供 `api_error` 等服务端诊断使用）。本批须同时接线 `validateReleaseTag(process.env.ORYX_RELEASE)`。`apps/web/vite.config.ts` 仅用于本地开发，不在生产容器运行，无需改动。
> - `apps/web/src/routes/health.ts` 仅返回内存状态 JSON（不查询数据库），因此隔离 Docker 演练无需真实 PostgreSQL。
> - **若执行环境缺少 Docker**：Phase 5（`T014`–`T017`）**必须保持未勾选 `[ ]`** 并标注为“无 Docker 环境，待补测”，严禁跳过或伪造实测结果（当前本地已确认 `Docker version 28.3.2` 与 `jq-1.6` 可用）。

## Format: `[ID] [P?] [Story?] Description`

- **`[P]`**：可真正并行（不同文件，无未完成前置依赖）
- **`[Story]`**：仅用户故事阶段任务标注（`[US1]`–`[US4]`）；Phase 5/6 跨故事验证与收口任务不标故事
- **路径**：全部为仓库相对真实路径

---

## Phase 1: US1 (P1) — 镜像版本固化与运行时 `release` 关联 🎯 MVP

**Goal**: 在构建镜像阶段仅于最终 `runner` 尾部固化 `APP_RELEASE` → `ENV ORYX_RELEASE`（不失效构建缓存），并让 `apps/web` 全部生产服务端 logger 经既有 `validateReleaseTag()` 校验后输出受保护的 `release` 字段（缺失/非法省略，业务字段不可覆盖）。

**Independent Test**: 无需 Docker 或数据库即可通过 Vitest 单测验证合法/缺失/空/非法 `ORYX_RELEASE` 与防覆盖行为；后续可在隔离 Docker 中独立验证单镜像启动日志。

### Tests（先于实现，编写后需先确认失败）

- [x] T001 [P] [US1] 新增 Web 运行时 `release` 校验测试 `apps/web/src/server/release-logger.test.ts`：
  - 对 `apps/web/src/server/logger.ts`（`webLogger`）做**行为级**测试（`vi.resetModules()` 配合临时 `process.env.ORYX_RELEASE` 与 `destination` / `createLogger` spy）：覆盖 `ORYX_RELEASE=sha-a1b2c3d` 输出受保护 `release`、业务对象传 `release: "spoofed"` 无法覆盖、缺失/空串/含空白或非法符号（如 `bad tag!`）时省略 `release` 且不抛错；
  - 对 `apps/web/server/start.mjs`（因含顶层 `serve()` 副作用不可直接 `import`）做静态契约校验（确认导入 `validateReleaseTag`、读取 `process.env.ORYX_RELEASE` 并按条件传给 `createLogger`），实际启动行为由 `T015` 隔离 Docker 覆盖。\
    **验收**：实现前运行 `pnpm --filter @oryxjs/web test` 对应新用例失败；`T004`/`T005` 完成后全绿。
- [x] T002 [US1] 扩展 `apps/web/src/server/deploy-config.test.ts` 中 `Dockerfile` 契约用例：断言 Stage 3 `runner` 在 `COPY` 指令之后、`USER node-app` 之前声明 `ARG APP_RELEASE=`、`ENV ORYX_RELEASE=${APP_RELEASE}` 与 `LABEL org.opencontainers.image.version="${APP_RELEASE}"`；同时保留既有禁止 `prisma migrate`、`db push`、`DIRECT_URL` 及保留 `USER node-app`、`CMD ["node", "server/start.mjs"]` 断言。**验收**：实现前新增断言失败，`T003` 完成后全绿。

### Implementation

- [x] T003 [P] [US1] 更新 `Dockerfile`（依赖 `T002`）：在 Stage 3 `runner` 的全部 `COPY` 指令之后、`USER node-app` 之前追加 `ARG APP_RELEASE=`、`ENV ORYX_RELEASE=${APP_RELEASE}` 与 `LABEL org.opencontainers.image.version="${APP_RELEASE}"`；不改动 Stage 1 `pruner` / Stage 2 `builder`、基础镜像版本、迁移禁令或 `HEALTHCHECK`。**验收**：`T002` 断言通过。
- [x] T004 [P] [US1] 更新 `apps/web/server/start.mjs`（依赖 `T001`）：从 `@oryxjs/core` 追加导入 `validateReleaseTag`，读取 `const release = validateReleaseTag(process.env.ORYX_RELEASE);` 并以 `createLogger({ name: "oryxjs-web", ...(release ? { release } : {}) })` 创建 logger；保持 `SHUTDOWN_TIMEOUT_MS = 10_000`、`server.close()`、`disconnectDb()`、全部既有生命周期事件名与中间件顺序不变。**验收**：`T001` 相关断言与 `node --check apps/web/server/start.mjs` 通过。
- [x] T005 [P] [US1] 更新 `apps/web/src/server/logger.ts`（依赖 `T001`）：同样通过 `@oryxjs/core` 的 `validateReleaseTag(process.env.ORYX_RELEASE)` 创建 `webLogger`（`createLogger({ name: "oryxjs-web", ...(release ? { release } : {}) })`），确保 `api_error` 等服务端诊断日志携带与 `start.mjs` 一致的受保护 `release` 字段（不碰触 `packages/core/src/logger/*`）。**验收**：`T001` 全绿，且 `apps/web/src/routes/api/v1/-me.test.ts` 无回归。

**Checkpoint（US1 / MVP 完成）**: 镜像构建期版本固化与 Web 全部生产日志 `release` 接线已完成，可独立通过 Vitest 验证。

---

## Phase 2: US2 (P1) — 容器日志轮转、统一参数与优雅停机

**Goal**: 在 `.github/workflows/deploy.yml` 实现构建时注入 `APP_RELEASE`、替换前先 `docker stop --time 15` 再 `docker rm`（移除 `-f`）、启动时显式指定 `--stop-timeout 15` 与 `json-file` 轮转建议值（`max-size=20m`、`max-file=5`），保持回环绑定、原挂载、原 Secrets 注入且禁止将 `ORYX_RELEASE`/`APP_RELEASE` 或 `DIRECT_URL` 写入 `oryxjs.env`。

**Independent Test**: 通过 `apps/web/src/server/deploy-config.test.ts` 契约测试核验自动发布参数与异常中止语义（无需连接云主机或触发真实发布）。

### Tests（先于实现，编写后需先确认失败）

- [x] T006 [US2] 扩展 `apps/web/src/server/deploy-config.test.ts` 中 `deploy.yml` 契约用例（依赖 `T002` 完成同文件编辑）：断言 `Build and run on server` 采用 `bash -s <<'EOF'` 带引号 heredoc 并在 `ssh` 前显式传递环境参数（同步更新原有第 43–46 行回环断言，仍严格锁死 `127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}`，不得放宽回环约束）；断言 `--build-arg "APP_RELEASE=`（传 `sha-${SHORT_SHA}` 对应输出）、容器存在性判断 + `docker stop --time 15` + `docker rm`（禁止 `docker rm -f`）、`--stop-timeout 15`、`--log-driver json-file`、`--log-opt max-size=20m`、`--log-opt max-file=5`；断言 `oryxjs.env` 渲染块绝不包含 `ORYX_RELEASE` 或 `APP_RELEASE`；保留既有 `main`-only、`pnpm verify`、`umask 077`、`chmod 600`、`DIRECT_URL` 禁止断言。**验收**：实现前新断言失败，`T007` 完成后全绿。

### Implementation

- [x] T007 [US2] 更新 `.github/workflows/deploy.yml`（依赖 `T003`、`T006`）：
  1. 在 `tags` 步骤输出 `image_tag=sha-${SHORT_SHA}`；
  2. 将 `Build and run on server` 改为 `ssh tencent REMOTE_DIR=... IMAGE_NAME=... IMAGE_TAG=... IMAGE_REF=... CONTAINER_NAME=... HOST_PORT=... CONTAINER_PORT=... CLEAR_CACHE=... bash -s <<'EOF'`（带引号 heredoc，避免未转义变量在 runner 端误展开）；
  3. 在 `docker build` 全部分支（`--no-cache`、`--cache-from`、首次构建）统一追加 `--build-arg "APP_RELEASE=${IMAGE_TAG}"`；
  4. 替换 `docker rm -f` 为：若 `docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1`，依次执行 `docker stop --time 15 "${CONTAINER_NAME}"` 与 `docker rm "${CONTAINER_NAME}"`（若 stop/rm 报错，`set -euo pipefail` 立即中止保留现场，不盲目启动新容器）；
  5. 在 `docker run -d` 追加 `--stop-timeout 15`、`--log-driver json-file`、`--log-opt max-size=20m`、`--log-opt max-file=5`，保留 `-p "127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}"`、`-v "${DATA_DIR}:/app/.oryxjs"`、`--env-file "${REMOTE_DIR}/.env"`、`--restart unless-stopped`；
  6. 确认 `oryxjs.env` 渲染步骤不含 `ORYX_RELEASE`、`APP_RELEASE`、`DIRECT_URL`。\
     **验收**：`T006` 契约测试通过，YAML 语法合法。

**Checkpoint（US2 完成）**: 自动发布工作流已满足版本固化传入、轮转配额、15s 优雅停机与异常处理约束。

---

## Phase 3: US3 (P2) — CI 健康检查失败安全诊断（fail-closed）

**Goal**: 新增零 npm 依赖、兼容 `jq 1.6` 的 `.github/scripts/filter-ci-logs.jq`，并在 `.github/workflows/deploy.yml` 健康检查失败分支中保留失败容器现场、最多读取末尾 200 行并经该脚本按白名单字段安全投影（非 JSON 或异常行仅输出省略计数；`jq` 缺失或异常退出时省略全部原始日志）。

**Independent Test**: 通过 Vitest 实跑 `jq` 过滤器处理纯合成混合敏感日志，验证 0 敏感泄漏、精确计数与白名单字段；通过 `deploy-config.test.ts` 验证工作流调用路径与 fail-closed 回退。

### Tests（先于实现，编写后需先确认失败）

- [x] T008 [P] [US3] 新增 `.github/scripts/filter-ci-logs.jq` 实跑测试 `apps/web/src/server/filter-ci-logs.test.ts`：使用 `node:child_process` 的 `execFileSync("jq", ["-Rc", "-s", "-f", ".github/scripts/filter-ci-logs.jq"])` 校验纯合成样本，覆盖：
  - 合法 JSON 事件保留白名单字段（`time`/`level`/`name`/`module`/`event`/`release`/`traceId`/`method`/`path`/`status`/`durationMs`/`code`/`signal`/`timeoutMs`/`host`/`port`/`nodeEnv`/`reason`/`err.{type,code}` 及固定格式 `msg`）；
  - 丢弃 `url`、`email`、`to`、`password`、`token`、`databaseUrl`、`err.summary`、`err.stack`、自由文本 `msg` 与任意未知嵌套键；
  - 校验非法 `path`（含 `?`/`#`/空白）、非法 `traceId`、超范围 `status`/`port` 时丢弃该字段；
  - 非 JSON 行（如模拟 Prisma 连接串报错）与无可投影字段的 JSON 对象省略原文并准确计入 `omittedLines`；
  - 末尾固定输出 `ci_log_filter_summary`（含 `totalLines`/`emittedLines`/`omittedLines`/`reason`）；若运行环境缺少 `jq`，测试必须给出明确安装提示并**失败**（不得静默跳过误报 0 泄漏）。\
    **验收**：实现前运行失败（脚本未创建），`T010` 完成后全绿。
- [x] T009 [US3] 扩展 `apps/web/src/server/deploy-config.test.ts` 中 `deploy.yml` 失败诊断契约用例（依赖 `T006` 完成同文件编辑）：断言 `Wait for health on server` 将“健康轮询”与“日志拉取”拆为两条独立 `ssh` 调用；断言失败分支保留容器（无 `docker rm`、无自动回滚）、使用精确锚定 `--filter "name=^/${CONTAINER_NAME}$"` 输出容器状态/退出码/OOM/重启次数、第二条 `ssh` 仅拉取 `--tail=200` 并通过 **runner 端** `.github/scripts/filter-ci-logs.jq` 过滤，且包含 `jq` 缺失/失败时省略全部原文的 fail-closed 回退分支（不直接向 CI 打印未过滤 `docker logs`）。**验收**：实现前新断言失败，`T011` 完成后全绿。

### Implementation

- [x] T010 [P] [US3] 新增 `.github/scripts/filter-ci-logs.jq`（依赖 `T008`）：按 [`data-model.md`](data-model.md) §4.1–4.2 与 [`contracts/deployment-logging-contract.md`](contracts/deployment-logging-contract.md) §4 实现严格白名单投影、字段正则/范围校验、非 JSON 与异常行计数及末尾 `ci_log_filter_summary` 输出，**严禁使用 `jq 1.7`-only 语法**（须兼容 `jq 1.6`）。**验收**：`T008` 全部断言通过。
- [x] T011 [US3] 更新 `.github/workflows/deploy.yml` 的 `Wait for health on server` 步骤（依赖 `T007`、`T009`、`T010`）：
  1. 第一条 `ssh` 仅负责轮询 `/health`（30 × 2s），失败时输出精确锚定容器 `docker ps -a --filter "name=^/${CONTAINER_NAME}$" --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.RunningFor}}"` 及 `docker inspect --format 'exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' "${CONTAINER_NAME}"` 并以 `exit 1` 结束；
  2. runner 捕获轮询失败后执行第二条独立 `ssh`（stdout 仅含 `docker logs --tail=200 "${CONTAINER_NAME}" 2>&1`，不混杂轮询进度行），并在 runner 侧经 `jq -Rc -s -f .github/scripts/filter-ci-logs.jq` 输出；若 `jq` 不可用或执行失败，仅打印 `{"diagnostic":"ci_log_filter_summary","omittedLines":"all","reason":"filter_unavailable_or_failed"}`（严禁回退打印原始日志），保持 `exit 1` 且不删除容器、不自动回滚。\
     **验收**：`T009` 断言通过。

**Checkpoint（US3 完成）**: CI 失败诊断已实现 fail-closed 白名单过滤与现场保留，可独立验收。

---

## Phase 4: US4 (P3) — 手动回滚与版本排查文档同步

**Goal**: 同步更新 `docs/Deployment.md` §1.5/§3/§4，使手动回滚与 `deploy.yml` 保持同一套参数、补充旧容器删除前导出提醒、按 `release` 筛选示例、早于 L4 旧镜像回滚兼容说明、禁手工写 `ORYX_RELEASE` 至 `/opt/oryxjs/.env` 提醒以及 `docker-compose.yml` 与线上独立提醒。

**Independent Test**: 通过 `deploy-config.test.ts` 文档契约检查与合成多版本日志 `jq` 筛选命令验证文档准确性。

### Tests（先于实现，编写后需先确认失败）

- [x] T012 [US4] 扩展 `apps/web/src/server/deploy-config.test.ts` 中 `docs/Deployment.md` 契约用例（依赖 `T009` 完成同文件编辑）：断言 §3 手动回滚包含 `docker stop --time 15`、`docker rm`（不含 `docker rm -f`）、`--stop-timeout 15`、`--log-driver json-file`、`--log-opt max-size=20m`、`--log-opt max-file=5`、`-p 127.0.0.1:3020:3000`、旧容器删除前导出提醒、回滚早于 L4 旧镜像省略 `release` 说明、禁手工写 `ORYX_RELEASE` 进 `/opt/oryxjs/.env` 提示、`docker-compose.yml` 独立提示；断言 §4 含按 `release` 筛选 `jq` 示例与保留 `docker logs -t` 禁令。**验收**：实现前新断言失败，`T013` 完成后全绿。

### Implementation

- [x] T013 [US4] 更新 `docs/Deployment.md`（依赖 `T011`、`T012`）：
  1. §1.5 简述发布构建固化 `APP_RELEASE`、优雅停机、日志轮转及失败安全摘要行为（保留现有 Secrets 表与 `DIRECT_URL` 约束）；
  2. §2.2 再次明确根目录 `docker-compose.yml` 仅用于本地验证，修改它不会自动影响线上 `docker run`；
  3. §3 重写手动回滚步骤：检查现有镜像标签 → （可选）删除前导出旧容器日志 → `docker stop --time 15 oryxjs` → `docker rm oryxjs` → 与 `deploy.yml` 完全一致的 `docker run` 参数（注明勿在 `/opt/oryxjs/.env` 手工添加 `ORYX_RELEASE`，注明回滚早于 L4 旧镜像会省略 `release`，注明 `20m × 5` 约 100 MB 为建议轮转上限而非固定保留天数且不承诺跨版本留存）→ `/health` 与日志 `release` 核验；
  4. §4 新增按 `release` 筛选及兼容缺失 `release`/非 JSON 行的 `jq` 示例，保留既有 `traceId`/错误/慢请求/实时跟随示例与 `docker logs -t` 禁令。\
     **验收**：`T012` 全部断言通过，且文档内 `jq` 命令对混合样本执行退出码 `0`、命中准确。

**Checkpoint（US4 完成）**: 全部代码、工作流、过滤脚本、测试与文档变更已落位，进入隔离演练与工程门禁。

---

## Phase 5: 隔离环境 Docker 实测演练（A → B → A、轮转、停机、CI 过滤）

**Goal**: 按 [`quickstart.md`](quickstart.md) §3–§6 使用**独立容器名 `oryxjs-l4-rehearsal`、独立端口 `127.0.0.1:13020:3000` 和临时目录**完成真实本地容器验证（不触碰线上主机、不触碰已有 `oryxjs` 容器）。

> **无 Docker 回退标记规则**：若执行环境无可用 Docker daemon，**`T014`–`T017` 必须保留 `[ ]` 未勾选状态**并在交付报告中明确列出“无 Docker 环境，隔离容器实测待完成”，严禁口头宣称通过。

- [x] T014 准备纯合成隔离环境与镜像（依赖 `T003`–`T005`）：在 `/tmp/oryxjs-l4-rehearsal-*` 生成不含真实凭据且不含 `DIRECT_URL`/`ORYX_RELEASE` 的 `test.env`；构建 `oryxjs-l4-rehearsal:sha-000000a`、`oryxjs-l4-rehearsal:sha-000000b` 及无 `--build-arg` 的 `oryxjs-l4-rehearsal:no-release`。**验收**：`docker images` 存在三个镜像，且 `docker inspect` 显示 `org.opencontainers.image.version` 分别对应 `sha-000000a`、`sha-000000b`、`""`。
- [x] T015 执行 **A → B → A** 切换、优雅停机与无 `release` 镜像验证（依赖 `T014`）：严格按 [`quickstart.md`](quickstart.md) §3.2–3.4 执行 `docker run`（含 `--stop-timeout 15 --log-driver json-file --log-opt max-size=20m --log-opt max-file=5 -p 127.0.0.1:13020:3000`）→ `/health`、`/api/v1/ping`（含 `x-trace-id`）与 `/api/v1/me`（触发 `webLogger` → `api_error` 核验 `release`）→ `docker stop --time 15` → 检查 `server_stopping` & `server_stopped` 完整写出 → `docker rm` → 切换 B → 回滚回 A → 再测 `no-release`。**验收**：每阶段 100% 日志（含 `server_started`、`http_request`、`api_error`、停机事件）匹配目标 `release`（回滚 A 后 0 条 B 标识）；停机日志完整无截断；`no-release` 正常启动且省略 `release`。
- [x] T016 执行真实 Docker `json-file` 轮转与近期 `docker logs` 可读性验证（依赖 `T014`）：按 [`quickstart.md`](quickstart.md) §4 使用缩小阈值 `--log-driver json-file --log-opt max-size=1m --log-opt max-file=3` 运行一次性测试容器 `oryxjs-l4-rot` 写入超过 3.5 MB 合成 JSON 日志并在末尾写入 `l4-rotation-tail`；核对 `docker logs` 可读到 `l4-rotation-tail`，且容器日志分片体积/数量受 `1m × 3` 约束。**验收**：近期标记 100% 可检索，历史分片数 ≤ 3、单分片 ≤ 1 MB（完成后移除 `oryxjs-l4-rot`）。
- [x] T017 实跑合成敏感 + 非 JSON 样本的 CI 失败过滤并清理隔离环境（依赖 `T010`、`T015`、`T016`）：按 [`quickstart.md`](quickstart.md) §5 执行 `.github/scripts/filter-ci-logs.jq`（验证 0 敏感泄漏、`omittedLines == 1`）；再按 §6 清理 `oryxjs-l4-rehearsal`、临时镜像与 `/tmp/oryxjs-l4-rehearsal-*`。**验收**：过滤器退出码 `0`、敏感样本 0 泄漏；清理后无残留测试容器/临时目录。

---

## Phase 6: 工程门禁、逐文件评审与范围收口

**Purpose**: 执行强制质量门禁，核对范围与依赖零越界，输出完整证据与待授权生产核实清单。

- [x] T018 执行全仓质量门禁 `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build`（依赖 `T001`–`T013`）。**验收**：两条命令退出码均为 `0`，零跳过/失败断言、零新增裸 `console.*`、零类型错误、零未授权高危依赖。
- [x] T019 执行逐文件 diff 评审、范围核查与交付报告（依赖 `T017`、`T018`）：检查 `git status --short` 与 `git diff`，确认：
  - 仅修改 `Dockerfile`、`.github/workflows/deploy.yml`、`.github/scripts/filter-ci-logs.jq`、`apps/web/server/start.mjs`、`apps/web/src/server/logger.ts`、`apps/web/src/server/deploy-config.test.ts`、`apps/web/src/server/release-logger.test.ts`、`apps/web/src/server/filter-ci-logs.test.ts`、`docs/Deployment.md`（及本批 `specs/016-logging-deployment/`）；
  - **零改动**：`docker-compose.yml`、`packages/core/src/logger/*`、`packages/storage/**`、`apps/cli/**`、`specs/015-agent-runtime-logging/`、`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`；
  - 汇总 FR/SC 闭环、离线单测 vs 隔离 Docker 实测分层、宪章与 ADR-0001 核对、逐文件评审结论，以及**待授权的腾讯云主机核实项（PC-5）**。\
    **验收**：评审通过；无任何未经授权的 commit、push、PR、Issue、云主机连接或真实发布。

### T019 评审记录

- 逐文件核对三个构建分支、两处 Web 日志入口、健康检查失败路径、过滤脚本、相关测试及回滚手册。自动替换和回滚均使用 15 秒停止超时与 `json-file`（20m × 5）。CI 仅保留归一化路径，并拒绝带凭据前缀的请求 ID。
- `pnpm verify`（218 个用例）和 `pnpm build` 通过；另按 [Quickstart §5](quickstart.md#5-ci-失败诊断过滤验证合成敏感--非-json) 重放合成样本，三行输入输出两条诊断、一行省略，未输出敏感标记。容器 A → B → A、无版本、优雅停机与轮转沿用 T014–T017 的隔离验收记录，本轮未重跑。
- 按上表核对 FR-001–011 与 SC-001–008。L4 提交不含 Agent 或集中日志平台配置、根 Compose、依赖、Prisma 或迁移变动，符合宪章 v2.0.0 和 ADR-0001。生产未上线；PC-5 宿主机日志驱动、容量与真实发布检查见 [Quickstart §7](quickstart.md#7-待授权的生产主机核实项不在本批执行)。

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1（US1 · MVP）**: 可立即开始，无前置阻断。
- **Phase 2（US2）**: 依赖 `T002`（共用 `deploy-config.test.ts`）与 `T003`（`Dockerfile` `ARG APP_RELEASE=` 就绪）。
- **Phase 3（US3）**: `T008`/`T010`（独立文件 `filter-ci-logs.test.ts` / `filter-ci-logs.jq`）可与 Phase 1/2 并行；`T009` 依赖 `T006`；`T011` 依赖 `T007`、`T009`、`T010`。
- **Phase 4（US4）**: `T012` 依赖 `T009`；`T013` 依赖 `T011`、`T012`。
- **Phase 5（隔离实测）**: `T014` 依赖 `T003`–`T005`；`T015`、`T016` 依赖 `T014`（可并行使用不同测试容器名）；`T017` 依赖 `T010`、`T015`、`T016`。
- **Phase 6（门禁与收口）**: `T018` 依赖 `T001`–`T013`（可与 Phase 5 并行或顺序执行）；`T019` 依赖 `T017`、`T018`。

### Parallel Opportunities（真正可并行项）

- `T001`（`release-logger.test.ts`）∥ `T002`（`deploy-config.test.ts`）∥ `T008`（`filter-ci-logs.test.ts`）
- `T003`（`Dockerfile`）∥ `T004`（`apps/web/server/start.mjs`）∥ `T005`（`apps/web/src/server/logger.ts`）∥ `T010`（`.github/scripts/filter-ci-logs.jq`）
- `T015`（`oryxjs-l4-rehearsal`）∥ `T016`（`oryxjs-l4-rot`）

---

## FR / SC 覆盖表

| 编号                           | 覆盖任务                                                | 验证方式                                                         |
| ------------------------------ | ------------------------------------------------------- | ---------------------------------------------------------------- |
| `FR-001` / `SC-001` / `SC-002` | `T001`、`T002`、`T003`、`T004`、`T005`、`T014`、`T015`  | Vitest 单测 + 隔离 Docker **A → B → A** 与 `no-release` 实测     |
| `FR-002`                       | `T001`、`T004`、`T005`（复用 `PROTECTED_CONTEXT_KEYS`） | Vitest 防覆盖断言（零改 `@oryxjs/core`）                         |
| `FR-003`                       | `T002`、`T003`、`T006`、`T007`、`T012`、`T013`、`T015`  | 禁写 `.env` 契约断言 + 回滚 A 不漂移实测                         |
| `FR-004` / `SC-003`            | `T006`、`T007`、`T012`、`T013`                          | `deploy.yml` 与 `docs/Deployment.md` §3 逐项参数对照断言         |
| `FR-005` / `SC-004`            | `T006`、`T007`、`T012`、`T013`、`T016`                  | 参数契约断言 + `1m × 3` 真实 Docker 轮转可读实测                 |
| `FR-006` / `SC-005`            | `T006`、`T007`、`T012`、`T013`、`T015`                  | `stop --time 15` / `--stop-timeout 15` 契约 + 停机日志完整度实测 |
| `FR-007` / `SC-006`            | `T008`、`T009`、`T010`、`T011`、`T017`                  | `jq` 过滤器实跑敏感样本 0 泄漏 + fail-closed 分支契约            |
| `FR-008`                       | `T012`、`T013`                                          | 旧容器删除前导出提醒与无跨版本留存声明断言                       |
| `FR-009` / `SC-007`            | `T012`、`T013`                                          | 文档按 `release` 筛选示例 + 混合样本实跑                         |
| `FR-010` / `SC-008`            | `T014`–`T019`                                           | 隔离演练 + `pnpm verify` + `pnpm build` + diff 越界核查          |
| `FR-011`                       | `T012`、`T013`、`T019`                                  | `docker-compose.yml` 零改动 + 文档独立提醒                       |

---

## 改动范围、依赖变化与风险

- **预期新增文件（3）**：`.github/scripts/filter-ci-logs.jq`、`apps/web/src/server/release-logger.test.ts`、`apps/web/src/server/filter-ci-logs.test.ts`
- **预期修改文件（6）**：`Dockerfile`、`.github/workflows/deploy.yml`、`apps/web/server/start.mjs`、`apps/web/src/server/logger.ts`、`apps/web/src/server/deploy-config.test.ts`、`docs/Deployment.md`
- **明确不改动**：`docker-compose.yml`、`packages/core/src/logger/*`（L3 未提交改动）、`packages/storage/**`、`apps/cli/**`、`specs/015-agent-runtime-logging/`、`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`
- **依赖变化**：**无新增 npm 依赖**（`.github/scripts/filter-ci-logs.jq` 仅使用 runner 与本机已内置的 `jq 1.6+`）
- **主要风险与缓解**：
  1. **手工向 `/opt/oryxjs/.env` 添加 `ORYX_RELEASE` 会覆盖镜像内 `ENV`**：`deploy.yml` 严禁写入并由契约测试守护，文档明确警示。
  2. **宿主机 `/etc/docker/daemon.json` 覆盖或磁盘余量未知（PC-5）**：本批不假设目标主机资源，留待后续经授权的云主机核实。
  3. **工作区并行 L3 脏改动干扰 `pnpm verify`**：本批实施前留意现有未提交 L3 文件状态，报告中明确区分 L3 既有改动与 L4 改动。
  4. **无 Docker 环境阻断实测**：已明确规则，缺失 Docker 时 `T014`–`T017` 保持 `[ ]` 不伪造通过。
  5. **未授权外部操作风险**：全部测试与演练均限定在本地离线与 `oryxjs-l4-rehearsal` 隔离容器，不执行 `git commit`/`push`/PR、云主机连接或真实发布。

---

## Implementation Strategy

- **MVP 路径**：先完成 **Phase 1（US1：`T001`–`T005`）**，即可独立交付镜像版本固化与全部 Web 服务端日志的 `release` 识别。
- **增量推进**：依次完成 Phase 2（轮转/统一参数/优雅停机）→ Phase 3（CI fail-closed 安全过滤，其中 `T008`/`T010` 可提前并行）→ Phase 4（手册同步）→ Phase 5（隔离实测）→ Phase 6（门禁与评审收口）。
