# Quickstart & Validation Guide: Prometheus 监控平台演练与生产接入护栏（P0 + P1）

**Feature**: [`specs/018-prometheus-monitoring/spec.md`](spec.md)\
**Contracts**: [`contracts/prometheus-monitoring-contract.md`](contracts/prometheus-monitoring-contract.md) | **Data Model**: [`data-model.md`](data-model.md)

> **环境与授权边界**：
> - §1–§4 为 **离线校验、Vitest 自动化测试与本地独立 Docker 演练**（使用独立项目名 `oryxjs-logs-rehearsal`、独立专网 `oryxjs-scrape-rehearsal`、独立端口 `127.0.0.1:13030` 与 `environment="rehearsal"`，绝不触碰生产主机与既有生产容器）。
> - §5–§6 为 **生产接入、容量复核与应急回退手册**，**未获用户单独明确授权严禁执行任何生产操作**。

---

## 1. 前置检查与 Prometheus 镜像 Digest 锁定

1. 检查本地工具：

   ```sh
   docker --version
   docker compose version
   jq --version
   ```

2. **实测锁定的镜像引用**（2026-12-21 经 `docker buildx imagetools inspect prom/prometheus:v3.2.1` 验证，同时支持 `linux/amd64` 与 `linux/arm64/v8`，已写入 `deploy/observability/compose.metrics.yaml`）：
   - `prom/prometheus:v3.2.1@sha256:6927e0919a144aa7616fd0137d4816816d42f6b816de3af269ab065250859a62`

---

## 2. 离线配置校验与自动化测试门禁

1. **基础日志模式（无监控）Compose 展开校验**（验证不依赖 `oryxjs-scrape` 网络）：

   ```sh
   cp deploy/observability/.env.example /tmp/oryxjs-obs-check.env
   # 临时写入随机 GRAFANA_ADMIN_PASSWORD（勿提交）
   docker compose --env-file /tmp/oryxjs-obs-check.env -f deploy/observability/compose.yaml config >/dev/null
   ```

2. **监控叠加模式 Compose 展开校验**：

   ```sh
   docker compose --env-file /tmp/oryxjs-obs-check.env \
     -f deploy/observability/compose.yaml \
     -f deploy/observability/compose.metrics.yaml \
     config >/dev/null
   ```

3. **Prometheus 抓取配置语法校验（使用锁定镜像内 `promtool`）**：

   ```sh
   docker run --rm --entrypoint promtool \
     -v "$PWD/deploy/observability/prometheus.yml:/etc/prometheus/prometheus.yml:ro" \
     prom/prometheus:<pinned-tag>@sha256:<verified-digest> \
     check config /etc/prometheus/prometheus.yml
   ```

4. **Vitest 自动化测试与全仓门禁**：

   ```sh
   pnpm --filter @oryxjs/web exec vitest run \
     src/server/http-metrics.test.ts \
     src/server/http-logging.test.ts \
     src/server/observability-config.test.ts \
     src/server/deploy-config.test.ts
   pnpm verify && pnpm build
   ```

---

## 3. P0 本地独立 Docker 端到端演练

1. **准备演练专网与配置**：
   - 创建内部 bridge 专网：`docker network create --driver bridge --internal oryxjs-scrape-rehearsal`
   - 准备演练 `.env`（`COMPOSE_PROJECT_NAME=oryxjs-logs-rehearsal`、`TARGET_CONTAINER_NAME=oryxjs-metrics-rehearsal`、`LOG_ENVIRONMENT=rehearsal`、`GRAFANA_PORT=13030`、`SCRAPE_NETWORK_NAME=oryxjs-scrape-rehearsal`、`PROMETHEUS_CONFIG_FILE=/tmp/oryxjs-prometheus-rehearsal.yml`、临时随机 `GRAFANA_ADMIN_PASSWORD`）。
   - 生成 `/tmp/oryxjs-prometheus-rehearsal.yml`（`targets: ["oryxjs-metrics-rehearsal:3000"]`、`labels: { environment: rehearsal }`、`scrape_interval: 15s`、`scrape_timeout: 5s`）并用 `promtool check config` 校验通过。
