# Tasks: Agent 运行日志与 CLI 排查（L3）

**Branch**: `codex/docs-web-init` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)\
**Input**: `specs/015-agent-runtime-logging/` 下 [`spec.md`](./spec.md)（含 2026-12-21 `PC-2` Option A 澄清）、[`plan.md`](./plan.md)、[`research.md`](./research.md)、[`data-model.md`](./data-model.md)、[`contracts/agent-runtime-logging.md`](./contracts/agent-runtime-logging.md)、[`quickstart.md`](./quickstart.md)

**格式约定**：`- [ ] [TaskID] [P?] [Story?] 动作、具体文件路径、交付物与验收 assertions`

- `[P]` 仅标记**无未完成前置依赖且触及不同文件**的真正可并行任务。
- 每个用户故事/阶段均遵守 **测试先于对应实现（TDD）**，且明确要求校验 **事件次数、事件顺序、业务副作用、最终输出脱敏**。
- **本文件仅供审阅，尚未开始任何实现。**

---

## Phase 1: Foundational — 公共契约、脱敏修复与日志投影底座（阻塞后续 L3.1–L3.5）

**目标**：一次性补齐 L3 依赖的最小公共契约、缺陷修复与受保护上下文投影；保持对现有 Web/HTTP（L1/L2）与既有调用方 100% 向后兼容。

**独立验收**：运行 `pnpm --filter @oryxjs/core test -- src/logger/agent-log.test.ts` 与 `src/logger/logger.test.ts`，确认零回归、缺失 Token 保留 `null`、保护字段不可覆盖、无运行上下文时不输出任何运行字段。

- [x] T001 先行编写测试 `packages/core/src/logger/agent-log.test.ts` — 覆盖：(1) `isValidToolCallId` 接收 `^[A-Za-z0-9_-]{1,128}$` 并拒绝空串、超长（129 位）、非法字符与 `sk-`/`ghp_`/`bearer`/`basic` 等疑似凭据前缀；(2) `sanitize-log.ts` 对 `inputTokens`/`outputTokens`/`totalTokens` 为有限安全非负整数时保留 `number`、为 `null` 时保留 `null`（**不得**为 `"[REDACTED]"`）、为字符串/对象时仍脱敏为 `"[REDACTED]"`；(3) `logger` 在无 `AgentRunContext` 时省略 `runId`/`agentName`/`channel`/`storeMode`/`iteration`/`llmCallId`/`toolIndex`；(4) 存在 `AgentRunContext` 时自动注入这些字段且业务传入同名键无法覆盖；(5) `runWithAgentContext` + `withAgentScope` 跨 `await` 并发隔离并在返回/抛错后恢复外层上下文；(6) `tagAgentRunFailure`/`readAgentRunFailure` 不修改错误对象自身可枚举属性；验收：`vitest` 初始按预期失败后再由 T002–T005 转绿，敏感测试样本在最终输出中出现 `0` 次。
- [x] T002 [P] 扩展 `packages/core/src/contracts/agent-runtime.ts` — 新增 `ToolSource = "builtin" | "mcp"` 与可选方法 `ToolLookup.getToolSource?(toolName: string, profile: AgentProfile): ToolSource | undefined`（落实 `PC-2` Option A）；不修改 `OryxTool`/`ToolResult`；验收：`tsc --noEmit` 通过，既有精简 `ToolLookup` mock（如 `apps/cli/src/cli-commands.test.ts:99`）无需修改。
- [x] T003 [P] 修复 `packages/core/src/logger/sanitize-log.ts` — 在 `isSensitiveKey` 中对 `SAFE_NUMERIC_TOKEN_KEYS` 增加 `value === null` 豁免（与 `typeof value === "number" && Number.isFinite(value)` 并列），确保缺失 Token 保持 `null` 且非数值/非 `null` 同名键仍替换 `"[REDACTED]"`（对应 `plan.md` D-4）；验收：T001 相关断言通过且既有 `logger.test.ts` 全绿。
- [x] T004 [P] 扩展 `packages/core/src/context/request-context.ts` — 在既有 `RequestContext` 新增可选 `agentRun?: AgentRunContext`；新增并导出 `AgentRunStoreMode`（`"postgres" | "memory"`）、`AgentRunStage`（9 项固定枚举：`input`/`session_load`/`prompt`/`model`/`model_audit`/`tool_validation`/`tool`/`tool_audit`/`session_save`）、`AgentRunCounters`（`iterations`/`modelCalls`/`toolCalls`/`toolFailures`）、`AgentRunContext`、`AgentRunFailureMeta`、`runWithAgentContext`、`withAgentScope`、`getAgentRunContext`、`recordAgentCounter`、`tagAgentRunFailure`、`readAgentRunFailure`（基于模块级 `WeakMap<object, AgentRunFailureMeta>`，不篡改错误对象）；`traceId` 复用 `isValidTraceId` 校验（非法候选跳过并新建 UUID）；验收：T001 上下文并发/恢复/失败标记测试通过。
- [x] T005 新增 `packages/core/src/logger/agent-log.ts` 并更新 `packages/core/src/logger/logger.ts` 与 `packages/core/src/index.ts` — 在 `agent-log.ts` 实现 `TOOL_CALL_ID_RE`、`isValidToolCallId`、安全工具名投影（仅允许在 `profile.tools` 且注册/校验通过的名称，未知为 `"unknown"`）、受控原因常量；在 `logger.ts` 导出 `AgentRuntimeLogger = Pick<Logger, "error"> & Partial<Pick<Logger, "debug" | "info" | "warn">>`，将 `PROTECTED_CONTEXT_KEYS` 扩展为 `traceId`/`release`/`runId`/`agentName`/`channel`/`storeMode`/`iteration`/`llmCallId`/`toolIndex`，从 `getAgentRunContext()` 自动注入存在的字段（无则省略）；在 `packages/core/src/index.ts` 导出全部新增类型与 helper；验收：T001 与 `packages/core/src/logger/logger.test.ts` 全部通过（事件次数、字段保护与脱敏无泄漏）。

