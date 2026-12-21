# Research & Decisions: Agent 运行日志与 CLI 排查（L3）

**Feature**: `specs/015-agent-runtime-logging` | **Date**: 2026-12-21\
**Spec**: [`spec.md`](./spec.md) | **Plan**: [`plan.md`](./plan.md)

本文件记录 Phase 0 对现仓源码、接口、测试与设计稿的核实结论，解决 `PC-1`、`PC-4` 与全部技术权衡；无剩余未决阻断项。

---

## R1. 运行级异步上下文与计数隔离方式（对应 `PC-1`）

- **现状核实**：`packages/core/src/context/request-context.ts` 已通过 `Symbol.for("oryxjs.core.requestContextStorage")` 创建全局唯一的 `AsyncLocalStorage<RequestContext>`，目前仅包含 `traceId`、`profile`、`userId`。`packages/core/src/agent/agent-service.ts:31-39` 当前在 `signal?.throwIfAborted()`、`z.parse(message)`、`sessions.getOrCreate()` 之后才进入 `runWithRequestContext`。
- **Decision**：在同一 `RequestContext` 上新增可选 `agentRun?: AgentRunContext` 字段，并在 `request-context.ts` 提供 `runWithAgentContext`、`withAgentScope`、`getAgentRunContext`、`recordAgentCounter`。每次 `AgentService.process()` 入口最前端建立新的不可变标识对象与独立可变 `counters` 实例；获取会话后调用 `runWithRequestContext`（透传原 `traceId` 与原 `agentRun` 引用）补充 `profile` 与 `userId`。
- **Rationale**：
  - 复用已验证的全局单例 `AsyncLocalStorage`（避免多份模块实例产生第二个上下文存储）。
  - `runId`、`agentName`、`channel`、`storeMode` 与 `counters` 均绑定到本次 `process()` 独享对象，跨 `await` 并发绝对隔离，嵌套 `withAgentScope({ iteration })` / `withAgentScope({ llmCallId })` / `withAgentScope({ toolIndex, toolCallId })` 退出后自动恢复父作用域。
  - 对外 `RequestContext` 的既有字段保持不变，Web 请求与独立调用无 `agentRun` 时行为完全不变。
- **Alternatives considered**：
  - 另建第二个 `AsyncLocalStorage`：拒绝——容易在打包/开发时与 `requestContextStorage` 不同步，增加清理与测试复杂度。
  - 仅通过方法参数逐层透传 `runId` / `counters`：拒绝——会侵入 `LlmChatPort`、`PromptBuilder`、`ToolExecutor` 等公共接口签名，破坏向后兼容性。

---

## R2. 日志字段注入、保护与 `null` Token 修复（对应 `FR-002` / `FR-009` / `FR-010`）

- **现状核实**：
  1. `packages/core/src/logger/logger.ts` 当前 `PROTECTED_CONTEXT_KEYS = new Set(["traceId", "release"])`；`sanitizeLogArgs()` 与 `mixin()` 仅自动注入 `traceId` 与 `release`。
  2. **发现现存 Bug**：`packages/core/src/logger/sanitize-log.ts:65-75` 的 `isSensitiveKey(key, value)` 仅在 `typeof value === "number" && Number.isFinite(value)` 时放行 `SAFE_NUMERIC_TOKEN_KEYS`（含 `inputtokens`、`outputtokens`、`totaltokens`）。当模型返回缺失或异常用量（`null`）时，`"token"` 子串匹配会把 `inputTokens: null` / `totalTokens: null` 误脱敏为 `"[REDACTED]"`，违反 `spec.md` FR-009 与 SC-004！
  3. 全仓 grep 确认无任何既有日志调用点将 `runId`、`agentName`、`channel`、`storeMode`、`iteration`、`llmCallId`、`toolIndex` 用于其他语义，无命名冲突。
