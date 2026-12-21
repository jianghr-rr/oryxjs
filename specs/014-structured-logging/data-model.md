# Data Model: 应用结构化日志与请求关联（L1 + L2）

**Feature**: `specs/014-structured-logging` | **Date**: 2026-12-19

> [!NOTE]
> 本批**不新增、不修改任何 PostgreSQL 表结构或 Prisma 迁移**。下列实体均为运行时内存数据结构、日志 JSON 行契约与校验策略。

---

## 1. RequestContext（异步请求上下文）

承载跨 `await` 与跨打包副本的请求关联标识（`packages/core/src/context/request-context.ts`）。存储实例通过 `globalThis[Symbol.for("oryxjs.core.requestContextStorage")]` 保证同进程唯一。

| 字段      | 类型                          | 必填 | 约束                                      |
| --------- | ----------------------------- | ---- | ----------------------------------------- |
| `traceId` | `string`                      | 是   | 已通过 TraceIdCandidate 校验或服务端 UUID |
| `profile` | `ProfileContext \| undefined` | 否   | 沿用现有定义；普通日志**不自动注入**      |
| `userId`  | `string \| undefined`         | 否   | 沿用现有定义；普通日志**不自动注入**      |

---

## 2. TraceIdCandidate（关联标识校验）

| 规则项   | 规范                                                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 选择顺序 | 1) 入站 `x-trace-id` → 2) 入站 `x-request-id` → 3) `randomUUID()`                                                                           |
| 预处理   | `trim()` 去除首尾空白                                                                                                                       |
| 合法正则 | `/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/`                                                                                                        |
| 拒绝条件 | 空值、超 64 字符、多值（逗号/空白）、控制字符、非 ASCII、或呈现明显凭据特征（如 `sk-...`、`ghp_...`、`gho_...`、`Bearer ...`、`Basic ...`） |
| 失败行为 | 静默跳过该候选，不回显、不写入日志，继续尝试次优候选或生成 UUID                                                                             |

---

## 3. StructuredLogEvent（普通应用日志 JSON 行）

生产模式下每条记录为单行 UTF-8 JSON（保留 Pino 原生元数据）。

| 字段       | 类型     | 必填             | 保护级     | 来源与约束                                                                                     |
| ---------- | -------- | ---------------- | ---------- | ---------------------------------------------------------------------------------------------- |
| `time`     | `number` | 是               | 框架       | Pino Unix 毫秒时间戳                                                                           |
| `level`    | `number` | 是               | 框架       | Pino 数字级别（`10/20/30/40/50/60`）                                                           |
| `pid`      | `number` | 是               | 框架       | Pino 进程号（pretty 模式隐藏）                                                                 |
| `hostname` | `string` | 是               | 框架       | Pino 主机名（pretty 模式隐藏）                                                                 |
| `name`     | `string` | 是               | 框架       | 进程日志名：Web 为 `oryxjs-web`，其他默认 `oryxjs`                                             |
| `module`   | `string` | 业务事件必填     | **受保护** | 固定小写模块标识（见 §4），禁拼动态文本                                                        |
| `event`    | `string` | 业务事件必填     | **受保护** | 固定小写 `snake_case` 事件名（见 §4），禁拼动态文本                                            |
| `msg`      | `string` | 是               | 脱敏       | 保留旧版固定说明文本；经脱敏与截断                                                             |
| `traceId`  | `string` | 上下文存在时必填 | **受保护** | 取自 `RequestContext`，业务对象不可覆盖；无上下文时省略（非空串）                              |
| `release`  | `string` | 预留可选         | **受保护** | 仅接受匹配 `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/` 的镜像标签；缺失/非法时省略，业务对象不可覆盖 |

---

## 4. LogEventCatalog（本批覆盖的事件字典）

| `module`                | `event`                   | 默认级别                         | 保留的兼容 `msg`                            | 允许附加字段                                                               |
| ----------------------- | ------------------------- | -------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------- |
| `http`                  | `http_request`            | 2xx/3xx=`30`、4xx=`40`、5xx=`50` | `"http_request"`                            | `method`, `path`, `status`, `durationMs`                                   |
| `http`                  | `http_request_failed`     | `aborted`=`40`、`exception`=`50` | `"http_request_failed"`                     | `method`, `path`, `reason`, `durationMs`, 可选 `status`, 可选 `err`        |
| `api`                   | `api_error`               | 4xx=`40`、5xx=`50`               | 沿用 `mapped.body.message`（脱敏）          | `status`, `code`（业务错误码，非 HTTP 数字）                               |
| `server`                | `server_started`          | `30`                             | `"server_started"`                          | `host`, `port`, `nodeEnv`（注：不再打印敏感 URL 参数）                     |
| `server`                | `server_stopping`         | `30`                             | `"server_stopping"`                         | `signal`                                                                   |
| `server`                | `server_stopped`          | `30`                             | `"server_stopped"`                          | `signal`                                                                   |
| `server`                | `server_shutdown_timeout` | `50`                             | `"server_shutdown_timeout"`                 | `signal`, `timeoutMs`                                                      |
| `server`                | `server_shutdown_failed`  | `50`                             | `"server_shutdown_failed"`                  | `signal`, `err`（安全摘要）                                                |
| `agent`                 | `bootstrap_file_missing`  | `40`                             | `"Missing bootstrap file"`                  | `file`（仅相对文件名，省略绝对路径）                                       |
| `workspace`             | `agent_load_failed`       | `50`                             | `"Failed to load AGENT.md, skipping agent"` | `err`（安全摘要，省略 `agentDir` 绝对路径）                                |
| `provider`              | `llm_audit_write_failed`  | `50`                             | `"Failed to record LLM call"`               | `provider`, `err`（安全摘要）                                              |
| `tool`                  | `tool_duplicate_ignored`  | `40`                             | `"Duplicate tool ignored"`                  | `source`, `existing`, `tool`                                               |
| `tool`                  | `mcp_server_unavailable`  | `40`                             | `"MCP server unavailable; skipping tools"`  | `server`, `reason`（已脱敏分类）                                           |
| `tool`                  | `mcp_close_failed`        | `40`                             | `"MCP server close failed or timed out"`    | `server`（仅配置名，非完整对象）                                           |
| `auth` _(专用隔离通道)_ | `magic_link_dev_preview`  | `30`                             | `"magic_link_dev_preview"`                  | 仅 `url`（**省略 `to`**）；仅限显式 `NODE_ENV === "development"` 且无 SMTP |

