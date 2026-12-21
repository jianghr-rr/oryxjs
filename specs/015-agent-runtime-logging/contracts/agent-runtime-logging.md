# Contract: Agent Runtime Logging & CLI Troubleshooting (L3)

**Feature**: `specs/015-agent-runtime-logging` | **Date**: 2026-12-21\
**Spec**: [`spec.md`](./spec.md) | **Data Model**: [`data-model.md`](../data-model.md)

本契约定义 `@oryxjs/core`、`@oryxjs/provider`、`@oryxjs/tool` 与 `@oryxjs/cli` 之间的最小公共接口、事件输出契约与 CLI 查询契约。

---

## 1. `@oryxjs/core` 新增/扩展契约

### 1.1 运行日志接口（向后兼容最小注入）

```ts
export type AgentRuntimeLogger = Pick<Logger, "error"> &
  Partial<Pick<Logger, "debug" | "info" | "warn">>;
```

- 既有 `{ error: vi.fn() }` 注入方无需修改；实现中 `debug` / `info` / `warn` 必须使用可选调用（`logger?.debug?.(...)`）。
- 完整 `Logger`（`createLogger(...)`）可直接赋值。

### 1.2 工具来源查询（`PC-2` Option A）

```ts
export type ToolSource = "builtin" | "mcp";

export interface ToolLookup {
  listAll(): ReadonlyArray<OryxTool>;
  getForProfile(profile: AgentProfile): ReadonlyArray<OryxTool>;
  getAllowedTool(toolName: string, profile: AgentProfile): OryxTool | undefined;
  /** 可选元数据查询：仅返回当前 profile 已获授权的工具来源，旧 mock 可省略。 */
  getToolSource?(toolName: string, profile: AgentProfile): ToolSource | undefined;
}
```

- `ToolRegistry` 实现 `getToolSource(name, profile)`，复用 `isAuthorized(entry, profile)`，未授权或不存在返回 `undefined`。
- 缺少 `getToolSource` 方法的既有精简 `ToolLookup` 实现运行时省略 `source` 字段，不报错。
- **不改变** `McpToolAdapter` 或 `ToolResult` 返回契约。

### 1.3 运行上下文与失败标记导出

```ts
export type AgentRunStoreMode = "postgres" | "memory";
export type AgentRunStage =
  | "input"
  | "session_load"
  | "prompt"
  | "model"
  | "model_audit"
  | "tool_validation"
  | "tool"
  | "tool_audit"
  | "session_save";

export interface AgentRunCounters {
  iterations: number;
  modelCalls: number;
  toolCalls: number;
  toolFailures: number;
}

export interface AgentRunContext {
  readonly runId: string;
  readonly agentName: string;
  readonly channel: InboundChannelType;
  readonly storeMode?: AgentRunStoreMode;
  readonly iteration?: number;
  readonly llmCallId?: string;
  readonly toolIndex?: number;
  readonly counters: AgentRunCounters;
}

export interface AgentRunFailureMeta {
  readonly stage: AgentRunStage;
  readonly reason: string;
}

// runWithAgentContext(input, fn) — 创建全新 runId 与 counters，解析 traceId（父上下文 → 校验显式输入 → 新 UUID）
// withAgentScope(patch, fn)      — 嵌套补充 { iteration?, llmCallId?, toolIndex? }，退出自动恢复
// getAgentRunContext()           — 获取当前运行上下文；非运行场景返回 undefined
// recordAgentCounter(key)        — 仅当存在运行上下文时在独享 counters 上递增
// tagAgentRunFailure(err, meta)  — WeakMap 记录失败阶段与受控原因（不篡改 err 属性）
// readAgentRunFailure(err)       — 读取失败元数据
// isValidToolCallId(raw)         — /^[A-Za-z0-9_-]{1,128}$/ 且排除凭据前缀
```

### 1.4 运行组件可选注入签名（向后兼容）

- `AgentService`：`constructor(sessions, loop, options?: { logger?: AgentRuntimeLogger; storeMode?: AgentRunStoreMode })`
- `ReActLoop`：`constructor(options: LoopOptions & { logger?: AgentRuntimeLogger })`
- `ToolExecutor`：`constructor(tools, audit, logger?: AgentRuntimeLogger)`
- `ProviderService`：`ProviderOptions.logger?: AgentRuntimeLogger`（保留 `createLogger()` 默认值）

> **默省约定**：`AgentService`、`ReActLoop`、`ToolExecutor` 未注入 `logger` 时不输出日志（避免污染库调用方/测试 `stdout`）；`apps/cli/src/runtime.ts` 统一传入 `ctx.logger`（目的地为 `stderr`）与 `storeMode`。

---

## 2. 事件顺序与归因契约