---

## Phase 2: L3.1 — 上下文和终态（`[US1]` / `[US3]` · Priority: P1）

**目标**：让 `AgentService.process()` 在最前端（取消检查、输入校验、会话获取之前）建立独立 `runId` 与计数器，并保证 `agent_run_completed` / `agent_run_failed` / `agent_run_cancelled` 三终态严格互斥、日志异常零副作用。

**独立验收**：运行 `pnpm --filter @oryxjs/core test -- src/agent/agent-service.test.ts`，验证父链路并发隔离、独立连续提问、预取消、空输入失败、会话加载失败与日志抛错降级。

- [x] T006 [US1] 先行扩展测试 `packages/core/src/agent/agent-service.test.ts` — 注入内存 JSON pino logger 捕获最终输出，补充断言：(1) 同父 `traceId` 下并发两次 `process()` 共享父 `traceId`、生成不同 `runId`、轮次/计数零串号、结束后恢复父上下文；(2) 无父 `traceId` 连续两次提问各自生成独立 `traceId` 与 `runId`；(3) 传入非法显式 `traceId`（如含空格或 `sk-` 前缀）跳过不回显并新建 UUID；(4) 预先取消：`agent_run_started`（1 次）→ `agent_run_cancelled`（1 次，`warn`，`iterations=0`/`modelCalls=0`/`toolCalls=0`），`save` 调用 `0` 次；(5) 空输入校验失败：`agent_run_started` → `agent_run_failed(stage="input", reason="invalid_input", iterations=0)`；(6) 会话加载失败：`agent_run_started` → `agent_session_load_failed` → `agent_run_failed(stage="session_load", iterations=0)`；(7) `LOG_LEVEL=warn` 过滤 `info`/`debug` 时终态计数字段仍与实际执行一致；(8) 日志目标抛错不影响业务返回值、`save` 次数与异常传播；(9) 最终输出不含用户消息、回复、原始 `sessionId`（含 `userId`）与测试敏感样本。
- [x] T007 [US1] 实现 `packages/core/src/agent/agent-service.ts` 运行作用域与互斥终态 — 为 `AgentService` 构造函数增加可选 `options?: { logger?: AgentRuntimeLogger; storeMode?: AgentRunStoreMode }`（无注入默认静默）；在 `process()` 最前端调用 `runWithAgentContext` 建立独享 `runId` 与 `counters` 并记录 `agent_run_started(maxIterations)`（`info`）；依次覆盖 `signal?.throwIfAborted()`、Zod 输入校验（失败标记 `stage="input"`, `reason="invalid_input"`）、`sessions.getOrCreate`（记录 `agent_session_loaded` `debug` 或 `agent_session_load_failed` `error` + `err: sanitizeErrorSummary`）；会话获取后调用 `runWithRequestContext` 保留原 `traceId` 与 `agentRun` 并补充 `userId` / `profile`；外层 `try/catch` 读取 `readAgentRunFailure(err)` 与 `signal?.aborted` 严格输出唯一终态（`agent_run_cancelled` `warn` / `agent_run_failed` `error` / `agent_run_completed` `info` 或上限 `warn`），耗时使用 `formatDurationMs`；验收：T006 全部通过且既有 `agent-service.test.ts` 断言零破坏。

