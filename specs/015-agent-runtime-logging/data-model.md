# Data Model: Agent 运行日志与 CLI 排查（L3）

**Feature**: `specs/015-agent-runtime-logging` | **Date**: 2026-12-21\
**Spec**: [`spec.md`](./spec.md) | **Plan**: [`plan.md`](./plan.md)

> **数据库变更说明**：本模型**仅描述内存运行上下文、受控日志事件结构与状态转移**，**不新增或修改任何 PostgreSQL 表、列或 Prisma 迁移**。既有 `llm_calls` 与 `tool_invocations` 均无 `run_id`，`llm_calls` 也无 `llm_call_id`（见 `packages/storage/prisma/schema.prisma`）。

---

## 1. 内存运行上下文实体（`AsyncLocalStorage`）

### 1.1 `AgentRunCounters`（每次运行独享，跨 `await` 隔离）

| 字段           | 类型     | 初始值 | 更新点（仅实际执行点，与 `LOG_LEVEL` 无关）                                                                                       |
| -------------- | -------- | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `iterations`   | `number` | `0`    | 每次进入 ReAct 循环轮次时加 1（未进入循环保持 `0`）                                                                               |
| `modelCalls`   | `number` | `0`    | 每次 `ProviderService` 通过适配器存在性检查、实际准备进入适配器时加 1                                                             |
| `toolCalls`    | `number` | `0`    | 每次 `ToolExecutor.execute()` 收到调度请求时加 1（含被拒绝的请求；批次校验失败未调度不加 1）                                      |
| `toolFailures` | `number` | `0`    | 每次工具返回失败、`unauthorized` / `invalid_args` / `unavailable` / `sandbox_denied` / 执行抛错时加 1（审计写入失败不改变此计数） |

### 1.2 `AgentRunContext`（挂载于 `RequestContext.agentRun`）

| 字段         | 类型                                | 投影至日志？                   | 规则                                                         |
| ------------ | ----------------------------------- | ------------------------------ | ------------------------------------------------------------ |
| `runId`      | `string` (UUID)                     | 是（受保护）                   | 进入 `AgentService.process()` 时由服务端生成；不接受外部指定 |
| `agentName`  | `string`                            | 是（受保护）                   | 已校验的 `profile.name`                                      |
| `channel`    | `"cli" \| "web" \| "scheduler"`     | 是（受保护）                   | 实际接入渠道                                                 |
| `storeMode`  | `"postgres" \| "memory"` (optional) | 是（受保护，有值时）           | 由装配层注入；未知时省略                                     |
| `iteration`  | `number` (optional)                 | 是（受保护，有值时）           | 仅在轮次作用域内存在（从 `1` 开始）                          |
| `llmCallId`  | `string` (UUID, optional)           | 是（受保护，有值时）           | 仅在单次模型调用与对应审计作用域内存在；**非数据库主键**     |
| `toolIndex`  | `number` (optional)                 | 是（受保护，有值时）           | 仅在单次工具调度与对应审计作用域内存在（每轮从 `1` 开始）    |
| `toolCallId` | `string` (optional)                 | 仅由事件显式携带（经安全校验） | 若不符合 `isValidToolCallId` 则省略，不改写业务原始 ID       |
| `counters`   | `AgentRunCounters`                  | 否（仅在终态事件投影汇总）     | 内部状态对象，严禁整体序列化到日志                           |

> **保护与省略规则**：`traceId`、`release`、`runId`、`agentName`、`channel`、`storeMode`、`iteration`、`llmCallId`、`toolIndex` 均列入 `logger.ts` 的 `PROTECTED_CONTEXT_KEYS`，业务调用方附加对象无法覆盖；无 `agentRun` 上下文时全部省略。

### 1.3 `AgentRunFailureMeta`（模块级 `WeakMap<object, AgentRunFailureMeta>`）

