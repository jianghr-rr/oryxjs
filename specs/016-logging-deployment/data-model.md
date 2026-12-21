# Data Model & Configuration Structures: Web 发布、日志轮转与版本关联（L4）

**Feature**: [`specs/016-logging-deployment/spec.md`](spec.md)\
**Note**: 本批**无数据库表结构或 Prisma 迁移变更**。本文档定义构建元数据、容器运行日志参数、生命周期事件字段及 CI 失败安全诊断记录的逻辑结构与校验规则。

## 1. ReleaseMetadata（镜像构建与运行版本元数据）

| 字段                                            | 来源                                                                          | 格式 / 校验规则                                              | 缺失或非法处理                                             |
| ----------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------- |
| `APP_RELEASE`（Dockerfile build-arg）           | `deploy.yml` 计算的 `sha-${GITHUB_SHA::7}`（本地默认为空 `""`）               | 仅构建期传入 `runner` 阶段                                   | 默认为空串                                                 |
| `ORYX_RELEASE`（容器 `ENV`）                    | `Dockerfile` `ENV ORYX_RELEASE=${APP_RELEASE}`                                | 禁止写入共享 `/opt/oryxjs/.env` 或 `docker run -e`           | 早于 L4 的旧镜像缺失该变量                                 |
| `org.opencontainers.image.version`（OCI Label） | `Dockerfile` `LABEL`                                                          | 与 `APP_RELEASE` 一致，供 `docker inspect` 离线核对          | 本地无参数构建为空串                                       |
| `release`（日志正文受保护字段）                 | `apps/web/server/start.mjs` 调 `validateReleaseTag(process.env.ORYX_RELEASE)` | `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`（复用 `@oryxjs/core`） | 省略字段，不抛错、不写空串、不影响启动；业务调用点不可覆盖 |

## 2. ContainerRuntimeLoggingConfig（生产与回滚统一容器参数）

| 参数                 | 值（建议基线）                  | 约束与边界                                                                                                            |
| -------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `containerName`      | `oryxjs`                        | 与现有生产容器名一致                                                                                                  |
| `stopTimeoutSeconds` | `15`                            | 高于应用 `SHUTDOWN_TIMEOUT_MS`（10s），留 5s 缓冲；同时用于 `docker stop --time 15` 与 `docker run --stop-timeout 15` |
| `logDriver`          | `json-file`                     | 可被 `docker logs` 与后续 L5/L6 Alloy 读取                                                                            |
| `logOpt.maxSize`     | `20m`                           | 单文件轮转上限建议值（非固定保留天数）                                                                                |
| `logOpt.maxFile`     | `5`                             | 保留分片数上限建议值（单容器总计约 100 MB；受宿主机 `daemon.json` 实际策略约束）                                      |
| `portBinding`        | `127.0.0.1:3020:3000`           | 仅绑定回环地址，严禁暴露公网                                                                                          |
| `volumeMount`        | `/opt/oryxjs/data:/app/.oryxjs` | 保持原持久化挂载不变                                                                                                  |
| `envFile`            | `/opt/oryxjs/.env`              | 严禁包含 `DIRECT_URL`、`ORYX_DIRECT_URL`、`ORYX_RELEASE`、`APP_RELEASE`                                               |
| `restartPolicy`      | `unless-stopped`                | 保持原重启策略不变                                                                                                    |

## 3. ShutdownLifecycleEvents（容器替换期间应用日志状态机）

```text
running (server_started, release=A)
  ──[SIGTERM from `docker stop --time 15`]──► stopping (server_stopping, signal="SIGTERM", release=A)
  ──[server.close() + disconnectDb() <= 10s]──► stopped (server_stopped, signal="SIGTERM", release=A) ──► exit(0) ──► `docker rm`
  ──[exceeds 10s]──► timeout (server_shutdown_timeout, signal="SIGTERM", timeoutMs=10000, release=A) ──► exit(1) ──► `docker rm`
  ──[close/disconnect throws]──► failed (server_shutdown_failed, signal="SIGTERM", err={type,code?}, release=A) ──► exit(1) ──► `docker rm`
```