---

## Phase 3: L3.2 — 迭代与上下文加载（`[US2]` · Priority: P1）

**目标**：由 `ReActLoop` 唯一负责每轮 `iteration` 作用域递增与恢复、`agent_iteration_started`、`agent_context_loaded`（仅记录耗时与工具数）与整批工具调用校验失败 `agent_tool_calls_rejected`（零工具调度）。

**独立验收**：运行 `pnpm --filter @oryxjs/core test -- src/agent/react-loop.test.ts`，核对事件次数、顺序、零重复记录与零 Prompt 原文泄漏。

- [x] T008 [US2] 先行扩展测试 `packages/core/src/agent/react-loop.test.ts` — 注入内存 pino logger（`debug` 级别），断言：(1) 多轮推理时 `agent_iteration_started` 与 `agent_context_loaded` 的 `iteration` 按 `1, 2, ...` 严格递增且退出后恢复父作用域（`iteration` 为 `undefined`）；(2) `agent_context_loaded` 仅含 `durationMs` 与 `toolCount`，最终输出不含 `systemPrompt`/记忆/用户消息/工具参数；(3) `prompt` 构建抛错时标记 `stage="prompt"` 并原样上抛；(4) 工具调用批次出现缺失 ID、缺失名称、重复 ID 时分别记录且仅记录 `1` 次 `agent_tool_calls_rejected`（`error`，`reason="missing_id"|"missing_name"|"duplicate_id"`，`toolCallCount` 准确），`executor.execute` 调用 `0` 次，失败标记为 `stage="tool_validation"`；(5) 不重复输出模型或工具的调用结果事件。
- [x] T009 [US2] 实现 `packages/core/src/agent/react-loop.ts` 迭代与批次校验日志 — 在 `LoopOptions` 增加可选 `logger?: AgentRuntimeLogger`（默认静默）；每轮进入 `withAgentScope({ iteration }, ...)` 并调用 `recordAgentCounter("iterations")`、发射 `agent_iteration_started`（`debug`）；`prompts.build` 成功记录 `agent_context_loaded(durationMs, toolCount)`（`debug`），抛错标记 `tagAgentRunFailure(err, { stage: "prompt", reason: "prompt_build_failed" })`；工具批次校验先检查并分类 `missing_id` / `missing_name` / `duplicate_id`，在 `throw` 前发 `agent_tool_calls_rejected`（`error`）并标记 `stage="tool_validation"`；验收：T008 全部通过且控制流、消息配对与上限逻辑未改变。

---

## Phase 4: L3.3 — 模型结果与审计异常（`[US2]` / `[US3]` · Priority: P1）

**目标**：由 `ProviderService` 唯一负责 `llmCallId` 生成与 `llm_call_*` / `llm_audit_write_failed` 记录，严格区分适配器缺失、模型失败、审计失败、双失败主因、取消与内部超时，保留缺失 Token 为 `null` 且兼容既有 `{ error }` 最小注入。

**独立验收**：运行 `pnpm --filter @oryxjs/provider test -- src/provider-service.test.ts`，核对事件次数、顺序、`llmCallId` 一致性、`null` Token、脱敏与双失败主因断言。

