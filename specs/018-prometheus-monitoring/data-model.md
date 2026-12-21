# Data Model: Prometheus 监控指标、配置实体与状态流转

**Feature**: [`specs/018-prometheus-monitoring/spec.md`](./spec.md) | **Date**: 2026-12-21

> 本期**不修改 PostgreSQL 数据库 Schema**（零 Prisma 迁移）。以下建模覆盖 Prometheus 时序指标结构、标签基数约束、单请求指标结算状态机及观测平台配置实体关系。

---

## 1. 应用层 HTTP 指标模型（P1）

所有应用指标注册于进程级单例 `globalThis.__oryxjsMetricsRegistry`，统一继承默认标签 `app="oryxjs"`，并在 Prometheus 抓取时附加外部/目标标签 `job="oryxjs"` 与 `environment`（`production` | `rehearsal`）。

### 1.1 `oryxjs_http_requests_total`（Counter）

- **Help**: `Total HTTP requests handled for allowlisted API routes.`
- **Labels**:
  - `route`: 严格枚举，白名单 `{"/api/v1/ping", "/api/v1/me", "/api/auth/*"}`（经 `@oryxjs/core` `normalizeHttpPath` 归一化；不在白名单直接跳过，不生成样本）。
  - `method`: 严格枚举 `{"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "OTHER"}`（大写去空白后不在前 7 项中一律归并为 `"OTHER"`）。
  - `outcome`: 严格枚举 `{"1xx", "2xx", "3xx", "4xx", "5xx", "exception", "aborted"}`。
- **Cardinality Upper Bound**: `3 routes × 8 methods × 7 outcomes = 168`（实际仅按观测到的组合惰性生成，典型活跃序列 < 20 条）。
- **Invariants**:
  - 单次白名单请求在任意终态路径严格 `+1` 一次。
  - `status` 映射规则：`100..199 → "1xx"`、`200..299 → "2xx"`、`300..399 → "3xx"`、`400..499 → "4xx"`、`500..599 → "5xx"`（异常越界数值兜底 `"5xx"`）。

### 1.2 `oryxjs_http_request_duration_seconds`（Histogram）

- **Help**: `HTTP response duration in seconds for completed allowlisted API requests.`
- **Labels**: `route`、`method`（同上枚举约束）。
- **Buckets (seconds)**: `[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]`（外加 Prometheus 自动附加的 `+Inf`、`_sum`、`_count`）。
- **Cardinality Upper Bound**: `3 routes × 8 methods × (11 buckets + +Inf + sum + count) = 336` 理论上限（典型活跃序列 < 100 条）。
- **Invariants**:
  - **仅在完整返回 HTTP 响应时记录一次**（包括 2xx/3xx/4xx/5xx；`exception` 与 `aborted` 不记录耗时，避免扭曲正常响应延迟分布）。
  - 耗时使用单调时钟 `performance.now()`，严格 `>= 0`，单位为秒。

### 1.3 `oryxjs_http_requests_in_flight`（Gauge）

- **Help**: `Current number of in-flight HTTP requests for allowlisted API routes.`
- **Labels**: `route`（仅 3 个白名单值）。
- **Cardinality Upper Bound**: `3` 条序列。
- **Invariants**:
  - 仅在 `onRequestStart` 成功递增后标记 `inFlightIncremented = true`。
  - 任意终态（`finish` / `abort` / `fail`）严格执行一次 `-1`；全部在途请求结束后值必须归 `0`，永不出现负数或持续泄漏。

---

## 2. 单次请求结算状态机（与 `createFinishGuard` 对齐）