| 字段     | 类型            | 枚举值                                                                                                                                               |
| -------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stage`  | `AgentRunStage` | `"input"` \| `"session_load"` \| `"prompt"` \| `"model"` \| `"model_audit"` \| `"tool_validation"` \| `"tool"` \| `"tool_audit"` \| `"session_save"` |
| `reason` | `string`        | 受控固定标识（见第 3 节），未知一律为 `"unknown"`                                                                                                    |

---

## 2. 事件结构（通用信封 + 专用字段）

所有事件复用 L1 公共字段（`time`、`level`、`name`、`pid`、`hostname`、`module`、`event`、`msg`、`traceId`、可选 `release`），并按作用域附加第 1.2 节的投影字段：

| `module`   | `event`                     | 默认级别                     | 专属允许字段                                                                                                                         |
| ---------- | --------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `agent`    | `agent_run_started`         | `info`                       | `maxIterations`                                                                                                                      |
| `agent`    | `agent_session_loaded`      | `debug`                      | `durationMs`                                                                                                                         |
| `agent`    | `agent_session_load_failed` | `error`                      | `durationMs`, `reason`, `err`（安全摘要）                                                                                            |
| `agent`    | `agent_session_saved`       | `debug`                      | `durationMs`                                                                                                                         |
| `agent`    | `agent_session_save_failed` | `error`                      | `durationMs`, `reason`, `err`（安全摘要）                                                                                            |
| `agent`    | `agent_iteration_started`   | `debug`                      | （携带作用域 `iteration`）                                                                                                           |
| `agent`    | `agent_context_loaded`      | `debug`                      | `durationMs`, `toolCount`                                                                                                            |
| `agent`    | `agent_tool_calls_rejected` | `error`                      | `reason` (`missing_id` \| `missing_name` \| `duplicate_id`), `toolCallCount`                                                         |
| `provider` | `llm_call_started`          | `debug`                      | `provider`, `model`, `timeoutMs`                                                                                                     |
| `provider` | `llm_call_completed`        | `info`                       | `provider`, `model`, `durationMs`, `finishReason`, `toolCallCount`, `inputTokens`, `outputTokens`, `totalTokens`（`number \| null`） |
| `provider` | `llm_call_failed`           | `error`（取消为 `warn`）     | `provider`, `model`, `durationMs`, `reason`, `err`（安全摘要）                                                                       |
| `provider` | `llm_audit_write_failed`    | `error`                      | `provider`, `model`, `callOutcome` (`succeeded` \| `failed`), `err`（安全摘要）                                                      |
| `tool`     | `tool_call_started`         | `debug`                      | `tool`, `source?` (`builtin` \| `mcp`), `toolCallId?`                                                                                |
| `tool`     | `tool_call_completed`       | `info`                       | `tool`, `source?`, `toolCallId?`, `durationMs`                                                                                       |
| `tool`     | `tool_call_failed`          | `warn`（执行异常为 `error`） | `tool`, `source?`, `toolCallId?`, `durationMs`, `reason`, `retryable?`                                                               |
| `tool`     | `tool_audit_write_failed`   | `error`                      | `tool`, `source?`, `toolCallId?`, `callOutcome` (`succeeded` \| `failed`), `err`（安全摘要）                                         |
| `agent`    | `agent_run_completed`       | `info`（达到上限 `warn`）    | `stopReason` (`completed` \| `max_iterations_reached`), `durationMs`, `iterations`, `modelCalls`, `toolCalls`, `toolFailures`        |
| `agent`    | `agent_run_failed`          | `error`                      | `stage`, `reason`, `durationMs`, `iterations`, `modelCalls`, `toolCalls`, `toolFailures`                                             |
| `agent`    | `agent_run_cancelled`       | `warn`                       | `durationMs`, `iterations`, `modelCalls`, `toolCalls`, `toolFailures`                                                                |

> **严禁出现字段**：`message`、`reply`、`prompt`、`systemPrompt`、`reasoningContent`、`messages`、`args`、`argsRedacted`、`content`、`result`、`resultRedacted`、`command`、`path`、`cwd`、`url`、`env`、`headers`、`apiKey`、`sessionId`（含 `userId`）、`userId`、`workspaceRoot`、`stack`、`cause`。

---

## 3. 校验规则与受控枚举

| 对象                                           | 校验规则                                                                                                                | 不合格处理                                                |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `traceId`                                      | 复用 `isValidTraceId`（`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` 且排除凭据前缀）                                              | 跳过不回显，新建 UUID                                     |
| `toolCallId`                                   | `^[A-Za-z0-9_-]{1,128}$` 且排除凭据前缀（`sk-`、`gh[pousr]_`、`bearer`、`basic`）                                       | 日志省略 `toolCallId`，保留 `toolIndex`；业务侧原始值不变 |
| `tool`（工具名）                               | 若在 `profile.tools` 中且已注册（或经 `getAllowedTool` 验证），使用该名称；否则输出 `"unknown"`                         | 防止异常模型幻觉工具名注入敏感串                          |
| `provider` / `model`                           | 仅取已通过工作区/Agent 配置校验的别名                                                                                   | 缺失时省略                                                |
| `durationMs`                                   | `formatDurationMs` 单调时钟计算（`performance.now()`），非负、最多两位小数                                              | 下界钳制为 `0`                                            |
| `inputTokens` / `outputTokens` / `totalTokens` | 仅允许安全非负整数或 `null`；`sanitize-log.ts` 豁免 `number` 与 `null`                                                  | 异常值转为 `null`，不得变为 `"[REDACTED]"`                |
| `tool_call_failed.reason`                      | `unauthorized` \| `invalid_args` \| `unavailable` \| `sandbox_denied` \| `cancelled` \| `tool_failed`                   | 严禁从错误文案猜测                                        |
| `llm_call_failed.reason`                       | `provider_not_found`（仅终态）\| `cancelled` \| `timeout` \| `rate_limited` \| `auth_failed` \| `upstream` \| `unknown` | 严禁从错误文案猜测                                        |
| `agent_tool_calls_rejected.reason`             | `missing_id` \| `missing_name` \| `duplicate_id`                                                                        | 固定枚举                                                  |

---

## 4. 运行终态状态转移（严格互斥）

```mermaid
stateDiagram-v2
    [*] --> Running: agent_run_started (生成 runId, counters 归零)
    Running --> Cancelled: 上游 AbortSignal 取消 (pre-check / prompt / model / tool / pre-save)
    Running --> Failed: input / session_load / prompt / model / model_audit / tool_validation / tool_audit / session_save
    Running --> Running: tool_call_failed (不中止循环, toolFailures++)
    Running --> Saving: 无工具调用 或 达到 maxIterations
    Saving --> Completed: sessions.save() 成功 (agent_run_completed)
    Saving --> Failed: sessions.save() 抛错 (agent_session_save_failed -> agent_run_failed)
    Completed --> [*]
    Failed --> [*]
    Cancelled --> [*]
