# Implementation Plan: Agent 运行日志与 CLI 排查（L3）

**Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支） | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)\
**Feature Dir**: `specs/015-agent-runtime-logging`

**Input**:

- 需求规格：[`specs/015-agent-runtime-logging/spec.md`](./spec.md)（含 2026-12-21 澄清固化的 `PC-2` Option A）
- 主设计稿：[`docs/agent-runtime-logging-design.md`](../../docs/agent-runtime-logging-design.md) 全文
- 共享日志契约：[`docs/structured-logging-design.md`](../../docs/structured-logging-design.md) §4、§5、§7、§11（L3）
- 既有规格参照：[`007`](../007-workspace-and-provider/spec.md)、[`008`](../008-react-session-and-cli/spec.md)、[`009`](../009-tool-mcp-and-notify/spec.md)、前置 L1 规格 [`014`](../014-structured-logging/spec.md)（已提交于 `7ba1b9d`）

## Summary

在零新增运行时依赖、零数据库 Schema 变更、不重写 ReAct 控制流与业务返回/重试/审计语义的前提下，于 `@oryxjs/core`、`@oryxjs/provider`、`@oryxjs/tool` 与 `@oryxjs/cli` 落地 L3 Agent 运行日志与 CLI 排查能力：

1. **运行级异步作用域与计数隔离**：扩展 `packages/core/src/context/request-context.ts`，在 `AgentService.process()` 入口最前端（早于取消检查、输入校验与会话获取）创建独立 `runId` 与可变计数状态，嵌套维护 `iteration`、`llmCallId`、`toolIndex`，并在退出后恢复外层上下文。
2. **受保护日志投影与 `null` Token 修复**：扩展 `packages/core/src/logger/logger.ts` 自动注入并保护运行上下文投影字段；同时修复 `packages/core/src/logger/sanitize-log.ts` 现存缺陷——确保缺失的 `inputTokens` / `outputTokens` / `totalTokens` 为 `null` 时保留 `null` 而非误脱敏为 `"[REDACTED]"`。
3. **事件单一归属与兼容注入**：按 `AgentService`、`ReActLoop`、`ProviderService`、`ToolExecutor` 严格划定唯一记录者，使用 `WeakMap` 轻量失败元数据标记传递受控 `stage` / `reason`（不篡改错误对象）；`ProviderService` 兼容既有 `{ error }` 最小注入；`ToolLookup` 新增可选 `getToolSource?`（`ToolRegistry` 实现，落实 `PC-2` Option A）。
4. **CLI 装配与排查文档**：`apps/cli/src/runtime.ts` 将同一 `ctx.logger`（写入 `stderr`，默认 `warn`）注入运行组件并显式传入 `storeMode`（`postgres` / `memory`），更新 CLI 排查文档与 `jq` 示例。

## Technical Context

**Language/Version**: TypeScript `^7.0.2`（`strict: true`、`noUncheckedIndexedAccess: true`）、Node.js `>=22.13`、全仓 ESM（`"type": "module"`）、`pnpm@11.5.2` + Turborepo `^2.11.13`\
**Primary Dependencies**（均来自现仓 `package.json`，**零新增依赖**）:

- `@oryxjs/core`：`pino ^10.4.0`、`pino-pretty ^13.2.0`、`yaml ^2.9.1`、`zod ^4.6.7`、Node.js 原生 `node:async_hooks` / `node:crypto`
- `@oryxjs/provider`：`@oryxjs/core workspace:*`、`ai ^7.1.5`、`@ai-sdk/anthropic ^4.0.120`、`@ai-sdk/openai ^4.0.134`、`@ai-sdk/openai-compatible ^3.0.105`、`zod ^4.6.7`
- `@oryxjs/tool`：`@oryxjs/core workspace:*`、`@modelcontextprotocol/sdk 1.32.2`、`zod ^4.6.7`
- `@oryxjs/cli`：`@oryxjs/{core,provider,storage,tool} workspace:*`、`commander ^15.1.0`、`yaml ^2.9.1`、`zod ^4.6.7`\
  **Storage**: 无数据库变更；复用既有 `agent_sessions`、`llm_calls`、`tool_invocations` 表（见 `packages/storage/prisma/schema.prisma`，无 `run_id` / `llm_call_id` 列）；`--ephemeral` 使用内存存储。\
  **Testing**: Vitest `^5.1.1`、Biome `^2.6.9`（禁裸 `console.log`）、`tsc --noEmit`、`pnpm verify`、`pnpm build`\
  **Target Platform**: Node.js 服务端 / 本地 CLI 终端（POSIX / macOS / Linux），`jq` 用于排查命令示例\
  **Project Type**: pnpm + Turborepo Monorepo（库包 `packages/*` + 接入层 `apps/cli`）\
  **Performance Goals**: 单次运行日志构造与脱敏开销保持毫秒级以下内存操作，无额外网络 I/O、无同步重试、不改变模型/工具调用计时口径\
  **Constraints**:
