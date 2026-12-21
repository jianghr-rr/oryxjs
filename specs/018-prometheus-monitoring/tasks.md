# Tasks: Prometheus 监控平台与 HTTP 接口指标（P0 + P1）

**Input**: Design documents from `/specs/018-prometheus-monitoring/`  
**Prerequisites**: [`plan.md`](./plan.md), [`spec.md`](./spec.md), [`research.md`](./research.md), [`data-model.md`](./data-model.md), [`contracts/prometheus-monitoring-contract.md`](./contracts/prometheus-monitoring-contract.md), [`quickstart.md`](./quickstart.md)

**Tests**: 本功能明确要求核心指标采集逻辑、配置与发布契约具备完整 Vitest 自动化测试覆盖，且需完成离线配置校验与本地独立 Docker 端到端演练（严禁连接腾讯云生产服务器或执行生产部署）。

**Organization**: 按 **P0（Phase 3–4）→ P1（Phase 5–6）→ 文档与演练（Phase 7）→ 全仓收尾（Phase 8）** 的可独立验收切片组织，每个任务均标注精确文件路径。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（不同文件、无未完成依赖）
- **[Story]**: 对应 `spec.md` 用户故事（`US1`–`US5`）
- Setup / Foundational / Final Phase 不带 `[Story]` 标签

---

## Phase 1: Setup（镜像锁定与前置核实）

**Purpose**: 锁定多架构 Prometheus 镜像摘要，确认环境与待决项（D1–D4）均已收敛并写入规格。

- [x] T001 确认用户对 D1–D4 技术决策的答复，写入 `## Clarifications` 并同步更新 `specs/018-prometheus-monitoring/spec.md`、`specs/018-prometheus-monitoring/plan.md`、`specs/018-prometheus-monitoring/contracts/prometheus-monitoring-contract.md`（若全部采纳推荐方案则仅记录确认结论）
- [x] T002 实测解析官方 `prom/prometheus:v3.x.x` 多架构摘要（验证同时包含 `linux/amd64` 与 `linux/arm64`）并记录至 `specs/018-prometheus-monitoring/quickstart.md`
- [x] T003 [P] 核实本地 `apps/web/node_modules/prom-client/index.d.ts` 中 `Registry`、`Counter`、`Histogram`、`Gauge`、`collectDefaultMetrics` 与 `getSingleMetric` 的真实类型签名

---

## Phase 2: Foundational（契约基线准备）

**Purpose**: 在修改部署配置与业务代码前，先确立 P0/P1 静态与环境变量契约基线。

- [x] T004 更新 `deploy/observability/.env.example`，在保留既有日志平台全部非敏感占位变量的基础上，补充可选监控参数 `SCRAPE_NETWORK_NAME=oryxjs-scrape` 与 `PROMETHEUS_CONFIG_FILE=./prometheus.yml`（严禁出现敏感口令、`DIRECT_URL` 或 `GRAFANA_BIND_HOST`）

**Checkpoint**: 镜像摘要、环境占位模板与决策基线已锁定，可进入 P0 实施。

---

## Phase 3: User Story 1 — P0 基础进程监控与独立 Prometheus 采集 (Priority: P1 · P0 MVP)

**Goal**: 交付独立叠加编排 `compose.metrics.yaml`、抓取配置 `prometheus.yml`、只读数据源 `oryxjs-prometheus` 与包含 P0 7 个进程/采集面板的只读看板 `oryxjs-web-metrics`，确保零公网端口暴露、双专网隔离且不破坏日志-only 模式。

**Independent Test**: Vitest 契约测试通过 + `docker compose config` 分别验证基础模式（无 `oryxjs-scrape`）与叠加模式均合法 + `promtool check config` 验证 `prometheus.yml` 通过。

### Tests for User Story 1

