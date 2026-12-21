# Tasks: 独立日志平台演练与生产验收（L5 + L6）

**Input**: [`spec.md`](spec.md)、[`plan.md`](plan.md)、[`research.md`](research.md)、[`data-model.md`](data-model.md)、[`contracts/observability-platform-contract.md`](contracts/observability-platform-contract.md)、[`quickstart.md`](quickstart.md)\
**Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支）\
**Prerequisites**: L1+L2 已提交（`7ba1b9d`）；L4（[`specs/016-logging-deployment/`](../016-logging-deployment/spec.md)）已在 `sha-b080acf` 上线，L6 首次对照结果见 [Quickstart §5](quickstart.md#5-l6-生产验收记录)。

> **执行纪律**：本文件**全部 31 项任务初始均为 `[ ]` 未勾选状态，禁止提前勾选**。若执行环境无可用 Docker daemon，Phase 6（`T016`–`T022`）必须保持 `[ ]` 并标注“待容器实测”。Phase 8（`T025`–`T031`）为 L6 真实生产步骤，**未经用户单独授权严禁执行**。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（不同文件、无未完成前置依赖）
- **[Story]**: 仅用户故事阶段标注（`[US1]`–`[US5]`）；Setup / Foundational / Polish 阶段不加 Story 标签
- **测试先行**：契约测试 `T003` 先于全部配置实现任务

---

## Phase 1: Setup（前置检查与镜像 Digest 锁定 · L5）

**Purpose**: 锁定真实注册表镜像摘要与准备 L5 纯合成补充样本，避免虚构 digest 或污染 `014` 既有 fixture。

- [x] T001 联网核实并锁定 4 个运维镜像的真实多架构 tag 与 SHA256 digest（`grafana/alloy:v1.22.1` 须 `>= v1.21.0`、`grafana/loki:3.7.11`、`grafana/grafana:13.4.0`、`tecnativa/docker-socket-proxy:3.4` 稳定流），将实测 `docker buildx imagetools inspect` 结果与目标架构（`linux/amd64`、`linux/arm64`）兼容性记录回 `specs/017-logging-platform/research.md`。**验收**：4 个镜像均具可拉取的真实 `tag@sha256:<64位十六进制>`，无虚构或 `:latest` 标签；若无网络则保持 `[ ]`。
- [x] T002 [P] 新增 L5 纯合成补充测试样本 `specs/017-logging-platform/fixtures/alloy-filter-sample.log`（不修改 `specs/014-structured-logging/fixtures/mixed-query-sample.log`）：覆盖版本 A（`release="sha-000000a"`，`old-id-a`）、版本 B（`release="sha-000000b"`，`new-id-b`）、无 `release` 旧日志、非 JSON 第三方行、非目标 `name`（如 `"other-app"`）、禁用事件 `event="magic_link_dev_preview"` 及合成敏感占位符。**验收**：样本零真实密钥/真实邮箱，逐行可区分期望入库与期望丢弃集合。

---

## Phase 2: Foundational（契约测试先行 · L5 离线）

**Purpose**: 先写自动化契约测试并确认失败，守护所有安全、端口、标签、过滤、存储与看板口径约束。

- [x] T003 新增静态契约测试 `apps/web/src/server/observability-config.test.ts`（Vitest，只读检查 `deploy/observability/`，不改动 `apps/web/src/server/deploy-config.test.ts`），断言：
  - 目录齐全（`.env.example`、`compose.yaml`、`config.alloy`、`loki.yaml`、`grafana/provisioning/datasources/loki.yaml`、`grafana/provisioning/dashboards/dashboards.yaml`、`grafana/dashboards/oryxjs-web-logs.json`）；
  - 4 个镜像均锁定 `tag@sha256:[0-9a-f]{64}`，Alloy 版本 `>= v1.21.0`，Grafana 不为 `11.x`；
  - `compose.yaml` 无已废弃 `version:` 字段，仅 `grafana` 声明 `ports:` 且**硬编码 `127.0.0.1:`**（无 `GRAFANA_BIND_HOST` 覆盖面），`GRAFANA_ADMIN_PASSWORD` 使用 `:?` fail-closed 语法，`socket-proxy`/`alloy`/`loki` 零 `ports:`；
  - 仅 `socket-proxy` 挂载 `/var/run/docker.sock:/var/run/docker.sock:ro`，`alloy` 零 docker socket 挂载；`socket-proxy` 仅开放 `CONTAINERS=1`、`EVENTS=1`、`INFO=1`、`NETWORKS=1`，写/exec/secret 类开关全为 `0`；
  - 具名持久卷覆盖 `alloy_data`、`loki_data`、`grafana_data` 且**未硬编码顶层 `volumes.<x>.name`**（随项目名隔离）；`socket-internal` 与 `logs-internal` 均为 `internal: true`；
  - `config.alloy` 精确匹配 `^/` + 目标容器名，流标签仅 `service_name` 与 `environment`，含 `drop_malformed = true`、`name == "oryxjs-web"` 校验、丢弃 `magic_link_dev_preview`，无 `stage.labels`/`stage.output` 重建，含 `--storage.path=/var/lib/alloy/data`；
  - `loki.yaml` 为 TSDB + `schema: v13` + `filesystem` + `index.period: 24h` + `retention_period: 168h` + `compactor.retention_enabled: true` + `delete_request_store: filesystem` + `allow_structured_metadata: false`；
  - Grafana 数据源固定 `uid: oryxjs-loki`、`editable: false`；关闭匿名/注册/Viewer 编辑/遥测；6 面板看板每个面板与变量均绑定 `datasource.uid === "oryxjs-loki"`、过滤 `__error__=""`（P95 须置于 `unwrap durationMs` 之后）、排除 `/health` 与 `/assets/*`、仅计访问事件不重复计 `api_error`；
  - 全部配置文件零明文口令、`DIRECT_URL` 或生产私钥。\
    **验收**：实现前执行该测试确认**红灯失败**（文件尚不存在）。

---

## Phase 3: User Story 2 — 解耦的可复用部署配置、权限与过滤（Priority: P1 · L5 离线）

**Goal**: 交付独立于应用代码与构建目录的 `deploy/observability/` 四服务编排、最小权限只读代理、Option B 过滤管道与 Loki 存储清理配置。

**Independent Test**: `docker-compose config` 展开无报错，`alloy validate` / `loki -verify-config` 通过，且 `observability-config.test.ts` 中 US2 相关契约全部转绿。

- [x] T004 [P] [US2] 新增 `deploy/observability/.env.example`（非敏感参数占位模板，涵盖 `COMPOSE_PROJECT_NAME=oryxjs-logs`、`TARGET_CONTAINER_NAME=oryxjs`、`LOG_ENVIRONMENT=production`、`GRAFANA_PORT=3030`、`GRAFANA_ADMIN_USER=admin`、`GRAFANA_ADMIN_PASSWORD=` 留空无默认、`DOCKER_PROXY_URL=http://socket-proxy:2375` 及注释说明建议值、必填 fail-closed 与仅绑定 `127.0.0.1`）。**验收**：不含任何真实口令、域名或服务器 IP，不提供 `GRAFANA_BIND_HOST` 覆盖项。
- [x] T005 [P] [US2] 新增 `deploy/observability/loki.yaml`（严格遵循 [`contracts/observability-platform-contract.md`](contracts/observability-platform-contract.md) §5：`auth_enabled: false`、`replication_factor: 1`、`store: tsdb`、`schema: v13`、`object_store: filesystem`、`from: 2026-01-01`、`index.period: 24h`（建议值）、`retention_period: 168h`（7 天起步建议值）、`reject_old_samples_max_age: 168h`、`allow_structured_metadata: false`、`compactor.working_directory: /loki/compactor`、`retention_enabled: true`、`retention_delete_delay: 2h`、`delete_request_store: filesystem`）。**验收**：`T003` 中 Loki 配置断言通过。
- [x] T006 [P] [US2] 新增 `deploy/observability/config.alloy`（遵循 [`contracts/observability-platform-contract.md`](contracts/observability-platform-contract.md) §4：`discovery.docker` 连接 `sys.env("DOCKER_PROXY_URL")`、`refresh_interval = "5s"`；`discovery.relabel` 对 `__meta_docker_container_name` 使用 `action = "keep"` 精确匹配 `^/` + `TARGET_CONTAINER_NAME` + `$`（须为非空字面容器名，缺失时 fail-closed 不放宽匹配）；仅静态标签 `service_name = "oryxjs-web"`、`environment = sys.env("LOG_ENVIRONMENT")`；`loki.process` 落实 Q2 Option B：`stage.json` + `drop_malformed = true` + `stage.template` 等值判断 `name == "oryxjs-web"` + `stage.drop` 非目标进程与 `magic_link_dev_preview`；原样保留 JSON 正文写入 `http://loki:3100/loki/api/v1/push`；不读取容器 env 元数据、不打印丢弃原文）。**验收**：`T003` 中 Alloy 配置断言通过。
- [x] T007 [US2] 新增 `deploy/observability/compose.yaml`（依赖 `T001`、`T004`–`T006`）：遵循 [`contracts/observability-platform-contract.md`](contracts/observability-platform-contract.md) §2–§3，无 `version:` 字段，锁定 4 个 `tag@sha256:<实测 digest>`，声明 `socket-internal`（`internal: true`）、`logs-internal`（`internal: true`）、`grafana-access`，配置 `socket-proxy` 最小 GET 白名单与全量写/exec 禁用、3 个项目级具名卷（`alloy_data`、`loki_data`、`grafana_data`，**严禁硬编码顶层 `name:`**）、Alloy `--storage.path=/var/lib/alloy/data`、仅 Grafana **硬编码**绑定 `"127.0.0.1:${GRAFANA_PORT:-3030}:3000"` 及 `${GRAFANA_ADMIN_PASSWORD:?GRAFANA_ADMIN_PASSWORD is required}` 与安全 `GF_*` 环境变量、各服务 `restart: unless-stopped`、自身 `json-file` 轮转与建议资源限额。**验收**：`T003` 中 Compose/权限/网络/端口断言全部通过。
- [x] T008 [US2] 执行 US2 离线配置展开与语法校验（依赖 `T003`、`T007`）：运行 `docker-compose --env-file ... -f deploy/observability/compose.yaml config`（兼容 `docker compose`）校验展开结果；若具备可用 Docker daemon，使用锁定镜像执行 `alloy validate /etc/alloy/config.alloy` 与 `loki -config.file=/etc/loki/loki.yaml -verify-config`。**验收**：退出码为 `0`（若受限无 daemon，明确记录 `alloy/loki` 容器内语法校验留待 Phase 6）。_（注：2026-12-21 已通过 `docker-compose config` 正常展开与空口令 fail-closed 拒绝；`alloy validate` 与 `loki -verify-config` 已在锁定的 linux/arm64 镜像中通过，Alloy 使用 `sys.env()`。）_

**Checkpoint**: `deploy/observability/` 核心采集、代理与存储配置可独立展开并满足零端口泄漏与最小权限契约。

---

## Phase 4: User Story 1 — 四类核心检索、数据源与只读运维看板（Priority: P1 · L5 离线）

**Goal**: 交付固定数据源 UID `oryxjs-loki` 与 Q3 Option A 确定的 6 面板最小只读运维看板，满足四类查询与防重复统计口径。

**Independent Test**: 看板 JSON 可解析、无编辑权、全部查询语句符合契约 LogQL，`observability-config.test.ts` 全绿。

- [x] T009 [P] [US1] 新增 `deploy/observability/grafana/provisioning/datasources/loki.yaml`（`uid: oryxjs-loki`、`type: loki`、`url: http://loki:3100`、`isDefault: true`、`editable: false`）。**验收**：`T003` 数据源断言通过。
- [x] T010 [P] [US1] 新增 `deploy/observability/grafana/provisioning/dashboards/dashboards.yaml`（只读挂载加载 `/etc/grafana/dashboards`，禁止 UI 修改覆盖文件）。**验收**：`T003` 看板预置断言通过。
- [x] T011 [US1] 新增 `deploy/observability/grafana/dashboards/oryxjs-web-logs.json`（依赖 `T009`、`T010`）：按 [`data-model.md`](data-model.md) §5 与 [`contracts/observability-platform-contract.md`](contracts/observability-platform-contract.md) §6 配置 6 个面板（业务请求量、HTTP 5xx 响应数、异常与中断数、P95 延迟 `unwrap durationMs | __error__=""`、慢请求列表 `>= 1s`、最近错误与诊断），全部面板及变量引用 `uid: "oryxjs-loki"`、默认 `now-15m`..`now`、`editable: false`、兼容旧版 `info` 级 500、提供 `environment` / `release` / `traceId` 过滤变量、默认分离 `/health` 与 `/assets/*` 且 5xx 统计仅计访问事件。**验收**：JSON 合法且 `T003` 看板断言通过。
- [x] T012 [US1] 复跑 `pnpm --filter @oryxjs/web exec vitest run src/server/observability-config.test.ts`（依赖 `T003`、`T007`、`T011`）。**验收**：全部契约断言 **100% 绿灯**，零跳过。

**Checkpoint**: 数据源、看板与采集配置离线全部就绪。

---

## Phase 5: User Story 4 — 受控访问、查询指南与 L6 本地运维手册（Priority: P2 · L5 离线文档）

**Goal**: 同步面向运维与值班人员的访问/查询/空结果排查/L6 手册入口，保持既有部署文档安全断言零回归。

**Independent Test**: 文档相对链接全部有效，`docs/Deployment.md` 不破坏既有 `deploy-config.test.ts` 断言，L6 手册完整覆盖前置/上线/对照/换版/校准/清理/回退。

- [x] T013 [P] [US4] 更新 `docs/Deployment.md`（仅新增 L5/L6 集中日志平台入口链接及“在 L6 接入前仍以本地 `docker logs` 与删除前导出为准”说明，不修改既有回滚命令、端口、Secrets 或 `json-file` 参数）。**验收**：`pnpm --filter @oryxjs/web exec vitest run src/server/deploy-config.test.ts` 全绿，零回归。
- [x] T014 [P] [US4] 核对并完善 `specs/017-logging-platform/quickstart.md`（补齐最终锁定的镜像版本/命令形式说明、Viewer 只读账号创建、空结果排查顺序、禁用 `down -v` 与 L6 全部 `gateId` 状态字段，保持 `pending_authorization`/`pending_window` 真实未执行标记）。**验收**：与 `contracts/observability-platform-contract.md` 及 `data-model.md` §6 无口径冲突。
- [x] T015 [P] [US4] 在 `docs/logging-platform-design.md` 顶部补充简短进度引用（指向 `specs/017-logging-platform/` 及 Q1=A/Q2=B/Q3=A 裁决，明确“尚未完成生产接入”，不重写设计正文或宣称已上线）。**验收**：相对链接有效且无虚假完成表述。

**Checkpoint**: L5 全部离线配置、契约测试与运维手册准备完毕。

---

## Phase 6: User Story 3 — 真实隔离环境演练：权限、过滤、换版、重启与停采（Priority: P1 · L5 容器实测）

**Goal**: 使用独立项目 `oryxjs-logs-rehearsal`、独立端口 `127.0.0.1:13030` 与纯合成样本完成真实端到端隔离演练，不触碰生产主机与既有 `oryxjs` 容器。

> **无 Docker daemon 回退规则**：若执行环境仍无法访问 Docker daemon，`T016`–`T022` **必须保持 `[ ]` 未勾选状态**并在报告中明确标注“无可用 Docker daemon，隔离容器实测待完成”。

- [x] T016 [US3] 启动隔离日志平台 `oryxjs-logs-rehearsal`（依赖 `T002`、`T008`、`T011`）：在 `/tmp/oryxjs-l5.env` 写入临时随机口令与演练参数（`LOG_ENVIRONMENT=rehearsal`、`TARGET_CONTAINER_NAME=oryxjs-l5-rehearsal`、`GRAFANA_PORT=13030`），执行 `up -d` 启动 4 个服务，确认 Loki `/ready`、Alloy 运行正常且无 `12345`/`3100`/`2375` 宿主机端口映射。**验收**：`docker ps` 4 容器健康，端口仅监听 `127.0.0.1:13030`。
- [x] T017 [US3] 实测 `socket-proxy` 最小权限隔离（依赖 `T016`）：在 `socket-internal` 网络运行一次性探针，验证 `GET http://socket-proxy:2375/containers/json` 与 `GET /networks` 均返回 `200`，`POST /containers/create`、`POST /containers/<id>/exec`、`POST /containers/<id>/stop`、`DELETE /containers/<id>` 与 `GET /secrets` 均返回 `403`；用 `docker inspect` 确认 `alloy` 容器未挂载 `/var/run/docker.sock`。**验收**：只读放行、写/删/exec/secrets 全拒、Alloy 零原始 socket 挂载。
- [x] T018 [US3] 实测混合正负样本过滤、低基数流标签与丢弃原文零泄漏（依赖 `T002`、`T016`）：启动合成目标容器 `oryxjs-l5-rehearsal`（输出 `014` 样本含 `legacy-500-01` + `alloy-filter-sample.log` 版本 A 部分）及干扰容器 `oryxjs-l5-other`；检查 Loki 标签 API、查询结果及 Alloy 自身日志与目标列表。**验收**：合规 `oryxjs-web`（含 `legacy-500-01`）100% 入库；干扰容器、**4 个日志栈自身容器**、非 JSON 行、非目标 `name` 与 `magic_link_dev_preview` 入库数为 **0**；流标签严格仅 `service_name` 与 `environment`（值为 `rehearsal`）；Alloy 日志中敏感/丢弃原文出现数为 **0**。
- [x] T019 [US3] 实测四类核心查询、6 面板只读看板及匿名/注册拦截（依赖 `T018`）：在 `http://127.0.0.1:13030` 将查询 `environment` 设为 `"rehearsal"`，核对按 `traceId`、`release`、错误/legacy 500、慢请求（排除 `/health` 与 `/assets/*`）、按分钟 5xx（不计 `api_error`）与 6 面板渲染（含 P95 `unwrap durationMs | __error__=""`）；未登录请求 `/api/search` 确认返回 `401`、登录页无注册入口；新建 Viewer 只读账户确认不可修改看板/数据源。**验收**：命中准确率 100%、5xx 计数误差 0、匿名/注册关闭、Viewer 只读生效。
- [x] T020 [US3] 实测跨容器替换历史留存（依赖 `T018`）：确认平台已查到 `old-id-a` / `sha-000000a` → 按 L4 流程 `docker stop --time 15 oryxjs-l5-rehearsal && docker rm oryxjs-l5-rehearsal` → 同名启动版本 B（输出 `new-id-b` / `sha-000000b`）→ 持续观察至少 2 分钟无 60 秒断流重连风暴。**验收**：`old-id-a` 与 `new-id-b` 均可查，按 `release` 精确区分，无 Alloy 60s 周期断流重复异常。
- [x] T021 [US3] 实测三组件重启恢复（依赖 `T020`）：重启 `alloy`、`loki`、`grafana`，核对 `old-id-a`/`new-id-b`、已创建账号与读取位置均保留，恢复后继续写入新请求 `post-restart-01` 可自动采集入库。**验收**：重启前后历史查询命中率 100%，新日志可查。
- [x] T022 [US3] 实测平台停机时 Web 独立运行、恢复补读/缺口记录与清理演练环境（依赖 `T021`）：执行 `stop`（不用 `-v`）停止日志栈 → 向 `oryxjs-l5-rehearsal` 写入请求并验证 `docker logs` 可读 → 恢复日志栈如实记录仍在轮转窗口内的补读行数及缺口/重复行数（注明若停采期间发生轮转或容器被删则不可补读）→ 最后清理 `oryxjs-logs-rehearsal`（`down -v` 仅限演练项目隔离卷）、临时演练容器与 `/tmp/oryxjs-l5.env`。**验收**：停栈期间 Web 独立可用 100%，补读/缺口如实登记，清理后无残留演练容器/卷/临时文件。

**Checkpoint**: [本地合成样本实测记录](quickstart.md#l5-results)。已验证同名替换后的日志留存，并在替换后实测了重启及停采。L4 本地评审完成后，按 FR-014 核对并登记 T020 合成换版结果。生产换版另见 T028。

---

## Phase 7: L5 工程门禁、逐文件评审与离线收口

**Purpose**: 执行全仓必过门禁并完成范围、安全与宪章一致性评审。

- [x] T023 执行全仓质量门禁与构建（依赖 `T012`、`T013`）：按顺序运行 `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build`。**验收**：两条命令退出码均为 `0`，零失败/跳过测试、零新增裸 `console.*`、零类型错误、零未授权高危依赖。
- [x] T024 执行逐文件 diff 评审与范围核查（依赖 `T022`、`T023`；若无 Docker daemon 则先评审离线产物并注明容器演练待补测）：检查 `git status --short` 与 `git diff`，确认：
  - 仅新增/修改 `deploy/observability/**`、`apps/web/src/server/observability-config.test.ts`、`specs/017-logging-platform/**`、`docs/Deployment.md`（入口链接）、`docs/logging-platform-design.md`（状态引用）；
  - **严格零改动**：`packages/**`、`apps/cli/**`、`apps/web/server/**`、`apps/web/src/server/{logger,deploy-config.test}.ts`、`Dockerfile`、`docker-compose.yml`、`.github/workflows/deploy.yml`、`.github/scripts/**`、`package.json`、`pnpm-lock.yaml`、`specs/014-*`、`specs/015-*`、`specs/016-*`；
  - 零虚构 digest、零明文凭据、零未授权 commit/push/PR/生产连接，输出离线单测 vs 容器实测 vs L6 待授权分层报告。\
    **验收**：评审通过，无越界改动。

---

### T024 评审记录

- 已逐项核对 Compose、示例环境变量、Alloy、Loki、Grafana 预置文件、合成样本、配置契约测试和运维手册。L5 仅修改平台配置、测试和文档；未改 Web 运行时、Agent、数据库、依赖、根 Compose 或 Web 发布流程。
- `pnpm verify` 通过（218 个用例），`pnpm build` 通过。容器证据见[本地实测记录](quickstart.md#l5-results)。单机同宿主访问边界、真实版本切换、容量与清理仍待 L6 核实。

## Phase 8: User Story 5 — L6 生产接入与长期验收（Priority: P3 · 独立编号，需单独授权）

**Goal**: 在获得单独生产授权且 L4 收口上线、L5 隔离演练通过后，按步完成生产接入与长期观察核验。**未获授权前本阶段全部严禁执行与勾选**。

- [x] T025 [US5] `L6-PRE` 执行生产只读预检（前置：L4 已收口上线 + L5 隔离演练通过 + **单独生产授权**）：在腾讯云主机只读采集 `free -h`、`df -h`、Web 构建峰值 `docker stats --no-stream`、Docker 日志驱动与 `/etc/docker/daemon.json` 覆写、建议端口 `3030` 占用、同机多应用隔离边界及镜像架构兼容；确认采集起点为已完成源头脱敏验收的 L4 新 Web 容器，并登记至 `quickstart.md` §5。**验收**：全部硬门禁满足且记录完整脱敏摘要。
- [x] T026 [US5] `L6-DEPLOY` 授权部署独立日志平台至 `/opt/oryxjs/observability/`（依赖 `T025` + **单独生产授权**）：独立同步 `deploy/observability/`，以 `umask 077 && chmod 600` 生成 `/opt/oryxjs/observability/.env`（不写入仓库），启动 `oryxjs-logs`，核对仅 `127.0.0.1:3030` 监听、Loki `/ready`、数据源 `oryxjs-loki` 正常、Alloy 仅发现 `^/oryxjs$`，通过 SSH 隧道登录创建 Viewer 日常只读账户。**验收**：4 服务健康、零公网管理端口、只读账户可用。
- [x] T027 [US5] `L6-CROSSCHECK` 首次接入交叉对照（依赖 `T026`）：发起带唯一 `x-trace-id` 的 200 `ping` 与 401 `me` 请求，核对 `docker logs` 原始行与 Grafana Explore 的时间窗口、ID、状态码、耗时一致并登记脱敏结论至 `quickstart.md` §5。**验收**：两条请求均精确命中且关键字段完全一致。
- [ ] T028 [US5] `L6-RELEASE` 下一次真实发布跨版本复核（依赖 `T027` + 实际发生下一次生产发布）：记录发布前旧版本 ID 与发布后新版本 ID，在 Grafana 验证两者仍可检索且可按 `release` 分别过滤。**验收**：新旧 ID 均可查、版本归属准确（未发生发布前严禁勾选）。
- [ ] T029 [US5] `L6-CAPACITY` 24–72 小时容量校准（依赖 `T027` + 满 24–72 小时观察期）：实测 `/loki` 日均磁盘增量，按“日均增量 × 保留天数 + WAL + 压缩临时空间 + Docker 轮转 + 构建余量”校准 7 天建议保留期并登记结论。**验收**：给出维持或下调 `retention_period` 的量化依据（未满观察期严禁勾选）。
- [ ] T030 [US5] `L6-EXPIRY` 7 天保留期届满清理核对（依赖 `T029` + 满 `168h + 2h(delete_delay) + compaction 周期`）：核查 Compactor 异步删除运行日志与 `/loki` 磁盘回收趋势，确认无持续报错或索引损坏。**验收**：过期数据按策略回收且查询正常（未届满前严禁勾选）。
- [ ] T031 [US5] `L6-ROLLBACK` 暂停采集与回退预案核对（依赖 `T026`）：按 [`contracts/observability-platform-contract.md`](contracts/observability-platform-contract.md) §7 执行或演练/记录异常回退（`stop alloy socket-proxy` 保留卷与读取位置、Web 独立可用、缺口时段已记录、恢复前目标版本脱敏已核查）。**验收**：停采不影响 Web，卷与位置完好，回退记录完整。

---

## Dependencies & Execution Order

### 阶段依赖关系

```text
Phase 1 Setup (T001, T002)
  └─ Phase 2 Foundational (T003 契约测试先红)
       ├─ Phase 3 US2 (T004–T008: .env.example / loki / alloy / compose / 校验)
       ├─ Phase 4 US1 (T009–T012: 数据源 / dashboards.yaml / 6 面板看板 / 契约转绿)
       └─ Phase 5 US4 (T013–T015: Deployment.md / quickstart.md / 设计引用)
            └─ Phase 6 US3 (T016–T022: 真实隔离演练 — 需 Docker daemon)
                 └─ Phase 7 收口 (T023 pnpm verify+build, T024 diff 评审)
                      └─ Phase 8 US5 L6 (T025–T031: 需 L4 上线 + 单独生产授权)
```

### 真正可并行项（`[P]`）

- `T001` 与 `T002`（镜像 digest 锁定 vs 合成样本）
- `T004`、`T005`、`T006`（三个独立配置文件）
- `T009`、`T010`（数据源预置 vs 看板预置）
- `T013`、`T014`、`T015`（三份独立文档）
- 注意：`T016`–`T022` 共用隔离环境 `oryxjs-logs-rehearsal`，**必须串行执行**。

### 推荐 MVP 增量范围

- **L5 离线可交付 MVP**：`T001`–`T015` + `T023`（可在无生产权限下交付完整配置、契约测试与运维手册）。
- **L5 完整演练 MVP**：加上 `T016`–`T022` + `T024`（需可用 Docker daemon）。
- **L6 生产闭环**：`T025`–`T031`（独立授权、按时间窗口分步推进）。

---

## FR / SC 覆盖表

| 需求 / 标准                                | 覆盖任务                     | 验收层级                             |
| ------------------------------------------ | ---------------------------- | ------------------------------------ |
| FR-001（独立拓扑、零侵入）                 | T003, T007, T024             | 静态契约 + diff 评审                 |
| FR-002（仅采 `^/oryxjs$`）                 | T003, T006, T018             | 静态契约 + 隔离演练                  |
| FR-003（Option B 过滤、不打原文）          | T002, T003, T006, T018       | 静态契约 + 合成正负样本演练          |
| FR-004（双低基数标签 + 正文）              | T003, T006, T018             | 静态契约 + Loki labels 核查          |
| FR-005（四类查询与防重复口径）             | T003, T011, T012, T019       | 静态契约 + 混合样本实测              |
| FR-006（跨容器替换留存）                   | T006, T007, T020             | A→B 容器替换演练                     |
| FR-007（三卷持久化与重启恢复）             | T003, T007, T021             | 静态契约 + 三服务重启演练            |
| FR-008（Web 独立与非无损边界）             | T014, T022                   | 停栈测 Web + 补读/缺口记录           |
| FR-009（仅回环/关匿名注册/零公开端口）     | T003, T004, T007, T016, T019 | 静态契约 + 端口/`401` 实测           |
| FR-010（Docker API 只读代理 Q1=A）         | T003, T007, T017             | 静态契约 + `GET 200`/`POST 403` 探针 |
| FR-011（版本+digest 锁定、资源限额、兼容） | T001, T003, T007, T008       | 联网 inspect + `config` 校验         |
| FR-012（TSDB v13 + Compactor 建议 `168h`） | T003, T005, T008             | 静态契约 + `-verify-config`          |
| FR-013（6 面板看板 Q3=A + 手册）           | T003, T009–T011, T014, T019  | 静态契约 + 看板实测                  |
| FR-014（L5 样本与隔离演练诚实标注）        | T002, T016–T022, T024        | 隔离演练报告                         |
| FR-015（L6 前置核查与上线手册）            | T014, T025, T026             | 手册核查 + 待授权实机                |
| FR-016（L6 对照/换版/校准/清理/回退）      | T014, T027–T031              | 记录模板 + 待授权/待观察期           |
| SC-001（目标隔离与零误采）                 | T002, T018                   | 隔离演练                             |
| SC-002（四类检索准确率 100% / 误差 0）     | T011, T019                   | 静态契约 + 隔离演练                  |
| SC-003（流标签维度严格 = 2）               | T003, T006, T018             | 静态契约 + Loki labels               |
| SC-004（跨替换新旧 ID 100% 可查）          | T020                         | 隔离演练                             |
| SC-005（重启保留 100% / 停栈 Web 100%）    | T021, T022                   | 隔离演练                             |
| SC-006（零公开端口/零 raw socket/零凭据）  | T003, T007, T017, T019       | 静态契约 + 探针实测                  |
| SC-007（L6 模板完整且零虚报）              | T014, T024–T031              | 文档与状态核查                       |
| SC-008（零越界 + 门禁通过）                | T023, T024                   | `pnpm verify` + `pnpm build` + diff  |

---

## 改动范围、依赖变化与风险

- **预计新增/修改范围**：`deploy/observability/**`、`apps/web/src/server/observability-config.test.ts`、`specs/017-logging-platform/fixtures/alloy-filter-sample.log`、`docs/Deployment.md`（入口链接）、`docs/logging-platform-design.md`（简短状态引用）。
- **严格零改动**：`packages/**`、`apps/cli/**`、`apps/web/server/**`、`apps/web/src/server/{logger,deploy-config.test}.ts`、`Dockerfile`、`docker-compose.yml`、`.github/workflows/deploy.yml`、`.github/scripts/**`、`package.json`、`pnpm-lock.yaml`、`specs/014-*`、`specs/015-*`、`specs/016-*`。
- **依赖变化**：**零 npm/workspace 依赖变化**；新增 4 个外部运维镜像依赖（`grafana/alloy >= v1.21.0`、`grafana/loki:3.7.11`、`grafana/grafana:13.4.0`、`tecnativa/docker-socket-proxy:3.4`）。
- **关键风险与应对**：
  1. `socket-proxy` 长连接与 Alloy 偶发 `unexpected EOF`（已强制 `Alloy >= v1.21.0` 规避 60s 断流缺陷，`T020` 重点复核）；
  2. `Q2 Option B` 不裁剪合规 JSON 字段，源头脱敏验收与 `T025`/`T031` 回滚前核查是关键防线；
  3. 本机已运行隔离容器，详见[实测记录](quickstart.md#l5-results)；T020 覆盖隔离环境中的合成服务；
  4. L4（`016`）已上线，L6 的后续换版、容量、过期与回退验收仍须等待对应窗口。