- 严禁改变 ReAct 控制流、业务返回、取消/超时、Sandbox 拦截顺序或审计写入契约
- 严禁修改 PostgreSQL Schema 或增加迁移；严禁将独立 CLI 日志上送 Loki/Grafana
- CLI 诊断日志仅写 `stderr`，`stdout` 保持纯净机器/用户输出
- `debug` 与失败分支均执行同样脱敏与字段白名单投影\
  **Scale/Scope**: 仅覆盖 L3（4 个核心运行组件 + 2 个 core 基础模块 + CLI 装配 + 排查文档 + 自动化测试），不触碰 Web HTTP（L2）、发布流水线（L4）与日志平台（L5/L6）

## Constitution Check

_GATE: Phase 0 前核验 & Phase 1 设计后复核（依据 [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) v2.0.0）_

| 原则 / 约束                                                                                    | Phase 0 前评估 | Phase 1 设计后复核 | 说明                                                                                               |
| ---------------------------------------------------------------------------------------------- | -------------- | ------------------ | -------------------------------------------------------------------------------------------------- |
| I. 单机内核优先（YAGNI）                                                                       | PASS           | PASS               | 仅扩展单机进程内可观测性，未引入分布式追踪、Loki SDK 或新框架                                      |
| II. ReAct 与工具执行统一掌控                                                                   | PASS           | PASS               | 不改变 ReAct 控制流、迭代上限、工具调用配对或自动工具关闭约束                                      |
| III. 能力职责分离，契约优先                                                                    | PASS           | PASS               | 严格保持 `apps/cli → {provider,tool,storage} → core` 单向依赖；`packages/*` 无反向依赖             |
| IV. 工具受控，安全与密钥零容忍                                                                 | PASS           | PASS               | 复用 L1 强脱敏，严禁原文/载荷/原始 `sessionId`/疑似凭据 `toolCallId` 进日志，不改 Sandbox 拦截顺序 |
| V. 分阶段审计，持久化可恢复                                                                    | PASS           | PASS               | 零 Schema 变更，不伪造 Token/耗时/成功状态，保留现有审计入库与失败语义                             |
| VI. 可演示、可检查                                                                             | PASS           | PASS               | 提供 Vitest 自动化分层验证、CLI 实测命令与 Mock vs 真实环境分开留档方案（见 `quickstart.md`）      |
| VII. 规格、方案、任务与实现一致                                                                | PASS           | PASS               | 本方案完全承接 `spec.md`（含 `PC-2` Option A），无未记录的范围漂移                                 |
| 技术栈约束（Node>=22.13、ESM、Zod、AsyncLocalStorage、Vitest、Biome、pino 禁裸 `console.log`） | PASS           | PASS               | 全部沿用现仓工具链，无新依赖、无 ESLint/Prettier 混用、无裸 `console.log`                          |

**门禁结论**：PASS（无宪章违例，无阻断性未决项；`Complexity Tracking` 为空）。

## 新公共契约与关键决策标记

以下为本批相对现仓新增/调整的最小公共契约与关键修复（详见 [`research.md`](./research.md) 与 [`contracts/agent-runtime-logging.md`](./contracts/agent-runtime-logging.md)）：

