# Feature Specification: Prometheus 监控平台与 HTTP 接口指标（P0 + P1）

**Feature Branch**: `codex/logging-production`（沿用当前工作分支，不自动切分支）\
**Feature Dir**: `specs/018-prometheus-monitoring`\
**Created**: 2026-12-21\
**Status**: Approved（D1–D4 已于 2026-12-21 确认，进入实施）\
**Input**: [`docs/prometheus-monitoring-design.md`](../../docs/prometheus-monitoring-design.md) 全文与用户 P0/P1 分期实施要求。

## Clarifications

### Session 2026-12-21

- Q: P1 首批白名单路由是否包含 `/api/auth/*`？ (D1 / FR-012) → A: 包含，首批白名单固定为 `/api/v1/ping`、`/api/v1/me`、`/api/auth/*`（认证所有子路径经 `normalizeHttpPath` 统一聚合为 `/api/auth/*`，严控基数且零敏感泄漏）。
- Q: 自动发布与手动回滚是否采用启动后自动接网 `oryxjs-scrape`（非阻塞告警）？ (D2 / FR-007) → A: 采用，`docker run` 后检查 `oryxjs-scrape` 存在且为 `bridge + internal=true` 时自动执行 `docker network connect`（已连接跳过）；缺失、属性不符或失败仅输出明确警告，不阻断 `/health` 门禁。
- Q: Grafana 叠加启用监控时如何隔离挂载双套数据源与看板配置？ (D3 / FR-001 / FR-005) → A: 采用无重复副本、零手工合并步骤的叠加只读挂载方案；因仓库 `.githooks/pre-commit` 使用标准 PyYAML `safe_load_all` 校验（不接受非标准 `!override` 标签），实际采用 `GF_PATHS_PROVISIONING=/etc/grafana/provisioning-metrics` 配合标准 YAML 追加挂载两套数据源与看板配置，同样实现零重复副本、零合并脚本、兼容全部 Compose 版本并保持 `compose.yaml` 日志-only 模式零改动。
- Q: Prometheus 镜像系列、资源上限与保留策略起步基线？ (D4 / FR-002 / FR-004) → A: 采用推荐基线，`prom/prometheus:v3.x.x@sha256:<实测多架构摘要>`、`cpus: 0.50`、`mem_limit: 384m`、TSDB 双限制 `15d` + `1GB`、抓取 `15s` / 超时 `5s`、容器日志轮转 `10m × 3`（生产上线后按 24–72h 实测校准）。

**上游约束与链接引用（单一事实来源，不在此复制整份设计正文）**：

- 项目宪章：[`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)（v2.0.0 — 原则 I、III、IV、V、VI、VII 及技术栈与测试门禁）
- 上游设计主文档：[`docs/prometheus-monitoring-design.md`](../../docs/prometheus-monitoring-design.md)（问题与分期 §1、现状与约束 §2、网络与抓取 §3、指标定义与单次结算 §4、Grafana 查询与日志修正 §5、实施边界 §6、容量/隐私/故障处置 §7、设计选择 §8、待决问题 §9、分期验收 §10）
- 现有部署与日志平台基线：
  - [`docs/Deployment.md`](../../docs/Deployment.md) 与 [`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml)
  - [`docs/logging-platform-design.md`](../../docs/logging-platform-design.md) 与 [`docs/structured-logging-design.md`](../../docs/structured-logging-design.md)
  - [`specs/017-logging-platform/contracts/observability-platform-contract.md`](../017-logging-platform/contracts/observability-platform-contract.md) 与 [`specs/017-logging-platform/quickstart.md`](../017-logging-platform/quickstart.md)
  - 现仓实现：[`apps/web/src/server/metrics.ts`](../../apps/web/src/server/metrics.ts)、[`apps/web/src/routes/metrics.ts`](../../apps/web/src/routes/metrics.ts)、[`apps/web/server/http-logging.mjs`](../../apps/web/server/http-logging.mjs)、[`apps/web/server/start.mjs`](../../apps/web/server/start.mjs)、[`packages/core/src/logger/http-trace.ts`](../../packages/core/src/logger/http-trace.ts)、[`deploy/observability/`](../../deploy/observability/)

> **阶段分层与授权边界声明**：
> - **同时规划、分阶段独立实施与验收**：本规格同时覆盖 **P0（基础进程监控与运维连续性）** 与 **P1（HTTP 接口指标与指标-日志联动）**；P0 可完全独立于 P1 部署与验收，P1 在 P0 基础上增量扩展。
> - **明确排除范围**：不引入 Alertmanager、Tempo、OpenTelemetry、Node Exporter、PostgreSQL Exporter、外部托管 Prometheus、控制台 PromQL 代理或 Agent 工具；不修改数据库 Schema；不引入不必要的 npm 依赖（复用已有 `prom-client`）。
> - **生产接入隔离**：本次交付范围涵盖代码、编排与预置配置、Vitest 自动化测试、离线配置校验、本地独立 Docker 端到端演练与运维手册；**不连接腾讯云生产服务器、不执行生产部署、不自动 `git commit` / `git push` / 建 PR**，生产接入与长期容量/过期复核须在单独授权后执行。
> - **待确认技术决策（D1–D4）**：见文末「待确认技术决策（Clarification Queue）」，当前规格与后续方案默认按推荐方案编排，待用户集中确认后若需调整将同步回写 `spec.md`、`plan.md`、`tasks.md` 再进入实现。

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - P0 基础进程监控与独立 Prometheus 采集（P0 核心） (Priority: P1)

