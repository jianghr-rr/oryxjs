# Implementation Plan: Prometheus 监控平台与 HTTP 接口指标（P0 + P1）

**Branch**: `codex/logging-production` | **Date**: 2026-12-21 | **Spec**: [`specs/018-prometheus-monitoring/spec.md`](./spec.md)

**Input**: Feature specification from `/specs/018-prometheus-monitoring/spec.md` and upstream design [`docs/prometheus-monitoring-design.md`](../../docs/prometheus-monitoring-design.md).

## Summary

在既有单机日志平台（`oryxjs-logs`：Grafana + Loki + Alloy + socket-proxy）与 `apps/web` 既有 `prom-client` `/metrics` 端点基础上，按 **P0（基础进程监控、运维连续性与日志看板去噪）** 和 **P1（Web HTTP 接口指标采集与指标-日志联动看板）** 两阶段增量交付 Prometheus 监控平台：

1. **P0 基础设施与配置层（`deploy/observability/`、`.github/workflows/deploy.yml`、`docs/Deployment.md`）**：新增 `compose.metrics.yaml` 与 `prometheus.yml`，以独立外部内部 bridge 网络 `oryxjs-scrape`（Web ↔ Prometheus）与 Compose 内部网络 `metrics-query`（Grafana ↔ Prometheus）实现零公网端口采集；复用既有 Grafana 通过文件 provisioning 接入只读数据源 `oryxjs-prometheus` 与只读看板 `oryxjs-web-metrics`；修正既有日志看板 `oryxjs-web-logs.json` 排除 `/metrics` 采集流量干扰；在自动发布与手动回滚步骤加入非阻塞的 `oryxjs-scrape` 自动接网逻辑。
2. **P1 应用指标层（`apps/web/server/`、`apps/web/src/server/`）**：复用已有 `prom-client`（零新增 npm 依赖）与 `globalThis.__oryxjsMetricsRegistry`，新增进程级共享 HTTP 指标模块 `http-metrics.mjs`（含 `.d.mts`），通过 `http-logging.mjs` 的 `createFinishGuard` 统一请求生命周期单次结算，采集白名单 API（`/api/v1/ping`、`/api/v1/me`、`/api/auth/*`）的 Counter、Histogram 与 Gauge，并在 `oryxjs-web-metrics` 看板追加接口面板及指向 `oryxjs-web-logs` 的同时间范围+环境跳转链接。

## Technical Context

**Language/Version**: Node.js `>= 22.13`（全仓 ESM `"type": "module"`）、TypeScript 5（`strict: true`、`noUncheckedIndexedAccess: true`、`verbatimModuleSyntax: true`）、YAML / JSON / Bash（Docker Compose V2 + Prometheus + Grafana provisioning）。

**Primary Dependencies**:

- 应用层：复用既有 `prom-client`（`^15.1.3`，已在 `apps/web/package.json`）、`@oryxjs/core`（`normalizeHttpPath`、`formatDurationMs`、`sanitizeErrorSummary`）、`srvx`、`zod` v4。**零新增 npm 依赖，零 `pnpm-workspace.yaml` `allowBuilds` 变更**。
- 运维层：新增锁定多架构摘要的 `prom/prometheus:v3.x.x@sha256:<verified-digest>`（实施首步经镜像索引实测解析后写入）；复用既有 `grafana/grafana:13.4.0`、`grafana/loki:3.7.11`、`grafana/alloy:v1.22.1`、`tecnativa/docker-socket-proxy:3.4`。

**Storage**: Prometheus 本地 TSDB 写入项目级隔离具名卷 `prometheus_data`（挂载 `/prometheus`，双限制 `15d` / `1GB`）。**零 PostgreSQL / Prisma Schema 变更**。

**Testing**: Vitest 单元测试与契约/集成测试（`apps/web/src/server/*.test.ts`）+ 离线配置校验（`docker compose config`、`promtool check config`）+ 独立本地 Docker 端到端演练 + 全仓 `pnpm verify` 与 `pnpm build`。

**Target Platform**: 生产目标为腾讯云 CVM（`linux/amd64`，2 核，3674 MiB 内存，2047 MiB Swap，约 20 GiB 可用磁盘，Docker 26.1.4 + `docker compose` 2.27.1）；本地演练兼容 macOS Docker Desktop（`linux/arm64`）。

**Project Type**: Monorepo Web 服务增量可观测性改造（仅触及 `apps/web`、`deploy/observability`、`.github/workflows/deploy.yml`、`docs/` 与 `specs/`；`packages/*` 与 `apps/cli` 零改动）。

**Performance Goals**: 单次白名单 HTTP 请求指标记录为 O(1) 内存计数，不阻塞响应流；Prometheus 默认 15s 抓取间隔、5s 超时，容器重建接网后 ≤ 2 个抓取周期（≤ 30s）恢复 `up=1`。

**Constraints**:

- 严禁 Prometheus 开放公网/宿主机端口，公网 Nginx `/metrics` 继续返回 `403`；
- 严禁高基数或敏感信息进入指标标签（`route` ≤ 3 个白名单路径，`method` 固定 8 枚举，`outcome` 固定 7 枚举）；
- 监控故障不得影响 Web 服务、`/health` 门禁或既有日志查询；
- 2 核 / 4GB 主机预算下起步上限 `cpus: 0.50`、`mem_limit: 384m`、`15d`/`1GB` 保留，日志轮转 `10m × 3`；
- 未获单独授权严禁连接生产主机、执行生产部署或自动 `git commit` / `git push` / 建 PR。

**Scale/Scope**: 单机单 Web 容器（`oryxjs:3000`），P0 进程默认指标 + P1 3 条白名单 API 路由（总活跃序列量级数百条，远低于单机 Prometheus 负载上限）。

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

对照 [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)（v2.0.0）与 `oryxjs` 10 条全局不变量逐项核查：

| 宪章原则 / 不变量                   | 合规状态 | 本期守卫点与核验方式                                                                                                                                                                                |
| ----------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **I. 单机内核优先（YAGNI）**        | PASS     | 仅单机 Prometheus + 复用既有 Grafana；明确排除 Alertmanager、Tempo、OpenTelemetry、Node Exporter、外部 Prometheus 与控制台 PromQL 代理。                                                            |
| **II. ReAct 与工具由 oryxjs 掌控**  | PASS     | 不涉及 ReAct 循环与模型 SDK，零触碰 Agent 运行时。                                                                                                                                                  |
| **III. 能力职责分离，契约优先**     | PASS     | `packages/*` 与 `apps/cli` 零改动，无循环依赖，无反向依赖 React/TanStack；仅在 `apps/web` 接入层复用 `@oryxjs/core` 的 `normalizeHttpPath` / `formatDurationMs` / `sanitizeErrorSummary`。          |
| **IV. 安全受控与密钥零容忍**        | PASS     | 零硬编码密钥、零 `shell: true`；Prometheus 零宿主机端口、禁管理/生命周期/远程写入 API、不挂载 Docker socket；Nginx `/metrics` 保持 `403`；指标标签严禁 URL 参数、凭据、Cookie、用户标识或原始异常。 |
| **V. 审计与持久化可恢复**           | PASS     | 零数据库 Schema 变更，不触碰 `packages/storage/prisma/` 与 `DIRECT_URL`；Prometheus 时序数据持久化于项目级隔离卷 `prometheus_data`，重启不丢历史，禁止 `down -v`。                                  |
| **VI. 可演示、可检查（验收分层）**  | PASS     | 覆盖 Vitest 自动化测试（核心计数/防重/异常/中断/并发归零/标签基数/容错/共享 Registry）、离线配置校验、独立本地 Docker 演练；验收记录严格区分自动化测试、本地容器演练与待授权生产实测。              |
| **VII. 规格、方案、任务与实现一致** | PASS     | 严格执行 `specify → clarify → plan → tasks（软停点）→ analyze → implement → 评审收尾`；待决项 D1–D4 确认后如偏离推荐默认，先同步规格与方案再编码。                                                  |
| **技术栈与代码门禁**                | PASS     | Node >= 22.13、ESM、TypeScript strict + `.d.mts` 同步、Biome（禁止裸 `console` / `as any` / `@ts-ignore`）、Vitest、零新增依赖、`pnpm verify` + `pnpm build` 全绿。                                 |

**Post-Design Re-Check**: Phase 0/1 产物（`research.md`、`data-model.md`、`contracts/prometheus-monitoring-contract.md`、`quickstart.md`）无任何宪章违例或复杂度豁免需求。

## Project Structure

### Documentation (this feature)

```text
specs/018-prometheus-monitoring/
├── spec.md                                        # 需求规格（链接引用上游设计 + FR/SC + D1-D4）
├── checklists/
│   └── requirements.md                            # 规格质量检查单
├── plan.md                                        # 本文件（实施计划与 Constitution Check）
├── research.md                                    # Phase 0 技术决策研究与备选分析
├── data-model.md                                  # 指标实体、标签约束与结算状态机
├── contracts/
│   └── prometheus-monitoring-contract.md          # 部署编排、网络、看板、PromQL 与应用指标契约
├── quickstart.md                                  # 离线校验、本地独立 Docker 演练与生产接入护栏
└── tasks.md                                       # Phase 2 任务清单（speckit-tasks 产出）
```

### Source Code & Config Changes (repository root)