| 编号 | 类型                                   | 位置                                                                                 | 内容                                                                                                                                                                                                                                                                                                                                                           | 兼容性                                                          |
| ---- | -------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| D-1  | 新增可选契约（`PC-2` Option A）        | `packages/core/src/contracts/agent-runtime.ts`、`packages/tool/src/tool-registry.ts` | 新增 `ToolSource = "builtin" \| "mcp"` 与 `ToolLookup.getToolSource?(toolName, profile)`，`ToolRegistry` 实现之                                                                                                                                                                                                                                                | 向后兼容：方法可选，既有精简 `ToolLookup` mock 无需修改         |
| D-2  | 新增运行上下文与 logger 导出（`PC-1`） | `packages/core/src/context/request-context.ts`、`packages/core/src/index.ts`         | 新增 `AgentRunContext`、`AgentRunScope`、`AgentRunStage`、`AgentRunCounters`、`AgentRunStoreMode`、`runWithAgentContext`、`withAgentScope`、`getAgentRunContext`、`recordAgentCounter`、`tagAgentRunFailure`、`readAgentRunFailure`、`isValidToolCallId`、`AgentRuntimeLogger`（`Pick<Logger, "error"> & Partial<Pick<Logger, "debug" \| "info" \| "warn">>`） | 向后兼容：`RequestContext` 既有字段不变，非运行路径省略运行字段 |
| D-3  | 现有组件可选注入扩展                   | `AgentService`、`ReActLoop`、`ToolExecutor`、`ProviderService`                       | 均为可选参数（`logger?` / `storeMode?`）；`ProviderService` 扩展为 `AgentRuntimeLogger` 并保留 `createLogger()` 默认值；`AgentService` / `ReActLoop` / `ToolExecutor` 默认无注入时静默不污染 stdout                                                                                                                                                            | 向后兼容：既有调用与 `{ error: vi.fn() }` 注入零破坏            |
| D-4  | **Bug 修复（设计期发现）**             | `packages/core/src/logger/sanitize-log.ts`                                           | `isSensitiveKey` 对 `SAFE_NUMERIC_TOKEN_KEYS` 增加 `value === null` 豁免，防止缺失的 `inputTokens` / `outputTokens` / `totalTokens` 被误脱敏为 `"[REDACTED]"`                                                                                                                                                                                                  | 修复缺陷；字符串/对象型同名键仍严格脱敏                         |
| D-5  | **既有测试断言更新（设计期发现）**     | `packages/provider/src/provider-service.test.ts:189`                                 | 双失败（模型失败 + 审计失败）场景下现网会依次记录 `llm_call_failed` 与 `llm_audit_write_failed` 两条 `error` 日志，原测试 `expect(logger.error).toHaveBeenCalledTimes(1)` 须更新为按事件分别断言                                                                                                                                                               | 须在任务阶段同步更新，非行为回归                                |

## Project Structure

### Documentation (this feature)

```text
specs/015-agent-runtime-logging/
├── spec.md                              # 需求规格（已完成 Clarify）
├── checklists/requirements.md           # 规格质量清单（16/16）
├── plan.md                              # 本文件
├── research.md                          # Phase 0 技术核实、备选方案与风险决策
├── data-model.md                        # Phase 1 运行上下文、事件结构、状态机与校验规则（无 DB 表）
├── contracts/
│   └── agent-runtime-logging.md         # Phase 1 事件契约、接口扩展、失败归因与 CLI 查询契约
└── quickstart.md                        # Phase 1 分层验证与 CLI 排查指南
```

### Source Code (repository root — 实际修改/新增范围)