2. **启动演练 Web 容器（真实生产镜像/构建）并按发布同款步骤接网**：
   - 启动 `oryxjs-metrics-rehearsal`（映射 `127.0.0.1:13020:3000`，仅用于本地演练），校验 `curl -fsS http://127.0.0.1:13020/health` 与 `/metrics` 返回 `200`。
   - 执行与 `deploy.yml` 一致的专网检查与 `docker network connect oryxjs-scrape-rehearsal oryxjs-metrics-rehearsal`。
3. **启动叠加观测栈**：

   ```sh
   docker compose -p oryxjs-logs-rehearsal --env-file /tmp/oryxjs-obs-rehearsal.env \
     -f deploy/observability/compose.yaml \
     -f deploy/observability/compose.metrics.yaml up -d
   ```

4. **逐项验证 P0 验收场景**：
   - **端口隔离**：`docker port` 核对 Prometheus 无任何宿主机端口映射；仅 Grafana 绑定 `127.0.0.1:13030`。
   - **数据源与权限**：Grafana API / 登录核对 `oryxjs-prometheus` 健康、`oryxjs-loki` 仍为默认数据源、匿名访问返回 `401`、Viewer 只读用户可查看两张看板且不可编辑。
   - **连续抓取与进程指标**：在 Grafana 查询 `up{job="oryxjs",environment="rehearsal"}` 连续 ≥ 2 周期为 `1`；核对 `scrape_duration_seconds`、`process_start_time_seconds`、`process_cpu_seconds_total`、`process_resident_memory_bytes`、`nodejs_heap_size_used_bytes`、`nodejs_eventloop_lag_seconds` 均有真实样本。
   - **日志看板去噪**：无业务流量持续抓取数个周期后，核对 `oryxjs-web-logs` 看板业务请求量/5xx/P95/慢请求/错误增量均为 `0`，且 Loki Explore 可直接查到 `path="/metrics"` 原始访问日志。
   - **Web 容器重建自动恢复**：按 L4 流程 `docker stop --time 15 && docker rm` 重建 `oryxjs-metrics-rehearsal` 并执行同款接网命令，验证 ≤ 2 个抓取周期内 `up` 恢复为 `1`。
   - **Prometheus 重启历史保留**：执行 `docker compose -p oryxjs-logs-rehearsal ... restart prometheus`，验证重启前历史时间戳的样本仍可查。
   - **监控故障独立性**：执行 `docker compose -p oryxjs-logs-rehearsal ... stop prometheus`，验证 Web `/health`、`/api/v1/ping` 正常且 Grafana 查询 Loki 日志不受影响；随后 `start prometheus` 恢复。

---

## 4. P1 本地受控流量对照与指标-日志联动演练

在 §3 演练环境（运行含 P1 代码的生产构建 Web 容器）继续执行：

1. **记录基准 Counter**：读取 `http://127.0.0.1:13020/metrics` 中 `oryxjs_http_requests_total` 初始值。
2. **发送受控请求**：
   - `GET /api/v1/ping?echo=p1-check&token=secret-should-not-leak`（带唯一 `x-trace-id`）→ 预期 `200`；
   - `GET /api/v1/me`（未登录，带唯一 `x-trace-id`）→ 预期 `401`；
   - `GET /api/auth/get-session?foo=bar` → 归并为 `route="/api/auth/*"`；
   - `GET /unknown-route?k=v` 与 `GET /health` → 不应出现在 HTTP 业务指标中。
3. **精确核对 `/metrics` 原始输出**：
   - `route="/api/v1/ping",method="GET",outcome="2xx"` 精确 `+1`；
   - `route="/api/v1/me",method="GET",outcome="4xx"` 精确 `+1`；
   - `5xx` 无额外增加；`oryxjs_http_requests_in_flight` 全部归 `0`；
   - 输出文本中零出现 `secret-should-not-leak`、`foo=bar` 或 `/unknown-route`。
4. **验证 Grafana P1 看板与日志联动**：
   - 等待抓取后核对 `oryxjs-web-metrics` 看板 P1 面板（QPS、P50/P95/P99、4xx/5xx 错误率、并发数、异常与中断）查询均无语法/执行报错；
   - 核对指标看板到 `oryxjs-web-logs` 的跳转链接自动携带 `from`、`to` 与 `var-environment=rehearsal`，在目标日志看板中可检索到步骤 2 的 `x-trace-id`。