- **Decision**：
  1. 在 `logger.ts` 将 `PROTECTED_CONTEXT_KEYS` 扩展为 `traceId`、`release`、`runId`、`agentName`、`channel`、`storeMode`、`iteration`、`llmCallId`、`toolIndex`；从 `getAgentRunContext()` 读取投影字段（仅投影存在的白名单字段，绝不投影 `userId`、`sessionId`、`workspaceDir`、`agentProfile`）。无 `agentRun` 时全部省略。
  2. 修改 `sanitize-log.ts` 的 `isSensitiveKey`，对 `SAFE_NUMERIC_TOKEN_KEYS` 允许 `(typeof value === "number" && Number.isFinite(value)) || value === null`；其余值（如字符串、对象、数组、布尔）仍严格脱敏为 `"[REDACTED]"`。
- **Rationale**：最小化改动修复真实缺陷，确保 `debug` 与 `info` 级别下 Token 缺失严格为 `null`，同时保持 L1 脱敏防线不放宽。
- **Alternatives considered**：
  - 在 `ProviderService` 省略 `null` Token 字段：拒绝——违背 `spec.md` FR-009 与上游设计 §7“缺失或异常用量保持 `null`”的契约。

---

## R3. 失败阶段与主因传递（无错误文案解析，对应 `FR-005` / `FR-007`）

- **现状核实**：`ReActLoop`、`ProviderService`、`ToolExecutor` 均抛出 `OryxError` 或原始 `Error`；其中 `ProviderService` 会将模型失败包装为 `new OryxError("Model request failed", { code: "INTERNAL_ERROR", cause })`，将成功审计失败包装为 `new OryxError("Failed to record LLM call", { code: "INTERNAL_ERROR", cause })`。若外层 `AgentService` 仅凭 `INTERNAL_ERROR` 或错误文案推断阶段，极易误判。
- **Decision**：在 `packages/core/src/context/request-context.ts`（或 `agent-log.ts`）维护模块级 `WeakMap<object, AgentRunFailureMeta>`，导出 `tagAgentRunFailure(error, { stage, reason })` 与 `readAgentRunFailure(error)`。各组件仅在**实际向上抛出的异常对象**上挂载 `{ stage, reason }`；`AgentService` 结合 `signal?.aborted`（区分上游主动取消 vs 内部 `TimeoutError`）判定唯一终态。
- **Rationale**：
  - 零侵入：不修改 `OryxError` 公共字段、不影响 `toEqual` / `JSON.stringify` / `cause` 链，也不影响被捕获吞掉的局部错误。
  - `ProviderService` 与 `ToolExecutor` 在故障源头准确标记阶段，外层无需猜测文案。
- **Alternatives considered**：
  - 解析 `error.message` 匹配关键词：拒绝——直接违反 `spec.md` FR-005 与 FR-010。
  - 往 `OryxError` 新增公共字段：拒绝——改变公共错误对象结构，可能影响既有测试与 API 错误映射。

---

## R4. `ProviderService` 日志注入兼容与双失败测试冲突（对应 `FR-007` / `FR-011`）

- **现状核实**：
  - `packages/provider/src/provider-service.ts:22` 定义 `readonly logger?: Pick<Logger, "error">;`，默认 `createLogger()`。
  - `packages/provider/src/provider-service.test.ts:25` 传入 `{ error: vi.fn() }`；第 `189` 行在 `failed = true`（模型失败 + 审计失败）与 `failed = false`（模型成功 + 审计失败）两种情形下均断言 `expect(logger.error).toHaveBeenCalledTimes(1)`。
  - `provider-service.ts:139-147` 现有 `llm_audit_write_failed` 将 `err` 传入字符串 `this.safeMessage(cause)`（L1 脱敏器会将其转为 `{ type: "Error", summary: ... }`）。