| 场景                              | 必须观察到的事件序列（同一 `runId`）                                                                                         | `agent_run_*` 终态判定                                         |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 预先取消                          | `agent_run_started` → `agent_run_cancelled`                                                                                  | `iterations=0`, `modelCalls=0`, `toolCalls=0`                  |
| 输入不合法                        | `agent_run_started` → `agent_run_failed`                                                                                     | `stage="input"`, `reason="invalid_input"`, `iterations=0`      |
| 会话获取失败                      | `agent_run_started` → `agent_session_load_failed` → `agent_run_failed`                                                       | `stage="session_load"`, `iterations=0`                         |
| 找不到适配器                      | `agent_run_started` → (`agent_iteration_started`, `agent_context_loaded`) → `agent_run_failed`                               | `stage="model"`, `reason="provider_not_found"`, `modelCalls=0` |
| 模型成功 + 审计失败               | `llm_call_completed` → `llm_audit_write_failed`（同 `llmCallId`, `callOutcome="succeeded"`）→ `agent_run_failed`             | `stage="model_audit"`, 不含 `llm_call_failed`                  |
| 模型失败 + 审计失败               | `llm_call_failed` → `llm_audit_write_failed`（同 `llmCallId`, `callOutcome="failed"`）→ `agent_run_failed`                   | `stage="model"`（主因仍为模型故障），原异常传播顺序不变        |
| 批次校验失败                      | `agent_tool_calls_rejected`（`missing_id` / `missing_name` / `duplicate_id`）→ `agent_run_failed`                            | `stage="tool_validation"`, 零工具执行                          |
| 工具沙箱拒绝后继续回答            | `tool_call_failed`（`reason="sandbox_denied"`）→ 下一轮 `llm_call_completed` → `agent_session_saved` → `agent_run_completed` | `stopReason="completed"`, `toolFailures=1`                     |
| MCP 通用失败（经 `ToolRegistry`） | `tool_call_failed`（`source="mcp"`, `reason="tool_failed"`）                                                                 | 视循环后续是否继续而定                                         |
| 工具成功 + 审计失败               | `tool_call_completed` → `tool_audit_write_failed`（`callOutcome="succeeded"`）→ `agent_run_failed`                           | `stage="tool_audit"`, 不重跑工具                               |
| 达到上限后保存失败                | `agent_session_save_failed` → `agent_run_failed`                                                                             | `stage="session_save"`, 绝不含 `agent_run_completed`           |
| 模型内部超时（上游未取消）        | `llm_call_failed`（`reason="timeout"`, `error`）→ `agent_run_failed`                                                         | `stage="model"`, `reason="timeout"`                            |
| 上游主动取消                      | 正在进行的调用记录自身结果与审计 → `agent_run_cancelled`（`warn`）                                                           | 仅以实际返回或抛错为准                                         |

---

## 3. 安全脱敏与 CLI 查询契约

### 3.1 Token 用量与脱敏

- `logger` 经 `sanitize-log.ts` 输出时，`inputTokens`、`outputTokens`、`totalTokens`：
  - 有效非负安全整数 → 保留原始 `number`
  - 缺失 / 异常 → 输出 `null`（**不得**为 `"[REDACTED]"`）
  - 非法字符串 / 对象（防误传凭据）→ 输出 `"[REDACTED]"`
- `tool_audit_write_failed` / `llm_audit_write_failed` / `agent_session_*_failed` / `llm_call_failed` 中的 `err` 仅传 `sanitizeErrorSummary(error)`（`{ type, code? }`），不输出原始 `message` / `stack` / `cause`。

### 3.2 CLI `stderr` 与 `jq` 查询契约

- CLI 继续将诊断日志仅写入 `stderr`（默认 `LOG_LEVEL=warn`），`stdout` 保持纯净对话/JSON 输出。
- 查询命令须通过 `jq -Rc 'fromjson? | objects | ...'` 容忍 `stderr` 混杂的非 JSON 友好提示行：
  1. **列出每次运行的终态摘要**（区分同会话两次提问）：
     `jq -Rc 'fromjson? | objects | select(.event? | strings | startswith("agent_run_")) | {time, event, traceId, runId, stage, reason, stopReason, iterations, modelCalls, toolCalls, toolFailures, durationMs}' agent.log`
  2. **按指定 `runId` 还原时间线**：
     `jq -Rc --arg run '<runId>' 'fromjson? | objects | select(.runId == $run) | {time, iteration, event, llmCallId, toolIndex, toolCallId, source, reason, durationMs}' agent.log`
- **边界声明**：
  - 缺少 `agent_run_*` 终态表示证据不足（可能被强杀、`LOG_LEVEL` 过滤或输出丢失），不能直接判定失败。
  - `--ephemeral` 模式不落库，结束后无 PostgreSQL 审计记录可查。
  - 持久模式下按 `traceId` 查询既有审计表仅支持**候选匹配**（详见 [`docs/structured-logging-design.md` §6.3](../../../docs/structured-logging-design.md#63-仅当请求确实触发了-agent-调用)）。
  - 独立 CLI 日志不会进入 Loki / Grafana。