作为值班运维人员，我希望在现有单机可观测性平台上以叠加方式部署独立的 Prometheus 服务并复用现有 Grafana，通过专用内部网络定时抓取 OryxJS Web 既有的 `/metrics` 端点，在只读服务监控看板中查看采集状态、进程运行时间、CPU 使用率、常驻内存与堆内存、GC 耗时及事件循环延迟的历史趋势，同时不开放任何公网监控端口也不破坏既有日志平台。

**Why this priority**: P0 不修改 Web 业务指标逻辑即可提供进程级健康与资源趋势视图，是验证容器网络连通性、资源余量与配置隔离的最小可独立交付闭环。

**Independent Test**: 在独立本地 Docker 环境中以 `compose.yaml` + `compose.metrics.yaml` 启动演练栈（独立项目名、独立卷、独立 `oryxjs-scrape` 演练专网与 `environment="rehearsal"`），校验 Prometheus 配置合法性、9090 未发布到宿主机、Grafana 仅绑定 `127.0.0.1`、数据源 `oryxjs-prometheus` 健康、`oryxjs-loki` 仍为默认数据源、以及 `oryxjs-web-metrics` 看板 P0 全部面板有真实样本；同时验证单独运行 `compose.yaml`（无监控模式）仍完全可用且不要求存在采集网络。

**Acceptance Scenarios**:

1. **Given** 运维已创建独立内部 bridge 网络 `oryxjs-scrape` 并将 Web 容器接入该网络，且使用 `compose.yaml` + `compose.metrics.yaml` 启动观测栈，**When** Prometheus 执行定时抓取（默认 15s 间隔、5s 超时），**Then** 通过容器 DNS 名 `oryxjs:3000/metrics` 连续抓取成功，`up{job="oryxjs",environment="$environment"}` 为 `1`，无公网或宿主机 `9090` 端口暴露，公网 Nginx `/metrics` 仍返回 `403`。
2. **Given** Grafana 启动并加载文件 provisioning 配置，**When** 运维（含只读 Viewer 账户）打开 OryxJS 文件夹下的只读看板 `oryxjs-web-metrics`，**Then** 可查看采集状态、抓取耗时、进程运行时间、CPU 使用率、RSS 内存与已用堆内存（明确分列不相加）、GC 耗时与事件循环延迟；数据源 `oryxjs-prometheus` 可查询且 `oryxjs-loki` 仍保持为默认数据源，Viewer 无法编辑数据源或看板。
3. **Given** 仅部署日志平台而不启用监控的场景，**When** 仅使用 `compose.yaml` 校验与启动，**Then** 不要求创建 `oryxjs-scrape` 网络，原有 `socket-proxy` / `alloy` / `loki` / `grafana` 与日志看板行为保持完全不变。
4. **Given** Prometheus 已采集历史样本并落盘至项目隔离具名卷 `prometheus_data`，**When** 重启 Prometheus 容器（不使用 `down -v`），**Then** 重启前已采集的样本仍可查询。

---

### User Story 2 - P0 发布/重建/回滚兼容、故障独立性与日志看板去噪（P0 运维保障） (Priority: P1)

作为发布与排障人员，我希望在 GitHub Actions 自动发布、容器重建或手动回滚后，Web 容器能自动恢复接入 `oryxjs-scrape` 专网使 Prometheus 恢复采集；当监控服务故障或停采时，Web 业务与日志平台不受影响；同时现有日志看板自动排除 `/metrics` 抓取流量，避免每 15 秒一次抓取污染业务请求量、延迟与错误统计。

**Why this priority**: 单机发布流水线每次都会删除并重建 `oryxjs` 容器，若无自动重连机制，监控会在首次发布后静默失效；同时每天约 5,760 次 `/metrics` 抓取会严重失真现有日志看板统计。

**Independent Test**: (1) 通过静态与自动化契约测试验证 `.github/workflows/deploy.yml` 与 `docs/Deployment.md` 的非阻塞接网步骤及 `oryxjs-web-logs.json` 的 `/metrics` 过滤规则；(2) 在独立本地 Docker 环境中模拟重建 Web 容器并按同样步骤接网，验证 2 个抓取周期内恢复 `up=1`；(3) 停止 Prometheus 容器后验证 Web 健康接口与日志查询仍正常可用；(4) 验证仅产生 `/metrics` 访问日志时日志看板业务统计不被推高，而 Loki Explore 仍能检索原始 `/metrics` 访问日志。

**Acceptance Scenarios**:

1. **Given** Web 容器通过自动发布或手动回滚完成重建，**When** 发布/回滚脚本执行专网检查与连接步骤且 `oryxjs-scrape` 网络存在且符合预期属性，**Then** 自动执行 `docker network connect`（已连接则跳过），Web 保留原有网络、数据库出站与 `127.0.0.1:3020:3000` 端口映射，Prometheus 在容器健康且接网成功后的 2 个抓取周期内恢复 `up=1`。
2. **Given** 宿主机未创建 `oryxjs-scrape` 网络、网络属性不符或接网命令失败，**When** 执行自动发布或手动回滚，**Then** 输出明确警告日志但不阻断容器启动与 `/health` 健康检查门禁，Web 发布照常进行（监控验收单独标记异常待修复补接）。
3. **Given** Prometheus 被停止或发生故障不可达，**When** Web 继续对外提供服务或运维通过 Grafana 查询 Loki 日志，**Then** Web `/health` 与业务接口正常响应、Loki/Alloy/Grafana 日志查询不受影响，停采命令保留全部数据卷（禁止 `down -v`）。
4. **Given** Prometheus 持续以 15 秒间隔抓取 `/metrics` 并产生 `http_request` 日志，**When** 查看现有日志看板 `oryxjs-web-logs`，**Then** 业务请求量、HTTP 5xx 响应数、未处理异常与中断数、P95 延迟、慢请求列表及错误面板均排除 `path="/metrics"`，同时 Loki Explore 仍保留原始 `/metrics` 访问日志供排障。

---

### User Story 3 - P1 Web HTTP 接口指标采集与单次结算防线（P1 应用层） (Priority: P2)

作为开发者与值班人员，我希望 OryxJS Web 复用现有 HTTP 请求生命周期与 `prom-client` Registry，在不引入新依赖、不重复计数、不泄漏敏感信息且严控标签基数的前提下，采集白名单 API 接口的请求计数（含状态分组/异常/中断）、响应耗时直方图与当前并发请求数，使 `/metrics` 输出准确反映真实接口流量与故障形态。

**Why this priority**: 进程监控只能看出资源波动，无法定位具体是哪个接口流量激增、4xx/5xx 升高、变慢或连接中断；将采集锚定在统一请求生命周期可保证与结构化访问日志口径一致且无重复计数。

**Independent Test**: 通过 Vitest 单元测试与生产构建集成测试覆盖：200/401/500 正常完成、未处理异常、客户端提前断开、`finish` 后再触发 `close`、先异常再 `close`、并发请求归零、非白名单路径跳过、动态查询参数与敏感路径不进入标签、非标准 HTTP 方法归并为 `OTHER`、重复导入幂等注册、观测器内部抛错不破坏响应或 `traceId`、以及生产打包后入口与 `/metrics` 路由共享同一 `globalThis.__oryxjsMetricsRegistry`。

**Acceptance Scenarios**:

1. **Given** 进程启动初始化共享的 `globalThis.__oryxjsMetricsRegistry` 并注册 HTTP 指标，**When** 生产入口 `apps/web/server/start.mjs` 在首次抓取前收到针对白名单接口（`/api/v1/ping`、`/api/v1/me`、`/api/auth/*`）的请求，随后请求 `GET /metrics`，**Then** `/metrics` 输出同一 Registry 中已累计的 `oryxjs_http_requests_total`、`oryxjs_http_request_duration_seconds` 与 `oryxjs_http_requests_in_flight`，重复导入模块不会触发重复注册错误。
2. **Given** 白名单接口收到正常响应（200/401/500）、未处理异常或客户端提前断开，**When** 请求结束且底层节点事件依次或乱序触发（如 `finish` 后 `close`、异常后 `close`），**Then** 每条请求在 `oryxjs_http_requests_total` 中严格只加 1 次（完整响应记 `1xx`–`5xx`，异常记 `exception`，提前断开记 `aborted`；已映射为 500 并正常写完记 `5xx`）；`oryxjs_http_request_duration_seconds` 仅在完整返回响应（含 4xx/5xx）时记录一次（单位秒，固定桶边界）；`oryxjs_http_requests_in_flight` 在进入时加 1、任一终态减 1 并最终归零。
3. **Given** 收到含查询参数（如 `?token=secret`）、认证子路径（如 `/api/auth/callback/github?code=xyz`）、非白名单路径（如 `/`、`/metrics`、`/health`、`/assets/app.js`、`/unknown/path`）或非常规 HTTP 方法的请求，**When** 指标观测器处理该请求，**Then** 非白名单路径完全跳过不产生时间序列；认证子路径聚合为 `route="/api/auth/*"`；非常规方法归并为 `method="OTHER"`；任何敏感参数、用户标识、`traceId`、`release` SHA 或动态 URL 段均不进入指标标签。
4. **Given** 指标观测器内部发生意外异常或运行时 `LOG_LEVEL` 被调整为 `error`，**When** 处理正常或异常 HTTP 请求，**Then** `LOG_LEVEL` 变化不影响指标计数；观测器异常仅输出限频、脱敏诊断日志，不改变 HTTP 响应状态码/响应体、原异常抛出、取消信号传播或 `x-trace-id` 响应头。

---

### User Story 4 - P1 接口监控看板与指标-日志联动排查（P1 可视化与排障闭环） (Priority: P2)

作为值班排障人员，我希望在 `oryxjs-web-metrics` 看板中按接口维度直观查看 QPS、P50/P95/P99 响应耗时、4xx/5xx 错误率、当前并发请求数以及请求异常和中断趋势，并在发现指标异常时一键跳转到相同时间范围与环境的日志看板，实现「指标发现问题 → 日志定位 `traceId` 与错误明细」的一体化排障闭环。