- **Decision**：
  1. 在 `@oryxjs/core` 导出 `AgentRuntimeLogger = Pick<Logger, "error"> & Partial<Pick<Logger, "debug" | "info" | "warn">>`。
  2. `ProviderService` 将 `logger` 类型放宽为 `AgentRuntimeLogger`（保留 `createLogger()` 默认值），`debug?.` / `info?.` / `warn?.` 安全可选调用；`error` 仍直接调用。
  3. 模型失败且审计失败（双失败）时，**必须**按序记录 `llm_call_failed`（`error`，或主动取消时 `warn`）和 `llm_audit_write_failed`（`error`，复用同一 `llmCallId`，`callOutcome: "failed"`），并保持 `record()` 不重抛，由外层 `AgentService` 归因为 `stage="model"`。
  4. **显式记录**：在 Implement 阶段同步更新 `packages/provider/src/provider-service.test.ts:189`——`failed=true` 时断言 `llm_call_failed` 与 `llm_audit_write_failed` 各 1 次；`failed=false` 时断言 `llm_call_completed` 与 `llm_audit_write_failed` 各 1 次。
  5. `llm_audit_write_failed` 的 `err` 改用 `sanitizeErrorSummary(cause)`（不再把原始错误消息文本拼入 `err`），进一步符合设计 §7 默认不输出原始 message 的要求。
- **Rationale**：同时满足事件单一归属、双失败各自记录一次、向后兼容 `{ error }` 注入与零敏感泄漏。
- **Alternatives considered**：
  - 为了迁就旧测试 `toHaveBeenCalledTimes(1)` 将 `llm_call_failed` 降为 `warn`：拒绝——扭曲事件严重级别（设计 §4.2 明确非取消模型失败为 `error`）。

---

## R5. 可选 `logger` 默认行为：`AgentService` / `ReActLoop` / `ToolExecutor`

- **现状核实**：`AgentService`、`ReActLoop`、`ToolExecutor` 当前构造函数均不接收 `logger`；`apps/cli/src/runtime.ts:74-82` 装配三者，且已持有写往 `stderr` 的 `ctx.logger`。
- **Decision**：为 `AgentService`、`ReActLoop`、`ToolExecutor` 增加可选 `logger?: AgentRuntimeLogger`（可通过构造函数末尾可选参数或可选 `options` 注入，`AgentService` 额外支持可选 `storeMode?: AgentRunStoreMode`）。未传入 `logger` 时默认静默（不回退到写 `stdout` 的 `createLogger()`）；`apps/cli/src/runtime.ts` 统一传入 `ctx.logger` 与 `storeMode: ephemeral ? "memory" : "postgres"`。
- **Rationale**：保持库包与既有测试零噪声（避免测试意外打印日志到 `stdout`），同时确保 CLI 入口 100% 写入 `stderr`；向后兼容所有未传 `logger` 的调用方。
- **Alternatives considered**：
  - 三者均默认 `createLogger()`：拒绝——`pino` 默认目的地是 `stdout`，任何未传 logger 的嵌入式/CLI/测试调用都可能污染 `stdout`。

---

## R6. MCP 失败来源标识（落实 `PC-2` Option A）与沙箱拒绝分类

- **现状核实**：
  - `packages/tool/src/tool-registry.ts` 内部已维护 `source: "builtin" | "mcp"`，但 `ToolLookup`（`packages/core/src/contracts/agent-runtime.ts:30-34`）未暴露。
  - 所有内置工具（`http-tools.ts`、`web-search.ts`、`notify.ts`、`whitelist-sandbox.ts`、`file-search.ts`）均将 `SandboxViolationError` 向上抛出，不会被内部吞掉（`file-search.ts` 仅跳过不可读子目录）。
  - `packages/tool/src/mcp-tool-adapter.ts` 对参数非法、远端 `isError`、异常均返回普通 `failure(...)`，无结构化分类码。
  - 既有精简 mock 实现见 `apps/cli/src/cli-commands.test.ts:99`、`packages/core/src/agent/agent-service.test.ts:35`、`tool-executor.test.ts:27`。