- [x] T010 [US2] 先行更新/扩展测试 `packages/provider/src/provider-service.test.ts` — (1) **同步更新第 189 行既有双失败断言（`plan.md` D-5）**：`failed=true`（模型+审计双失败）时断言 `llm_call_failed`（`error`）与 `llm_audit_write_failed`（`error`）**各 1 次**、共用同一 `llmCallId`、`callOutcome="failed"`、主因标记 `stage="model"` 且抛出的原始 `cause` 不变；`failed=false`（模型成功+审计失败）时断言 `llm_call_completed`（`info`）与 `llm_audit_write_failed`（`error`，`callOutcome="succeeded"`）**各 1 次**、不含 `llm_call_failed`、主因标记 `stage="model_audit"`；(2) 找不到适配器时断言无 `llm_call_started`/`llm_call_failed`、无审计写入、`modelCalls` 为 `0`、失败标记 `stage="model", reason="provider_not_found"`；(3) 缺失/非法 Token（`NaN`/`null`）在最终 JSON 日志输出中严格为 `null`（**不得**为 `"[REDACTED]"`），有效计数（含 `0`）保留 `number`；(4) 主动取消（`AbortError`）记 `llm_call_failed`（`warn`, `reason="cancelled"`），内部超时（`TimeoutError`）记 `llm_call_failed`（`error`, `reason="timeout"`），结构化 `statusCode` 429/401 分别归为 `rate_limited`/`auth_failed`，不解析 `error.message` 猜测原因；(5) 仅传入 `{ error: vi.fn() }` 最小 logger 时正常运行不抛错；(6) 无 `AgentRunContext` 独立调用时最终输出省略 `runId`/`iteration`；(7) 最终输出不含 `apiKey`/请求头/原始 `error.message`。
- [x] T011 [US2] 实现 `packages/provider/src/provider-service.ts` 模型调用日志与受控归因 — 将 `ProviderOptions.logger` 类型放宽为 `AgentRuntimeLogger`（保留 `createLogger()` 默认值，`debug?.`/`info?.`/`warn?.` 可选调用）；适配器缺失处不创建 `llmCallId`，直接 `tagAgentRunFailure(err, { stage: "model", reason: "provider_not_found" })` 并抛错；实际调用前生成 `llmCallId = randomUUID()`，在 `withAgentScope({ llmCallId }, ...)` 内 `recordAgentCounter("modelCalls")` 并发 `llm_call_started`（`debug`: `provider`, `model`, `timeoutMs`）；成功先发 `llm_call_completed`（`info`: `provider`, `model`, `durationMs`, `finishReason`, `toolCallCount`, `inputTokens`, `outputTokens`, `totalTokens`）再写审计；失败按受控信号分类 `reason`（取消/超时/数值 `statusCode`/`status`/`upstream`/`unknown`），先发 `llm_call_failed` 再写审计；`record()` 失败发 `llm_audit_write_failed`（`error`, `provider`, `model`, `callOutcome`, `err: sanitizeErrorSummary(cause)`）；`entry.success === true` 重抛前标记 `stage="model_audit", reason="audit_write_failed"`；`entry.success === false` 不重抛，外层模型异常标记 `stage="model", reason`；验收：T010 全部通过且单调耗时与审计入库契约保持不变。

---

## Phase 5: L3.4 — 工具 / MCP / 沙箱（`[US2]` · Priority: P1）

**目标**：由 `ToolExecutor` 统一记录内置与 MCP 工具的 `tool_call_*` 与 `tool_audit_write_failed`，落实 `PC-2` Option A（`ToolRegistry.getToolSource` 透出 `"builtin" | "mcp"`，精简 mock 省略 `source`），严格按受控信号区分 `sandbox_denied` 与通用 `tool_failed`，且不改 `McpToolAdapter`/`ToolResult`。

**独立验收**：运行 `pnpm --filter @oryxjs/tool test -- src/tool-registry.test.ts` 与 `pnpm --filter @oryxjs/core test -- src/agent/tool-executor.test.ts`，核对事件次数、顺序、无副作用、来源标注与脱敏。

