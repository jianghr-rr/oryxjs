# OryxJS 服务监控：Prometheus 采集与 Grafana 看板

**状态：设计草案，供评审** · 2026-12-21 · 原生需求（方案 A）

**已确认目标**：采集腾讯云单机上 OryxJS Web 自身的指标，在已有 Grafana 查看历史趋势，并能转到同一时段的日志排查。下文的分期、采样参数、网络接法和指标口径是设计建议，尚未实施或联调。

## 1. 先解决哪些问题

| 阶段 | 值班时要回答的问题 | 交付内容 |
| --- | --- | --- |
| P0：进程监控 | 最近一次抓取成功了吗？Web 是否重启过？CPU、内存和事件循环有什么变化？ | 一个 Prometheus 实例、一个 Grafana 数据源、一张「OryxJS 服务监控」看板。直接使用现有 `/metrics` |
| P1：接口监控 | 哪个接口流量上涨、错误增多或响应变慢？是返回了 5xx，还是请求中断？ | 在 Web 入口采集请求计数、并发和延迟分布，扩展同一张看板 |

建议先交付 P0，确认容器换版后能恢复采集、主机容量足够，再启用 P1。即使只做 P0，也可独立使用。进程 CPU 和内存只代表 Web，不能据此判断整台主机的负载。

本期不接外部 Prometheus，不做控制台 PromQL 代理、Agent 工具、告警通知、日志回填、主机或数据库 Exporter。继续使用现有 SSH 隧道和 Grafana 账户。

## 2. 现状与约束

| 依据 | 已核实事实 | 对设计的影响 |
| --- | --- | --- |
| [指标注册](../apps/web/src/server/metrics.ts) · [HTTP 路由](../apps/web/src/routes/metrics.ts) | `prom-client` 已在进程级 Registry 注册默认指标，标签 `app="oryxjs"`，GET 返回 Prometheus 文本 | P0 无需改 Web 业务代码。当前只有瞬时样本，历史从首次成功抓取开始 |
| [发布流水线](../.github/workflows/deploy.yml) · [部署手册](Deployment.md) | 每次用 `docker run` 重建 `oryxjs`，宿主机绑定 `127.0.0.1:3020 → 3000`，公网 Nginx 拒绝 `/metrics` | Prometheus 容器内的 `127.0.0.1` 指向自身。单次手动接网也会在下次换版时失效 |
| [日志平台](logging-platform-design.md) · [017 部署契约](../specs/017-logging-platform/contracts/observability-platform-contract.md) · [生产记录 §5](../specs/017-logging-platform/quickstart.md) | 日志一期明确排除 Prometheus。后续记录显示 Grafana、Loki、Alloy 和 socket-proxy 已完成首次生产接入 | 本文是独立增量。复用 `oryxjs-logs` 项目和 Grafana，保留 Loki 默认数据源和日志采集权限边界 |
| [宪章 v2.0.0](../.specify/memory/constitution.md) · [持久化 ADR](adr/0001-postgresql-prisma7-persistence.md) | 单机优先，应用数据由 PostgreSQL + Prisma 管理 | 时序数据只进入 Prometheus 本地卷，无业务库迁移或跨包契约变更 |

## 3. 采集、查询和发布

箭头表示谁发起请求或读取。Prometheus 定时拉取，Web 不主动推送，也不等待监控服务就绪。

```mermaid
flowchart LR
    U["运维浏览器"] -->|"SSH 隧道 · 127.0.0.1:3030"| G["已有 Grafana"]
    G -->|"PromQL · metrics-query"| P["新增 Prometheus"]
    P -->|"GET /metrics · oryxjs-scrape"| W["Web · oryxjs:3000"]
    P --> V[("prometheus_data")]
    G -->|"LogQL · logs-internal"| L["已有 Loki"]
    A["已有 Alloy"] -->|"写入日志"| L
    A -->|"经 socket-proxy 读取 stdout"| W
```

### 网络与容器生命周期