说明：以上 5 类生命周期事件名已由 L2 在 `apps/web/server/start.mjs` 落位；L4 仅通过注入 `release` 与 15s 优雅停机确保这些事件携带实际版本且有充足时间完整写出。

## 4. SafeCiDiagnosticRecord & CiDiagnosticSummary（CI 失败输出结构）

由 `.github/scripts/filter-ci-logs.jq` 从最多 200 行容器原始日志逐行转换：

### 4.1 合法 JSON 行投影（仅保留白名单字段）

| 字段         | 允许类型 | 额外约束                                                                                                                              |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `time`       | number   | 原样保留                                                                                                                              |
| `level`      | number   | 原样保留（Pino 数字级别）                                                                                                             |
| `name`       | string   | 仅允许 `^[A-Za-z0-9._-]{1,64}$`                                                                                                       |
| `module`     | string   | 仅允许 `^[a-z][a-z0-9_]{0,63}$`                                                                                                       |
| `event`      | string   | 仅允许 `^[a-z][a-z0-9_]{0,63}$`                                                                                                       |
| `release`    | string   | 仅允许 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`                                                                                            |
| `traceId`    | string   | 与 Web 相同：`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`，拒绝凭据前缀（`sk-`、`gh[pousr]_`、Bearer、Basic，忽略大小写）                       |
| `method`     | string   | 仅允许 `^[A-Z]{1,16}$`                                                                                                                |
| `path`       | string   | 仅允许 Web 的 `normalizeHttpPath` 输出值，包括 `/api/auth/*`、`/assets/*`、`<unmatched>`，丢弃未经归一化的动态路径                    |
| `status`     | number   | `100..599` 整数                                                                                                                       |
| `durationMs` | number   | 非负有限数                                                                                                                            |
| `code`       | string   | 仅允许 `^[A-Za-z0-9_.-]{1,64}$`                                                                                                       |
| `signal`     | string   | 仅允许 `^[A-Z0-9]{1,16}$`                                                                                                             |
| `timeoutMs`  | number   | 非负有限数                                                                                                                            |
| `host`       | string   | 仅允许 `^[A-Za-z0-9.:-]{1,64}$`（避免 URL/凭据）                                                                                      |
| `port`       | number   | `1..65535`                                                                                                                            |
| `nodeEnv`    | string   | 仅允许 `^[a-z_]{1,32}$`                                                                                                               |
| `reason`     | string   | 仅允许 `^[a-z][a-z0-9_]{0,63}$`                                                                                                       |
| `err`        | object   | 仅投影 `{ type, code? }`，丢弃 `summary`、`message`、`stack`、`cause` 等全部其他字段；`type`/`code` 均须符合 `^[A-Za-z0-9_.-]{1,64}$` |
| `msg`        | string   | **仅当**符合固定事件名 `^[a-z][a-z0-9_]{0,63}$` 时保留；自由文本一律省略，避免泄漏                                                    |

> 其余任何字段（如 `url`、`email`、`to`、`authorization`、`cookie`、`token`、`password`、`databaseUrl`、嵌套业务对象等）在白名单投影时**一律丢弃**。

### 4.2 非 JSON / 异常行省略汇总（结尾固定输出一条）

```json
{
  "diagnostic": "ci_log_filter_summary",
  "totalLines": 200,
  "emittedLines": 194,
  "omittedLines": 6,
  "reason": "non_json_or_unparseable"
}
```

- 当 `omittedLines == 0` 时也可输出汇总（`reason: "none"`）以便审计确认过滤脚本确实执行过。
- 若 `jq` 自身不可用或返回非 0 退出码（fail-closed）：不输出任何容器原始行，改为输出固定提示 `{"diagnostic":"ci_log_filter_summary","omittedLines":"all","reason":"filter_unavailable_or_failed"}`。

## 5. 日志生命周期边界

- 当前容器 `json-file` 日志仅存在于当前容器生命周期内，且受 `max-size × max-file` 滚动覆盖。
- 容器经 `docker rm` 删除后，未提前导出（如 `docker logs oryxjs > backup.log`）的记录不可从当前容器入口恢复。
- 本批不承诺跨版本历史留存（由后续 L5/L6 集中平台承担）。