- [x] T012 [P] [US2] 先行扩展测试 `packages/tool/src/tool-registry.test.ts` — 覆盖 `getToolSource(name, profile)`：(1) 已授权内置工具返回 `"builtin"`；(2) 已授权 MCP 工具（同时满足 `profile.tools` 与 `profile.mcpServers`）返回 `"mcp"`；(3) 未授权工具、未授权 MCP 服务或不存在的工具均返回 `undefined`（防探测）。
- [x] T013 [P] [US2] 先行扩展测试 `packages/core/src/agent/tool-executor.test.ts` — 注入内存 JSON pino logger（`debug` 级别），断言：(1) 同一轮内多个工具按 `toolIndex = 1, 2, ...` 递增，退出后作用域恢复；(2) 合法 `toolCallId` 原样记录，非法/超长/疑似凭据 `toolCallId` 从日志省略但仍保留 `toolIndex` 且传给审计表的业务原始 `toolCallId` 不变；(3) `unauthorized`、`invalid_args`、`unavailable`、`sandbox_denied`（抛出 `SandboxViolationError`）均准确归因、记 `warn`、不触发工具副作用、`toolFailures` 递增且不打 `tagAgentRunFailure`；(4) 经带 `getToolSource` 的注册表调用 MCP 工具返回通用失败时必须输出 `source="mcp"` 与 `reason="tool_failed"`（**不得**解析错误文案猜测超时/限流/权限）；使用未提供 `getToolSource` 的既有精简 `ToolLookup` mock 时省略 `source` 且仍记 `reason="tool_failed"`；(5) 工具执行成功后审计写入失败依次输出 `tool_call_completed` → `tool_audit_write_failed(callOutcome="succeeded", err: { type })` 且标记 `stage="tool_audit"`，工具不重跑；(6) 执行中抛错且 `signal` 已中止时仍记录结果与审计再抛取消异常；(7) 最终日志输出不含工具参数、结果、路径、URL 或测试密钥。
- [x] T014 [P] [US2] 实现 `packages/tool/src/tool-registry.ts` — 实现 `getToolSource(name: string, profile: AgentProfile): ToolSource | undefined`，复用 `isAuthorized(entry, profile)` 返回 `entry.source`；验收：T012 全部通过，既有工具注册/重复告警行为不变。
- [x] T015 [US2] 更新 `packages/core/src/agent/react-loop.ts` 工具循环索引与 `packages/core/src/agent/tool-executor.ts` — 在 `ReActLoop` 遍历 `toolCalls` 时按序传入或进入 `withAgentScope({ toolIndex: idx + 1 }, ...)`（确保即便 `ToolExecutor` 被单独调用时未传索引也可省略）；在 `ToolExecutor` 构造函数末尾增加可选 `logger?: AgentRuntimeLogger`（默认静默），调用 `recordAgentCounter("toolCalls")`，通过 `this.tools.getToolSource?.(toolName, profile)` 安全读取可选 `source`，按安全工具名（未知/未授权记 `"unknown"`）与 `isValidToolCallId` 输出 `tool_call_started`（`debug`）；在执行与异常分支严格按明确条件判定 `reason`（`unauthorized`/`invalid_args`/`unavailable`/`sandbox_denied`=`error instanceof SandboxViolationError`/`cancelled`=`signal?.aborted`/`tool_failed`），先输出 `tool_call_completed`（`info`）或 `tool_call_failed`（拒绝/可恢复/取消 `warn`，未预期执行异常 `error`，递增 `toolFailures`）再执行 `this.audit.record(...)`；审计抛错时输出 `tool_audit_write_failed`（`error`, `callOutcome`, `err: sanitizeErrorSummary(error)`）并 `tagAgentRunFailure(error, { stage: "tool_audit", reason: "audit_write_failed" })` 后原样重抛；验收：T013 全部通过，无业务返回/审计/Sandbox 副作用变化。

---

## Phase 6: L3.5 — 会话保存与 CLI 时间线（`[US1]` / `[US4]` · Priority: P2–P3）

**目标**：闭环 `AgentService` 会话保存门禁（含达到上限后保存失败不得先发 `completed`）、CLI 统一注入 `ctx.logger` 与 `storeMode`，并验证 `stdout`/`stderr` 分流、`warn`/`info`/`debug` 过滤与 `jq` 时间线还原示例。