5. **彻底清理演练环境**（严禁对生产项目使用 `down -v`）：

   ```sh
   docker compose -p oryxjs-logs-rehearsal --env-file /tmp/oryxjs-obs-rehearsal.env \
     -f deploy/observability/compose.yaml \
     -f deploy/observability/compose.metrics.yaml down -v
   docker rm -f oryxjs-metrics-rehearsal || true
   docker network rm oryxjs-scrape-rehearsal || true
   rm -f /tmp/oryxjs-obs-check.env /tmp/oryxjs-obs-rehearsal.env /tmp/oryxjs-prometheus-rehearsal.yml
   ```

---

### 2026-12-21 本地独立 Docker 演练实测记录（P0 + P1）

环境：macOS Docker Desktop 28.3.2（`linux/arm64`）、基于本仓真实 `Dockerfile` 构建的临时镜像（`APP_RELEASE=sha-rehear1`，演练后已清理）、锁定镜像 `prom/prometheus:v3.2.1@sha256:6927e0919a144aa7616fd0137d4816816d42f6b816de3af269ab065250859a62` 与 `compose.yaml` 既定四镜像；独立项目 `oryxjs-logs-rehearsal`、独立内部专网 `oryxjs-scrape-rehearsal`、独立端口 `127.0.0.1:13030`（Grafana）与 `127.0.0.1:13020`（Web）。

- **离线配置校验**：`docker compose config` 分别对基础日志模式（`compose.yaml`）与监控叠加模式（`compose.yaml + compose.metrics.yaml`）均展开通过；`promtool check config` 验证生产 `deploy/observability/prometheus.yml` 与演练配置均返回 `SUCCESS`。
- **P0 安全、数据源与看板权限**：Prometheus 宿主机端口映射为空（`0` 个发布端口），仅 Grafana 绑定 `127.0.0.1:13030`；匿名访问 `/api/search` 返回 `401`；`oryxjs-loki` 保持 `isDefault: true`、`oryxjs-prometheus`（`isDefault: false`）双数据源健康检查均为 `OK`；双看板（`oryxjs-web-logs` 与 `oryxjs-web-metrics`）均成功加载；只读 Viewer 读取看板返回 `200`、写看板返回 `403`。
- **P0 连续抓取与进程指标**：`up{job="oryxjs",environment="rehearsal"} == 1` 且 5m 窗口样本数 `>= 2`；实测返回 `process_start_time_seconds=1797846933`、`process_resident_memory_bytes=111050752`（~105.9 MiB）、`nodejs_heap_size_used_bytes=40153904`（~38.3 MiB）、`rate(process_cpu_seconds_total[5m])=0.000622`、`nodejs_eventloop_lag_seconds=0.00501`、`scrape_duration_seconds=0.0132` 与 3 类 GC 序列。
- **P0 日志看板去噪**：无业务流量持续抓取后，Loki 原始查询命中 `path="/metrics"` 日志 `3` 行（Explore 可查），而 `oryxjs-web-logs` 业务请求量查询点为 `0`（零污染）。
- **P0 容器重建自动恢复、重启留存与故障独立性**：按发布/回滚流程 `docker stop --time 15 && docker rm` 重建 Web 容器并执行同款专网检查与 `docker network connect` 后，`10s` 内（< 2 抓取周期）恢复 `up=1` 且 `process_start_time_seconds` 更新为 `1797846976`；`restart prometheus` 后重启前时间戳的历史样本仍返回 `up=1`；`stop prometheus` 期间 Web `/health` 返回 `200` 且 Loki 数据源健康保持 `OK`。
- **P1 受控流量精确计数、隐私基数与日志联动**：依次发送 `GET /api/v1/ping?echo=p1-ok&token=secret-rehearsal-val`（`200`）、未登录 `GET /api/v1/me`（`401`）、`GET /api/auth/get-session?foo=bar-secret`（`200`）与 `GET /unknown-secret-path?pw=123`（`404`）；`/metrics` 原始输出中 3 条白名单路由 Counter 与 Histogram `_count` 均精确 `+1`、无多余 `5xx`、全部 `oryxjs_http_requests_in_flight == 0`、敏感查询串与未知路径零泄漏；经 Grafana 代理逐条执行 `oryxjs-web-metrics.json` 全部 16 条 PromQL 均返回 `status=success`（含 `route=~"/api/auth/\\*"` 精确命中、`ping` 5xx 错误率 `0`）；Loki 中携带 `path != "/metrics"` 成功检索 `prom-p1-ping-01`（`1` 行）与 `prom-p1-me-01`（`2` 行，含无 `path` 字段的 `api_error` 诊断行）。
- **环境清理**：已执行 `down -v`（仅针对 `oryxjs-logs-rehearsal` 隔离项目）、移除演练 Web 容器/专网/临时镜像及 `/tmp/oryxjs-*` 临时文件。