- [x] T005 [P] [US1] 在 `apps/web/src/server/observability-config.test.ts` 中新增 P0 监控配置契约测试：断言 `deploy/observability/compose.metrics.yaml` 固定 `prom/prometheus:v3.*@sha256:[0-9a-f]{64}` 摘要、零 `ports:`、无 `docker.sock`、不加入 `socket-internal`/`logs-internal`、禁用管理/生命周期/远程写入 API、`prometheus_data` 无硬编码 `name:`、配置 `mem_limit: 384m` / `cpus: 0.50` / `15d` / `1GB` 与 `json-file` 轮转、`grafana` 不含 `depends_on: prometheus`；断言 `deploy/observability/prometheus.yml`、`deploy/observability/metrics/grafana/provisioning/datasources/prometheus.yaml` 与 `deploy/observability/metrics/grafana/dashboards/oryxjs-web-metrics.json` 的 UID 唯一性、只读属性、15s 抓取与 P0 7 面板 PromQL 契约

### Implementation for User Story 1

- [x] T006 [P] [US1] 创建生产抓取配置 `deploy/observability/prometheus.yml`（`scrape_interval: 15s`、`scrape_timeout: 5s`、`job_name: oryxjs`、`metrics_path: /metrics`、`targets: ["oryxjs:3000"]`、`labels.environment: production`）
- [x] T007 [P] [US1] 创建 Grafana 只读 Prometheus 数据源预置 `deploy/observability/metrics/grafana/provisioning/datasources/prometheus.yaml`（`uid: oryxjs-prometheus`、`type: prometheus`、`access: proxy`、`url: http://prometheus:9090`、`isDefault: false`、`editable: false`、`jsonData.timeInterval: "15s"`、`jsonData.httpMethod: POST`）
- [x] T008 [P] [US1] 创建 Grafana 只读服务监控看板 `deploy/observability/metrics/grafana/dashboards/oryxjs-web-metrics.json` 的 P0 基础结构（`uid: oryxjs-web-metrics`、`editable: false`、`refresh: "30s"`、`time: now-1h..now`、`$environment` 变量、P0 7 面板：采集状态 `up`、抓取耗时 `scrape_duration_seconds`、进程运行时间、CPU 使用率、RSS 与已用堆分列、事件循环延迟、GC 耗时，全部设 `spanNulls: false` 并限定 `job="oryxjs",environment="$environment"`）
- [x] T009 [US1] 创建叠加编排文件 `deploy/observability/compose.metrics.yaml`（依赖 T002、T006、T007、T008）：定义 `prometheus` 服务、双专网 `oryxjs-scrape`（`external: true`，`name: ${SCRAPE_NETWORK_NAME:-oryxjs-scrape}`）与 `metrics-query`（`internal: true`）、项目隔离卷 `prometheus_data` 及 `grafana` 叠加网络与只读文件挂载（按 D3 确认方案）；保持 `deploy/observability/compose.yaml` 零改动
- [x] T010 [US1] 执行离线校验：运行 `docker compose config`（分别测基础 `compose.yaml` 与叠加 `compose.yaml + compose.metrics.yaml`）、`promtool check config` 验证 `deploy/observability/prometheus.yml`，并运行 `pnpm --filter @oryxjs/web exec vitest run src/server/observability-config.test.ts`

**Checkpoint**: P0 基础采集与进程看板配置已完成并通过离线静态与契约校验。

---

## Phase 4: User Story 2 — P0 发布/重建/回滚兼容、故障独立性与日志看板去噪 (Priority: P1 · P0 Complete)

**Goal**: 保证自动发布、容器重建与手动回滚后自动非阻塞接入 `oryxjs-scrape` 专网，并修正既有日志看板排除 `/metrics` 采集流量干扰。

**Independent Test**: `deploy-config.test.ts` 与 `observability-config.test.ts` 全绿，验证非阻塞接网契约、公网 `/metrics` 403 不变及日志看板全部 6 面板排除 `path != "/metrics"`。

### Tests for User Story 2