**Why this priority**: 将 P1 指标可视化并与既有 Loki 日志看板打通，完成本次需求“指标监控与日志排查一体化”的最终运维闭环。

**Independent Test**: 通过契约测试校验 `oryxjs-web-metrics.json` 的全部 PromQL 表达式、变量（`$environment`、`$route`）、空值/缺口显示规则与指向 `oryxjs-web-logs` 的时间范围+环境跳转链接；在独立本地 Docker 演练中向真实生产构建的 Web 容器发送受控流量（200 `ping`、401 `me`、受控错误/并发），核对原始 Counter 精确增量、看板各接口面板数据渲染与跳转到日志看板后携带相同时间范围与 `environment`。

**Acceptance Scenarios**:

1. **Given** P1 指标已有采集样本，**When** 在 `oryxjs-web-metrics` 看板查看接口监控区，**Then** 可按接口维度（并支持通过 `$route` 筛选）查看：完成响应 QPS、P50/P95/P99 响应耗时（固定 5m 窗口 `histogram_quantile`）、4xx 与 5xx 错误率（有流量无错误时显示 `0%`，零分母显示无流量）、并发请求数（in-flight）、以及 `exception` 与 `aborted` 速率。
2. **Given** 抓取发生短暂中断或某接口在查询窗口内无流量，**When** 查看面板渲染，**Then** 不跨缺口连线、不对零分母无条件补零，并能明确区分抓取中断、无流量与真实 `0%` 错误率。
3. **Given** 值班人员在指标看板发现某时段延迟或 5xx 升高，**When** 点击看板顶部的日志看板联动链接，**Then** 跳转至 `oryxjs-web-logs` 看板并保留当前时间范围（`from`/`to`）与 `environment` 变量，可直接继续按 `release` 或 `traceId` 检索 Loki 日志。

---

### User Story 5 - 容量约束、文档补齐与受控生产接入护栏（P0/P1 运维治理） (Priority: P3)

作为项目维护者，我希望针对腾讯云 2 核 / 约 4GB 内存主机提供明确的 Prometheus 资源限制、TSDB 双重保留策略、容量复核口径、故障排查与回退手册，并将「自动化测试 / 本地容器演练 / 生产环境实测」严格分层记录，确保生产接入在独立授权后安全可控地推进。

**Why this priority**: 生产主机内存与磁盘余量有限（实测可用内存曾低至 ~1.1–1.3 GiB、磁盘 ~20 GiB），缺乏容量边界与回退手册会在构建或长期运行期间诱发 OOM 或磁盘打满。

**Independent Test**: 审查 `compose.metrics.yaml` 资源/保留/轮转配置、`docs/Deployment.md` 与 `specs/018-prometheus-monitoring/quickstart.md` 的部署、容量评估、故障排查与撤销回退手册（含 `disableDeletion: true` 清理说明），确认未越权连接生产服务器或执行任何生产操作。

**Acceptance Scenarios**:

1. **Given** 腾讯云主机为 2 核、约 3674 MiB 内存、约 20 GiB 可用磁盘，**When** 核查 `compose.metrics.yaml` 与运维文档，**Then** Prometheus 默认配置合理的 CPU/内存上限、容器日志轮转与 TSDB 时间+体积双重保留上限，文档明确说明保留策略非磁盘硬配额并要求在 P0、P1 上线后分别做 24–72 小时容量复核。
2. **Given** 指标服务影响同机业务或需要撤销监控接入，**When** 运维按手册执行应急降级或撤销操作，**Then** 停采命令仅停止 Prometheus 保留数据卷（禁止 `down -v`），完整撤销步骤清晰覆盖 Grafana 配置恢复、显式清理新增看板与数据源 UID（应对 `disableDeletion: true`）、撤销自动接网与断开后移除 `oryxjs-scrape` 网络。

---

### Edge Cases

- **首次抓取前已有流量**：Web 启动后尚未被 Prometheus 首次抓取，但已处理若干白名单 API 请求；由于共享 Registry 在进程启动时初始化，首次抓取时已能读到累计 Counter 与 Histogram，且 `up` 与默认指标正常。
- **多次导入与模块隔离**：Vite/TanStack Start 构建产物（`dist/server/server.js`）与独立启动器（`apps/web/server/start.mjs`）可能各自导入指标模块；必须通过 `globalThis.__oryxjsMetricsRegistry` 及 `getSingleMetric` 幂等复用，严禁抛出 `A metric with the name ... has already been registered`。
- **底层事件乱序与双触发**：`finish` 后触发 `close`、`fail` 抛出异常后触发 `finish`/`close`、以及无底层 `nodeRes` 事件对象的合成 Request 环境；单次结算守卫必须确保 Counter 仅增 1 次、in-flight 严格归零（永不出现负数或泄漏）、Histogram 仅对完整响应观测 1 次。
- **状态码边界与异常映射**：`withApiHandler` 捕获业务/内部异常并映射为 HTTP 4xx/5xx 正常写完响应时，属于完整响应（记 `4xx`/`5xx` 且记录 Histogram），不记 `exception`；仅未捕获抛错到达入口 `catch` 时记 `exception` 且不记录 Histogram。
- **非法/超长 HTTP 方法或怪异路径**：收到非常规 HTTP 方法（如 `PROPFIND`、`FOOBAR` 或空值）时，统一映射为 `OTHER`；收到未归一化或非法 URL、带 `?secret=1`、`#frag` 或编码路径时，经 `normalizeHttpPath` 后仅白名单放行，其余直接跳过。
- **专网存在但属性不符**：若宿主机已存在名为 `oryxjs-scrape` 但非内部 bridge 网络（例如误建为外部可路由网络或驱动不符）时，自动接网步骤应拒绝连接并输出明确警告，同时不阻断 Web `/health` 门禁。
- **Prometheus 数据源不可用或查询空窗口**：Grafana 在 Prometheus 停机或目标 `up=0` 时，不应阻塞 Grafana 启动，且日志看板查询不受影响；错误率分子为 0 且分母 > 0 时显示 `0%`，分母为 0 时返回空序列（显示无流量）而非 `NaN` 或伪造 0。
- **仅日志模式回退与 `disableDeletion: true`**：既有 `dashboards.yaml` 设置了 `disableDeletion: true`，撤销监控时移除文件挂载不会自动删除 Grafana DB 中已有看板记录，文档必须明确给出显式清理步骤。