```text
packages/core/src/
├── context/
│   └── request-context.ts               # [改] 扩展 AgentRunContext / 嵌套作用域 / 计数隔离 / 失败标记 WeakMap
├── contracts/
│   └── agent-runtime.ts                 # [改] 新增 ToolSource 与 ToolLookup.getToolSource? 可选方法
├── logger/
│   ├── sanitize-log.ts                  # [改] 修复 SAFE_NUMERIC_TOKEN_KEYS 对 null 值的误脱敏
│   ├── logger.ts                        # [改] 注入并保护 runId/agentName/channel/storeMode/iteration/llmCallId/toolIndex；导出 AgentRuntimeLogger
│   ├── agent-log.ts                     # [新] Agent 运行日志辅助（isValidToolCallId、安全工具名、失败原因枚举与分类辅助、受控枚举常量）
│   └── agent-log.test.ts                # [新] 校验、脱敏（含 null Token）、保护字段与非运行省略测试
├── agent/
│   ├── agent-service.ts                 # [改] 入口最前端建立运行作用域；唯一负责 run_started / session_load* / session_save* / 唯一互斥终态
│   ├── react-loop.ts                    # [改] 唯一负责 iteration_started / context_loaded / tool_calls_rejected 与轮次作用域
│   ├── tool-executor.ts                 # [改] 唯一负责 tool_call_* / tool_audit_write_failed，支持可选 ToolLookup.getToolSource?
│   ├── agent-service.test.ts            # [改/增] 并发隔离、预取消、上限后保存失败、终态互斥、日志故障降级
│   ├── react-loop.test.ts               # [改/增] 多轮、批次校验失败、上限、轮次递增与恢复
│   └── tool-executor.test.ts            # [改/增] sandbox_denied、MCP source="mcp" / 精简 mock 省略、非法 toolCallId、审计失败
└── index.ts                             # [改] 导出新增类型与 helper

packages/provider/src/
├── provider-service.ts                  # [改] 兼容 AgentRuntimeLogger；生成 llmCallId；唯一负责 llm_call_* / llm_audit_write_failed；失败标记
└── provider-service.test.ts             # [改] 更新双失败断言（L189），新增 llmCallId、最小 logger 兼容、null Token 与受控 reason 断言

packages/tool/src/
├── tool-registry.ts                     # [改] 实现 getToolSource(name, profile) 返回已授权工具的 "builtin" | "mcp"
└── tool-registry.test.ts                # [改/增] 覆盖已授权/未授权/MCP/builtin 来源查询（或对应已有测试文件，Implement 前核实文件名）

apps/cli/src/
├── runtime.ts                           # [改] 将同一 ctx.logger 注入 AgentService/ReActLoop/ToolExecutor/ProviderService，并传入 storeMode
└── cli-io.test.ts / cli-commands.test.ts # [改/增] CLI stdout/stderr 分流、warn/info/debug 过滤、双提问 runId 隔离验证

docs/
└── agent-runtime-logging-design.md      # [按需小改] 实施验收后更新顶部状态与真实 CLI 复核说明（或另补 Troubleshooting 段；不改变架构结论）
```

**依赖方向（严格单向）**：
`apps/cli` → `@oryxjs/provider`、`@oryxjs/tool`、`@oryxjs/storage` → `@oryxjs/core`（禁止反向依赖或循环依赖；`packages/*` 不依赖 React / TanStack）。

## 核心架构设计

### 1. 唯一事件记录者矩阵

| 组件                                | 负责事件                                                                                                                                                                                       | 级别（`design §4.2` 基线）                                                                | 边界                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `AgentService`                      | `agent_run_started`、`agent_session_loaded`、`agent_session_load_failed`、`agent_session_saved`、`agent_session_save_failed`、`agent_run_completed`、`agent_run_failed`、`agent_run_cancelled` | `info` / `debug` / `error` / `error` / `debug` / `info`（上限 `warn`） / `error` / `warn` | 唯一判断整轮终态与是否提交；在 `signal?.throwIfAborted()` 和输入校验前建立运行作用域 |
| `ReActLoop`                         | `agent_iteration_started`、`agent_context_loaded`、`agent_tool_calls_rejected`                                                                                                                 | `debug` / `debug` / `error`                                                               | 维护 `iteration` 作用域（1..maxIterations）；不重复记录模型或工具结果                |
| `ProviderService`                   | `llm_call_started`、`llm_call_completed`、`llm_call_failed`、`llm_audit_write_failed`                                                                                                          | `debug` / `info` / `error`（取消 `warn`） / `error`                                       | 每次进入适配器前生成 `llmCallId`；找不到适配器时不发 `llm_call_*`；结果先于审计写入  |
| `ToolExecutor`                      | `tool_call_started`、`tool_call_completed`、`tool_call_failed`、`tool_audit_write_failed`                                                                                                      | `debug` / `info` / `warn`（执行异常 `error`） / `error`                                   | 统一记录内置与 MCP 工具；每轮按序编号 `toolIndex`；结果先于审计写入                  |
| `McpClientService` / `ToolRegistry` | 维持既有 `mcp_server_unavailable`、`mcp_close_failed`、`tool_duplicate_ignored`                                                                                                                | `warn`                                                                                    | 启动/关闭可能早于任何运行，无运行上下文时不虚构 `runId`                              |
| `apps/cli`                          | 仅装配 `ctx.logger` 与 `storeMode`                                                                                                                                                             | CLI 默认 `warn`                                                                           | 不记录用户输入/回复，不重复记录运行终态                                              |