- [x] T011 [P] [US2] 在 `apps/web/src/server/deploy-config.test.ts` 中新增发布与回滚接网契约测试：断言 `.github/workflows/deploy.yml` 与 `docs/Deployment.md` 包含非阻塞 `oryxjs-scrape` 存在性及 `bridge`/`internal=true` 属性检查、已连接幂等跳过、`docker network connect`、缺失/失败仅警告不阻断 `/health` 门禁，且保留 `127.0.0.1:3020:3000`、公网 `/metrics` 403 与零 `DIRECT_URL`
- [x] T012 [P] [US2] 在 `apps/web/src/server/observability-config.test.ts` 中扩展日志看板断言：验证 `deploy/observability/grafana/dashboards/oryxjs-web-logs.json` 全部统计/延迟/慢请求/错误面板均包含 `path != "/metrics"`，且保留既有 `path != "/health"`、`path != "/assets/*"`、`__error__=""` 与 P95 `by ()` 断言

### Implementation for User Story 2

- [x] T013 [P] [US2] 更新 `deploy/observability/grafana/dashboards/oryxjs-web-logs.json`，在全部 6 个面板的 LogQL 管道中补充 `| path != "/metrics"`，并更新面板标题/描述注明排除 `/metrics` 采集流量（保持 `config.alloy` 不变以保留原始访问日志供 Explore 排障）
- [x] T014 [P] [US2] 更新 `.github/workflows/deploy.yml`：新增 `SCRAPE_NETWORK: oryxjs-scrape` 环境变量，在 `Build and run on server` 的 `docker run` 之后插入非阻塞 `oryxjs-scrape` 专网检查与 `docker network connect` 步骤（已连接跳过，缺失/属性不符/失败输出 `::warning::` 并继续 `/health` 门禁）
- [x] T015 [US2] 运行 `pnpm --filter @oryxjs/web exec vitest run src/server/observability-config.test.ts src/server/deploy-config.test.ts`（需同步完成 T025 中 `docs/Deployment.md` 回滚段落后复跑全绿）

**Checkpoint**: P0 代码与配置范围全部收口，可独立验收。

---

## Phase 5: User Story 3 — P1 Web HTTP 接口指标采集与单次结算防线 (Priority: P2 · P1 Core)

**Goal**: 复用 `prom-client` 与 `globalThis.__oryxjsMetricsRegistry`，实现白名单 HTTP 接口 Counter/Histogram/Gauge 单次结算采集与容错保护，在 `apps/web` 生产与开发入口接入且零新增依赖。

**Independent Test**: `http-metrics.test.ts` 与 `http-logging.test.ts` 全绿，覆盖重复计数防护、200/401/500/异常/中断、并发归零、标签基数与隐私隔离、`LOG_LEVEL` 无关性、观测器异常容错，以及 `pnpm --filter @oryxjs/web build` 后真实 `dist/server/server.js` 与启动器共享同一 `globalThis.__oryxjsMetricsRegistry`。

### Tests for User Story 3

- [x] T016 [P] [US3] 创建 `apps/web/src/server/http-metrics.test.ts`：覆盖 (1) 白名单路由（`/api/v1/ping`、`/api/v1/me`、`/api/auth/*`）放行与非白名单（`/`、`/health`、`/metrics`、`/assets/*`、`<unmatched>`）跳过；(2) `method` 归一化为固定 8 枚举（非常规方法归并 `OTHER`）；(3) 200/401/500 正常完成、`withApiHandler` 映射 500 计 `5xx` 而非 `exception`、未捕获异常计 `exception` 且不写 Histogram、提前断开计 `aborted` 且不写 Histogram；(4) `finish→close`、`close→finish`、`fail→finish→close` 单次结算防重；(5) 多并发请求执行中 `in_flight > 0`、全部结束后严格归 `0` 且异常路径不泄漏；(6) 含敏感 query/token/子路径请求零泄漏且标签基数受控；(7) 重复初始化与多次导入幂等不报重复注册；(8) `LOG_LEVEL=silent`/`error` 不影响指标计数；(9) 观测器内部抛错时限频脱敏记录诊断日志且不改变响应、原异常或 `x-trace-id`；(10) 共享 `globalThis.__oryxjsMetricsRegistry` 在入口与 `renderMetrics()` 间一致（含首次抓取前流量计入）

