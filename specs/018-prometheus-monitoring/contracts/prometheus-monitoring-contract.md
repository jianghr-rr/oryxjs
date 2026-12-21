# Contract: Prometheus 监控平台编排、安全、看板与 HTTP 指标契约（P0 + P1）

**Feature**: [`specs/018-prometheus-monitoring/spec.md`](../spec.md)\
**Upstream**: [`docs/prometheus-monitoring-design.md`](../../../docs/prometheus-monitoring-design.md) · [`specs/017-logging-platform/contracts/observability-platform-contract.md`](../../017-logging-platform/contracts/observability-platform-contract.md)\
**Zero-Change Scope**: `packages/*`、`apps/cli`、PostgreSQL/Prisma Schema、`Dockerfile`、根目录 `docker-compose.yml`、`deploy/observability/compose.yaml`、公网 Nginx `/metrics` 403 规则与既有认证机制。

---

## 1. 目录与文件契约（`deploy/observability/`）

```text
deploy/observability/
├── .env.example                                  # 非敏感参数模板（补充可选 SCRAPE_NETWORK_NAME / PROMETHEUS_CONFIG_FILE）
├── compose.yaml                                  # [UNCHANGED] 独立日志平台四服务编排
├── compose.metrics.yaml                          # [NEW] Prometheus 监控叠加编排（与 compose.yaml 同项目名叠加）
├── prometheus.yml                                # [NEW] 生产抓取配置（15s/5s, target: oryxjs:3000, environment: production）
├── config.alloy                                  # [UNCHANGED]
├── loki.yaml                                     # [UNCHANGED]
├── grafana/
│   ├── provisioning/
│   │   ├── datasources/
│   │   │   └── loki.yaml                         # [UNCHANGED] uid: oryxjs-loki, isDefault: true
│   │   └── dashboards/
│   │       └── dashboards.yaml                   # [UNCHANGED] OryxJS 文件夹只读 provider（disableDeletion: true）
│   └── dashboards/
│       └── oryxjs-web-logs.json                  # [MODIFIED] 统计与错误面板排除 path != "/metrics"
└── metrics/
    └── grafana/
        ├── provisioning/
        │   └── datasources/
        │       └── prometheus.yaml               # [NEW] uid: oryxjs-prometheus, isDefault: false, access: proxy, 15s
        └── dashboards/
            └── oryxjs-web-metrics.json           # [NEW] uid: oryxjs-web-metrics（P0 进程 + P1 接口 + 跳转日志链接）
```

---

## 2. Prometheus 叠加编排与安全契约（`compose.metrics.yaml` & `prometheus.yml`）

1. **镜像锁定**：
   - `prometheus` 服务必须固定官方标签与 64 位十六进制 `sha256` 摘要：`prom/prometheus:v3.<minor>.<patch>@sha256:<verified-digest>`（经实测兼容 `linux/amd64` 与 `linux/arm64`），禁止 `:latest`。
2. **端口、Socket 与 API 收敛**：
   - `prometheus` 服务 **零 `ports:`** 映射，**严禁挂载 `/var/run/docker.sock`**，**严禁加入 `socket-internal`、`logs-internal` 或 `grafana-access`**。
   - `command:` 显式配置：
     - `--config.file=/etc/prometheus/prometheus.yml`
     - `--storage.tsdb.path=/prometheus`
     - `--storage.tsdb.retention.time=15d`
     - `--storage.tsdb.retention.size=1GB`
     - `--web.listen-address=:9090`
   - **严禁启用** `--web.enable-admin-api`、`--web.enable-lifecycle`、`--web.enable-remote-write-receiver`。
3. **双专网与卷隔离**：
   - `oryxjs-scrape`：`external: true`，`name: ${SCRAPE_NETWORK_NAME:-oryxjs-scrape}`（宿主机一次性创建为 `--driver bridge --internal`）。仅 Web 与 Prometheus 加入。
   - `metrics-query`：`internal: true`。仅 Grafana 与 Prometheus 加入。
   - 顶层 `volumes:` 新增 `prometheus_data:`，**严禁硬编码共享 `name:`**，强制随 `${COMPOSE_PROJECT_NAME}` 自动隔离。
