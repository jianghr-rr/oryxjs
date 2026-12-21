# Phase 0 Research: 独立日志平台演练与生产验收（L5 + L6）

**Feature**: [`specs/017-logging-platform/spec.md`](spec.md)\
**Date**: 2026-12-21\
**Status**: Complete（已核实现仓源码、上游设计、L4 契约与官方组件文档；实际镜像 SHA256 digest 须在 L5 实施阶段联网校验后填入，禁止虚构）

## 1. 现仓源码、测试与部署约束核实

| 核实对象                                                       | 实测结论                                                                                                                                                                               | 对 L5/L6 规划的影响                                                                                                                       |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/server/logger.ts` / `apps/web/server/start.mjs`  | 生产进程 `name` 为 `oryxjs-web`，L4 完成后输出受保护的 `release` 字段（合法 `sha-<7位>` 或省略）。                                                                                     | Alloy 管道可精确校验 `name == "oryxjs-web"`；`release` 仅保留在 JSON 正文。                                                               |
| `.github/workflows/deploy.yml`                                 | 构建上下文已 `--exclude='./deploy'`（第 111 行）；容器名为 `oryxjs`，监听 `127.0.0.1:3020:3000`，使用 `--stop-timeout 15` 与 `json-file`（`max-size=20m`、`max-file=5`）。             | `deploy/observability/` 天然与 Web 构建和发布解耦；独立同步至 `/opt/oryxjs/observability/`。                                              |
| `apps/web/src/server/deploy-config.test.ts`                    | 守护 `Dockerfile`、`deploy.yml`、`oryxjs-baota-vhost.conf.tpl`、`.env.example` 与 `docs/Deployment.md` 的安全契约。                                                                    | L5 可新增独立契约测试（如 `apps/web/src/server/observability-config.test.ts`），**不改动既有 `deploy-config.test.ts` 断言**。             |
| `specs/014-structured-logging/fixtures/mixed-query-sample.log` | 10 行：1 行 Prisma 非 JSON + 9 行 `oryxjs-web` JSON（401、500、legacy `info` 500、慢请求、`/health`、`/assets/*`、中断）。无 `release`、无 `magic_link_dev_preview`、无非目标 `name`。 | 复用该样本并新增 L5 专用纯合成补充样本（`release` A/B、禁用事件 `magic_link_dev_preview`、非目标进程 `name`、模拟敏感字段）。             |
| `specs/016-logging-deployment/tasks.md`                        | `T001`–`T019` 已完成（`fd9eb33`），未生产上线。                                                                                                                                        | L5 规划与离线演练不阻断；L6 生产接入强依赖 L4 完成收口与上线。                                                                            |
| 本地工具链                                                     | `docker 28.3.2`、独立 `docker-compose v2.38.2-desktop.1`、`jq 1.6`（已确认 Docker daemon 及 `docker compose` 插件可用）。                                                              | 配置采用标准 Compose Specification（兼容 `docker compose` 与 `docker-compose`），演练手册同时给出两种调用形式并要求先校验 daemon 可用性。 |
| `packages/storage/` & `ADR-0001`                               | PostgreSQL + Prisma 7，无新增表需求，`DIRECT_URL` 禁入运行时。                                                                                                                         | 本批零数据库变更、零 `package.json` 依赖变更。                                                                                            |

---

## 2. 关键技术决策（Decision / Rationale / Alternatives）

### D-01：组件版本选型与 Digest 锁定策略

- **Decision**:
  - **Grafana Loki**：`3.7.11@sha256:4c86f2ad5003304c8da84d29da2279b04eb999d716f8089c88e4fa4a44b0781e`（2026-12-21 `docker buildx imagetools inspect` 实测，支持 `linux/amd64` + `linux/arm64`）。
  - **Grafana Alloy**：`v1.22.1@sha256:74a1164f67d9ca7aa08e2d83cbe757bfcc1347376f89b90ac41ab1b668881ee9`（**强制 `>= v1.21.0`**，实测支持 `linux/amd64` + `linux/arm64`）。
  - **Grafana**：`13.4.0@sha256:0dcf4655bb133fe9f477dadc16c89b28d3da234b4598221ea693c391ac0d68b2`（**禁止已 EOL 的 Grafana 11**，实测支持 `linux/amd64` + `linux/arm64`）。
  - **Docker Socket Proxy**：`tecnativa/docker-socket-proxy:3.4@sha256:c515059ceacd2c91caae8c89476d2bdd16d5380cd87fd408dabc11a1ba106c78`（实测支持 `linux/amd64` + `linux/arm64`）。
  - **Digest 锁定状态**：已于 2026-12-21 通过注册表实测锁定至 `deploy/observability/compose.yaml`，零虚构 digest。
- **Rationale**:
  - **关键兼容性发现**：检索确认 Grafana Alloy **早于 `v1.21.0`** 时，当 `loki.source.docker` 通过 `http://` 连接 Docker socket proxy，Go HTTP client 会错误地将 `refresh_interval`（默认 60s）作为长连接流超时，导致**每 60 秒断开 `/containers/{id}/logs?follow=1` 并触发重连与重复日志**。强制 `>= v1.21.0` 直接消除该已知缺陷。
  - Grafana 11 已于 2026 年底停止安全维护，升级至活跃稳定版本 `13.4.x`。
  - 锁定 `tag@sha256:<digest>` 防止后续镜像漂移或供应链篡改。
- **Alternatives considered**:
  - 使用 `:latest` 或仅锁主版本（如 `:3`）：拒绝，不满足设计“固定镜像版本与摘要”约束，难以回溯与复现。
  - 使用 Grafana 11：拒绝，已 EOL，存在未修复安全漏洞风险。
  - 在计划阶段硬编码未验证的 `sha256:...`：拒绝，属于伪造不可信数据。

### D-02：Docker API 最小权限代理（落实 Q1 / Option A）

- **Decision**: 在独立 Compose 内新增内部服务 `socket-proxy`（仅加入纯内部隔离网络 `socket-internal`，无宿主机端口映射），仅该代理容器挂载 `/var/run/docker.sock:/var/run/docker.sock:ro`；Alloy 仅通过 `http://socket-proxy:2375` 通信，**Alloy 容器内绝不挂载 Docker socket**。代理环境变量采用**默认全拒、最小放行**：
  - 允许：`CONTAINERS=1`、`EVENTS=1`、`INFO=1`、`NETWORKS=1`（只读 `GET` 查询容器列表/详情、监听容器生命周期事件、读取系统信息与网络列表）。Alloy v1.22.1 的 `discovery.docker` 会调用 [NetworkList](https://github.com/grafana/prometheus/blob/6ac45be9754c/discovery/moby/network.go#L36) 获取网络标签；拒绝 `GET /networks` 会导致发现刷新失败。
  - 显式关闭：`POST=0`、`ALLOW_START=0`、`ALLOW_STOP=0`、`ALLOW_RESTARTS=0`、`EXEC=0`、`BUILD=0`、`COMMIT=0`、`CONFIGS=0`、`IMAGES=0`、`NODES=0`、`PLUGINS=0`、`SECRETS=0`、`SERVICES=0`、`SWARM=0`、`SYSTEM=0`、`TASKS=0`、`VOLUMES=0`、`AUTH=0`、`DISTRIBUTION=0`。
  - **风险提示**：`docker-socket-proxy` 对 `CONTAINERS=1` 仍允许读取容器 inspect 详情（可能包含环境变量元数据）；因此 (1) 代理仅对 `socket-internal` 网络内的 Alloy 可见且无任何对外端口；(2) Alloy 配置严禁将容器环境变量元数据写入标签或日志；(3) L6 仍须在同机多应用环境下复核隔离边界。
- **Rationale**: Docker socket 的 `:ro` 挂载仅限制文件系统修改，**完全无法限制 HTTP API 写操作（如 `POST /containers/create` 或 `exec`）**。统一在 L5 与 L6 使用 `socket-proxy` 使演练与生产权限模型一致。
- **Alternatives considered**:
  - 给 Alloy 直接挂载 `/var/run/docker.sock:ro`：拒绝（违背 Q1 决策与平台设计 §7）。
  - 宿主机自定义 systemd/OPA/nginx 授权代理：作为 L6 若同机多应用隔离不满足时的升级选项，但首期增加单机维护复杂度。
- **已知运行风险**：HAProxy 后端空闲超时与 Go 长连接之间偶发 `unexpected EOF` 重连（需在 L5 隔离演练中长时间观察 `loki.source.docker` 重连与重复行数，并在配置中合理设置 Alloy 刷新与 proxy 超时）。

### D-03：Alloy 发现、筛选与 Option B 过滤管道（落实 Q2 / Option B）

- **Decision**:
  1. `discovery.docker`：`host = sys.env("DOCKER_PROXY_URL")`（默认 `http://socket-proxy:2375`），`refresh_interval = "5s"`。
  2. `discovery.relabel`：对 `__meta_docker_container_name` 执行 `action = "keep"`，`regex = "^/" + sys.env("TARGET_CONTAINER_NAME") + "$"`（生产默认 `oryxjs`，即精确匹配 `^/oryxjs$`；须为不含正则元字符的非空字面容器名，缺失时不得放宽匹配）。
  3. **低基数标签强制约束**：`loki.source.docker` 不携带动态容器名、容器 ID、实例名等 `__meta_docker_*` 标签，统一通过 `stage.static_labels` / `labels` 仅设置：
     - `service_name = "oryxjs-web"`
     - `environment = sys.env("LOG_ENVIRONMENT")`（生产为 `"production"`，演练为 `"rehearsal"`——防止演练样本混入生产标签，同时在 L6/契约中校验生产固定为 `"production"`）
  4. `loki.process` 过滤管道（落实 **Q2 Option B** — 校验后原样保留 JSON 正文，不重建裁剪字段）：
     - `stage.json` 提取 `name`、`event`、`module`，并设置 `drop_malformed = true`（`drop_counter_reason = "malformed_json"`，丢弃全部非 JSON 第三方行）。
     - **进程名精确保留**：使用 `stage.template`（Go `text/template`：`{{ if eq .name "oryxjs-web" }}ok{{ else }}drop{{ end }}`）生成内部判断键 `proc_check`，紧接着 `stage.drop { source = "proc_check"; value = "drop"; drop_counter_reason = "non_target_process" }`。避免手写易出错的 RE2 反向正则。
     - **禁用事件拦截**：`stage.drop { source = "event"; value = "magic_link_dev_preview"; drop_counter_reason = "blocked_dev_preview" }`（并可扩展拦截明确禁用的未来调试事件）。
     - **不执行 `stage.labels`**（禁止将 `traceId`/`release`/`event`/`level`/`status`/`path` 升为流标签），也不执行 `stage.output` 重建正文（保持原 JSON 行）。
     - Alloy 自身日志仅输出统计计数（如 `loki_process_dropped_lines_total`），严禁开启 `log_level = "debug"` 打印被丢弃原始日志行。
  5. `loki.write`：发往 `http://loki:3100/loki/api/v1/push`；通过 `--storage.path=/var/lib/alloy/data` 持久化读取位置（`positions`）。
- **Rationale**: `stage.template` + `stage.drop` 在 RE2 下实现严格等值匹配最简洁可靠且易测试；`drop_malformed = true` 直接丢弃 Prisma 等非 JSON 行；完全满足 Q2 Option B（原样保留 JSON 正文、依赖 L1 源头脱敏）与 FR-004（低基数双流标签）。
- **Alternatives considered**:
  - 采集端白名单重建 JSON 行（Q2 Option A）：用户已选 Option B，降低与 L1/L3 未来新字段演进摩擦，同时强化 L6 回滚前脱敏门禁。
  - 手写 RE2 否定正则过滤 `name != "oryxjs-web"`：拒绝，RE2 不支持负向前瞻 `(?!...)`，手写枚举极易漏判出错。

### D-04：Loki 单进程存储、Schema v13 与 Compactor 留存

- **Decision**:
  - `auth_enabled: false`（仅置于纯内部 `logs-internal` 网络，绝不映射宿主机端口）。
  - `common.path_prefix: /loki`、`replication_factor: 1`、`ring.kvstore.store: inmemory`。
  - `schema_config`: `from: 2026-01-01`（早于最早待接收 UTC 日期）、`store: tsdb`、`object_store: filesystem`、`schema: v13`、`index.prefix: index_`、`index.period: 24h`。
  - `storage_config`: `tsdb_shipper`（`active_index_directory: /loki/tsdb-index`、`cache_location: /loki/tsdb-cache`）+ `filesystem.directory: /loki/chunks`。
  - `limits_config`: `retention_period: 168h`（**7 天起步建议值**，通过 `loki.yaml` 集中声明并注明 L6 校准方式）、`reject_old_samples: true`、`reject_old_samples_max_age: 168h`、`allow_structured_metadata: false`（保持正文解析简单透明，避免意外元数据膨胀）。
  - `compactor`: `working_directory: /loki/compactor`、`compaction_interval: 10m`、`retention_enabled: true`、`retention_delete_delay: 2h`、`retention_delete_worker_count: 150`、`delete_request_store: filesystem`。
  - 持久卷固定挂载至 `/loki`（涵盖 WAL、TSDB 索引、chunks、cache、Compactor 工作目录）。
- **Rationale**: 官方 Loki 3.x 推荐单机模式；TSDB + schema v13 配合 Compactor `delete_request_store: filesystem` 支持异步过期清理；全部路径收敛在 `/loki` 单一具名卷，便于重启保留与备份排查。
- **Alternatives considered**:
  - BoltDB-shipper / schema v11/v12：拒绝，Loki 3.x 已转向 TSDB v13。
  - 对象存储（S3/COS）：拒绝，违背首期“单机、不引入外部云服务”边界。

### D-05：Grafana 预置、安全加固与最小只读看板（落实 Q3 / Option A）

- **Decision**:
  - 端口仅映射 `127.0.0.1:${GRAFANA_PORT:-3030}:3000`（`3030` 为建议值，演练可覆盖为 `13030` 避免与正式/其他服务冲突）。
  - 环境变量强制加固：`GF_AUTH_ANONYMOUS_ENABLED=false`、`GF_USERS_ALLOW_SIGN_UP=false`、`GF_USERS_VIEWERS_CAN_EDIT=false`、`GF_ANALYTICS_REPORTING_ENABLED=false`、`GF_ANALYTICS_CHECK_FOR_UPDATES=false`、`GF_SECURITY_ADMIN_USER` 与 `GF_SECURITY_ADMIN_PASSWORD` 均从外部 `.env`（`chmod 600`，不入库）注入，仓库仅提供 `.env.example` 占位。
  - 数据源预置（`grafana/provisioning/datasources/loki.yaml`）：固定 `uid: oryxjs-loki`、`type: loki`、`url: http://loki:3100`、`isDefault: true`、`editable: false`。
  - 看板预置（`grafana/provisioning/dashboards/dashboards.yaml` + `grafana/dashboards/oryxjs-web-logs.json`）：最小可用只读看板（`editable: false`、`schemaVersion` 兼容 Grafana 13.x，默认时间窗口 `now-15m`..`now`），包含 **6 个面板**（默认排除 `/health` 与 `/assets/*`，并提供 `environment`、`release`、`traceId` 过滤变量）：
    1. **业务请求量（仅 `http_request`）**
    2. **HTTP 5xx 响应数（仅 `http_request`，`status=~"5[0-9]{2}"`）**
    3. **未处理异常与中断数（`http_request_failed`）**
    4. **P95 请求延迟（`durationMs` `unwrap` + `quantile_over_time(0.95, ...)`，过滤 `__error__=""`）**
    5. **慢请求列表（`durationMs > 1000`，排除 `/health` 与 `/assets/*`）**
    6. **最近错误与诊断（`level=~"50|60"` 或 `status=~"5[0-9]{2}"`）**
  - 日常排查账户：手册指导管理员首次登录后创建一个 Viewer（只读）账户供日常排障使用，减少误改与管理员凭据扩散。
- **Rationale**: 满足 Q3 Option A 开箱即用看板需求，同时严格隔离探活/静态资源与 `api_error` 重复计数，并关闭匿名、注册、遥测与编辑权。
- **Alternatives considered**:
  - 仅提供 Explore（Q3 Option B）：用户明确选择 Option A。
  - 启用 anonymous viewer 方便本机直开：拒绝，违背平台设计 §7 安全底线。

### D-06：隔离演练与正式环境双轨参数化

- **Decision**: 同一套核心配置（`deploy/observability/compose.yaml`、`config.alloy`、`loki.yaml`、`grafana/`）通过独立项目名与 `.env` 文件区分环境：
  - **L5 隔离演练**：`docker compose -p oryxjs-logs-rehearsal --env-file .env.rehearsal -f deploy/observability/compose.yaml up -d`（使用独立卷前缀、独立端口如 `127.0.0.1:13030:3000`、`LOG_ENVIRONMENT=rehearsal`、`TARGET_CONTAINER_NAME=oryxjs-l5-rehearsal`）。演练结束清理测试容器与演练卷，**绝不触碰 `oryxjs-logs` 或 `oryxjs`**。
  - **L6 生产环境**（仅单独授权后）：同步至 `/opt/oryxjs/observability/`，配合受限权限 `/opt/oryxjs/observability/.env`（`chmod 600`），`COMPOSE_PROJECT_NAME=oryxjs-logs`、`GRAFANA_PORT=3030`、`LOG_ENVIRONMENT=production`、`TARGET_CONTAINER_NAME=oryxjs`。
  - **网络分段**：
    - `socket-internal`（`internal: true`）：仅 `socket-proxy` ↔ `alloy`。
    - `logs-internal`（`internal: true`）：仅 `alloy` ↔ `loki` ↔ `grafana`。
    - `grafana-access`（bridge）：仅 `grafana` 加入，用于宿主机回环映射 `127.0.0.1:${GRAFANA_PORT:-3030}:3000`（固定绑定回环地址，不开放 `0.0.0.0` 覆盖入口），同时 `socket-proxy` 与 `loki` 完全处于 `internal: true` 网络中无公网/宿主机路径。
  - **兼容 `docker-compose` V2 独立二进制与 `docker compose` CLI 插件**：`compose.yaml` 遵循标准 Compose Specification（不写已废弃 `version:` 字段，不使用仅新插件支持的不兼容扩展字段）。

---

## 3. 外部验证项（[L5 实测结果](quickstart.md#l5-results)，L6 待授权）

| 项                                                                                                                | 归属阶段         | 验证方式                                                                                            |
| ----------------------------------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------- |
| 4 个镜像的真实多架构 tag 与 SHA256 digest                                                                         | L5（已完成）     | 2026-12-21 已通过 `docker buildx imagetools inspect` 实测锁定，均支持 `linux/amd64` + `linux/arm64` |
| Alloy 配置文件语法校验                                                                                            | L5 离线/容器     | `alloy fmt --test` / `alloy validate`（在锁定镜像内运行）                                           |
| Loki 配置语法校验                                                                                                 | L5 离线/容器     | `loki -config.file=/etc/loki/loki.yaml -verify-config`                                              |
| Compose 配置展开与零端口泄漏校验                                                                                  | L5 离线          | `docker-compose config`（或 `docker compose config`）+ Vitest 静态契约测试                          |
| `socket-proxy` 长连接稳定性（无 60s 断开与 EOF panic）                                                            | L5 隔离演练      | 持续运行并跨容器替换，检查 Alloy 自身日志与重复行数                                                 |
| 目标腾讯云主机 `free -h`/`df -h`/`docker stats`、驱动覆写、`3030` 占用、同机多应用隔离、24–72h 增量、7 天到期清理 | L6（须单独授权） | 按 `quickstart.md` L6 清单逐项实测登记                                                              |