### Implementation for User Story 3

- [x] T017 [P] [US3] 创建 `apps/web/server/http-metrics.mjs` 与配套类型声明 `apps/web/server/http-metrics.d.mts`：实现 `HTTP_METRICS_ALLOWED_ROUTES`、`HTTP_METRICS_ALLOWED_METHODS`、`HTTP_DURATION_BUCKETS`、`getOrCreateMetricsRegistry()`、`normalizeMetricsMethod()`、`statusToOutcome()`、`getOrCreateHttpMetrics()` 与 `createHttpMetricsObserver()`（含单请求 `settled` + `inFlightIncremented` 双守卫、限频脱敏诊断日志与 `try/catch` 故障隔离）
- [x] T018 [US3] 更新 `apps/web/server/http-logging.mjs` 与 `apps/web/server/http-logging.d.mts`（依赖 T017）：在 `createSrvxRequestLogger` 与 `createNodeRequestLogger` 中支持可选 `metricsObserver`，在 `createFinishGuard` 复用单一完成标记与单次 `performance.now()` 时间戳驱动 `finish / abort / fail`，确保指标结算独立于日志级别过滤且不相互影响
- [x] T019 [P] [US3] 更新 `apps/web/src/server/metrics.ts`（依赖 T017）：复用 `getOrCreateMetricsRegistry()`（共享 `globalThis.__oryxjsMetricsRegistry`，保持默认标签 `app="oryxjs"` 与 `collectDefaultMetrics` 幂等初始化）
- [x] T020 [P] [US3] 更新 `apps/web/server/start.mjs`（依赖 T017、T018）：进程启动时立即调用 `createHttpMetricsObserver({ logger })` 初始化共享 Registry 与 HTTP 指标并传入 `createSrvxRequestLogger({ logger, metricsObserver })`
- [x] T021 [P] [US3] 更新 `apps/web/vite.config.ts`（依赖 T017、T018）：在 `configureServer(server)` 回调内部按需创建开发态 `createHttpMetricsObserver({ logger: devLogger })` 并注入 `createNodeRequestLogger`（确保不在 `vite build` 阶段初始化定时器）
- [x] T022 [US3] 在 `apps/web/src/server/http-logging.test.ts` 中补充 `createSrvxRequestLogger` / `createNodeRequestLogger` 协同 `metricsObserver` 的回归断言，并运行 `pnpm --filter @oryxjs/web typecheck && pnpm --filter @oryxjs/web test && pnpm --filter @oryxjs/web build`，再在 `apps/web/src/server/http-metrics.test.ts`（或独立验证步骤）核实打包产物与共享 Registry 联调通过

**Checkpoint**: P1 应用层指标采集、单次结算防线与测试全部绿灯。

---

## Phase 6: User Story 4 — P1 接口监控看板与指标-日志联动排查 (Priority: P2 · P1 Visualization)

**Goal**: 在 `oryxjs-web-metrics.json` 追加 P1 6 个接口监控面板、`$route` 筛选变量与带时间范围+环境的日志看板跳转链接。

**Independent Test**: `observability-config.test.ts` 全部 P1 PromQL、空值/缺口规则、变量与跳转链接断言通过。

### Tests for User Story 4