**独立验收**：运行 `pnpm --filter @oryxjs/core test -- src/agent/agent-service.test.ts` 与 `pnpm --filter @oryxjs/cli test`，并按 `quickstart.md` §3 复核 `jq` 筛选命令。

- [x] T016 [US1] 先行扩展测试 `packages/core/src/agent/agent-service.test.ts` — 补充端到端运行组合场景：(1) 正常完成且保存成功：`agent_run_started` → ... → `agent_session_saved`（`debug`）→ `agent_run_completed`（`info`, `stopReason="completed"`）恰好 1 次；(2) 达到 `maxIterations` 且保存成功：`agent_run_completed`（`warn`, `stopReason="max_iterations_reached"`）恰好 1 次；(3) **达到 `maxIterations` 后保存失败**：`agent_session_save_failed`（`error`）→ `agent_run_failed`（`error`, `stage="session_save"`），`agent_run_completed` 出现 **`0` 次**；(4) 工具沙箱拒绝后下一轮正常回答并保存成功：`tool_call_failed(reason="sandbox_denied")` → `agent_run_completed(toolFailures=1)`；(5) 保存期间取消信号到达：若 `save()` 成功返回仍发 `agent_run_completed`，若 `save()` 抛存储异常发 `agent_run_failed(stage="session_save")`，若 `save()` 前 `signal.throwIfAborted()` 抛错发 `agent_run_cancelled`；(6) 模型成功+审计失败、模型+审计双失败、工具成功+审计失败三条端到端主因（`model_audit`/`model`/`tool_audit`）断言。
- [x] T017 [US4] 先行扩展测试 `apps/cli/src/cli-io.test.ts`（或 `apps/cli/src/cli-commands.test.ts`，视现有 fixture 复用最简洁处） — 验证通过 CLI `chat` 路径（Mock 模型 + 内存模式 `--ephemeral`）：(1) 同一会话连续提问两次后，`stdout` 中混入的 JSON 日志行数为 `0`；(2) `stderr` 在 `LOG_LEVEL=debug` 下可被 `quickstart.md` 的两条 `jq` 逻辑等价筛选（忽略非 JSON 提示行）拆分为两个不同 `runId`、`storeMode="memory"` 及各自轮次/调用/终态；(3) `LOG_LEVEL=info` 保留主要结果与终态、过滤 `debug` 细节；(4) `LOG_LEVEL=warn` 保持默认精简，且异常/上限终态仍带准确 `iterations`/`modelCalls`/`toolCalls`/`toolFailures`；(5) 独立启动期 `mcp_server_unavailable`/`tool_duplicate_ignored` 告警不含虚构 `runId`。
- [x] T018 [US1] 完善 `packages/core/src/agent/agent-service.ts` 保存门禁与终态联动 — 确保 `agent_session_saved`（`debug`, `durationMs`）与 `agent_session_save_failed`（`error`, `durationMs`, `reason="session_save_failed"`, `err: sanitizeErrorSummary`）只在 `sessions.save()` 返回/抛错时输出；`agent_run_completed` **严格仅在** `await this.sessions.save(...)` 成功后输出；严格区分“保存前取消”与“保存期间取消信号到达但保存已返回/抛存储错”；验收：T016 全部通过。
- [x] T019 [US4] 更新 `apps/cli/src/runtime.ts` — 将同一 `ctx.logger` 注入 `ToolExecutor`、`ReActLoop`、`AgentService`（与 `ProviderService` 共用写往 `stderr` 的实例），并向 `AgentService` 传入 `storeMode: ephemeral ? "memory" : "postgres"`；不修改 CLI 交互提示、退出码或 `stdout` 输出；验收：T017 全部通过。

---

## Phase 7: Polish, 门禁, 逐文件评审与文档收口

