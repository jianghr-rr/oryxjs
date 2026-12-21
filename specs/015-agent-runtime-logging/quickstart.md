# Quickstart & Validation Guide: Agent 运行日志与 CLI 排查（L3）

**Feature**: `specs/015-agent-runtime-logging` | **Date**: 2026-12-21\
**References**: [spec.md](./spec.md) · [data-model.md](./data-model.md) · [contracts/agent-runtime-logging.md](./contracts/agent-runtime-logging.md)

本指南用于实施完成后分层验证 L3 Agent 运行日志与 CLI 排查能力，明确区分**离线 Mock 验证**与**真实环境联调**。

---

## 1. 前置条件

- Node.js `>=22.13`、`pnpm@11.5.2`
- 本地终端已安装 `jq`（用于执行 CLI `stderr` 日志筛选示例）
- 仓库依赖已就绪（本批**无新增依赖**、**无数据库迁移**）

---

## 2. 离线自动化验证（Mock）

按顺序执行定向测试与全仓门禁：

```bash
# 1. 核心日志、上下文隔离与运行组件测试
pnpm --filter @oryxjs/core test

# 2. Provider（llmCallId / 双失败 / 最小 logger 兼容 / null Token）
pnpm --filter @oryxjs/provider test

# 3. ToolRegistry（getToolSource 授权与 builtin/mcp 来源）
pnpm --filter @oryxjs/tool test

# 4. CLI（stdout/stderr 分流与 warn/info/debug 级别过滤）
pnpm --filter @oryxjs/cli test

# 5. 全仓门禁与构建
pnpm verify && pnpm build
```

**预期结果**：

- 全部测试通过，无跳过断言、无新增裸 `console.log`。
- `sanitize-log` 测试确认 `inputTokens`/`outputTokens`/`totalTokens` 为 `null` 时保留 `null`，有效数字保持 `number`，字符串敏感值仍变为 `"[REDACTED]"`。
- 并发运行下共享父 `traceId`、各自独立 `runId`、轮次与计数零污染、结束后上下文恢复干净。
- 全部终态互斥测试每运行恰好 1 条终态；保存失败（含达到上限后保存失败）场景下 `agent_run_completed` 出现 `0` 次。
- `PC-2` Option A 验证：经 `ToolRegistry` 的 MCP 工具通用失败标注 `source="mcp"`、`reason="tool_failed"`；旧精简 `ToolLookup` mock 省略 `source` 且不报错。

---

## 3. CLI 本地排查演示（需人工复核）

> 注意：以下 `--ephemeral` 命令不写数据库，但若工作区配置了真实模型或 MCP 工具仍可能发起真实调用。验证时须在记录中注明实际使用的工作区与是否为 Mock/真实模型。

```bash
# 1. 以 debug 级别启动临时对话，仅将诊断日志写入 agent.log
LOG_LEVEL=debug pnpm --filter @oryxjs/cli start -- chat --agent default --ephemeral 2>agent.log
# 在交互中输入两次提问，再输入 /quit 退出

# 2. 从 stderr 日志中列出全部运行终态（忽略非 JSON 提示行）
jq -Rc 'fromjson? | objects | select(.event? | strings | startswith("agent_run_")) |
  {time, event, traceId, runId, storeMode, stage, reason, stopReason, iterations, modelCalls, toolCalls, toolFailures, durationMs}' agent.log

# 3. 将 <runId> 替换为上一步实际值，还原单次运行完整时间线
jq -Rc --arg run '<runId>' 'fromjson? | objects | select(.runId == $run) |
  {time, iteration, event, llmCallId, toolIndex, toolCallId, source, reason, durationMs}' agent.log
```

**对照检查**：

- `stdout` 对话输出中混入的 JSON 日志行数为 `0`。
- 同会话两次提问拥有两个不同的 `runId` 与独立 `traceId`。
- 分别用默认 `LOG_LEVEL=warn` 与 `LOG_LEVEL=info` 重跑并比较可见事件范围，确认 `warn` 保持默认精简且终态统计计数不受过滤影响。
- 若日志中未找到 `agent_run_*` 终态，检查 `LOG_LEVEL`、进程是否强杀或输出是否丢失（证据不足，不直接判为失败）。

---

## 4. 持久模式审计核对（仅限真实 PostgreSQL 环境）

独立执行（与离线 Mock 验收**分开登记**）：

1. 在本地 PostgreSQL 就绪后，不带 `--ephemeral` 运行一次 `LOG_LEVEL=info` 的 CLI 对话，记下日志中的 `traceId` 与 `storeMode: "postgres"`。
2. 按 [`docs/structured-logging-design.md` §6.3](../../docs/structured-logging-design.md#63-仅当请求确实触发了-agent-调用) 的 SQL 查询 `llm_calls` 与 `tool_invocations`（绑定 `$1 = traceId`）。
3. **已知局限**：现有表无 `run_id` 列，`llm_calls` 也无 `llm_call_id` 列；日志中的 `llmCallId` **不等于** `llm_calls.id`，多次同类模型调用仅支持结合时间/模型名的**候选匹配**；审计写入失败时数据库中对应记录可能不存在；另日志 `durationMs` 保留最多两位小数而既有审计表为整数毫秒（最多 0.5 ms 舍入差，属预期）。

---

## 5. 非本批范围提醒

- 本批 L3 **不包含** Web HTTP 入口改动（L2）、发布与日志轮转（L4）或 Grafana/Loki/Alloy 采集（L5/L6）。
- 独立 CLI 日志不会出现在 Grafana，不能以此判定 L3 失败。