- [x] T023 [P] [US4] 在 `apps/web/src/server/observability-config.test.ts` 中新增 P1 看板契约测试：验证 `deploy/observability/metrics/grafana/dashboards/oryxjs-web-metrics.json` 包含 `$route` 变量（覆盖白名单路由与 All）、P1 6 面板（QPS、P50/P95/P99、4xx 错误率、5xx 错误率、并发请求数、异常与中断速率）、5m 窗口 `rate` + `histogram_quantile`、有流量无错误显示 0% 且零分母过滤（`> 0`）、所有面板禁用 `spanNulls`、以及携带 `keepTime: true` 和 `var-environment=${environment}` 指向 `/d/oryxjs-web-logs` 的跳转链接

### Implementation for User Story 4

- [x] T024 [US4] 更新 `deploy/observability/metrics/grafana/dashboards/oryxjs-web-metrics.json`（依赖 T008、T023）：添加 `$route` 模板变量、顶部跳转 `oryxjs-web-logs` 看板链接（`keepTime: true` + `var-environment=${environment}`）以及 P1 两行 6 面板（QPS、P50/P95/P99、4xx 错误率、5xx 错误率、In-Flight 并发、异常与中断速率），运行 `pnpm --filter @oryxjs/web exec vitest run src/server/observability-config.test.ts`

**Checkpoint**: P0 + P1 完整可视化看板与日志联动闭环就绪。

---

## Phase 7: User Story 5 — 运维文档补齐与本地独立 Docker 端到端演练 (Priority: P3)

**Goal**: 补齐部署、双路径采集、容量评估（2 核/4GB 主机）、故障排查、降级与撤销文档，并完成本地独立 Docker 环境 P0 + P1 全流程实测演练（不触碰生产主机）。

**Independent Test**: 文档契约测试全绿 + 本地独立 Docker 演练全部检查项（采集、端口隔离、看板查询、日志看板排除 `/metrics`、容器重建自动恢复、Prometheus 重启历史留存、停采故障独立性、P1 受控请求精确计数与日志联动）实测记录落盘。

- [x] T025 [P] [US5] 更新 `docs/Deployment.md`：在 §3 手动回滚脚本中同步非阻塞 `oryxjs-scrape` 接网步骤；新增 Prometheus 监控章节，覆盖宿主机回环与专网双路径、公网 `/metrics` 403、2 核/4GB 主机容量评估与 24–72h 复核口径、常见故障排查（`up=0` / 无序列 / Grafana 查询失败）、应急停采（`stop prometheus`，禁止 `down -v`）及含 `disableDeletion: true` 清理的完整撤销步骤
- [x] T026 [US5] 执行本地独立 Docker 端到端演练（按 `specs/018-prometheus-monitoring/quickstart.md` §3–§4，使用独立项目 `oryxjs-logs-rehearsal`、独立专网 `oryxjs-scrape-rehearsal` 与生产构建 Web 容器）：逐项验证 P0 连续抓取、`9090` 未发布、Grafana 数据源与 Viewer 只读权限、日志看板排除 `/metrics`（Explore 可查原始行）、Web 容器重建接网后 ≤ 2 周期恢复、Prometheus 重启历史保留、停采 Prometheus 不影响 Web 与日志查询；以及 P1 受控 200/401/认证/非白名单请求原始 Counter 精确对照、P1 看板查询与同时间范围跳转日志看板，演练完毕彻底清理演练容器/网络/卷/临时文件
- [x] T027 [US5] 将本次本地独立 Docker 演练的实测数据、时间戳与精确结果写入 `specs/018-prometheus-monitoring/quickstart.md`，并将生产接入全部门禁保持为 `pending_authorization`（绝不将未执行的生产项标为通过）

---

## Phase 8: Final Phase — 全仓门禁、不变量自查、代码评审与交付收尾

**Purpose**: 满足 `oryxjs-feature-dev` 六项证据 DoD 硬门禁，输出 Reviewer 导读总结并停止（不自动 commit / push / 建 PR / 生产部署）。