4. **资源限制与日志轮转**：
   - `restart: unless-stopped`、`mem_limit: 384m`、`cpus: 0.50`、`logging.driver: json-file`（`max-size: "10m"`、`max-file: "3"`）。
5. **Grafana 叠加规则（标准 YAML 无重复挂载）**：
   - `grafana` 新增加入 `metrics-query` 网络，**不添加** `depends_on: prometheus`（防止 Prometheus 不可用阻塞 Grafana 启动与日志查询）。
   - `grafana` 设置 `GF_PATHS_PROVISIONING=/etc/grafana/provisioning-metrics`，使用标准 YAML `volumes:` 追加只读挂载 `loki.yaml` + `prometheus.yaml`、`dashboards.yaml` + `metrics.yaml` 与 `./metrics/grafana/dashboards:/etc/grafana/dashboards-metrics:ro`（与 `compose.yaml` 既有 `/etc/grafana/dashboards` 零冲突且通过标准 PyYAML 校验）。
   - 单独使用 `compose.yaml`（无监控模式）时完全不受影响，不要求宿主机存在 `oryxjs-scrape` 网络。
6. **抓取配置（`prometheus.yml`）**：
   - `global.scrape_interval: 15s`、`global.scrape_timeout: 5s`。
   - `scrape_configs` 包含单一静态任务 `job_name: oryxjs`、`metrics_path: /metrics`、`targets: ["oryxjs:3000"]`、`labels: { environment: production }`（隔离演练通过 `PROMETHEUS_CONFIG_FILE` 注入独立配置，显式设置 `environment: rehearsal` 与演练容器 DNS 名）。

---

## 3. 发布流水线与手动回滚接网契约（`.github/workflows/deploy.yml` & `docs/Deployment.md`）

1. Web 容器继续沿用 `docker run -d`（默认网络 + `-p "127.0.0.1:3020:3000"` + `--log-driver json-file` + `--stop-timeout 15`），严禁将 `oryxjs-scrape` 设为 Web 唯一启动网络。
2. `docker run` 成功后、`/health` 轮询前，执行非阻塞接网：
   - 检查 `docker network inspect oryxjs-scrape` 是否存在；
   - 核对网络 `Driver == "bridge"` 且 `Internal == "true"`；
   - 若容器尚未加入该网络则执行 `docker network connect oryxjs-scrape oryxjs`，已加入则幂等跳过；
   - 若网络缺失、属性不符或连接失败，输出明确警告（CI 使用 `::warning::`），**不得中止发布/回滚或绕过 `/health` 门禁**。
3. 公网 Nginx 模板保持 `location = /metrics { return 403; }`；宿主机回环 `http://127.0.0.1:3020/metrics` 与专网 `http://oryxjs:3000/metrics` 两条内部路径均保持可用。

---

## 4. Grafana 数据源、看板与查询契约

### 4.1 数据源（`prometheus.yaml`）

- `uid: oryxjs-prometheus`、`name: OryxJS Prometheus`、`type: prometheus`、`access: proxy`、`url: http://prometheus:9090`、`isDefault: false`、`editable: false`、`jsonData.timeInterval: "15s"`、`jsonData.httpMethod: POST`。
- 既有 `oryxjs-loki` 保持 `isDefault: true`。

### 4.2 服务监控看板（`oryxjs-web-metrics.json`）

- 元数据：`uid: "oryxjs-web-metrics"`、`editable: false`、`refresh: "30s"`、`time: { from: "now-1h", to: "now" }`。
- 变量：
  - `$environment`（custom：`production,rehearsal`，默认 `production`）；
  - `$route`（custom 多选含 All：`allValue: ".+"`，项：`/api/v1/ping`、`/api/v1/me`、`/api/auth/*`）。