1. **采集网络**：由运维一次性创建独立的内部 bridge 网络 `oryxjs-scrape`，Compose 通过 `external: true` 引用。只有 Web 和 Prometheus 加入。Web 保留原网络、对外数据库连接和端口映射。首次接入可将运行中的 Web 加入该网络，无需重建。
2. **自动重连**：自动发布和手动回滚均在新容器启动后检查专网，存在且符合预期时执行 `docker network connect oryxjs-scrape oryxjs`，已连接则跳过。缺失、属性不符或连接失败时输出明确警告，继续原有 `/health` 门禁；监控验收单独标记失败。修复后补接网络。不能把可选网络设为 Web 唯一的启动网络。
3. **查询网络**：新增 Compose 内部网络 `metrics-query`，只有 Grafana 和 Prometheus 加入。Grafana 通过 `http://prometheus:9090` 查询，不依赖 Prometheus 启动成功。Prometheus 不加入日志或 Docker 代理网络，不挂载 socket，不发布宿主机端口。
4. **配置隔离**：建议用 `deploy/observability/compose.metrics.yaml` 叠加到现有 `compose.yaml`，有监控的环境固定使用同一项目名和两个文件管理。只部署日志的环境无需创建采集网络。现有 Grafana 按目录加载只读配置。指标文件放在这些目录之外；启用监控时，在部署目录中将原有和新增的数据源、看板文件合并到专用目录，由叠加文件按相同容器路径替换这两项挂载。复用现有看板 provider，部署前核对两套 UID 都存在且无重复。

同一 Docker 网络允许双向连接，不能限制到某个 HTTP 路径。Web 可以访问 Prometheus 查询端口，Prometheus 也可访问 Web 其他路由。该方案限同机可信容器；禁用 Prometheus 管理、生命周期写入和远程写入接收接口，不加入其他业务容器。

### 抓取参数（生产示例）

```yaml
global:
  scrape_interval: 15s
  scrape_timeout: 5s

scrape_configs:
  - job_name: oryxjs
    metrics_path: /metrics
    static_configs:
      - targets: ["oryxjs:3000"]
        labels:
          environment: production
```

该配置建议放到 `deploy/observability/prometheus.yml`。演练使用独立项目、专网、卷和目标，显式设置 `environment: rehearsal`。目标始终使用容器 DNS 名，避免重建后 IP 漂移。超时算本次抓取失败，下个周期重试，不回填缺口。

## 4. 指标定义与计数边界

### P0：直接采集

| 看板项 | 数据来源或计算方式 | 单位与解释 |
| --- | --- | --- |
| 抓取状态 | `up` | 1 成功，0 失败；无序列为未知。不能替代业务探活 |
| 进程运行时间 | `time() - process_start_time_seconds` | 秒，重启后归零附近 |
| CPU | `rate(process_cpu_seconds_total[5m])` | 核，1 表示平均占用一个逻辑核 |
| 常驻内存与已用堆 | `process_resident_memory_bytes`、`nodejs_heap_size_used_bytes` | Grafana 以 MiB 展示，二者不可相加 |
| 事件循环延迟 | `nodejs_eventloop_lag_seconds` | 秒，展示为毫秒 |
| GC 耗时 | `sum by (kind) (rate(nodejs_gc_duration_seconds_sum[5m]))` | 各类 GC 每秒累计耗时，尚未观测到对应 GC 时允许无数据 |

表中省略筛选条件。所有查询至少限定 `job="oryxjs",environment="$environment"`。Prometheus 自动生成的 `up` 和 `scrape_duration_seconds` 不继承 Web 的 `app` 标签。

### P1：只统计明确支持的 API

复用 [normalizeHttpPath](../packages/core/src/logger/http-trace.ts)。首批 `route` 仅允许 `/api/v1/ping`、`/api/v1/me`、`/api/auth/*`；其余路径全部跳过。方法限制为 GET、POST、PUT、PATCH、DELETE、HEAD、OPTIONS、OTHER。未知路径不生成动态标签。新增路由须同时评审白名单和看板范围。

| 建议指标名 | 类型 | 业务标签 | 何时记录 |
| --- | --- | --- | --- |
| `oryxjs_http_requests_total` | Counter | `route, method, outcome` | 每次终止只加一。正常完成按 `1xx` 至 `5xx` 分组，异常为 `exception`，提前断开为 `aborted` |
| `oryxjs_http_request_duration_seconds` | Histogram | `route, method` | 仅完整返回响应时记录，含 4xx、5xx。有限桶上界为 0.005、0.01、0.025、0.05、0.1、0.25、0.5、1、2.5、5、10 秒 |
| `oryxjs_http_requests_in_flight` | Gauge | `route` | 进入加一，任一终止路径减一。图中是抓取时刻的并发数 |

**一次请求只结算一次**：在 [srvx 入口](../apps/web/server/start.mjs) 注入观测器，复用 [createFinishGuard](../apps/web/server/http-logging.mjs) 的完成标记、单调时钟和 `finish / close / throw` 分支。响应耗时截至服务器写完，毫秒换算为秒。先异常再关闭只记异常；已映射为 500 并正常写完只记 5xx。`withApiHandler` 和日志输出端不重复计数，日志级别也不影响指标。