---

## Requirements _(mandatory)_

### Functional Requirements

#### P0：Prometheus 采集、网络隔离、发布兼容与基础看板

- **FR-001 (Compose 叠加编排与配置隔离)**：系统 MUST 在 `deploy/observability/` 中新增独立的 Compose 叠加文件 `compose.metrics.yaml` 与抓取配置 `prometheus.yml`，固定使用与日志平台相同的 Compose 项目名（默认 `oryxjs-logs`）并通过 `-f compose.yaml -f compose.metrics.yaml` 叠加启用；单独运行 `compose.yaml` 时 MUST 保持日志平台独立可用且不要求存在 `oryxjs-scrape` 网络。
- **FR-002 (镜像锁定与服务安全基线)**：Prometheus 服务 MUST 使用锁定版本与 `sha256` 摘要的官方镜像（`prom/prometheus:<pinned-tag>@sha256:<verified-digest>`，兼容 `linux/amd64` 与 `linux/arm64`），禁止 `:latest`；MUST 仅以只读方式挂载配置文件，使用随 Compose 项目名自动隔离的具名卷 `prometheus_data` 挂载至 `/prometheus`（禁止硬编码共享 `name:`）；MUST 禁用管理 API、生命周期写入 API 与远程写入接收接口（不启用 `--web.enable-admin-api`、`--web.enable-lifecycle`、`--web.enable-remote-write-receiver`）。
- **FR-003 (零公网暴露与双专网隔离)**：Prometheus 服务 MUST 零宿主机与公网 `ports:` 映射，MUST NOT 挂载 Docker socket 或加入 `socket-internal` / `logs-internal` 网络；采集流量 MUST 仅经独立的外部内部 bridge 网络 `oryxjs-scrape`（仅 Web 与 Prometheus 加入）访问容器 DNS 名 `oryxjs:3000/metrics`；查询流量 MUST 仅经 Compose 内部网络 `metrics-query`（`internal: true`，仅 Grafana 与 Prometheus 加入）访问 `http://prometheus:9090`；公网 Nginx `/metrics` MUST 继续返回 `403`。
- **FR-004 (资源限制、数据保留与日志轮转)**：面向 2 核 / ~4GB 内存腾讯云单机，Prometheus 容器 MUST 配置 `restart: unless-stopped`、自身 `json-file` 日志轮转（`max-size=10m`、`max-file=3`）、起步资源上限（默认建议 `cpus: 0.50`、`mem_limit: 384m`）及 TSDB 双重保留上限（默认建议 `--storage.tsdb.retention.time=15d` 与 `--storage.tsdb.retention.size=1GB`）；抓取配置默认 `scrape_interval: 15s`、`scrape_timeout: 5s`，显式标记 `environment` 标签（生产 `production`，演练 `rehearsal`）。
- **FR-005 (Grafana 数据源与只读服务监控看板 — P0)**：系统 MUST 通过文件 provisioning 新增只读 Prometheus 数据源（UID `oryxjs-prometheus`，`type: prometheus`，`access: proxy`，`url: http://prometheus:9090`，`isDefault: false`，`editable: false`，`timeInterval: 15s`），保持 `oryxjs-loki` 为默认数据源且 Grafana 启动不强依赖 Prometheus 就绪；MUST 复用既有 `OryxJS` 文件夹与看板 provider 新增只读看板 `oryxjs-web-metrics`（默认最近 `1h`、`30s` 刷新、`$environment` 变量），P0 面板 MUST 覆盖：采集状态（`up`）、抓取耗时（`scrape_duration_seconds`）、进程运行时间（`time() - process_start_time_seconds`）、CPU 使用率（`rate(process_cpu_seconds_total[5m])`）、RSS 内存与堆内存（`process_resident_memory_bytes` / `nodejs_heap_size_used_bytes`，分列展示不可相加）、GC 耗时（`sum by (kind) (rate(nodejs_gc_duration_seconds_sum[5m]))`）与事件循环延迟（`nodejs_eventloop_lag_seconds`）。所有查询 MUST 至少限定 `job="oryxjs",environment="$environment"`。
- **FR-006 (日志看板排除 `/metrics` 干扰)**：系统 MUST 修正既有 [`deploy/observability/grafana/dashboards/oryxjs-web-logs.json`](../../deploy/observability/grafana/dashboards/oryxjs-web-logs.json)，在业务请求量、HTTP 5xx 响应数、未处理异常与中断数、P95 请求延迟、慢请求列表及最近错误与诊断面板中排除 `path="/metrics"`（保留原始 `/metrics` 访问日志写入 Loki 供 Explore 排障），且不破坏既有日志平台测试断言与筛选语义。
- **FR-007 (发布、重建与手动回滚自动接网兼容)**：系统 MUST 在 [`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) 与 [`docs/Deployment.md`](../../docs/Deployment.md) 手动回滚流程中，在新建 `oryxjs` 容器启动后检查专网 `oryxjs-scrape` 是否存在且为内部 bridge 网络：符合条件且未连接时执行 `docker network connect oryxjs-scrape oryxjs`，已连接则跳过；网络不存在、属性不符或连接失败时 MUST 输出明确警告并继续既有 `/health` 健康检查门禁（严禁将可选采集网络设为 Web 唯一启动网络，严禁阻断 Web 发布或回滚）。
- **FR-008 (故障独立性与安全降级/回退)**：Prometheus 停止、崩溃或不可达时，Web 应用、既有 `/health`、认证机制、自动发布以及 Loki/Alloy/Grafana 日志查询 MUST 保持正常运行；运维手册 MUST 提供仅停止 Prometheus 并保留卷的降级命令（禁止 `down -v`）以及含 Grafana `disableDeletion: true` 显式清理步骤的完整撤销方案。

#### P1：Web HTTP 接口指标采集与一体化看板

- **FR-009 (进程级共享 Registry 与幂等注册)**：Web 应用 MUST 复用已有 `prom-client`（不新增 npm 依赖），通过 `globalThis.__oryxjsMetricsRegistry` 在生产入口（`apps/web/server/start.mjs`）与打包后的路由（`apps/web/src/routes/metrics.ts` / `apps/web/src/server/metrics.ts`）间共享同一个 `Registry` 实例（保留默认标签 `app="oryxjs"` 与默认进程指标）；指标注册 MUST 幂等（重复导入不报错），且进程启动后首次被抓取前的白名单 API 请求亦须计入。
- **FR-010 (HTTP 请求生命周期单次结算集成)**：HTTP 指标采集 MUST 挂载于既有请求生命周期守卫（[`apps/web/server/http-logging.mjs`](../../apps/web/server/http-logging.mjs) 的 `createFinishGuard`，同步维护 [`apps/web/server/http-logging.d.mts`](../../apps/web/server/http-logging.d.mts) 类型声明），复用同一完成标记、单调时钟与 `finish / close / fail` 分支，确保每次请求严格只结算一次：
  - 先 `finish` 后 `close`：仅计正常响应；
  - 先 `close` 未 `finish`：计 `aborted`；
  - 入口 `catch` 捕获未处理异常后无论是否再触发 `finish`/`close`：仅计 `exception`；
  - 已由 `withApiHandler` 映射为 4xx/5xx 并正常写完响应：计对应 `4xx`/`5xx`；
  - `withApiHandler` 与日志输出端 MUST NOT 重复计数；运行时 `LOG_LEVEL` 变化 MUST NOT 影响指标采集。
- **FR-011 (三类核心 HTTP 指标定义)**：系统 MUST 注册并维护以下三类指标（全部沿用 Registry 默认标签 `app="oryxjs"`）：
  1. Counter `oryxjs_http_requests_total`：业务标签 `route`、`method`、`outcome`（取值固定集合：`1xx`、`2xx`、`3xx`、`4xx`、`5xx`、`exception`、`aborted`），每次请求终止仅加 1。
  2. Histogram `oryxjs_http_request_duration_seconds`：业务标签 `route`、`method`；仅在完整返回 HTTP 响应（含 4xx/5xx，不含 `exception`/`aborted`）时记录耗时（秒，由单调时钟毫秒换算，非负）；有限桶上界固定为 `[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]`。
  3. Gauge `oryxjs_http_requests_in_flight`：业务标签 `route`；白名单请求进入时 `+1`，任一终态（正常完成、异常、中断）时 `-1` 且保证单次请求只减 1 次，全部请求结束后归零。
- **FR-012 (严格标签基数控制与隐私保护)**：HTTP 指标观测器 MUST 复用 [`normalizeHttpPath`](../../packages/core/src/logger/http-trace.ts) 归一化路径，仅对显式白名单路由采集（推荐首批：`/api/v1/ping`、`/api/v1/me`、`/api/auth/*`，待 D1 确认）；其余路径（包括 `/`、`/console`、`/login`、`/health`、`/info`、`/metrics`、`/assets/*`、`<unmatched>`）MUST 全部跳过不生成指标序列；`method` 标签 MUST 限制为固定集合 `GET`、`POST`、`PUT`、`PATCH`、`DELETE`、`HEAD`、`OPTIONS`、`OTHER`；严禁将原始 URL、查询参数、认证子路径、用户 ID/邮箱、IP、Cookie、令牌、异常原文、`traceId` 或发布 `release` SHA 放入指标标签。
- **FR-013 (观测器故障隔离)**：指标观测器内部发生异常时 MUST 捕获并记录限频、脱敏的结构化诊断信息（复用既有 logger，禁止裸 `console`），绝不改变 HTTP 响应、原异常传播、请求取消传播或 `x-trace-id` 响应头。
- **FR-014 (P1 接口监控看板与日志看板跳转)**：`oryxjs-web-metrics` 看板 MUST 在 P0 进程面板下方追加接口监控区，支持 `$route` 筛选变量与按 `route` 分组展示：
  - 完成响应 QPS（`outcome=~"[1-5]xx"`，固定 5m 窗口 `rate`）；
  - P50 / P95 / P99 响应耗时（固定 5m 窗口 `histogram_quantile` + `rate`，提示桶估算并与请求量配合查看）；
  - 4xx 错误率与 5xx 错误率（占已完成响应比例，有流量无错误显示 `0%`，零分母返回空值显示无流量，禁用跨缺口连线与无条件补零）；
  - 并发请求数（`oryxjs_http_requests_in_flight`）；
  - 请求异常（`outcome="exception"`）与中断（`outcome="aborted"`）速率；
  - 看板顶部 MUST 提供指向日志看板 `oryxjs-web-logs` 的链接，自动携带当前时间范围与 `environment` 变量。

#### 工程治理、验证分层与文档交付

- **FR-015 (无额外范围扩张与零 Schema/依赖污染)**：本次实现 MUST NOT 修改数据库 Schema（`packages/storage/prisma/`）、MUST NOT 修改 `packages/*` 业务契约（仅复用既有 `normalizeHttpPath` 等导出）、MUST NOT 新增 npm 依赖、MUST NOT 引入 Alertmanager/Tempo/OpenTelemetry/Node Exporter 等范围外组件。
- **FR-016 (全面自动化测试与本地容器演练验收)**：核心 HTTP 指标采集逻辑 MUST 具备 Vitest 自动化测试（覆盖重复计数防护、正常/4xx/5xx/异常/中断、并发归零、标签基数与敏感信息隔离、观测器容错、共享 Registry 生产构建验证）；编排与预置配置 MUST 具备 Vitest 契约测试、Compose 配置展开校验、`promtool check config` 校验及独立本地 Docker 端到端演练；全仓 MUST 通过 `pnpm verify` 与 `pnpm build`。
- **FR-017 (文档与验证证据严格分层)**：系统 MUST 补齐部署、容量评估（含 2 核/4GB 主机基线与 24–72h 复核口径）、故障排查与回退文档；所有验收记录 MUST 严格区分「Vitest 自动化测试 / 本地独立 Docker 演练 / 生产环境实测」，未执行或未获授权的生产实测项 MUST 明确标记为待授权/待实测，绝不标记为已通过。

### Key Entities

- **Prometheus Scrape Target（抓取目标）**：运行中的 OryxJS Web 容器端点（`oryxjs:3000/metrics`），经独立内部网络 `oryxjs-scrape` 暴露给 Prometheus，携带静态低基数标签 `job="oryxjs"` 与 `environment`（`production` / `rehearsal`）。
- **Observability Overlay Stack（监控叠加编排）**：在基础日志平台 `compose.yaml` 上叠加的 `compose.metrics.yaml`，引入 `prometheus` 服务、`metrics-query` 内部网络、`oryxjs-scrape` 外部采集网络与项目隔离卷 `prometheus_data`，并扩展 Grafana 只读配置挂载。
- **HTTP Metrics Observer（HTTP 指标观测器）**：挂载在 `createFinishGuard` 生命周期中的轻量观测对象，管理 `oryxjs_http_requests_total`、`oryxjs_http_request_duration_seconds` 与 `oryxjs_http_requests_in_flight` 三个 `prom-client` 指标，强制单次结算、白名单路由过滤与异常容错。
- **Grafana Metrics Dashboard（服务监控只读看板）**：预置 JSON 看板 `oryxjs-web-metrics`，使用数据源 `oryxjs-prometheus`，按 P0（采集与进程资源）与 P1（HTTP 接口指标）两层组织，并通过带时间范围与环境变量的看板链接联动 `oryxjs-web-logs`。

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001 (P0 端到端采集与看板可用)**：在本地独立 Docker 演练环境中，Prometheus 连续 ≥ 2 个周期成功抓取目标（`up{job="oryxjs",environment="rehearsal"} == 1`），`oryxjs-web-metrics` 看板 P0 全部 6 类核心进程/采集视图均返回真实非空样本（GC 耗时在未发生 GC 时允许空序列），且 `9090` 端口在宿主机不可访问。
- **SC-002 (容器重建自动恢复)**：在本地演练中按发布/回滚流程停止、删除并重建 Web 容器及执行自动接网步骤后，在容器健康且接网完成后的 2 个抓取周期（≤ 30s）内 `up` 恢复为 `1`；重启 Prometheus 后，重启前采集的历史样本仍可查询。
- **SC-003 (故障与模式独立性)**：停止 Prometheus 后，Web 健康接口与业务接口 100% 正常响应且 Loki 日志查询正常；单独使用基础 `compose.yaml`（无监控模式）启动校验通过且不依赖 `oryxjs-scrape` 网络。
- **SC-004 (日志看板去噪准确率)**：在无业务流量、仅有 Prometheus 持续抓取 `/metrics` 的窗口内，`oryxjs-web-logs` 看板的业务请求量、5xx、失败/中断、P95 与慢请求统计增量均为 `0`，同时 Loki Explore 仍可检索到原始 `/metrics` 访问日志。
- **SC-005 (P1 单次结算与计数精确性)**：自动化测试与本地演练受控请求中，每个白名单请求（200/401/500/异常/中断/重复事件）使 Counter 严格增加 `1`、并发结束后 `oryxjs_http_requests_in_flight` 严格回到 `0`、直方图样本数严格等于完整响应次数（不含 `exception`/`aborted`）。
- **SC-006 (基数与隐私零越界)**：注入带敏感查询参数、认证子路径、未知路径与非常规 HTTP 方法的流量后，`/metrics` 输出的业务指标 `route` 标签数量严格 ≤ 白名单路由数（≤ 3）、`method` 严格 ∈ 8 个允许值、输出文本中零出现注入的敏感查询串/令牌/原始路径。
- **SC-007 (指标→日志闭环跳转)**：从 `oryxjs-web-metrics` 看板触发跳转至 `oryxjs-web-logs` 看板时，URL 携带相同的 `from`、`to` 时间范围及 `var-environment`，在目标看板中可直接检索该时段对应的受控请求日志。
- **SC-008 (工程门禁全绿与证据分层)**：静态配置校验（Compose config + `promtool check config`）、Vitest 全部测试、`pnpm verify` 与 `pnpm build` 100% 通过；验收报告完整区分自动化测试、本地容器演练与待授权生产实测三类状态。

---

## Assumptions

- 生产环境腾讯云主机仍为 `linux/amd64`、2 核、约 3674 MiB 内存、约 20 GiB 可用磁盘，且运行 Docker 26.1.4 + `docker compose` 2.27.1（依据 [`specs/017-logging-platform/quickstart.md`](../017-logging-platform/quickstart.md#5-l6-生产验收记录)）。
- 既有日志平台（`oryxjs-logs`）与 Grafana（`127.0.0.1:3030`、UID `oryxjs-loki`、看板 UID `oryxjs-web-logs`、Viewer 只读账号与 SSH 隧道访问方式）保持不变。
- `prom-client`（`^15.1.3`）已在 `apps/web/package.json` 安装，其 `collectDefaultMetrics` 默认导出 `process_start_time_seconds`、`process_cpu_seconds_total`、`process_resident_memory_bytes`、`nodejs_heap_size_used_bytes`、`nodejs_eventloop_lag_seconds` 与 `nodejs_gc_duration_seconds_sum`。
- 腾讯云生产环境未授权前仅做离线校验、Vitest 自动化测试与本地独立 Docker 演练；生产接入及 24–72h 容量校准、真实换版与保留期回收均作为独立后续阶段等待用户授权。

---

## 待确认技术决策（Clarification Queue）

以下 4 项来自设计文档 §3.4 / §7 / §9 的待决问题，已在下方给出推荐方案，待用户在规划确认节点集中拍板后写入 `## Clarifications`：

1. **D1 — P1 白名单路由是否包含 `/api/auth/*`？**
   - 推荐：**包含**（首批白名单固定为 `/api/v1/ping`、`/api/v1/me`、`/api/auth/*`；认证所有子路径统一聚合为 `/api/auth/*`，既可监控登录链路故障又严控标签基数且零敏感泄漏）。
2. **D2 — 自动发布与手动回滚是否采用“启动后自动接网 `oryxjs-scrape`（非阻塞告警）”？**
   - 推荐：**采用**（新容器启动后检查 `oryxjs-scrape` 是否存在且为内部 bridge 网络，符合预期时自动 `docker network connect`，已连跳过；缺失/属性不符/失败仅打明确警告，不阻断 `/health` 门禁与业务发布）。
3. **D3 — Grafana 启用监控叠加文件时如何挂载双套数据源与看板配置（配置隔离方案）？**
   - 推荐：**方案 A — `compose.metrics.yaml` 使用 Compose V2 `volumes: !override` 显式单文件只读挂载**（直接挂载原 `loki.yaml` + 新 `prometheus.yaml` 以及原 `oryxjs-web-logs.json` + 新 `oryxjs-web-metrics.json`，零重复副本、零手工同步漂移风险，兼容生产 `docker compose 2.27.1`，且 100% 保持基础 `compose.yaml` 无监控模式纯净）。
   - 备选：方案 B — 按设计文档 §3.4 字面做法，增加宿主机合并目录准备脚本/步骤，把两套文件复制到独立目录后由叠加文件替换目录挂载。
4. **D4 — Prometheus 镜像系列与起步资源/保留参数基线？**
   - 推荐：**`prom/prometheus:v3.x.x@sha256:<实测多架构摘要>`**、`cpus: 0.50`、`mem_limit: 384m`、TSDB 双限制 `15d` + `1GB`、抓取 `15s` / 超时 `5s`（上线后按 24–72h 实机数据校准）。