- [x] T020 [P] 更新 `docs/agent-runtime-logging-design.md` — 将顶部状态同步为真实实施/验证状态（区分 Mock 自动化与真实环境联调待验项），并确认 §6 查询命令与 `specs/015-agent-runtime-logging/quickstart.md` 一致（含 `--ephemeral` 无库记录、缺少终态=证据不足、`traceId` 候选匹配局限、独立 CLI 不上送 Grafana 说明）。
- [x] T021 运行全仓离线门禁 `pnpm verify && pnpm build` — 依序核验 `biome check` → `typecheck` → `test`（全量含 `@oryxjs/core`、`@oryxjs/provider`、`@oryxjs/tool`、`@oryxjs/cli`、`@oryxjs/web` 等）→ `audit` → `build`；验收：全部 exit 0，无跳过断言、无新增裸 `console.log`。
- [x] T022 逐文件代码评审与安全/范围核对 — 逐文件检查 `git diff`：(1) 未修改 `packages/storage/prisma/schema.prisma` 或新增迁移；(2) 未修改 `package.json` / `pnpm-lock.yaml`（零新增依赖）；(3) 未修改 `McpToolAdapter`/`ToolResult` 与 ReAct 控制流/Sandbox 拦截顺序；(4) 未修改 L2 Web 入口（`apps/web/`）、L4 发布脚本（`.github/workflows/deploy.yml`）或 L5/L6（`deploy/observability/`）；(5) 检查每个日志调用点未泄漏原文/路径/URL/原始 `sessionId`/堆栈。
- [ ] T023 人工/独立登记真实环境待验项（按 `quickstart.md` §3–§4，与 Mock 验收严格分开） — (1) 本地 CLI `--ephemeral` + `jq` 双提问时间线复核；(2) 有本地 PostgreSQL 时核对非临时模式 `traceId` 对 `llm_calls`/`tool_invocations` 的候选查询；(3) 若具备真实模型/MCP 则单独记录连通实测，若无凭证或未联调则明确标注“待真实联调”（不得用 Mock 代替）。

---

## 依赖关系图与并行机会

```mermaid
flowchart LR
    P1["Phase 1: Foundational (T001–T005)"] --> P2["L3.1 / US1 (T006–T007)"]
    P1 --> P3["L3.2 / US2 (T008–T009)"]
    P1 --> P4["L3.3 / US2+US3 (T010–T011)"]
    P1 --> P5["L3.4 / US2 (T012–T015)"]
    P2 --> P6["L3.5 / US1+US4 (T016–T019)"]
    P3 --> P6
    P4 --> P6
    P5 --> P6
    P6 --> P7["Phase 7: Docs / Verify / Review (T020–T023)"]
```

**真正可并行项（不同文件、无前置冲突）**：

- Phase 1 内：`T002`（`agent-runtime.ts`）、`T003`（`sanitize-log.ts`）、`T004`（`request-context.ts`）可并行（在 `T001` 编写完成后或同步推进，再汇合至 `T005`）。
- Phase 1 完成后：**L3.1**（`T006–T007`）、**L3.2**（`T008–T009`）、**L3.3**（`T010–T011`）、**L3.4 的 `ToolRegistry`**（`T012` / `T014`）互相独立，可并行实施！注意：`T015` 触及 `react-loop.ts`，须在 `T009` 完成后执行。
- Phase 6 内：`T016`（`agent-service.test.ts`）与 `T017`（`cli-io.test.ts`）可并行编写。
- Phase 7 内：`T020`（设计文档状态同步）可与 `T021` 并行。

**建议 MVP 范围**：先完成 `Phase 1 + L3.1`（`T001–T007`）即可获得“一次 `process` 一个 `runId`、并发隔离、互斥终态与 `null` Token 修复”的最小可验收闭环；随后增量推进 `L3.2 → L3.3 → L3.4 → L3.5`。

---

## FR / SC 覆盖表

