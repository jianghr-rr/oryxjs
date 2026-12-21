# Contract: 独立日志平台部署、采集、存储与查询契约（L5 + L6）

**Feature**: [`specs/017-logging-platform/spec.md`](../spec.md)\
**Scope**: 运维与可观测性内部契约。**零改动**：Web HTTP API、认证行为、CLI、`@oryxjs/core` 日志内核、数据库 Schema、`Dockerfile`、`docker-compose.yml` 与 `.github/workflows/deploy.yml`。

---

## 1. 目录与文件契约（`deploy/observability/`）

```text
deploy/observability/
├── .env.example                            # 非敏感参数占位模板（严禁真实口令）
├── compose.yaml                            # 独立项目 oryxjs-logs 四服务编排（socket-proxy / alloy / loki / grafana）
├── config.alloy                            # Docker 发现、精确筛选、Option B 过滤与 Loki 写入
├── loki.yaml                               # 单进程 TSDB v13 + filesystem + Compactor 168h（建议值）
└── grafana/
    ├── provisioning/
    │   ├── datasources/
    │   │   └── loki.yaml                   # 固定 UID: oryxjs-loki, url: http://loki:3100, editable: false
    │   └── dashboards/
    │       └── dashboards.yaml             # 自动加载 /etc/grafana/dashboards（只读目录）
    └── dashboards/
        └── oryxjs-web-logs.json            # 6 面板最小只读运维看板（Q3 Option A）
```

同步路径（仅 L6 获授权后执行）：独立同步至 `/opt/oryxjs/observability/`，不依赖 `/opt/oryxjs/build/src`。

---

## 2. 网络、端口与镜像锁定契约（`compose.yaml`）

1. **四个服务与镜像锁定**：
   - `socket-proxy`：`tecnativa/docker-socket-proxy:<pinned-tag>@sha256:<verified-digest>`
   - `alloy`：`grafana/alloy:v1.22.x@sha256:<verified-digest>`（**硬约束：`>= v1.21.0`**，规避 HTTP proxy 60s 日志流断开缺陷）
   - `loki`：`grafana/loki:3.7.x@sha256:<verified-digest>`
   - `grafana`：`grafana/grafana:13.4.x@sha256:<verified-digest>`（禁止 Grafana 11）
   - _注：上述 `<verified-digest>` 必须在 L5 实施阶段通过注册表实测解析后写入，严禁虚构。_
2. **网络隔离**：
   - `socket-internal`（`internal: true`）：仅 `socket-proxy` 与 `alloy` 加入。
   - `logs-internal`（`internal: true`）：`alloy`、`loki`、`grafana` 加入。
   - `grafana-access`（bridge）：仅 `grafana` 加入，用于宿主机回环映射。
3. **端口映射（硬门禁）**：
   - `socket-proxy`：**零 `ports:`**
   - `alloy`：**零 `ports:`**（管理端口 `12345` 仅内部调试）
   - `loki`：**零 `ports:`**（API 端口 `3100` 仅 `logs-internal` 可达）
   - `grafana`：唯一端口映射 `"127.0.0.1:${GRAFANA_PORT:-3030}:3000"`（**硬编码 `127.0.0.1`**，不提供 `GRAFANA_BIND_HOST` 覆盖入口，彻底消除 `0.0.0.0` 误配面）。
4. **运行与卷隔离约束**：
   - 顶层 `volumes:`（`alloy_data`、`loki_data`、`grafana_data`）**严禁硬编码固定 `name:`**，强制随 Compose 项目名（`${COMPOSE_PROJECT_NAME}`）自动隔离，防止演练清理 `down -v` 误删生产卷。
   - `GF_SECURITY_ADMIN_PASSWORD` 必须采用 fail-closed 语法 `${GRAFANA_ADMIN_PASSWORD:?GRAFANA_ADMIN_PASSWORD is required}`，缺失时拒绝启动（杜绝静默回退 `admin/admin`）。
   - 全部服务配置 `restart: unless-stopped`、自身 `json-file` 轮转上限（建议 `max-size=10m`、`max-file=3`）与起步资源限制（`mem_limit` / `cpus` 建议值，L6 实机校准）。
   - 不写已废弃的 `version:` 字段，兼容 `docker compose`（V2 插件）与 `docker-compose`（V2 独立二进制）。
   - 生产停机手册严禁默认执行 `down -v`。

---

## 3. Docker Socket Proxy 最小 API 白名单契约

- 仅 `socket-proxy` 挂载 `/var/run/docker.sock:/var/run/docker.sock:ro`；**`alloy` 绝不挂载 `/var/run/docker.sock`**。
- 环境变量白名单：
  - 允许：`CONTAINERS=1`、`EVENTS=1`、`INFO=1`、`NETWORKS=1`
  - 显式禁用：`POST=0`、`ALLOW_START=0`、`ALLOW_STOP=0`、`ALLOW_RESTARTS=0`、`EXEC=0`、`BUILD=0`、`COMMIT=0`、`CONFIGS=0`、`IMAGES=0`、`NODES=0`、`PLUGINS=0`、`SECRETS=0`、`SERVICES=0`、`SWARM=0`、`SYSTEM=0`、`TASKS=0`、`VOLUMES=0`、`AUTH=0`、`DISTRIBUTION=0`
- **残余风险边界**：`CONTAINERS=1` 仍允许代理返回容器 inspect 详情（含环境元数据），`NETWORKS=1` 允许读取宿主机网络元数据；因此代理仅置于 `socket-internal` 内部网络且零对外端口，**Alloy 配置严禁读取或输出容器环境变量元数据**，L6 须复核同机多应用隔离边界。
- **验收断言**：对代理发起 `GET /containers/json`、`GET /networks` 与 `GET /containers/<id>/logs` 返回 `200`；发起 `POST /containers/create`、`POST /containers/<id>/exec`、`POST /containers/<id>/stop`、`DELETE /containers/<id>` 与 `GET /secrets` 均返回 HTTP `403`。

