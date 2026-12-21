# Research & Technical Decisions: Prometheus 监控平台（P0 + P1）

**Feature**: [`specs/018-prometheus-monitoring/spec.md`](./spec.md) | **Date**: 2026-12-21

本文汇总 Phase 0 现仓事实核查与 4 项待决技术选择（D1–D4）的研究结论与备选权衡。

---

## 1. 现仓事实核查（已实读确认）

| 检查项             | 现仓路径                                                                                   | 核实结论                                                                                                                                                                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 默认指标端点       | `apps/web/src/server/metrics.ts`、`apps/web/src/routes/metrics.ts`                         | 已使用 `prom-client` `^15.1.3` 在 `globalThis.__oryxjsMetricsRegistry` 注册默认指标（默认标签 `app="oryxjs"`），`GET /metrics` 返回 `200` + Prometheus 文本。                                                                                                                                                                 |
| HTTP 请求生命周期  | `apps/web/server/http-logging.mjs`、`apps/web/server/start.mjs`、`apps/web/vite.config.ts` | `createFinishGuard` 已实现单次完成标记、单调时钟与 `finish / close / fail` 去重；`start.mjs` 在 `staticAssetsMiddleware` 之前挂载 `createSrvxRequestLogger`；`vite.config.ts` 经 `configureServer` 挂载 `createNodeRequestLogger`。                                                                                           |
| 路径归一化         | `packages/core/src/logger/http-trace.ts`                                                   | `normalizeHttpPath` 已导出并支持 `/api/v1/ping`、`/api/v1/me`、`/api/auth/*`、`/metrics`、`/health`、`/assets/*`、`<unmatched>`，且自动剥离 query 与 fragment。                                                                                                                                                               |
| 日志平台基线       | `deploy/observability/`、`specs/017-logging-platform/`                                     | `compose.yaml` 管理 4 服务（`socket-proxy`、`alloy`、`loki`、`grafana`），Grafana 仅绑定 `127.0.0.1:${GRAFANA_PORT:-3030}:3000`，`oryxjs-loki` 为默认只读数据源，看板 `oryxjs-web-logs` 设 `disableDeletion: true`。生产主机实测为 2C / 3674 MiB RAM / 2047 MiB Swap / ~20 GiB 磁盘、Docker 26.1.4、`docker compose` 2.27.1。 |
| 发布流水线与 Nginx | `.github/workflows/deploy.yml`、`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`   | 发布使用 `docker run -d` 重建 `oryxjs` 容器（绑定 `127.0.0.1:3020:3000`），公网 Nginx 已有 `location = /metrics { return 403; }`。                                                                                                                                                                                            |
| 容器构建           | `Dockerfile`                                                                               | runner 镜像已完整复制 `apps/web/server` 与 `apps/web/node_modules`（含 `prom-client`），新增 `apps/web/server/http-metrics.mjs` 无需修改 `Dockerfile`。                                                                                                                                                                       |

---

## 2. 技术决策与备选分析

### Decision D1: P1 首批白名单路由是否纳入 `/api/auth/*`

- **Decision (Recommended)**: 首批白名单固定为 `["/api/v1/ping", "/api/v1/me", "/api/auth/*"]`。
- **Rationale**:
  - 复用 `@oryxjs/core` 既有 `normalizeHttpPath`，所有 Better Auth 子路径（如 `/api/auth/sign-in/social`、`/api/auth/callback/github`、`/api/auth/get-session`）自动折叠为单一字面值 `"/api/auth/*"`，仅增加 1 个 `route` 标签值，严格可控且彻底阻断回调 `code`/`state` 或邮箱参数泄漏。
  - 登录/会话刷新是当前 Web 最核心的真实业务链路，纳入监控可在登录异常或外部 OAuth/SMTP 超时时第一时间通过 4xx/5xx 与延迟直方图暴露问题。
- **Alternatives Considered**:
  - 仅纳入 `/api/v1/ping` 与 `/api/v1/me`：基数略少 1 个路由，但无法监控当前唯一核心业务流（登录认证）的错误率与延迟。

### Decision D2: 发布与回滚后的 `oryxjs-scrape` 自动接网策略

- **Decision (Recommended)**: 在 `.github/workflows/deploy.yml` 与 `docs/Deployment.md` 手动回滚脚本的 `docker run` 之后增加非阻塞专网连接步骤：检查 `oryxjs-scrape` 存在且 `Driver=bridge`、`Internal=true` 时执行 `docker network connect`（已连接则跳过）；缺失、属性不符或连接失败仅输出明确警告，继续原有 `/health` 门禁。
- **Rationale**:
  - 当前发布每次都会 `docker stop && docker rm && docker run` 重建容器，若无自动接网，首次发布后 Prometheus 即永久 `up=0`。
  - 严禁将 `oryxjs-scrape` 设为 `docker run --network` 唯一启动网络，否则会切断 Web 访问外部托管 PostgreSQL 与 OAuth/SMTP 的出网能力；使用启动后追加 `docker network connect` 同时保留默认出网与端口映射，且缺失专网时零阻断风险。
- **Alternatives Considered**:
  - 每次发版后人工手动执行 `docker network connect`：极易遗忘且无法通过容器重建自动恢复验收。
  - 把 Web 迁移到 Compose 统一编排：变更面过大，破坏既有单机 `docker run` 发布与回滚契约。