### 2. 运行级作用域与计数隔离

```mermaid
flowchart TD
    A["AgentService.process()"] --> B["解析/生成 traceId + 生成 runId + 初始化独立 Counters"]
    B --> C["runWithAgentContext(run, async () => ...)"]
    C --> D["emit agent_run_started"]
    D --> E["检查取消 & 校验输入 (stage=input)"]
    E --> F["sessions.getOrCreate (stage=session_load)"]
    F --> G["withAgentProfile(userId, profile) — 保留原 traceId/runId/counters"]
    G --> H["ReActLoop: for iteration = 1..max"]
    H --> I["withAgentScope({ iteration })"]
    I --> J["prompts.build (stage=prompt)"]
    J --> K["ProviderService.chat: withAgentScope({ llmCallId })"]
    K --> L["批次校验 toolCalls (stage=tool_validation)"]
    L --> M["ToolExecutor.execute: withAgentScope({ toolIndex, toolCallId? })"]
    M --> N["check abort & sessions.save (stage=session_save)"]
    N --> O["唯一终态: completed / failed / cancelled"]
```

- 每次 `process()` 创建全新不可共享的 `counters = { iterations: 0, modelCalls: 0, toolCalls: 0, toolFailures: 0 }`；所有计数在**实际执行点**更新，不受 `LOG_LEVEL` 过滤影响。
- `withAgentScope` 与 `runWithAgentContext` 均基于 Node.js `AsyncLocalStorage.run(...)`，异步 `await` 并发交错互不污染，函数返回或抛错后自动恢复父上下文。
- **独立调用无运行上下文**：`ProviderService.chat()` 或 `ToolExecutor.execute()` 在没有外层 `AgentRunContext` 时仍可运行；此时 `getAgentRunContext()` 返回 `undefined`，`logger` 省略 `runId` / `agentName` / `channel` / `storeMode` / `iteration` / `llmCallId` / `toolIndex`（若存在 `traceId` 则保留），绝不虚构运行标识。

### 3. 拒绝、取消、超时与审计失败顺序

1. **预先取消**：`AgentService.process()` 先建立作用域并发 `agent_run_started`，随后 `signal?.throwIfAborted()` 抛出取消异常 → 唯一终态 `agent_run_cancelled`（`warn`，`iterations=0`）。
2. **输入校验失败**：`stage="input"`、`reason="invalid_input"` → `agent_run_failed`（`error`，`iterations=0`）。
3. **会话加载失败**：`agent_session_load_failed` → `agent_run_failed(stage="session_load")`（`iterations=0`）。
4. **找不到适配器**：`ProviderService` 不创建 `llmCallId`、不发 `llm_call_*`，标记 `tagAgentRunFailure(err, { stage: "model", reason: "provider_not_found" })` → `agent_run_failed(stage="model", reason="provider_not_found", modelCalls=0)`。
5. **模型成功 + 审计失败**：`llm_call_completed` → `llm_audit_write_failed`（同 `llmCallId`，`callOutcome="succeeded"`）→ `agent_run_failed(stage="model_audit")`。不得重报 `llm_call_failed`。
6. **模型失败 + 审计失败（双失败）**：`llm_call_failed` → `llm_audit_write_failed`（同 `llmCallId`，`callOutcome="failed"`）→ `agent_run_failed(stage="model")`（主因保持 `model`，原异常传播顺序不变）。
7. **工具调用批次校验失败**：`agent_tool_calls_rejected`（`reason`: `missing_id` / `missing_name` / `duplicate_id`）→ `toolCalls` 不增加、零调度 → `agent_run_failed(stage="tool_validation")`。
8. **工具拒绝/失败但运行继续**：`tool_call_failed`（`toolFailures++`，不打 `tagAgentRunFailure`）；原因仅依明确信号：`unauthorized`、`invalid_args`、`unavailable`、`sandbox_denied`、取消 `cancelled`、否则 `tool_failed`（MCP 工具附 `source="mcp"`）。下一轮正常回答并保存成功 → `agent_run_completed`（`toolFailures>=1`）。
9. **工具成功 + 审计失败**：`tool_call_completed` → `tool_audit_write_failed`（同 `toolIndex` / 安全 `toolCallId`，`callOutcome="succeeded"`）→ `agent_run_failed(stage="tool_audit")`，不重跑工具。
10. **达到上限后保存失败**：`agent_session_save_failed` → `agent_run_failed(stage="session_save")`，**严禁**先发 `agent_run_completed`。
11. **上游取消 vs 模型内部超时**：仅当上游 `signal.aborted === true` 且异常源自取消时输出 `agent_run_cancelled`；当 `ProviderService` 内部 `TimeoutError` 触发且上游 `signal` 未取消时输出 `agent_run_failed(stage="model", reason="timeout")`。若取消在 `sessions.save()` 期间到达，终态以实际返回或抛错为准。