---

## 4. Alloy 采集与过滤契约（`config.alloy`）

- **目标筛选**：`discovery.relabel` 对 `__meta_docker_container_name` 使用 `action = "keep"` 与 `regex = "^/" + sys.env("TARGET_CONTAINER_NAME") + "$"`（生产默认 `^/oryxjs$`；`TARGET_CONTAINER_NAME` 必须为非空字面容器名且不含正则元字符，缺失时 fail-closed 不放宽匹配）。
- **静态低基数标签**：仅允许 `service_name = "oryxjs-web"`、`environment = sys.env("LOG_ENVIRONMENT")`；严禁把容器 ID、容器名、`traceId`、`release`、`event`、`level`、`path`、`status` 设为流标签。
- **处理流水线（Q2 Option B）**：
  1. `stage.json` 提取 `name`、`event`、`module`，`drop_malformed = true`（`drop_counter_reason = "malformed_json"`）。
  2. `stage.template` 计算 `proc_check = '{{ if eq .name "oryxjs-web" }}ok{{ else }}drop{{ end }}'` + `stage.drop { source = "proc_check"; value = "drop"; drop_counter_reason = "non_target_process" }`。
  3. `stage.drop { source = "event"; value = "magic_link_dev_preview"; drop_counter_reason = "blocked_dev_preview" }`。
  4. 合规记录原样保留 JSON 正文写入 `http://loki:3100/loki/api/v1/push`。
- **禁止事项**：不打印丢弃原文到 Alloy 日志；不开启 `debug` 日志采集调试正文。
- **位置持久化**：Alloy 启动参数包含 `--storage.path=/var/lib/alloy/data`，映射至具名卷 `alloy_data`。

---

## 5. Loki 存储与清理契约（`loki.yaml`）

- `auth_enabled: false`（由内部网络隔离保障）。
- `schema_config`：`from: 2026-01-01`、`store: tsdb`、`object_store: filesystem`、`schema: v13`、`index.prefix: index_`、`index.period: 24h`（建议值）。
- `limits_config`：`retention_period: 168h`（7 天起步建议值）、`reject_old_samples_max_age: 168h`、`allow_structured_metadata: false`。
- `compactor`：`working_directory: /loki/compactor`、`retention_enabled: true`、`retention_delete_delay: 2h`、`delete_request_store: filesystem`。
- 健康就绪：`http://loki:3100/ready`（仅内部网络检查）。

---

## 6. Grafana 数据源、安全与核心 LogQL 契约

- 数据源：固定 `uid: oryxjs-loki`，`url: http://loki:3100`，`isDefault: true`，`editable: false`。
- 访问控制：`GF_AUTH_ANONYMOUS_ENABLED=false`、`GF_USERS_ALLOW_SIGN_UP=false`、`GF_USERS_VIEWERS_CAN_EDIT=false`、`GF_ANALYTICS_REPORTING_ENABLED=false`、`GF_ANALYTICS_CHECK_FOR_UPDATES=false`；管理员口令仅由外部 `.env` 注入。
- 核心查询契约（详见 [logging-platform-design.md §6](../../../docs/logging-platform-design.md#6-grafana-使用方式)；**L5 隔离演练时将 `environment="production"` 替换为 `environment="rehearsal"`**）：
  - **按 `traceId`**：`{service_name="oryxjs-web", environment="production"} |= "<id>" | json | __error__="" | traceId="<id>"`
  - **按 `release`**：`{service_name="oryxjs-web", environment="production"} | json | __error__="" | release="<sha-tag>"`
  - **错误与 5xx 线索（兼容旧版 info 级 500）**：`{service_name="oryxjs-web", environment="production"} | json | level=~"50|60" or status=~"5[0-9]{2}" | __error__=""`
  - **慢请求（>= 1s，排除探活与资源）**：`{service_name="oryxjs-web", environment="production"} | json | event="http_request" or msg="http_request" | durationMs > 1000 | path != "/health" | path != "/assets/*" | __error__=""`
  - **按分钟 5xx 响应数（仅访问事件）**：`sum(count_over_time({service_name="oryxjs-web", environment="production"} | json | event="http_request" or msg="http_request" | status=~"5[0-9]{2}" | __error__="" [1m]))`
  - **异常与中断**：`{service_name="oryxjs-web", environment="production"} | json | event="http_request_failed" | __error__=""`
  - **P95 延迟（ms，排除探活/资源）**：`quantile_over_time(0.95, {service_name="oryxjs-web", environment="production"} | json | event="http_request" or msg="http_request" | path != "/health" | path != "/assets/*" | __error__="" | unwrap durationMs | __error__="" [5m]) by ()`

---

## 7. 暂停采集与回退契约（L6）

当出现主机资源不足、采集异常、或 Web 需回滚到**未通过源头脱敏验收的旧版本**时：

1. 仅停止采集与代理容器（`docker compose -p oryxjs-logs -f compose.yaml stop alloy socket-proxy`），**保留 `loki`、`grafana` 及全部具名卷（禁止 `down -v`）**，Web 服务不受影响继续运行与提供本地 `docker logs`。
2. 记录暂停起止时间与可能缺失时段。
3. 恢复前确认：(a) 目标 Web 版本已通过源头脱敏验收；(b) 若暂停期间发生过未脱敏输出，确认不会将其补读入 Loki（必要时先核查轮转位置与容器起始时间，仅在合规新容器启动后恢复采集）。