---

## 5. AccessOutcomeEvent 状态流转（单请求唯一终态）

```mermaid
stateDiagram-v2
    [*] --> InFlight: 进入 HTTP 入口，选定 traceId，记 startedAt
    InFlight --> Completed: Node finish 或无 res 时获得 Response
    InFlight --> Aborted: Node close 且尚未 finish
    InFlight --> Exception: 同步或异步抛错且尚未结束
    Completed --> [*]: 输出一次 http_request
    Aborted --> [*]: 输出一次 http_request_failed(reason="aborted")
    Exception --> [*]: 输出一次 http_request_failed(reason="exception")
```

- 单次布尔守卫 `completed` 保证三类终态严格互斥；任何后续信号或异常分支均为幂等空操作。
- `durationMs = Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100)`。

---

## 6. SafeErrorSummary（安全异常摘要）

```ts
export interface SafeErrorSummary {
  readonly type: string; // e.g. "OryxError" | "TypeError" | "Error" | "UnknownError"
  readonly code?: string; // 仅保留受控/短字符串错误码（如 "UNAUTHORIZED", "ECONNRESET"）
  readonly summary?: string; // 默认省略原始 message；仅允许已知安全摘要或脱敏截断后的受控文本
}
```

严禁输出原始 `stack`、`cause`、SQL 正文、HTTP 请求/响应对象或 SDK 配置。

---

## 7. RedactionPolicy（普通日志脱敏规则）

| 维度               | 策略                                                                                                                                                                                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 键名归一化         | 转小写并移除 `-`、`_` 与空白字符后匹配                                                                                                                                                                                                                                                                        |
| 敏感键特征         | 包含 `password`, `passwd`, `apikey`, `secret`, `authorization`, `cookie`, `setcookie`, `webhook`, `connectionstring`, `databaseurl`, `directurl`, `privatekey`, `accesstoken`, `refreshtoken`, `idtoken`, `authtoken`, `bearertoken`, `sessiontoken`, `csrftoken`, `bottoken`, `webtoken`, `xapikey`, `token` |
| 合法数值计数白名单 | 归一化键名精确匹配 `totaltokens`, `inputtokens`, `outputtokens`, `prompttokens`, `completiontokens`, `cachedtokens`, `tokencount`, `maxtokens` 且值为有限数字时**保留原数字**                                                                                                                                 |
| 占位符             | 敏感值 `[REDACTED]`、截断尾部 `[TRUNCATED]`、循环引用 `[CIRCULAR]`、超深对象 `[MAX_DEPTH]`、不可序列化 `[UNSERIALIZABLE]`、脱敏自故障 `[REDACTION_FAILED]`                                                                                                                                                    |
| 默认边界           | 最大递归深度 `6`、数组最多处理前 `50` 项、单字符串脱敏后最多 `2048` 字节（先脱敏再按 UTF-8 字符边界安全截断，复用 `redact-audit-payload.ts` 截断模式）                                                                                                                                                        |
| 不可变性           | 仅生成新对象/数组副本，绝不修改调用方入参                                                                                                                                                                                                                                                                     |

---

## 8. LoggerConfig（运行配置结构）

| 字段          | 来源                                                              | 默认                                | 校验                                                                                     |
| ------------- | ----------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `name`        | 调用方传入                                                        | `"oryxjs"`（Web 为 `"oryxjs-web"`） | 非空字符串                                                                               |
| `level`       | `options.level` → `process.env.LOG_LEVEL` → 默认                  | `"info"`（CLI 为 `"warn"`）         | `silent \| fatal \| error \| warn \| info \| debug \| trace`，非法值在 CLI 回退 `"warn"` |
| `pretty`      | `options.pretty` → `(NODE_ENV === "development" && !destination)` | 见左                                | 布尔                                                                                     |
| `release`     | `options.release`                                                 | 省略                                | 匹配 `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`，不合法则省略                                 |
| `destination` | `options.destination`                                             | 默认 stdout（CLI 传 `io.stderr`）   | Pino `DestinationStream`                                                                 |