进程启动时初始化同一个 `globalThis.__oryxjsMetricsRegistry`，供入口和打包后的路由复用。重复导入不得重复注册，首次抓取前的 API 请求也要计入。观测器异常记录限频、脱敏的诊断信息，不改变响应、原异常、取消传播或 `traceId`。进程重启后计数从零开始；先对每条序列求 `rate` 再聚合。

## 5. Grafana 使用与查询

在现有 OryxJS 文件夹增加只读看板 `oryxjs-web-metrics`。数据源 UID 为 `oryxjs-prometheus`，代理模式，最低间隔 15 秒。默认最近 1 小时、30 秒刷新。第一行放抓取状态、抓取耗时、运行时间，第二行放进程资源，P1 追加接口面板。链接到 [日志看板](../deploy/observability/grafana/dashboards/oryxjs-web-logs.json)（UID `oryxjs-web-logs`），传递时间范围和 `environment`，通过 Loki 继续查 `release`、`traceId`。

**P1 查询示例**（固定 5 分钟窗口，按接口分组）：

```promql
# 完成响应的 QPS；异常和中断单列
sum by (route) (rate(oryxjs_http_requests_total{job="oryxjs",environment="$environment",outcome=~"[1-5]xx"}[5m]))

# P95；换成 0.99 得到 P99
histogram_quantile(0.95,
  sum by (le, route) (rate(oryxjs_http_request_duration_seconds_bucket{job="oryxjs",environment="$environment"}[5m]))
)

# 5xx 占已完成响应的比例，Grafana 用 0–1 百分比格式
(
  sum by (route) (rate(oryxjs_http_requests_total{job="oryxjs",environment="$environment",outcome="5xx"}[5m]))
  or
  0 * sum by (route) (rate(oryxjs_http_requests_total{job="oryxjs",environment="$environment",outcome=~"[1-5]xx"}[5m]))
)
/
(
  sum by (route) (rate(oryxjs_http_requests_total{job="oryxjs",environment="$environment",outcome=~"[1-5]xx"}[5m])) > 0
)
```

有流量但从未出现 5xx 时显示 0%；零分母、样本不足或数据源不可用时分别提示无流量、样本不足或查询失败。抓取失败时标明数据中断，禁用跨缺口连线和无条件补零。分位数是桶内估算，旁边显示请求量；低流量时用日志核对单次耗时。

**P0 同步修正日志看板**：15 秒一次抓取每天约产生 5,760 次访问。现有日志看板请求量、P95、慢请求和错误统计需排除 `path="/metrics"`，保留原始访问日志供 Explore 排障。日志看板覆盖网页等请求，接口看板只覆盖白名单 API，两者总量不能直接对账。

## 6. 实施边界

| 位置 | 后续拟改动 |
| --- | --- |
| `deploy/observability/` | 增加 Compose 叠加文件、抓取配置、指标数据源和看板，修正日志看板过滤。沿用现有镜像版本及摘要锁定规则，新增 `prom/prometheus`，只读挂载配置，数据卷按项目隔离 |
| `.github/workflows/deploy.yml`、`docs/Deployment.md` | 补充发布与回滚后的接网步骤。明确宿主机回环和专网两条采集路径。保留公网 403 和原有健康检查 |
| `apps/web/server/`、`apps/web/src/server/metrics.ts` | P1 共享 Registry、注册指标、接入请求生命周期并同步 `.d.mts` 声明。沿用现有 `prom-client`，不新增 npm 依赖 |
| `apps/web/src/server/` 下的配置与 HTTP 测试 | 后续补充监控配置、生命周期和指标输出契约，保留日志平台原有断言 |

应用对外仍只有既有 `GET /metrics` 文本接口。没有新 API、CLI 命令、前端路由或用户输入。Grafana 读取 Prometheus HTTP API；浏览器不直连 9090。`packages/*`、Agent Sandbox、业务审计与数据库均无新增职责。新增 Web 运行时配置如有必要，遵循 Zod 校验规则。

## 7. 容量、隐私与故障处置

[2026-12-21 生产记录](../specs/017-logging-platform/quickstart.md)显示主机为 2 核、3674 MiB 内存。日志平台启动后曾抽样到可用内存 1314 MiB、磁盘剩余约 20 GiB。Grafana 初始化曾频繁换页；上述快照不能代表下次构建峰值。