```text
deploy/observability/
├── .env.example                                   # [MODIFY] 补充可选监控演练/专网变量注释（无敏感值）
├── compose.yaml                                   # [KEEP] 保持零改动，确保日志-only 模式完全独立
├── compose.metrics.yaml                           # [NEW] Prometheus 服务 + 双专网 + Grafana 叠加挂载
├── prometheus.yml                                 # [NEW] 生产抓取配置（15s/5s，oryxjs:3000，production）
├── grafana/
│   └── dashboards/
│       └── oryxjs-web-logs.json                   # [MODIFY] 业务/延迟/错误统计排除 path="/metrics"
└── metrics/
    └── grafana/
        ├── provisioning/
        │   └── datasources/
        │       └── prometheus.yaml                # [NEW] 只读数据源 uid: oryxjs-prometheus (proxy, 15s)
        └── dashboards/
            └── oryxjs-web-metrics.json            # [NEW] P0 进程 + P1 接口只读看板与日志看板跳转链接

apps/web/
├── server/
│   ├── http-metrics.mjs                           # [NEW] 进程级共享 Registry + 3 类 HTTP 指标 + 单次结算容错观测器
│   ├── http-metrics.d.mts                         # [NEW] TypeScript 类型声明
│   ├── http-logging.mjs                           # [MODIFY] createFinishGuard 注入可选 metricsObserver，单一时钟与终态
│   ├── http-logging.d.mts                         # [MODIFY] 同步 metricsObserver 类型声明
│   └── start.mjs                                  # [MODIFY] 启动时初始化共享 HTTP 指标观测器并注入 srvx 中间件
├── src/
│   └── server/
│       ├── metrics.ts                             # [MODIFY] 复用共享 globalThis.__oryxjsMetricsRegistry（幂等）
│       ├── http-metrics.test.ts                   # [NEW] HTTP 指标单元测试与生产构建共享 Registry 集成测试
│       ├── http-logging.test.ts                   # [MODIFY] 回归/扩展日志与指标观测器协同断言
│       ├── observability-config.test.ts           # [MODIFY] 新增 P0/P1 监控配置、镜像锁定、网络与看板契约测试
│       └── deploy-config.test.ts                  # [MODIFY] 新增发布/回滚非阻塞接网断言
└── vite.config.ts                                 # [MODIFY] configureServer 内按需接入开发态指标观测器（不影响 vite build）

.github/workflows/
└── deploy.yml                                     # [MODIFY] 容器启动后非阻塞检查并接入 oryxjs-scrape 专网

docs/
└── Deployment.md                                  # [MODIFY] 同步回滚接网步骤，补齐监控部署/容量/排障/回退章节
```

**Structure Decision**: 严格保持 `packages/*`、`apps/cli`、`Dockerfile`、`docker-compose.yml` 与 `deploy/observability/compose.yaml` 零侵入；监控配置以叠加文件与独立子目录 `deploy/observability/metrics/` 隔离存放，应用层指标采集内聚在 `apps/web/server/http-metrics.mjs`，与 `http-logging.mjs` 共享同一请求生命周期。

## Testing & Verification Layers

| 验证层                              | 执行方式                                                                                      | 覆盖内容                                                                                                                                                                                                                                                                              | 记账口径                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **1. Vitest 自动化单测与契约测试**  | `pnpm --filter @oryxjs/web test` / `pnpm verify`                                              | HTTP 指标单次结算（200/401/500/异常/中断/`finish+close`/`fail+close`）、并发归零、白名单路由/方法基数与隐私隔离、重复导入幂等、`LOG_LEVEL` 无关性、观测器容错、生产 `dist/server/server.js` 共享 Registry；Compose/Prometheus/Grafana/Deploy 静态契约。                               | 自动化测试（Mock / 受控请求）                 |
| **2. 离线配置与全仓构建门禁**       | `docker compose config`、`promtool check config`、`pnpm verify`、`pnpm build`                 | 基础与叠加 Compose 展开合法性、Prometheus 配置语法与标签校验、全仓 Biome + Typecheck + Vitest + Audit + Build。                                                                                                                                                                       | 离线静态校验                                  |
| **3. 本地独立 Docker 端到端演练**   | 独立项目 `oryxjs-logs-rehearsal` + 演练网络 `oryxjs-scrape-rehearsal` + 真实生产构建 Web 容器 | P0 连续抓取、`9090` 不可达、Grafana 数据源/看板查询（含 Viewer）、日志看板排除 `/metrics`（Explore 仍可查）、Web 容器重建接网后 ≤ 2 周期恢复、Prometheus 重启保留样本、停采 Prometheus 不影响 Web 与日志；P1 受控 200/401 精确 Counter 对照、看板接口面板与同时间范围跳转至日志看板。 | 本地隔离容器演练（`environment="rehearsal"`） |
| **4. 腾讯云生产环境接入与长期观测** | **本期不执行**，留待用户单独授权后按 `quickstart.md` 执行                                     | 生产主机容量复核、专网创建与首次接入、真实换版自动重连、24–72h 序列与磁盘校准、15 天保留期回收。                                                                                                                                                                                      | 明确标记 `pending_authorization`              |

## Complexity Tracking

无宪章原则违例，无需复杂度豁免。