- [x] T028 运行全仓验证门禁 `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build`，全部绿灯；如发现失败当场修复并复跑
- [x] T029 运行 10 条全局不变量一键自查 grep（检查无 `shell: true`、无裸 `console`、无 `as any`/`@ts-ignore`/`@ts-expect-error`、无 `packages/*` 反向依赖、无 `.skip`/`.only`、无明文密钥、无 Prisma Schema 或非必要依赖变化）
- [x] T030 执行代码评审（优先运行 `open-code-review-delegate` 或逐文件审查 `git diff`），修复所有有效 Critical/High/Medium 发现并复跑 `pnpm verify && pnpm build`
- [x] T031 将 6 项 DoD 实测证据（需求闭环、全量门禁、自动化 vs 本地演练 vs 生产实测三层验证表、10 条不变量自查、代码评审结论、工作区状态）回写本文件底部，并向用户输出三段式 Reviewer 导读总结（保留用户已有工作区改动，不执行 `git commit`/`git push`/PR/生产部署）

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)** → **Phase 2 (Foundational)** → **Phase 3 (US1 · P0 Core)** → **Phase 4 (US2 · P0 Ops/Log Fix)**（P0 可在此独立验收）
- **Phase 5 (US3 · P1 App Metrics)** 可在 Phase 2 完成后独立开展，建议在 P0 静态验证后顺序推进以保持提交边界清晰
- **Phase 6 (US4 · P1 Dashboard)** 依赖 Phase 3（T008 看板基座）与 Phase 5（指标名与标签口径确认）
- **Phase 7 (US5 · Docs & E2E Rehearsal)** 依赖 Phase 3–6 全部代码与配置落地
- **Phase 8 (Final)** 依赖 Phase 1–7 全部完成

### Parallel Opportunities

- Phase 3 中 T005、T006、T007、T008 可并行编写，完成后汇合至 T009 与 T010
- Phase 4 中 T011、T012、T013、T014 可并行编写
- Phase 5 中 T016（测试）与 T017（`http-metrics.mjs` + `.d.mts`）先对齐契约，随后 T019、T020、T021 可在 T018 完成后并行接入
- Phase 7 中 T025（文档）可与 Phase 6 并行，随后统一执行 T026 本地独立 Docker 演练

---

## Implementation Strategy

1. **先 P0 后 P1、分阶段验收**：先落地 P0 编排/抓取/数据源/进程看板/日志看板去噪/发布接网并跑通静态与契约验证，再落地 P1 HTTP 指标采集、单次结算单测与接口看板扩展。
2. **核心路径测试先行/伴随**：`http-metrics.test.ts`、`observability-config.test.ts` 与 `deploy-config.test.ts` 与对应实现同阶段落地，红了当场修。
3. **验证三层严分**：Vitest 自动化测试、本地独立 Docker 演练（`rehearsal`）与腾讯云生产实测（`pending_authorization`）分开记账，不造假、不越权。

---

## Validation Results (6-Evidence DoD)

- **1. 需求闭环**：`FR-001`–`FR-017`、`SC-001`–`SC-008` 与已确认决策 `D1`–`D4` 全部对应落实于 `T001`–`T031`（31/31 完成）；生产接入与长期容量/过期复核门禁保持 `pending_authorization`。
- **2. 全量门禁**：
  - `pnpm verify`：**PASS**（`biome check .` 325 文件 0 错、`turbo typecheck` 11/11、`turbo test` 全部 7 包通过：`@oryxjs/core` 67、`@oryxjs/tool` 21、`@oryxjs/provider` 23、`@oryxjs/storage` 10、`@oryxjs/cli` 23、`@oryxjs/web` 88、合计 232 项自动化测试全绿、`pnpm audit` 通过）
  - `pnpm build`：**PASS**（`turbo build` 7/7 包构建通过）