---

## 5. 生产接入操作与验收门禁（独立阶段 · 待用户明确授权后执行）

> **严禁在未获用户明确授权前连接腾讯云生产服务器或执行下列命令。**

1. **前置容量与配置复核**：检查主机 `free -h`、`df -h`、`docker stats --no-stream`，备份 `/opt/oryxjs/observability/` 既有配置。
2. **一次性创建采集专网并接入运行中 Web（无需重建 Web）**：

   ```sh
   docker network create --driver bridge --internal oryxjs-scrape
   docker network connect oryxjs-scrape oryxjs
   ```

3. **同步监控配置文件至 `/opt/oryxjs/observability/`**，先启动 Prometheus 验证抓取正常，再在短暂看板维护窗口内以双文件重建 Grafana（保留原 `grafana_data` 卷，期间日志采集不中断）：

   ```sh
   docker compose -p oryxjs-logs --env-file .env \
     -f compose.yaml -f compose.metrics.yaml up -d prometheus
   # 确认 prometheus 就绪并抓取成功后，更新 grafana 挂载：
   docker compose -p oryxjs-logs --env-file .env \
     -f compose.yaml -f compose.metrics.yaml up -d grafana
   ```

4. **生产验收门禁矩阵（初始全为 `pending_authorization`）**：

| Gate ID          | 阶段    | 验收项                                                                                                                                | 状态                    |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `M-PROD-PRE`     | P0 生产 | 主机内存/磁盘/构建余量复核、配置备份、创建 `oryxjs-scrape` 内部专网并接网                                                             | `pending_authorization` |
| `M-PROD-P0`      | P0 生产 | 启动 Prometheus 与更新 Grafana，核对 `9090` 未发布、公网 `/metrics` 返回 `403`、Viewer 可看两看板、无业务流量时日志请求量不被抓取推高 | `pending_authorization` |
| `M-PROD-RELEASE` | P0 生产 | 下一次真实发布/换版后核对自动接网与 ≤ 2 周期恢复 `up=1`                                                                               | `pending_authorization` |
| `M-PROD-CAP-P0`  | P0 生产 | 运行 24–72h 复核活跃序列数、日增量、查询内存、磁盘与构建期间换页                                                                      | `pending_authorization` |
| `M-PROD-P1`      | P1 生产 | 含 P1 镜像上线后核对白名单接口指标、看板查询与跳转日志看板闭环                                                                        | `pending_authorization` |
| `M-PROD-CAP-P1`  | P1 生产 | P1 运行 24–72h 复核增量容量，并于 15 天窗口后核对 TSDB 保留回收                                                                       | `pending_authorization` |

---

## 6. 应急降级与完整撤销回退

- **应急停采（不影响 Web、Loki、Alloy 与 Grafana，保留全部卷，禁止 `down -v`）**：

  ```sh
  docker compose -p oryxjs-logs -f compose.yaml -f compose.metrics.yaml stop prometheus
  ```

- **完整撤销接入**：
  1. 停止并移除 `prometheus` 容器（保留或按需备份 `prometheus_data`，严禁 `down -v` 误删日志与 Grafana 卷）。
  2. 以仅 `compose.yaml` 重建 Grafana 恢复日志-only 挂载。
  3. 因既有 `dashboards.yaml` 设 `disableDeletion: true`，通过 Grafana Admin API/界面显式删除 `oryxjs-web-metrics` 看板 UID 与 `oryxjs-prometheus` 数据源 UID。
  4. 撤销 `.github/workflows/deploy.yml` 接网步骤（如需），执行 `docker network disconnect oryxjs-scrape oryxjs` 后移除空网络 `docker network rm oryxjs-scrape`。