```mermaid
stateDiagram-v2
    [*] --> Skipped: path 不在白名单
    [*] --> InFlight: path 命中白名单 / in_flight +1
    InFlight --> Completed: nodeRes finish (或无 nodeRes 返回 Response)\nCounter(outcome=1xx..5xx)+1, Histogram.observe(s), in_flight -1
    InFlight --> Aborted: nodeRes close (先于 finish)\nCounter(outcome=aborted)+1, in_flight -1
    InFlight --> Failed: next() 抛出未捕获异常\nCounter(outcome=exception)+1, in_flight -1
    Completed --> Completed: 后续 close/finish/fail 全部忽略 (idempotent no-op)
    Aborted --> Aborted: 后续 finish/close/fail 全部忽略 (idempotent no-op)
    Failed --> Failed: 后续 finish/close 全部忽略 (idempotent no-op)
```

**关键语义区分**：

- `withApiHandler` 捕获业务错误或内部异常并正常返回 4xx / 5xx JSON 响应 → 走 `Completed`（计 `4xx` / `5xx` + 记录 Histogram），**不计 `exception`**。
- 仅未被内层捕获、直接冒泡到入口中间件 `catch` 的异常 → 走 `Failed`（计 `exception`，不记录 Histogram），并原样 `throw error`。

---

## 3. P0 默认进程与抓取指标（复用 `prom-client` 与 Prometheus 内置）

| 指标名                           | 来源                   | 标签过滤要求                                               | 用途                                               |
| -------------------------------- | ---------------------- | ---------------------------------------------------------- | -------------------------------------------------- |
| `up`                             | Prometheus 自动生成    | `job="oryxjs",environment="$environment"`（无 `app` 标签） | 采集状态（1/0/无序列）                             |
| `scrape_duration_seconds`        | Prometheus 自动生成    | `job="oryxjs",environment="$environment"`                  | 抓取耗时（秒）                                     |
| `process_start_time_seconds`     | `prom-client` 默认指标 | `job="oryxjs",environment="$environment"`                  | 计算运行时间 `time() - process_start_time_seconds` |
| `process_cpu_seconds_total`      | `prom-client` 默认指标 | `job="oryxjs",environment="$environment"`                  | CPU 核数 `rate(...[5m])`                           |
| `process_resident_memory_bytes`  | `prom-client` 默认指标 | `job="oryxjs",environment="$environment"`                  | 常驻内存 RSS（独立展示）                           |
| `nodejs_heap_size_used_bytes`    | `prom-client` 默认指标 | `job="oryxjs",environment="$environment"`                  | V8 已用堆（不可与 RSS 相加）                       |
| `nodejs_eventloop_lag_seconds`   | `prom-client` 默认指标 | `job="oryxjs",environment="$environment"`                  | 事件循环延迟                                       |
| `nodejs_gc_duration_seconds_sum` | `prom-client` 默认指标 | `job="oryxjs",environment="$environment"`                  | 按 `kind` 汇总 GC 每秒耗时                         |

---

## 4. 运维配置与拓扑实体关系

- **Compose Base (`compose.yaml`)** ← 叠加 ← **Compose Overlay (`compose.metrics.yaml`)**（共享 `${COMPOSE_PROJECT_NAME:-oryxjs-logs}`）
- **Networks**:
  - `oryxjs-scrape`（external, internal bridge）：成员严格限定 `oryxjs` + `prometheus`
  - `metrics-query`（compose internal）：成员严格限定 `grafana` + `prometheus`
  - 既有 `socket-internal`、`logs-internal`、`grafana-access` 拓扑不变，`prometheus` 均不加入
- **Volumes**:
  - `prometheus_data`（project-scoped，无硬编码 `name:`，挂载 `/prometheus`）
  - 既有 `alloy_data`、`loki_data`、`grafana_data` 保持隔离
- **Grafana Provisioned UIDs**（全局唯一且只读）：
  - Datasources：`oryxjs-loki`（默认）、`oryxjs-prometheus`（非默认）
  - Dashboards：`oryxjs-web-logs`（日志看板，已排除 `/metrics`）、`oryxjs-web-metrics`（服务监控看板，含跳转至 `oryxjs-web-logs` 链接）