| FR / SC | 覆盖任务                                       | 验收断言要点                                                              |
| ------- | ---------------------------------------------- | ------------------------------------------------------------------------- |
| FR-001  | T001, T004, T006, T007                         | 入口最前端建 `runId`，覆盖取消/输入/会话/循环/审计/保存，退出恢复         |
| FR-002  | T001, T004, T005, T006, T019                   | `traceId` 优先级与非法跳过；`agentName`/`channel`/`storeMode` 投影        |
| FR-003  | T001, T005, T010, T017                         | 独立调用与 MCP 启动/关闭告警省略 `runId`/`iteration`                      |
| FR-004  | T007, T009, T011, T015, T022                   | 单一归属矩阵，无多层重复记为多次调用失败                                  |
| FR-005  | T006, T007, T016, T018                         | 终态严格互斥、仅保存成功后 `completed`、固定 `stage`/`reason`、执行点计数 |
| FR-006  | T008, T009, T010, T011, T013, T015             | `llmCallId`、`toolIndex`、无适配器不发 `llm_call_*`                       |
| FR-007  | T010, T011, T013, T015, T016                   | 结果先于审计、单/双失败次数/顺序/主因准确                                 |
| FR-008  | T008, T009, T013, T016                         | 批次拒绝零调度；单工具失败不必然中止运行                                  |
| FR-009  | T001, T003, T010, T011, T015                   | 单调耗时、缺失 Token 保留 `null`（非 `"[REDACTED]"`）、零额外调用         |
| FR-010  | T001, T002, T005, T012, T013, T014, T015, T022 | 强脱敏、安全工具名/`toolCallId`、受控原因、`source="mcp"`（Option A）     |
| FR-011  | T006, T010, T011, T013                         | 日志故障无副作用、兼容 `{ error }` 最小注入                               |
| FR-012  | T017, T019                                     | CLI 注入同一 `ctx.logger` 写 `stderr`、`warn`/`info`/`debug` 分层         |
| FR-013  | T017, T020, T023                               | `jq` 筛选、无终态=证据不足、`--ephemeral` 无库记录、审计候选匹配局限      |
| FR-014  | T021, T022                                     | 零控制流重写、零业务/审计/DB 变更、零 Loki 采集                           |
| SC-001  | T001, T006, T007, T017                         | 100% 唯一 `runId`、0 串号、100% 恢复父上下文                              |
| SC-002  | T006, T016, T018                               | 每运行终态数严格为 `1`，保存失败下 `completed` 严格为 `0`                 |
| SC-003  | T008, T010, T013, T016                         | 0 重复失败上报、100% 主因准确、`warn` 下计数差异为 `0`                    |
| SC-004  | T001, T003, T006, T010, T013, T022             | 0% 敏感泄漏、100% Token 数值/`null` 保真、0 日志导致业务失败              |
| SC-005  | T017, T020, T023                               | `stdout` 混入日志 `0` 行、`jq` 零崩溃拆分双提问并还原时间线               |
| SC-006  | T021, T022, T023                               | `pnpm verify` + `pnpm build` 通过，Mock 与真实联调分开登记，0 越界变更    |

---

## 改动范围、依赖变化与风险

- **任务总数**：23 项（Foundational: 5，L3.1: 2，L3.2: 2，L3.3: 2，L3.4: 4，L3.5: 4，Polish/验收: 4）。
- **改动包范围**：`packages/core`、`packages/provider`、`packages/tool`、`apps/cli`、`docs/agent-runtime-logging-design.md`（不触碰 `packages/storage`、`apps/web`、`.github/workflows/`、`deploy/`）。
- **依赖与数据库变化**：**零**新增依赖、**零** `pnpm-lock.yaml` 变更、**零** Prisma Schema/迁移变更。
- **已知风险与应对**：
  1. **既有测试冲突（确定）**：`packages/provider/src/provider-service.test.ts:189` 在双失败场景下断言 `logger.error` 仅调 1 次；由 `T010` 显式更新为双事件各 1 次并保留最小 `{ error }` 兼容断言。
  2. **`null` Token 误脱敏（确定 Bug）**：`packages/core/src/logger/sanitize-log.ts` 当前会把 `inputTokens: null` 变为 `"[REDACTED]"`；由 `T001` + `T003` 先测后修。
  3. **未传 logger 时污染 `stdout`**：`AgentService`/`ReActLoop`/`ToolExecutor` 均默认静默，仅由 CLI 显式注入写往 `stderr` 的 `ctx.logger`。
  4. **真实联调环境缺口**：真实 PostgreSQL、真实 LLM 与真实 MCP 需按 `T023` 单独登记，不可用 Mock 测试代替。
  5. **文档与 `7ba1b9d` 状态差**：`docs/agent-runtime-logging-design.md` 与 `docs/structured-logging-design.md` 仍标“未实施”，`T020` 仅更新本批 L3 文档状态，不擅自改动无关未跟踪文档。