- 看板跳转链接（`links`）：指向 `/d/oryxjs-web-logs?var-environment=${environment}`，设置 `keepTime: true`，保证传递相同时间范围与 `environment`。
- 通用展示防线：所有 timeseries 面板设置 `spanNulls: false`（禁用跨缺口连线）；错误率面板不无条件补零，配置无流量提示；所有查询限定 `job="oryxjs",environment="$environment"`。
- 必含面板（13 个，分 P0 与 P1 两区）：
  - **P0（7 面板）**：
    1. 采集状态：`up{job="oryxjs",environment="$environment"}`
    2. 抓取耗时：`scrape_duration_seconds{job="oryxjs",environment="$environment"}`
    3. 进程运行时间：`time() - process_start_time_seconds{job="oryxjs",environment="$environment"}`
    4. CPU 使用率：`rate(process_cpu_seconds_total{job="oryxjs",environment="$environment"}[5m])`
    5. 常驻内存与已用堆（不堆叠、不相加）：`process_resident_memory_bytes{...}` 与 `nodejs_heap_size_used_bytes{...}`
    6. 事件循环延迟：`nodejs_eventloop_lag_seconds{job="oryxjs",environment="$environment"}`
    7. GC 耗时：`sum by (kind) (rate(nodejs_gc_duration_seconds_sum{job="oryxjs",environment="$environment"}[5m]))`
  - **P1（6 面板）**：
    8. 完成响应 QPS（按接口）：`sum by (route) (rate(oryxjs_http_requests_total{job="oryxjs",environment="$environment",route=~"$route",outcome=~"[1-5]xx"}[5m]))`
    9. P50 / P95 / P99 响应耗时（按接口，5m 窗口）：`histogram_quantile(0.50|0.95|0.99, sum by (le, route) (rate(oryxjs_http_request_duration_seconds_bucket{job="oryxjs",environment="$environment",route=~"$route"}[5m])))`
    10. 4xx 错误率（按接口，0–1 百分比）：`(sum by (route) (rate(oryxjs_http_requests_total{...,outcome="4xx"}[5m])) or 0 * sum by (route) (rate(oryxjs_http_requests_total{...,outcome=~"[1-5]xx"}[5m]))) / (sum by (route) (rate(oryxjs_http_requests_total{...,outcome=~"[1-5]xx"}[5m])) > 0)`
    11. 5xx 错误率（按接口，0–1 百分比）：同上将分子改为 `outcome="5xx"`
    12. 并发请求数（按接口）：`oryxjs_http_requests_in_flight{job="oryxjs",environment="$environment",route=~"$route"}`
    13. 请求异常与中断速率：`sum by (route, outcome) (rate(oryxjs_http_requests_total{job="oryxjs",environment="$environment",route=~"$route",outcome=~"exception|aborted"}[5m]))`

### 4.3 日志看板去噪修正（`oryxjs-web-logs.json`）

- 全部 6 个面板的 LogQL 在保持既有 `path != "/health"`、`path != "/assets/*"`、`__error__=""` 与 `by ()` 不变的前提下，统一追加 `| path != "/metrics"`。
- `config.alloy` 保持不变，原始 `/metrics` 访问日志仍写入 Loki 供 Explore 排障。

---

## 5. 应用层 HTTP 指标接口契约（`apps/web/server/http-metrics.mjs` & `http-logging.mjs`）

- `getOrCreateMetricsRegistry()`：返回 `globalThis.__oryxjsMetricsRegistry` 单例（默认标签 `{ app: "oryxjs" }` + `collectDefaultMetrics`）。
- `getOrCreateHttpMetrics(registry?)`：在目标 `Registry` 上幂等获取/创建 3 个指标（通过 `registry.getSingleMetric(name)` 避免重复注册）。
- `createHttpMetricsObserver({ registry?, logger?, allowedRoutes?, errorLogIntervalMs? })`：返回 `{ onRequestStart({ method, path }) }`。
  - 非白名单 `path` 返回 `undefined`；
  - 白名单 `path` 对 `in_flight` 加 1 并返回 `{ finish(status, durationMs), abort(), fail() }`；
  - 任何内部错误被捕获并以限频（默认 60s）脱敏诊断写入 `logger.warn`，绝不抛错或修改响应/异常/`traceId`。
- `createSrvxRequestLogger({ logger, metricsObserver? })` 与 `createNodeRequestLogger({ logger, metricsObserver? })`：在 `createFinishGuard` 中与日志共用完成标记与单调时钟；日志级别过滤不影响 `metricsObserver` 调用。
- `apps/web/server/start.mjs`：进程启动时即调用 `createHttpMetricsObserver({ logger })` 初始化共享 Registry 与指标并注入 `createSrvxRequestLogger`。
- `apps/web/src/server/metrics.ts`：复用 `getOrCreateMetricsRegistry()`，确保 `GET /metrics` 路由与生产启动器输出同一份 Registry 文本。