- **容量**：建议演练从 0.5 核、384 MiB 内存上限开始，TSDB 卷 `prometheus_data` 挂载到 `/prometheus`，保留目标为 15 天与 1 GB 双限制，先触发者优先。保留策略按数据块清理，不能充当硬配额；为 WAL、压缩临时文件、Loki 和 Web 构建另留空间。配置容器日志轮转。
- **复核**：分别在 P0、P1 观察 24–72 小时，记录活跃序列数、日增量、查询内存、磁盘和构建期间换页。按日增量估算可达天数，再等实际过期窗口核对回收。若出现 OOM、持续换页或影响发布，先停 Prometheus，再调整采样间隔、标签和保留期。
- **隐私**：禁止把原始 URL、查询参数、认证子路径、用户信息、IP、Cookie、令牌、异常文本、`traceId` 或每次发布的 SHA 作为指标标签。配置不含业务凭证。保留 Grafana 禁匿名、禁自助注册和 Viewer 只读权限。

| 现象 | 排查或回退 |
| --- | --- |
| `up=0` | 查目标最近抓取错误、专网成员、DNS、超时和 Web 本机 `/metrics`。公网 403 属预期 |
| `up` 无序列或 Grafana 查询失败 | 先查数据源、时间范围、环境、目标配置和 Prometheus 就绪状态，再判断 Web 状态 |
| 指标服务影响同机业务 | 在观测目录执行下方停采命令。Web、Loki、Alloy 和 Grafana 继续运行，保留卷，记录缺失时段 |
| 撤销接入 | 恢复原 Grafana 配置；现有 provider 设置了 `disableDeletion: true`，需显式清理新增看板和数据源 UID。撤销自动接网步骤，断开专网后再移除空网络。禁止 `down -v` |

```sh
docker compose -p oryxjs-logs -f compose.yaml -f compose.metrics.yaml stop prometheus
```

## 8. 设计选择

| 事项 | 状态 | 依据 |
| --- | --- | --- |
| 采集 OryxJS，自有 Grafana 展示 | 用户已选 A | 复用现有入口、权限与日志查询 |
| Prometheus 直接拉取 Web | 建议 | 单个固定目标无需再由 Alloy 转发，也不需要开放远程写入 |
| 采集和查询各用一张专网 | 建议 | 保留公网隔离，不向 Web 暴露 Loki 或 Docker 代理。代价是每次重建都要接网 |
| P0 先上线，P1 独立验收 | 建议 | 先核实容量与发布连续性，再引入应用变更和额外序列 |

## 9. 待决问题

| 问题 | 影响与处理 |
| --- | --- |
| 首批是否包含 P1，以及认证接口是否纳入统计？ | 不阻塞 P0。建议按 §4 统一聚合认证路径，在 P1 开发前确定范围 |
| 是否采用发布后自动接网？ | 影响 P0 发布流程，实施前确认。只做一次手工连接无法满足换版验收 |
| 镜像摘要、主机预算与保留时长能否满足目标？ | 不阻塞设计。实施时核实 linux/amd64 镜像和参数兼容性，生产上线前需通过容量预检与隔离演练 |

## 10. 分期验收与上线顺序

以下为后续验收计划，尚未执行。开发时另建规格，引用本文和既有日志契约。

1. **离线检查**：Vitest 覆盖镜像锁定、端口、网络、卷隔离、看板 UID 与日志过滤。分别检查基础和叠加 Compose 配置；用对应版本的 `promtool check config` 检查抓取配置。实施后执行 `pnpm verify` 和 `pnpm build`。
2. **P0 隔离演练**：使用独立 Web 和 Grafana 实例。在 Explore 查询 `up{job="oryxjs",environment="rehearsal"}`，连续两次成功，CPU 和内存有真实样本。重建 Web 后，在健康且接网成功后的两个抓取周期内恢复；重启 Prometheus 仍可查重启前的样本。单独停采时 Web 和日志查询可用。
3. **P0 生产接入**：复核容量、备份已有配置、建专网并连接 Web、启动 Prometheus，确认抓取正常后重建 Grafana 容器以加载新挂载，保留原数据卷。安排短暂的看板维护窗口，期间日志采集继续。确认 9090 未发布、公网 `/metrics` 返回 403、Viewer 能看两张看板、无业务流量时抓取不推高日志请求量。下一次实际换版后单独记录自动恢复结果。
4. **P1 自动化与联调**：用受控请求覆盖 200、401、500、异常和断开；模拟 `finish` 后再 `close`，核对各终态计数只增加一次、并发归位、直方图只计完整响应。不同查询串和认证路径不扩充标签。用生产构建核对入口与路由共享 Registry。
5. **P1 真实对照**：在无其他流量的演练环境预热后，分别请求一次 ping 和未登录 me，比较前后原始 Counter，预期 2xx、4xx 各增加 1，5xx 不增加。通过看板跳到对应时段的 Loki 日志核对；不用 `rate` 或插值后的图形判定精确次数。异常注入仅在演练环境进行。
