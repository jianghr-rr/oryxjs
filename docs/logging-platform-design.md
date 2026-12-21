# 腾讯云单机日志平台：Grafana、Loki 与 Alloy

> 2026-12-21 · 已完成[本地隔离演练](../specs/017-logging-platform/quickstart.md#l5-results)和[生产接入与首次对照](../specs/017-logging-platform/quickstart.md#5-l6-生产验收记录)。下一次生产换版、容量校准与过期清理仍待验证。

## 1. 目标与边界

排障时在浏览器选择时间范围，粘贴响应头中的 `x-trace-id`，看到访问记录及关联错误。上线新版本后，仍能查到保留期内已写入 Loki 的旧版本记录。日志服务停机时，Web 可以独立启动、发布、回滚，仍能使用 `docker logs` 查当前容器。

第一期只采集生产 Web 容器。CLI、数据库审计、其他容器、宝塔日志与本地开发预览不接入。不引入 Prometheus、Tempo、告警或外部云服务。通过日志计算的请求量与耗时用于排查，不能替代精确计量或审计。

## 2. 架构与部署位置

```mermaid
flowchart LR
    W[oryxjs · Pino JSON] -->|stdout / stderr| D[Docker 日志]
    D --> P[只读代理]
    P -->|仅选定容器| A[Alloy · 发现和过滤]
    A -->|批量写入| L[Loki · 单进程]
    L --> S[(持久卷 · 索引和日志块)]
    U[浏览器] -->|SSH 隧道| G[Grafana · Explore 和看板]
    G -->|LogQL| L
```

四个组件作为独立 Compose 项目 `oryxjs-logs` 运行。应用仍由现有流水线管理，无需加入日志网络或配置写入地址。非敏感配置位于仓库 `deploy/observability/`，单独同步到服务器 `/opt/oryxjs/observability/`。

| 配置文件 | 作用 | 持久化 |
| --- | --- | --- |
| `compose.yaml` | 固定四个镜像版本和摘要，定义专用网络、具名卷、重启策略、资源与自身日志轮转上限 | 卷名与项目名固定，独立于 Web 发布 |
| `config.alloy` | 发现容器、筛选、检查日志格式、写入 Loki | `--storage.path=/var/lib/alloy/data` 对应持久卷，保存读取位置 |
| `loki.yaml` | 单进程模式、本地磁盘、过期清理 | 将数据根目录、WAL、索引、日志块、Compactor 工作目录放在 `/loki` 持久卷 |
| `grafana/provisioning/`、`grafana/dashboards/` | 自动配置 Loki 数据源和看板，固定数据源 UID 为 `oryxjs-loki` | `/var/lib/grafana` 持久卷保存账户、偏好和其他状态 |

## 3. 与现有部署的衔接

[部署流水线](../.github/workflows/deploy.yml) 在云主机本地构建、删除旧 `oryxjs` 容器、以相同名称启动新容器，随后清理 `/opt/oryxjs/build/src`。因此配置不能依赖临时构建目录，采集不能绑定固定容器 ID。根目录 [docker-compose.yml](../docker-compose.yml) 用于本地和快速自托管，修改它不会自动改变线上 `docker run`。

[现有生产入口](../apps/web/server/start.mjs) 已输出 `http_request`、`http_request_failed` 等 Pino JSON，可先用脱敏样本验证平台；全站 ID 和新字段依赖应用设计落地。正式采集前先验收脱敏，避免把历史敏感输出永久扩散到查询平台。选择已运行新版的全新容器作为采集起点。

## 4. 谁能被采集、哪些字段能作为索引

Alloy 流程：

1. `discovery.docker` 通过 Docker Engine 发现容器，建议每 5 秒刷新；在发现器配置间隔。用 `discovery.relabel` 对 `__meta_docker_container_name` 做完整匹配 `^/oryxjs$`，再把筛选后的目标交给 `loki.source.docker`。同机其他应用和日志组件自身不得进入目标列表。
2. `loki.source.docker` 通过 Docker 日志 API 读取 stdout/stderr，沿用 Docker 时间戳。校验当前日志驱动支持读取，无需直接解析宿主机内部日志文件。
3. `loki.process` 使用 JSON 解析与过滤，仅接收约定的生产 Pino 记录；拒绝非 JSON、非目标进程、开发链接预览和不合规事件。检测丢弃量，不将原文打印到 Alloy 自身日志。仅解析字段不会改变原文，不能把解析当作脱敏。若要删除字段，须重建允许输出的 JSON 行。
4. `loki.write` 批量发往 `http://loki:3100/loki/api/v1/push`。Grafana 数据源使用 `http://loki:3100`，由容器网络解析主机名。

| 存放位置 | 字段 | 理由 |
| --- | --- | --- |
| Loki 流标签 | `service_name="oryxjs-web"`、`environment="production"` | 取值很少，先缩小查询范围。检查最终标签，去掉自动附带的容器 ID、实例名等动态维度。 |
| JSON 正文 | `traceId`、`event`、`module`、`level`、`path`、`method`、`status`、`durationMs`、`code`、`msg` | 按需解析。每个请求一个 traceId，建成流标签会制造大量小日志流。 |
| 禁止采集 | 原始 Cookie、Authorization、登录链接、用户邮箱、原始会话 ID、提示词、模型输出和工具载荷 | 应用源头控制，遵循[脱敏设计](structured-logging-design.md#7-脱敏异常和审计边界)。 |

按[日志落地顺序](structured-logging-design.md#11-日志落地顺序)的 L4，发布与回滚均传入实际镜像版本作为正文 `release`。旧日志缺少该字段时，仅能用发布时间和 `server_started` 估算范围，不能据此推断精确版本。

## 5. 存储、轮转与故障边界

- **Docker**：建议在生产创建容器和手动回滚命令中统一使用可读取的 `json-file` 驱动，起步参数 `max-size=20m`、`max-file=5`。这给单容器约 100 MB 的本地轮转空间，实际可补读时长取决于写入速率。更改仅对新建容器生效。
- **Alloy**：保留组件名称与持久路径。新实例被发现时，Docker 仍保留的先前输出可以补读。读取位置不是写入确认；Loki 不可用、重试耗尽、容器过早删除、日志轮转或重启都可能造成缺口或重复。不要承诺无损或严格一次投递。发布前若要保留末尾日志，应先确认采集正常，并评估将强制删除改为优雅停止、留出采集时间再删除。
- **Loki**：单实例、单副本，TSDB、schema v13、filesystem、索引周期 `24h`，起始日期覆盖最早要接收的 UTC 日期。建议起步保留 7 天：设置 `limits_config.retention_period=168h`，并配置 `compactor.retention_enabled=true`、`compactor.delete_request_store=filesystem` 和持久化工作目录。清理是异步的，保留期不是磁盘硬上限。已入库日志可跨应用换容器和日志服务重启保留，单机磁盘损坏或删卷后不可恢复。
- **容量**：先记录主机日常及 Web 构建期间的 `free -h`、`df -h`、`docker stats --no-stream`，测量 24–72 小时实际增量。可用空间预算应覆盖日均增量 × 天数、峰值写入、WAL、压缩临时空间、Docker 轮转和镜像构建。资源不足时优先缩短保留期或将 Loki 迁出，避免影响 Web。

## 6. Grafana 使用方式

仅将 Grafana 映射为宿主机 `127.0.0.1:3030 → 容器 3000`。在个人电脑运行下列示例（将 `tencent` 替换为自己的 SSH 别名），浏览器打开 `http://127.0.0.1:3030`，登录后进入 **Explore → Loki → 最近 15 分钟**。

```sh
ssh -N -L 127.0.0.1:3030:127.0.0.1:3030 tencent
```

**按请求查看**：把下方示例 ID 换成开发者工具或控制台「接口探测」里的实际响应 ID。先做文本过滤减少解析量，再精确匹配字段。

```logql
{service_name="oryxjs-web", environment="production"} |= "demo-me-01"
  | json | __error__="" | traceId="demo-me-01"
```

**按版本查看**：把示例值替换为实际发布或回滚的镜像标签。L4 之前没有 release 字段的日志不会命中。

```logql
{service_name="oryxjs-web", environment="production"}
  | json | __error__="" | release="sha-a1b2c3d"
```

**错误与 5xx**：兼容旧版 info 级别的 500。此查询用于找线索，可能同时命中诊断行与访问行。

```logql
{service_name="oryxjs-web", environment="production"}
  | json | level=~"50|60" or status=~"5[0-9]{2}" | __error__=""
```

**超过 1 秒的请求**：旧版可按 msg 过滤，新增 event 后优先按 event 查询。

```logql
{service_name="oryxjs-web", environment="production"}
  | json | event="http_request" or msg="http_request"
  | durationMs > 1000 | __error__=""
```

**按分钟统计 5xx 响应数**：只数返回 HTTP 状态的访问行，不把 `api_error` 计入。未处理异常与中断单独看 `http_request_failed`。

```logql
sum(count_over_time({service_name="oryxjs-web", environment="production"}
  | json | event="http_request" or msg="http_request"
  | status=~"5[0-9]{2}" | __error__="" [1m]))
```

首屏看板建议放请求量、5xx 数、失败或中断数、P95 耗时、慢请求列表和最近错误。延迟使用 `durationMs` 做 `unwrap`，过滤解析错误后计算分位数。默认将探活和静态资源与业务接口分开。显示数据为空时，先排查时间范围、LOG_LEVEL、采集目标和写入错误。

## 7. 访问控制

- Grafana 关闭匿名访问和自助注册，管理员初始凭据从服务器受限文件注入，不写入仓库；日常排查使用只读账户。Loki 和 Alloy 管理端口不映射到宿主机或公网。单租户 Loki 没有内置访问认证，须隔离在专用网络。
- Docker socket 即使标记 `:ro` 也不能限制 Docker API 的写操作。首选仅开放发现和读取日志所需接口的受限代理或宿主机授权策略；容器名筛选是采集范围，不是权限隔离。同机多应用需核实访问边界，无法满足时先不接入原始 socket。
- Web 和日志栈分开管理。停用时保留卷，避免 `down -v`；Grafana 宕机只影响查阅，Alloy 或 Loki 宕机影响新日志可查性。日志盘写满仍可能影响同机业务，需预留构建空间和容量告警渠道。

## 8. 设计取舍

沿用[腾讯云单机部署](Deployment.md)和现有 stdout。应用不引入 Loki SDK，不同步等待日志网络写入。先用 Explore 跑通排查流程，再加看板。保留现有 Docker 命令作为本地排障入口。此前腾讯云部署设计将监控栈排除在首期之外，本方案是独立的后续选项。

## 9. 主机核对

初次部署已核对：可用内存和磁盘、Docker 日志驱动、端口 3030 占用、Docker API 授权方案、四个镜像的固定版本及兼容性。它们影响实际部署；7 天保留期需按实测日志量复核。

## 10. 交付与验收计划

对应[日志落地顺序](structured-logging-design.md#11-日志落地顺序)的 L4–L6。下列步骤先在隔离环境演练，再按 L6 接入生产。首次查到日志、跨发布查询、保留期届满后的清理分别记录验收结果。

1. **离线准备**：固定镜像，检查 Compose、Alloy 和 Loki 配置；用脱敏样本检查目标过滤、LogQL、时间戳及最终写入内容。禁止采集开发预览链接。
2. **独立部署**：配置服务器目录、受限采集权限、卷及初始账号。后续文件就绪后，在该目录执行 `docker compose -p oryxjs-logs -f compose.yaml up -d`。核对 Loki 就绪、Grafana 数据源可用、Alloy 只发现目标容器。
3. **真实查询**：发起带唯一 ID 的 ping 和未登录 me 请求，分别查 200、401。交叉核对 Docker 原始行与 Grafana 时间范围。替换应用容器后，检查旧 ID 仍可查，新 ID 能自动出现。
4. **故障恢复**：在隔离环境重启三个日志服务，验证历史、账户和读取位置；模拟采集中断，记录补读、丢失和重复情况。确认 Web 独立可用。达到保留期后检查过期删除和磁盘回收。

实际配置见 [deploy/observability](../deploy/observability/)，服务器参数和验收状态见 [L6 记录](../specs/017-logging-platform/quickstart.md#5-l6-生产验收记录)。

### 官方参考

[Docker 发现](https://grafana.com/docs/alloy/latest/reference/components/discovery/discovery.docker/) · [Docker 日志源和读取位置](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.source.docker/) · [Alloy 处理阶段](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.process/) · [Loki 保留策略](https://grafana.com/docs/loki/latest/operations/storage/retention/) · [LogQL](https://grafana.com/docs/loki/latest/query/log_queries/)