### 4. 非敏感字段、缺失 Token 与查询限制

- **允许字段白名单**：详见 [`data-model.md`](./data-model.md) 与 [`contracts/agent-runtime-logging.md`](./contracts/agent-runtime-logging.md)。严禁输入/回复/Prompt/推理文本/历史/工具载荷/命令/路径/URL/MCP 环境变量/原始异常/SDK 请求对象/原始 `sessionId`。
- **缺失 Token 保留 `null`**：修复 `sanitize-log.ts` 后，`inputTokens` / `outputTokens` / `totalTokens` 在有效安全非负整数时保留数值，缺失或非法时保留 `null`（字符串/对象型同名键仍替换 `"[REDACTED]"`）。
- **按 ID 查询与内存模式限制**：CLI 默认 `warn` 写 `stderr`，`LOG_LEVEL=debug` 可展开完整轨迹；`--ephemeral` 仅写内存无数据库审计记录；持久模式仅支持按 `traceId` + 时间/模型/工具名候选匹配既有审计表（无 `run_id` / `llm_call_id` 列）；独立 CLI 日志不进入 Loki/Grafana。

## 失败回退与兼容策略

- **日志写入异常**：沿用 L1 `wrapLogger` 与 `attachSafeErrorListener` 静音兜底，对新增 helper（记录事件、读取 `toolCallId`、查 `getToolSource`、标记失败元数据）全部包裹安全降级，绝不掩盖原异常、不改变业务返回或触发重试。
- **既有调用方兼容**：
  - `ProviderService` 仍接受 `{ error }` 最小注入（`debug?.` / `info?.` / `warn?.` 可选调用）。
  - `ToolLookup` 的 `getToolSource?` 可选，既有精简 mock 无需改动，运行时缺失该方法仅省略 `source`。
  - `AgentService` / `ReActLoop` / `ToolExecutor` 的 `logger` 与 `storeMode` 均可选，未传入时不输出、不报错。
- **回退方案**：由于无 DB 迁移、无新依赖、无业务控制流改动，若某版本日志出现泄漏或异常，可直接回滚本批代码提交，无需数据恢复。

## 测试分层与人工验证