### Decision D3: Grafana 双套只读配置隔离挂载机制

- **Decision (Recommended — Option A)**: 保持 `deploy/observability/grafana/` 仅存放日志平台配置不变；将监控专用数据源与看板放入 `deploy/observability/metrics/grafana/`；在 `compose.metrics.yaml` 的 `grafana` 服务中使用 Docker Compose V2 `volumes: !override` 显式单文件只读挂载两套文件：
  - `grafana_data:/var/lib/grafana`
  - `./grafana/provisioning/datasources/loki.yaml:/etc/grafana/provisioning/datasources/loki.yaml:ro`
  - `./metrics/grafana/provisioning/datasources/prometheus.yaml:/etc/grafana/provisioning/datasources/prometheus.yaml:ro`
  - `./grafana/provisioning/dashboards:/etc/grafana/provisioning/dashboards:ro`
  - `./grafana/dashboards/oryxjs-web-logs.json:/etc/grafana/dashboards/oryxjs-web-logs.json:ro`
  - `./metrics/grafana/dashboards/oryxjs-web-metrics.json:/etc/grafana/dashboards/oryxjs-web-metrics.json:ro`
- **Rationale**:
  - 仓库内每份配置保持唯一事实来源（SSOT），零重复副本。
  - 无需在宿主机额外执行“合并目录复制脚本”，彻底避免运维忘记重新同步导致配置漂移。
  - 经核实生产主机已运行 `docker compose 2.27.1`（`!override` 自 Compose 2.24.0 起正式支持），本地 Docker Desktop 为 `2.38.2`；仅日志模式单跑 `compose.yaml` 时 100% 保持原样。
- **Alternatives Considered**:
  - **Option B（合并目录方案）**：提供脚本或文档步骤把两套文件复制到部署目录的临时合并目录，由 `compose.metrics.yaml` 用相同目标路径替换目录挂载。兼容更早期 Compose 版本，但引入额外同步步骤与目录漂移风险。

### Decision D4: Prometheus 镜像版本、资源预算与 TSDB 保留基线

- **Decision (Recommended)**:
  - 镜像：锁定 `prom/prometheus:v3.x.x@sha256:<verified-digest>`（实施首步经 `docker buildx imagetools inspect` 核实同时支持 `linux/amd64` 与 `linux/arm64` 后写入，禁用 `:latest`）。
  - 资源与日志轮转：`cpus: 0.50`、`mem_limit: 384m`、`logging` `json-file`（`max-size: "10m"`、`max-file: "3"`）。
  - 抓取与保留：`scrape_interval: 15s`、`scrape_timeout: 5s`、`--storage.tsdb.retention.time=15d`、`--storage.tsdb.retention.size=1GB`。
- **Rationale**:
  - 生产主机 2C / 3674 MiB RAM，日志栈已占约 ~1.25 GiB 名义上限，且 Web 构建抽样时可用内存曾降至 ~1.13 GiB；`384m` / `0.50` CPU 足以承载单目标数百条时间序列的抓取与 Grafana 查询，同时控制 OOM 与换页风险。
  - 时间+体积双限制先触发者优先，为 20 GiB 剩余磁盘中的 WAL、压缩临时文件、Loki 与 Web 构建留出安全缓冲；上线后按 P0/P1 各 24–72h 实测数据校准。
- **Alternatives Considered**:
  - `mem_limit: 256m`：复杂 range query 或 TSDB compaction 期间换页/OOM 风险偏高。
  - 30 天保留或 5GB 上限：对 20 GiB 可用磁盘主机余量压缩过大，可待 24–72h 实测日增量后再按需上调。

---

## 3. 共享 Registry 与单次结算实现要点

1. **打包隔离防护**：生产运行时 `apps/web/server/start.mjs` 直接由 Node 执行，而 `apps/web/src/routes/metrics.ts` 由 Vite 编译进 `dist/server/server.js`。通过统一使用 `globalThis.__oryxjsMetricsRegistry` 并在注册每个指标前调用 `registry.getSingleMetric(name)`，确保无论模块被加载一次还是两次，始终操作同一 `Registry` 且绝不抛重复注册错误。
2. **单一时钟与无重复结算**：在 `http-logging.mjs` 的 `createFinishGuard` 中只读取一次 `endedAt = performance.now()`，以 `Math.max(0, endedAt - startedAt)` 计算毫秒耗时：日志写入 `formatDurationMs(startedAt, endedAt)`（两位小数 ms），指标直方图写入 `elapsedMs / 1000`（秒）；`completed` 标志与 `metricHandle` 内部 `settled` 标志双重保护，彻底杜绝双计数或 `in_flight` 负值。
3. **Vite 构建安全**：`apps/web/vite.config.ts` 在 `vite build` 期间也会求值插件工厂，因此开发态指标观测器必须延迟到 `configureServer(server)` 回调内部初始化，避免在构建进程启动 `prom-client` 默认指标定时器。
4. **日志看板去噪的 LogQL 语义**：在 `oryxjs-web-logs.json` 中对面板 1–6 增加 `| path != "/metrics"`。对于无 `path` 字段的 `api_error` 诊断行，LogQL 中缺失标签解析为空字符串 `""`，`"" != "/metrics"` 为 `true`，不会误伤任何业务诊断行（将在本地 Loki 3.7.11 演练中实测验证）。