- **3. 三层验证结果（严格区分）**：
  - **自动化测试（Vitest + 离线静态校验）**：
    - [x] `apps/web/src/server/http-metrics.test.ts`（9 tests）：白名单路由与方法归一化、幂等注册与固定桶、200/401/`withApiHandler` 映射 500、未捕获异常与提前中断单次结算（不记直方图）、并发 `in_flight` 归零、基数与隐私零泄漏、`LOG_LEVEL=silent` 无关性、观测器故障隔离与限频脱敏日志、共享 `globalThis.__oryxjsMetricsRegistry`、Vite Connect 中间件集成
    - [x] `apps/web/src/server/http-logging.test.ts`（6 tests）：含 `metricsObserver` 单次结算协同回归
    - [x] `apps/web/src/server/observability-config.test.ts`（10 tests）：既有日志平台 6 项 + 新增 Prometheus 叠加编排/镜像摘要/零端口/网络卷隔离/看板与日志排除 `/metrics` 4 项
    - [x] `apps/web/src/server/deploy-config.test.ts`（5 tests）：发布与回滚非阻塞 `oryxjs-scrape` 接网契约
    - [x] 生产构建产物 `apps/web/dist/server/server.js` 与 `apps/web/server/http-metrics.mjs` 共享 Registry 联调通过（`PROD_BUNDLE_SHARED_REGISTRY_OK`）
    - [x] `docker compose config`（基础 `compose.yaml` 与叠加 `compose.yaml + compose.metrics.yaml` 均合法）与 `promtool check config`（`SUCCESS`）
  - **本地独立 Docker 端到端演练（`environment="rehearsal"`）**：
    - [x] 基于真实 `Dockerfile` 构建并运行 `oryxjs-metrics-rehearsal`，独立项目 `oryxjs-logs-rehearsal` + 独立专网 `oryxjs-scrape-rehearsal` + `127.0.0.1:13030`
    - [x] P0：Prometheus 0 宿主机端口、Grafana 匿名 401、Viewer 读 200/写 403、双数据源健康 OK、`up=1` 连续 ≥ 2 周期、CPU/RSS/Heap/EventLoop/GC 真实样本、日志看板排除 `/metrics`（业务请求量 `0`）同时 Loki Explore 保留原始 `/metrics` 日志（`3` 行）、Web 重建接网 10s 内恢复 `up=1`、Prometheus 重启保留历史样本、停止 Prometheus 不影响 Web(`/health`=200) 与 Loki(OK)
    - [x] P1：受控 `ping`(200)/`me`(401)/`auth`(200)/`unknown`(404) 精确 Counter `+1`、并发归零、隐私零泄漏、16/16 看板 PromQL 经 Grafana 代理全部 `success`（含 `/api/auth/\*` 转义匹配与 `ping` 5xx 错误率 `0`）、Loki 按 `traceId` 联合检索命中（`ping`=1、`me`=2 含无 `path` 的 `api_error`）
    - [x] 演练容器、专网、卷、临时镜像与临时文件已彻底清理
  - **腾讯云生产环境实测（待单独授权）**：
    - [ ] `M-PROD-PRE` / `M-PROD-P0` / `M-PROD-RELEASE` / `M-PROD-CAP-P0` / `M-PROD-P1` / `M-PROD-CAP-P1`（全部保持 `pending_authorization`，未连接生产主机、未执行生产部署）
- **4. 10 条全局不变量自查**：grep 自查 0 新增违例（无 `shell: true`、无裸 `console`、无 `as any`/`@ts-ignore`/`@ts-expect-error`、无 `packages/*` 反向依赖、无 `.skip`/`.only`、无明文密钥、零 npm 依赖与 Prisma Schema 改动）。
- **5. 代码评审（`open-code-review-delegate`）**：覆盖 13/13 可评审文件（100% 覆盖，0 跳过），发现 0 Critical / 0 High / 0 Medium 缺陷；行为变更明确且全部受测。
- **6. 授权边界守恒**：保留工作区全部既有未提交文件；未执行 `git commit`、`git push`、创建 PR 或连接生产主机。