- **Decision**：
  - 在 `ToolLookup` 新增可选 `getToolSource?(toolName: string, profile: AgentProfile): ToolSource | undefined`（`ToolSource = "builtin" | "mcp"`）；`ToolRegistry` 实现之并复用 `isAuthorized(entry, profile)` 防止探测未授权工具。
  - `ToolExecutor` 通过可选调用 `this.tools.getToolSource?.(toolName, profile)` 获取来源；失败分类仅依据明确控制流与异常类型：`unauthorized` / `invalid_args` / `unavailable` / `sandbox_denied`（`error instanceof SandboxViolationError`）/ `cancelled`（`signal?.aborted`）/ 通用 `tool_failed`。已知 `source === "mcp"` 时在工具事件附加 `source: "mcp"`。
  - 不修改 `McpToolAdapter` 或 `ToolResult` 返回契约，严禁解析错误文案。
- **Rationale**：完全落实 2026-12-21 `PC-2` Option A 澄清，零破坏兼容全部既有 mock。

---

## R7. 事件默认级别与 `toolCallId` 安全校验（对应 `PC-4`）

- **现状核实**：`docs/agent-runtime-logging-design.md` §4.2 给出事件级别建议值，§7 给出 `toolCallId` 建议规则（1–128 位字母、数字、下划线或短横线，且拒绝疑似凭据前缀）。
- **Decision**：固化为本批契约（详见 [`contracts/agent-runtime-logging.md`](./contracts/agent-runtime-logging.md)）：
  - `TOOL_CALL_ID_RE = /^[A-Za-z0-9_-]{1,128}$/`，并复用 `http-trace.ts` 的凭据特征拒绝思路（拒绝 `sk-`、`ghp_`/`gho_`/`ghu_`/`ghs_`/`ghr_`、`bearer`、`basic` 等前缀，以及长度/字符集不符的值）。不合格时在日志中省略 `toolCallId`，保留 `toolIndex`；业务侧原始 `toolCallId` 绝不改写。
  - 事件级别严格沿用设计 §4.2：`info` 看运行/模型/工具主要结果，`debug` 看起点/会话/轮次/上下文细节，`warn` 看取消、达到上限、可恢复工具失败/拒绝，`error` 看阻断性故障、批次拒绝、执行异常与审计写入失败。
- **Rationale**：在 CLI 默认 `LOG_LEVEL=warn` 下保持安静简洁；排查时 `LOG_LEVEL=info` 即可还原主干结果，`LOG_LEVEL=debug` 展开完整步骤。

---

## R8. 模型失败受控 `reason` 分类与现仓测试依赖核实

- **现状核实**：`ProviderService` 使用 `@ai-sdk/*` 与 `AbortSignal.any([signal, timeout])`（`provider-service.test.ts:192-211` 已验证取消抛出 `AbortError`，超时抛出 `TimeoutError`）。`packages/core/src/logger/logger.test.ts` 与 `packages/core/src/agent/agent-service.test.ts`、`react-loop.test.ts`、`tool-executor.test.ts` 均使用 Vitest `^5.1.1`。
- **Decision**：模型失败 `reason` 仅从受控信号提取：
  1. 找不到适配器 → `provider_not_found`（不进入适配器调用）
  2. 上游 `signal?.aborted` 或错误名 `AbortError`（且非内部 `timeout.aborted`）→ `cancelled`
  3. 内部 `timeout.aborted` 或错误名 `TimeoutError` → `timeout`
  4. 错误对象存在数值 `statusCode` / `status` 属性：`429 → rate_limited`，`401` / `403 → auth_failed`，`>= 500 → upstream`
  5. 其余已进入适配器后的抛错 → `upstream`；非预期未知来源 → `unknown`。
  - 严禁从 `error.message` 文本正则猜测 `timeout` / `rate_limited` / `401`。
- **Rationale**：保证 100% 确定性与零文本误判，且与 `spec.md` FR-005 / FR-010 完全一致。