| 层级                                                  | 验证方式                                                                         | 覆盖重点                                                                                                                                                            | 环境标签                        |
| ----------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 单元测试（`packages/core`）                           | Vitest（`agent-log.test.ts`）                                                    | `isValidToolCallId`、`sanitize-log` `null` Token 豁免、运行字段保护、非运行上下文省略、循环引用/超深/敏感键脱敏                                                     | Mock / 离线                     |
| 组件集成测试（`packages/core`）                       | Vitest（`agent-service.test.ts`、`react-loop.test.ts`、`tool-executor.test.ts`） | 并发隔离、预取消、输入校验、会话加载/保存失败、上限后保存失败、批次拒绝、`sandbox_denied`、MCP `source="mcp"` 与精简 mock 省略、日志抛错降级、`warn` 过滤下计数保真 | Mock / 离线                     |
| 组件集成测试（`packages/provider` / `packages/tool`） | Vitest（`provider-service.test.ts`、`tool-registry` 测试）                       | `llmCallId` 一致性、`provider_not_found`、单/双失败顺序与主因、最小 `{ error }` logger 兼容、取消 vs 超时、`getToolSource` 授权校验                                 | Mock / 离线                     |
| CLI 集成测试（`apps/cli`）                            | Vitest（`cli-io.test.ts` 等）                                                    | `stdout`/`stderr` 分流、`warn`/`info`/`debug` 分层、双提问 `runId` 隔离、`storeMode` 注入                                                                           | Mock / 离线                     |
| 人工 / 真实环境验证                                   | 按 [`quickstart.md`](./quickstart.md)                                            | 真实 CLI `--ephemeral` + `jq` 筛选时间线；有 PostgreSQL 时核对 `traceId` 候选查询；如有真实模型/MCP 则**单独**登记实测结果，不得与 Mock 混写                        | 本地实测 / 真实联调（分开登记） |
| 工程门禁                                              | `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build`   | 全仓零警告/错误、无裸 `console.log`、无未授权依赖变更                                                                                                               | 离线门禁                        |

## FR → 设计位置映射

| FR     | 核心需求                                                                    | 主要设计位置                                                                                                 |
| ------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| FR-001 | 入口最前端创建 `runId`、覆盖取消/输入/会话/循环/审计/保存、退出恢复         | `request-context.ts`、`agent-service.ts`                                                                     |
| FR-002 | `traceId` 优先级与非法跳过；`agentName`/`channel`/`storeMode` 投影          | `request-context.ts`、`logger.ts`、`http-trace.ts`、`apps/cli/src/runtime.ts`                                |
| FR-003 | 独立调用/MCP 启停不虚构 `runId`/`iteration`                                 | `logger.ts`（无运行上下文省略）、`mcp-client-service.ts`、`tool-registry.ts`                                 |
| FR-004 | 事件单一归属原则                                                            | 本文件「唯一事件记录者矩阵」、`agent-service.ts`、`react-loop.ts`、`provider-service.ts`、`tool-executor.ts` |
| FR-005 | 终态严格互斥、仅保存成功后 `completed`、固定 `stage`/`reason`、执行点计数   | `agent-service.ts`、`request-context.ts`（`Counters` + `WeakMap` 失败标记）                                  |
| FR-006 | `llmCallId`、`toolIndex`、无适配器不发 `llm_call_*`                         | `provider-service.ts`、`react-loop.ts`、`tool-executor.ts`                                                   |
| FR-007 | 结果先于审计写入、单/双失败顺序与主因保留                                   | `provider-service.ts`、`tool-executor.ts`、`agent-service.ts`                                                |
| FR-008 | 工具批次校验失败零调度；单工具失败不必然中止运行                            | `react-loop.ts`、`tool-executor.ts`                                                                          |
| FR-009 | 单调时钟耗时、缺失 Token 保留 `null`、零额外调用/重试                       | `provider-service.ts`、`tool-executor.ts`、`agent-service.ts`、`sanitize-log.ts`                             |
| FR-010 | 脱敏边界、安全工具名/`toolCallId`、受控原因、`PC-2` Option A `source="mcp"` | `agent-log.ts`、`sanitize-log.ts`、`agent-runtime.ts`、`tool-registry.ts`、`tool-executor.ts`                |
| FR-011 | 日志故障无副作用、兼容最小 `{ error }` logger                               | `logger.ts`、`provider-service.ts`、`agent-service.ts`、`react-loop.ts`、`tool-executor.ts`                  |
| FR-012 | CLI 注入同一 `ctx.logger` 写 `stderr`、级别分层                             | `apps/cli/src/runtime.ts`、`apps/cli/src/cli-io.ts`                                                          |
| FR-013 | CLI 排查与 `jq` 示例、缺少终态/`--ephemeral`/审计候选匹配说明               | `quickstart.md`、`docs/agent-runtime-logging-design.md`                                                      |
| FR-014 | 不重写循环、不改业务/审计/DB、不接 Loki                                     | 全程门禁 + `Constitution Check` + 非目标核验                                                                 |

## Complexity Tracking

无宪章违例，无需豁免项。