```

- **终态唯一性保证**：`AgentService.process()` 在外层使用 `try / catch` 包裹，且 `agent_run_completed` 仅在 `await this.sessions.save(...)` 返回后立即输出一次；若 `save()` 抛错直接进入 `catch` 输出 `agent_run_failed`（绝不先发 `completed`）。

---

## 5. 与既有 PostgreSQL 审计表的关系（无变更）

| 日志字段                   | `llm_calls` 表            | `tool_invocations` 表 | 关联方式                                                                        |
| -------------------------- | ------------------------- | --------------------- | ------------------------------------------------------------------------------- |
| `traceId`                  | `trace_id`（有索引）      | `trace_id`（有索引）  | **候选关联入口**（需结合时间窗口、agent_name、provider/model 或 tool_name）     |
| `runId`                    | **无此列**                | **无此列**            | 仅存在于运行日志                                                                |
| `llmCallId`                | **无此列（不等于 `id`）** | —                     | 仅用于单次调用的 `started`/`completed`/`failed`/`audit_write_failed` 日志内关联 |
| `toolCallId`（安全校验后） | —                         | `tool_call_id`        | 仅在安全校验未省略时用于精确辅助匹配                                            |
| `--ephemeral` 模式         | 不落库                    | 不落库                | 仅存在于内存，运行结束后无法查表                                                |
