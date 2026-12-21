# Data Model: 独立日志平台演练与生产验收（L5 + L6）

**Feature**: [`specs/017-logging-platform/spec.md`](spec.md)\
**Scope Notice**: 本文定义日志流、采集过滤状态、配置参数与 L6 验收记录的**逻辑结构**。本批**不新增或修改任何 PostgreSQL 表、Prisma 模型或迁移文件**。

---

## 1. 采集目标（TargetContainer）

代表被 Docker 发现并经过 `discovery.relabel` 精确筛选后的唯一生产 Web 容器目标。

| 字段 / 元数据                              | 来源                            | 校验 / 过滤规则                                                                   | 是否进入 Loki       |
| ------------------------------------------ | ------------------------------- | --------------------------------------------------------------------------------- | ------------------- |
| `__meta_docker_container_name`             | Docker API（经 `socket-proxy`） | `action = "keep"`，精确匹配 `^/${TARGET_CONTAINER_NAME}$`（生产固定 `^/oryxjs$`） | 否（丢弃）          |
| `__meta_docker_container_id`               | Docker API                      | 仅用于发现与日志流拉取，不绑定固定值                                              | 否（严禁入流标签）  |
| `__meta_docker_container_image` / 环境变量 | Docker API                      | 严禁读取或映射到标签/日志正文                                                     | 否（严禁入流标签）  |
| `service_name`                             | 静态注入                        | 固定 `"oryxjs-web"`                                                               | **是（流标签 #1）** |
| `environment`                              | 静态注入                        | 生产固定 `"production"`；演练固定 `"rehearsal"`                                   | **是（流标签 #2）** |

**不变量**：写入 Loki 的最终流标签集合维度数严格为 **2**（`service_name`、`environment`）。

---

## 2. 日志信封与正文字段（LogRecord）

Alloy `loki.process` 仅解析校验并按 **Q2 Option B** 原样保留合规 JSON 正文（不重建裁剪字段，依赖 L1 应用源头脱敏）。

| 字段                   | 位置      | 类型与约束                     | 说明                                                                                                    |
| ---------------------- | --------- | ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `time`                 | JSON 正文 | Unix 毫秒整数                  | Pino 生成；写入 Loki 时沿用 Docker 时间戳                                                               |
| `level`                | JSON 正文 | 数字（30/40/50/60）            | 保留数字级别，兼容旧版 `level=30` 的 5xx                                                                |
| `name`                 | JSON 正文 | 字符串                         | **必填准入条件**：严格等于 `"oryxjs-web"`，否则丢弃                                                     |
| `module`               | JSON 正文 | 小写字符串                     | 如 `http`、`api`、`server`、`auth`                                                                      |
| `event`                | JSON 正文 | 小写字符串                     | **禁用检查**：等于 `"magic_link_dev_preview"` 时强制丢弃；缺失时容忍以兼容早于 L1 的旧版 `http_request` |
| `traceId`              | JSON 正文 | 受限 ID 字符串                 | 仅正文查询，严禁建流标签                                                                                |
| `release`              | JSON 正文 | 可选字符串（如 `sha-a1b2c3d`） | L4 固化；早于 L4 的旧日志可缺失                                                                         |
| `method` / `path`      | JSON 正文 | 字符串                         | 归一化路径（`/api/auth/*`、`/assets/*`、`<unmatched>`）                                                 |
| `status`               | JSON 正文 | 整数（100–599）                | HTTP 响应状态码（可选）                                                                                 |
| `durationMs`           | JSON 正文 | 非负数值（ms）                 | 访问耗时，用于慢请求与 P95 `unwrap`                                                                     |
| `code` / `err` / `msg` | JSON 正文 | 受控值                         | 错误码、安全异常摘要、固定兼容说明                                                                      |

**过滤状态转移（每行输入互斥结果）**：

```mermaid
stateDiagram-v2
    [*] --> RawLine
    RawLine --> DroppedMalformed: 非有效 JSON (drop_malformed=true)
    RawLine --> ParsedJSON: JSON 解析成功
    ParsedJSON --> DroppedNonTarget: name != "oryxjs-web"
    ParsedJSON --> DroppedBlockedEvent: event == "magic_link_dev_preview"
    ParsedJSON --> ForwardedToLoki: 合规（保留原始 JSON 正文 + 2 个低基数标签）
```

> 所有丢弃分支仅递增内部计数（`loki_process_dropped_lines_total`，携带 `reason` 标签），严禁将原始日志行打印至 Alloy 自身 stdout/stderr。

---

## 3. 持久化状态实体（PersistentVolumes）

全部使用项目级具名卷（**严禁**在 `compose.yaml` 顶层 `volumes:` 硬编码跨项目共享的 `name:`，确保 `oryxjs-logs-rehearsal` 与生产 `oryxjs-logs` 卷完全隔离），独立于 Web 容器生命周期；生产停机维护严禁 `down -v`。

| 具名卷逻辑名（受 `${COMPOSE_PROJECT_NAME}` 隔离） | 挂载路径              | 承载状态                                                                                                                            | 重启/换版行为                                  |
| ------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `alloy_data`                                      | `/var/lib/alloy/data` | Docker 日志读取位置（positions）                                                                                                    | 重启保留；Web 换版后发现新容器从新流读取       |
| `loki_data`                                       | `/loki`               | TSDB 索引（`/loki/tsdb-index`）、缓存（`/loki/tsdb-cache`）、日志块（`/loki/chunks`）、WAL、Compactor 工作目录（`/loki/compactor`） | 重启保留；跨 Web 容器替换保留历史直至过期清理  |
| `grafana_data`                                    | `/var/lib/grafana`    | SQLite 内部账户、只读 Viewer 用户、用户偏好                                                                                         | 重启保留；数据源与看板由 provisioning 只读同步 |

---

## 4. 环境配置参数结构（ObservabilityEnvConfig）

非敏感模板落位 `deploy/observability/.env.example`；实际值文件（`.env.rehearsal` / 生产 `/opt/oryxjs/observability/.env`）严禁入库（`chmod 600`）。

| 变量名                   | 默认/建议值（L6 校准）             | 演练示例                   | 生产约束                                                                                        |
| ------------------------ | ---------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------- |
| `COMPOSE_PROJECT_NAME`   | `oryxjs-logs`（建议）              | `oryxjs-logs-rehearsal`    | 必须与 Web 独立                                                                                 |
| `TARGET_CONTAINER_NAME`  | `oryxjs`                           | `oryxjs-l5-rehearsal`      | 非空字面容器名（禁正则元字符），精确匹配单容器                                                  |
| `LOG_ENVIRONMENT`        | `production`                       | `rehearsal`                | 生产固定 `production`                                                                           |
| `GRAFANA_PORT`           | `3030`（建议值）                   | `13030`                    | `compose.yaml` 硬编码绑定 `127.0.0.1`（不暴露 `GRAFANA_BIND_HOST` 覆盖变量）；L6 核实端口未占用 |
| `GRAFANA_ADMIN_USER`     | `admin`（占位）                    | `rehearsal-admin`          | 生产从外部受限注入                                                                              |
| `GRAFANA_ADMIN_PASSWORD` | _必填，无默认（`:?` fail-closed）_ | 随机临时演练口令           | **严禁入库**，高熵口令；缺失时拒绝启动                                                          |
| `DOCKER_PROXY_URL`       | `http://socket-proxy:2375`         | `http://socket-proxy:2375` | 纯内部网络访问                                                                                  |

> 说明：Loki 保留期起步建议值 `168h`（7 天）与索引周期建议值 `24h` 维护在 `loki.yaml` 中，并附 L6 校准说明（Loki YAML 不强依赖复杂环境变量插值，减少配置解析风险）。

---

## 5. 最小只读运维看板面板结构（GrafanaDashboardPanels，落实 Q3 Option A）

预置文件：`deploy/observability/grafana/dashboards/oryxjs-web-logs.json`（数据源 UID：`oryxjs-loki`，`editable: false`，默认 `now-15m`..`now`）。

| #   | 面板标题                    | 类型               | 数据口径要点                                                                                 |
| --- | --------------------------- | ------------------ | -------------------------------------------------------------------------------------------- |
| 1   | 业务请求量（排除探活/资源） | Time series / Stat | 仅 `event="http_request" or msg="http_request"`，排除 `path="/health"` 与 `path="/assets/*"` |
| 2   | HTTP 5xx 响应数             | Time series        | 仅访问事件且 `status=~"5[0-9]{2}"`（不计 `api_error`）                                       |
| 3   | 异常与中断数                | Time series        | 仅 `event="http_request_failed"`（区分 `reason`）                                            |
| 4   | P95 请求延迟（ms）          | Time series        | 访问事件，`unwrap durationMs` 后再过滤 `__error__=""`，执行 `quantile_over_time(0.95, ...)`  |
| 5   | 慢请求列表（>= 1s）         | Logs               | 访问事件，`durationMs > 1000`，排除 `/health` 与 `/assets/*`                                 |
| 6   | 最近错误与诊断              | Logs               | `level=~"50                                                                                  | 60" or status=~"5[0-9]{2}"`（兼容旧版 `info` 级 500，供排查线索） |

模板变量：`environment`（默认 `production`）、`release`（可选文本过滤）、`traceId`（可选文本过滤）。

---

## 6. L6 生产验收记录结构（ProductionAcceptanceRecord）

记录于 `specs/017-logging-platform/quickstart.md` §5（或后续独立运维记录），每条记录含字段：

| 字段          | 枚举 / 说明                                                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gateId`      | `L6-PRE`（前置核查）、`L6-DEPLOY`（上线）、`L6-CROSSCHECK`（首次对照）、`L6-RELEASE`（下一次真实发布）、`L6-CAPACITY`（24–72h 容量校准）、`L6-EXPIRY`（7 天到期清理）、`L6-ROLLBACK`（暂停/回退演练） |
| `status`      | `pending_authorization`（待授权）/ `pending_window`（待观察期/待下次发布）/ `passed` / `paused` / `blocked`                                                                                           |
| `evidenceRef` | 脱敏摘要、时间窗口、容器版本、实测数字（严禁粘贴密钥/真实邮箱/完整原始日志）                                                                                                                          |
| `verifiedAt`  | 实测日期时间（未执行留空）                                                                                                                                                                            |
| `notes`       | 缺失时段、重复/缺口计数或后续校准结论                                                                                                                                                                 |
