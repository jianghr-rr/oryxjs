# 工作区配置、AGENT.md 加载与 LLM Provider 接入 — 需求与技术设计文档

- **文档状态**：需求已确认（等待 `/oryxjs-feature-dev` 承接；`chapter3` 三份竖切设计文档之 **第 1 份**）
- **生成模式**：模式 B（Java → JS/TS 设计文档翻译与适配）
- **来源输入**：`/Users/jianghaoran/jikeshijian/chapter3/第16节：Agent Provider 原理解析、实现与代码讲解.pdf`，并对照 `../OryxOS/docs/TechnicalSolution.md`（§3、§8.1–8.2、§8.8、§9.2、§11）与 `../OryxOS/CLAUDE.md` 收敛历史差异
- **日期**：2026-12-16
- **已生效宪章与规格（仅引用，不复制正文）**：
  - [`.specify/memory/constitution.md`](../.specify/memory/constitution.md)（v2.0.0）
  - [`docs/adr/0001-postgresql-prisma7-persistence.md`](./adr/0001-postgresql-prisma7-persistence.md)
  - [`docs/auth-and-database-design.md`](./auth-and-database-design.md)、[`docs/Deployment.md`](./Deployment.md)

---

## 1. 目标与非目标

### 1.1 本期目标（In Scope）

- **G1（工作区根路径与全局配置加载 `@oryxjs/core`）**：实现统一的工作区根路径解析器 `resolveWorkspaceRoot`（优先级：显式 `rootDir` 参数 → 环境变量 `ORYXJS_ROOT` → 当前工作目录下 `.oryxjs`）；基于纯 JS 的 `yaml` 包与 Zod v4 解析 `.oryxjs/config.yaml` 全局层连接配置（首期校验 `providers` 列表，并对后续切片的 `sandbox`、`memory` 顶层配置保持可选前向兼容），内置 `${ENV_VAR}` 环境变量占位符解析器（缺失或空值立即抛出结构化 `OryxError`）。
- **G2（`AGENT.md` 解析派生 `AgentProfile` 与 `ProfileRegistry` `@oryxjs/core`）**：按「一个目录 = 一个 Agent」权威规范扫描 `.oryxjs/agents/<name>/AGENT.md`，提取 YAML frontmatter 与 Markdown 任务指令正文，经 Zod v4 校验派生完整内存对象 `AgentProfile`（一步建全后续切片所需的 `name`、`description`、`identity`、`provider`、`tools`、`mcpServers`、`channels`、`notifyChannels`、`schedules`、`bootstrap`、`settings`、`instructions`、`agentDir` 字段）；强制校验 `provider.name` 必须存在于全局 `providers` 配置表中；单个损坏或非法的 Agent 目录记录 `pino` `error` 日志后跳过，不阻断其余合法 Agent 加载；提供内存索引 `ProfileRegistry`（支持按名查找及 `register` / `remove` / `list` / `has`）。
- **G3（跨包模型协议与前置工具契约 `@oryxjs/core`）**：在 `@oryxjs/core` 定义框架无关的模型对话与工具核心契约——`ModelMessage`（保留 `user` / `assistant` / `tool` 结构化角色与 `toolCallId` 精确配对，禁压平为纯字符串）、`OryxTool`（`name`、`description`、`inputSchema`、`execute` → `Promise<ToolResult>`）、`LlmPrompt`、`LlmUsage`、`LlmResponse`，以及依赖倒置的审计写入端口 `LlmCallAuditStore`。
- **G4（`@oryxjs/provider` 显式路由、Schema 翻译与禁自动执行）**：基于 Vercel AI SDK（`ai` + `@ai-sdk/openai-compatible` + `@ai-sdk/openai` + `@ai-sdk/anthropic`）实现 `ProviderService`：
  - 启动时按全局 `providers` 配置显式构建 `Map<string, LlmModelAdapter>`（绝不隐式回退未声明默认模型，未命中直接抛 `OryxError("NOT_FOUND")`）；
  - `ToolSchemaAdapter` 将 `OryxTool[]` 仅翻译为**不含 `execute` 回调**的 AI SDK `ToolSet`，调用单步 `generateText` 时既不挂载工具执行函数、也不开启多步自动循环，从物理上 100% 阻断底层 SDK 自动执行工具（严守宪章原则 II）；
  - 提供零网络依赖的 `MockLlmModelAdapter` 与自定义适配器注入入口，支撑全离线自动化验收。
- **G5（`llm_calls` 审计持久化 `@oryxjs/storage`）**：在 `packages/storage/prisma/schema.prisma` 新增 `model LlmCall`（映射物理表 `llm_calls`），通过 `prisma migrate dev` 生成版本化 SQL 迁移文件；实现 `PrismaLlmCallAuditStore`，确保每次模型调用**无论成功还是失败（超时、鉴权错误、限流、网络中断）均真实落库**，错误信息脱敏后再写入，且失败时原异常继续向上抛出不吞没。

### 1.2 明确非目标与局部边界（Out of Scope / YAGNI）

- **排除高可用与流式扩展能力**：本期不实现多厂商自动降级（fallback）、并发竞速（hedge racing）、熔断器、流式响应（streaming）或 Token 成本聚合看板。
- **排除推理循环、会话管理与 CLI 交互**：本切片不实现 `ReActLoop`、`PromptBuilder`、`ContextLoader`、`ToolExecutor`、`AgentService`、`agent_sessions` / `tool_invocations` 表及 `@oryxjs/cli` 子命令（统一归属切片二 `docs/react-session-and-cli-design.md`）。
- **排除具体内置工具、MCP 连接与沙箱实现**：本切片仅在 `@oryxjs/core` 定义 `OryxTool` 接口契约供 Schema 翻译使用，具体内置工具、MCP Client、通知适配器与 `WhitelistSandbox` 统一归属切片三 `docs/tool-mcp-and-notify-design.md`。
- **排除已废止的历史形态**：不创建独立的 `.oryxjs/profiles/*.yaml` 目录，不创建跨 Agent 共享技能索引或 `use_skill` 工具。
- **局部边界声明**：不修改 `apps/web`、`apps/cli`、`packages/memory`、`packages/tool` 的现有业务源码，不破坏既有 Web 认证与探活测试。

---

## 2. Monorepo 包边界与受影响模块

- **依赖方向核查**：
  - `@oryxjs/core`（基础契约、工作区配置与 `AGENT.md` 加载）：仅依赖 `pino`、`pino-pretty`、`zod` 与新增纯 JS 包 `yaml`，零内部包依赖；
  - `@oryxjs/provider`（LLM 显式路由与协议适配）：仅依赖 `@oryxjs/core`、Vercel AI SDK（`ai`、`@ai-sdk/openai-compatible`、`@ai-sdk/openai`、`@ai-sdk/anthropic`）与 `zod`，通过 `@oryxjs/core` 的 `LlmCallAuditStore` 接口解耦审计写入，**严禁直接依赖 `@oryxjs/storage`**；
  - `@oryxjs/storage`（PostgreSQL + Prisma 7 持久化）：依赖 `@oryxjs/core`、Prisma 7 运行时与 `zod`，实现 `PrismaLlmCallAuditStore`；
  - `packages/*` 间零循环依赖，且零反向依赖 `react` 或 `@tanstack/*`。

| Workspace 包 / 应用 | 职责定位 | 影响级别 | 改动摘要 |
| --- | --- | --- | --- |
| `packages/core` (`@oryxjs/core`) | 核心契约、配置与 `AGENT.md` 加载 | **重点新增** | 新增工作区根路径解析、`interpolateEnvVars`、`.oryxjs/config.yaml` 加载器、`AgentLoader`、`ProfileRegistry`、以及 `ModelMessage` / `OryxTool` / `LlmPrompt` / `LlmResponse` / `LlmCallAuditStore` 契约；扩展 `ProfileContext` 携带当前 `AgentProfile` |
| `packages/provider` (`@oryxjs/provider`) | LLM Provider 显式映射与单步调用 | **重点新增** | 新增 `ProviderService`、`ToolSchemaAdapter`、Vercel AI SDK 协议适配器工厂（`openai-compatible` / `openai` / `anthropic`）与测试用 `MockLlmModelAdapter` |
| `packages/storage` (`@oryxjs/storage`) | PostgreSQL + Prisma 7 审计仓储 | **新增迁移与仓储** | `prisma/schema.prisma` 新增 `model LlmCall`（`@@map("llm_calls")`）及版本化 SQL 迁移文件；新增 `PrismaLlmCallAuditStore` 与脱敏辅助逻辑 |
| `packages/memory`、`packages/tool` | 记忆与工具占位包 | **无改动** | 保持现仓占位，留待后续切片 |
| `apps/cli`、`apps/web` | CLI 与 Web 应用接入层 | **无改动** | 本切片不触碰接入层代码 |

---

## 3. 现状证据与已生效基线

### 3.1 现仓代码证据（`oryxjs`）

- [`packages/core/src/index.ts`](../packages/core/src/index.ts)：已导出 `createTraceId` / `getRequestContext` / `getTraceId` / `runWithRequestContext`（[`request-context.ts`](../packages/core/src/context/request-context.ts)）、`OryxError`（[`oryx-error.ts`](../packages/core/src/errors/oryx-error.ts)，内置 `BAD_REQUEST` / `VALIDATION_ERROR` / `UNAUTHORIZED` / `FORBIDDEN` / `NOT_FOUND` / `CONFLICT` / `INTERNAL_ERROR`）、`ApiResponse`（[`api-response.ts`](../packages/core/src/http/api-response.ts)）与 `createLogger`（[`logger.ts`](../packages/core/src/logger/logger.ts)，基于 `pino` 且内置 `REDACT_PATHS` 脱敏）。
- [`packages/core/src/context/request-context.ts`](../packages/core/src/context/request-context.ts)：当前 `ProfileContext` 仅包含 `{ profileId?: string; workspaceDir?: string }`，可在保持向后兼容的前提下扩展可选 `agentProfile?: AgentProfile` 字段。
- [`packages/provider/src/index.ts`](../packages/provider/src/index.ts) 与 [`packages/provider/package.json`](../packages/provider/package.json)：目前仅为 6 行占位文件（导出 `PROVIDER_PACKAGE_INFO`），`test` 脚本当前为 `vitest run --passWithNoTests`（本切片补齐单测后应移除 `--passWithNoTests`）。
- [`packages/storage/prisma/schema.prisma`](../packages/storage/prisma/schema.prisma) 与 [`packages/storage/src/db.ts`](../packages/storage/src/db.ts)：已配置 Prisma 7 无 Rust 引擎 ESM 生成器与 `@prisma/adapter-pg` 单例工厂 `getDb()` / `createPrismaClient()` / `disconnectDb()`，现有 `User`、`Session`、`Account`、`Verification` 四张认证表及初始迁移 `20261216021510_init`。
- [`pnpm-workspace.yaml`](../pnpm-workspace.yaml) 与 [`biome.json`](../biome.json)：显式锁定 `allowBuilds`（`@prisma/engines`、`esbuild`、`prisma`），全局启用 `noConsole: "error"` 与 `noExplicitAny: "error"`，`tsconfig.base.json` 开启 `strict`、`noUncheckedIndexedAccess` 与 `NodeNext`（ESM 相对导入必须带 `.js` 后缀）。

### 3.2 已识别冲突与显式裁决

| 编号 | 冲突双方 | 裁决结论与依据 |
| --- | --- | --- |
| **C1** | 原第 16 节课件将 `llm_calls` 审计表建在本地嵌入式文件数据库并手工跑建表脚本 vs 现仓宪章 v2.0.0 与 [`ADR-0001`](./adr/0001-postgresql-prisma7-persistence.md) | **遵循宪章 v2.0.0**：`llm_calls` 统一落在 `@oryxjs/storage` 的 PostgreSQL + Prisma 7 `schema.prisma` 中，通过 `prisma migrate dev` 生成版本化 SQL 迁移脚本管理，集成测试使用 `prisma migrate deploy` 真实建表验证。 |
| **C2** | `llm_calls.session_id` 在完整架构中关联对话会话 vs 切片一尚未创建 `agent_sessions` 表且未来存在无状态单次调用（如 `invoke` 或冒烟测试） | **`sessionId` 采用带索引的字符串列（`String` + `@@index`），不建数据库强外键约束**：既让切片一可独立完成迁移与集成测试，也允许未来无状态单次调用使用 `oneshot:<traceId>` 写入真实审计记录而不触发外键阻断。 |
| **C3** | 原第 16 节早期课件从独立配置目录扫描多个 `.yaml` Profile 文件 vs 宪章 v2.0.0 与权威技术方案 §11 收敛后的「一个目录 = 一个 Agent」 | **一步到位采用 `.oryxjs/agents/<name>/AGENT.md`**：由 `AgentLoader` 解析 `AGENT.md` 的 YAML frontmatter 派生内存 `AgentProfile` 并保留正文为 `instructions`，不创建已废弃的独立 Profile 目录，避免切片二/三返工。 |
| **C4** | 原课件全局层配置位于后端框架默认配置文件 vs `oryxjs` 多入口（Web + CLI）共享工作区 | **采纳 Q3 裁决**：工作区全局连接与治理配置统一置于 `<workspaceRoot>/config.yaml`（默认 `.oryxjs/config.yaml`），使 CLI 与 Web 进程从同一工作区根路径读取一致的 Provider 映射配置。 |

---

## 4. 核心概念、数据模型与 Zod 契约

### 4.1 工作区文件系统结构（`.oryxjs/`）

本切片涉及的工作区文件布局如下（`.oryxjs/` 已在仓库 `.gitignore` 中忽略）：

```text
.oryxjs/
├── config.yaml                 # 全局层配置：声明可用的 providers 连接与凭证占位（后续切片扩展 sandbox / memory）
└── agents/
    └── <agent-name>/
        └── AGENT.md            # Agent 层定义：YAML frontmatter（运行参数）+ Markdown 正文（任务指令）
```

**全局层 `.oryxjs/config.yaml` 示例（对齐已验证的 Kimi 主力联调配置与 DeepSeek 双源配置）：**

```yaml
providers:
  - name: kimi
    protocol: openai-compatible
    base_url: https://api.moonshot.cn/v1
    api_key: ${KIMI_API_KEY}
    options:
      reasoning_effort: low
  - name: deepseek
    protocol: openai-compatible
    base_url: https://api.deepseek.com/v1
    api_key: ${DEEPSEEK_API_KEY}
```

**Agent 层 `.oryxjs/agents/weather/AGENT.md` 示例（只管“这个 Agent 怎么用”）：**

```markdown
---
name: weather
description: 每日天气查询与穿搭建议助手
provider:
  name: kimi
  model: kimi-k3.1-pro
tools:
  - http_get
  - notify
notify_channels:
  - name: default
    type: webhook
    format: feishu
    url: ${FEISHU_WEBHOOK_URL}
settings:
  max_iterations: 10
  max_history_turns: 20
---
你是一位贴心的天气与出行助手。请先获取目标城市实时天气，再给出简明穿搭建议。
```

### 4.2 环境变量占位解析与防泄漏契约（`@oryxjs/core`）

- **`interpolateEnvVars(rawValue: string, env?: NodeJS.ProcessEnv): string`**：
  - 匹配 `${VAR_NAME}`（正则 `/\$\{([A-Z_][A-Z0-9_]*)\}/g`），从传入的 `env`（默认 `process.env`）读取对应值；
  - 若目标环境变量未定义或去除首尾空白后为空串，立即抛出 `OryxError("Missing required environment variable: <VAR_NAME>", { code: "VALIDATION_ERROR" })`——错误信息**只允许包含变量名，严禁打印 `env` 字典或任何已解析密钥**；
  - **作用域铁律（防 Prompt 注入泄漏）**：`interpolateEnvVars` **仅在解析 `config.yaml` 以及 `AGENT.md` frontmatter 中显式允许凭证占位的配置节点（如 `notify_channels[].url` / `headers`）时对 YAML 标量字符串执行**；**严禁**对 `AGENT.md` 的 Markdown 正文（`instructions`）、`description`、`identity.prompt` 或 `schedules[].message` 执行环境变量展开，防止密钥被拼入发送给外部大模型的 Prompt。

### 4.3 全局配置与 `AGENT.md` Zod v4 契约（`@oryxjs/core`）

外部 YAML 文件允许使用符合配置文件习惯的 `snake_case` 键名，经 Zod v4 校验后统一转换为 TypeScript 标准 `camelCase` 只读领域对象：

```typescript
// 1. 全局 Provider 连接项（.oryxjs/config.yaml -> providers[]）
export type ProviderProtocol = "openai-compatible" | "openai" | "anthropic";

export type ReasoningEffort = "low" | "medium" | "high";

export interface ProviderConnectionOptions {
  readonly reasoningEffort?: ReasoningEffort;
  readonly timeoutMs?: number;
}

export interface ProviderConnectionConfig {
  readonly name: string; // 非空唯一标识，如 "kimi" / "deepseek" / "openai"
  readonly protocol: ProviderProtocol;
  readonly apiKey: string; // 经 ${ENV_VAR} 解析后的非空密钥，严禁序列化到日志
  readonly baseUrl?: string; // protocol === "openai-compatible" 时必填且须为合法 http(s) URL
  readonly headers?: Readonly<Record<string, string>>;
  readonly options?: ProviderConnectionOptions;
}

export interface WorkspaceConfig {
  readonly providers: ReadonlyArray<ProviderConnectionConfig>;
  // 预留 passthrough / optional 顶层字段供切片三 sandbox 与后续 memory 扩展
}
```

- **全局配置校验规则**：
  - `providers` 数组中若存在重复 `name`，直接抛 `OryxError("Duplicate provider name in config.yaml: <name>", { code: "VALIDATION_ERROR" })`；
  - 当 `protocol === "openai-compatible"` 且缺少 `base_url` 时，Zod `superRefine` 校验直接报错。

```typescript
// 2. AGENT.md 派生的内存 AgentProfile（一步建全字段，供切片二/三及调度模块直接消费）
export interface AgentProviderBinding {
  readonly name: string; // 必须命中 WorkspaceConfig.providers[].name
  readonly model: string; // 具体模型 ID，如 "kimi-k3.1-pro" / "deepseek-chat"
  readonly temperature?: number; // 0 ~ 2；未显式声明时必须保持 undefined（严禁注入默认 0.7/0.8，避免 Kimi 推理模型因非法温度报错）
  readonly maxOutputTokens?: number; // 正整数，可选
  readonly reasoningEffort?: ReasoningEffort; // 可选覆盖全局 options.reasoningEffort
}

export interface AgentNotifyChannelConfig {
  readonly name: string; // 未填时首项默认为 "default"
  readonly type: string; // 核心阶段为 "webhook"
  readonly config: Readonly<Record<string, string>>; // 如 { url: "...", format: "feishu" }
}

export interface AgentScheduleConfig {
  readonly id: string;
  readonly cron: string;
  readonly timezone: string; // 默认 "Asia/Shanghai" 或 UTC，须为合法 IANA 时区字符串
  readonly message: string;
}

export interface AgentSettings {
  readonly maxIterations: number; // 默认 10，范围 1..50
  readonly maxHistoryTurns: number; // 默认 20，范围 1..200
}

export interface AgentProfile {
  readonly name: string; // 与子目录名 .oryxjs/agents/<name> 严格一致（正则 /^[a-z0-9][a-z0-9_-]{0,63}$/）
  readonly description: string;
  readonly identity?: {
    readonly agentName?: string;
    readonly prompt?: string;
  };
  readonly provider: AgentProviderBinding;
  readonly tools: ReadonlyArray<string>; // 默认 []
  readonly mcpServers: ReadonlyArray<string>; // 默认 []
  readonly channels: ReadonlyArray<string>; // 默认 ["cli", "web"]
  readonly notifyChannels: ReadonlyArray<AgentNotifyChannelConfig>; // 默认 []
  readonly schedules: ReadonlyArray<AgentScheduleConfig>; // 默认 []
  readonly bootstrap: ReadonlyArray<string>; // 默认 ["AGENTS.md", "SOUL.md", "USER.md"]
  readonly settings: AgentSettings;
  readonly instructions: string; // AGENT.md 去除 frontmatter 后的正文文本
  readonly agentDir: string; // 该 Agent 目录的归一化绝对路径
}
```

- **`AgentLoader` 校验与容错规则**：
  - 扫描 `<workspaceRoot>/agents/` 下的一级子目录（忽略隐藏目录，拒绝符号链接目录以防目录越界）；
  - 子目录内存在 `AGENT.md` 时，使用 `---` 边界切分 YAML frontmatter 与正文（缺少合法 frontmatter 头尾分隔符时视为坏文件）；
  - 若 frontmatter 显式声明了 `name` 且与所在子目录名不一致，报校验错误；省略 `name` 时默认继承子目录名；
  - **跨层引用校验**：`profile.provider.name` 必须在已加载的全局 Provider 名称集合中存在，否则判定该 Agent 校验失败；
  - **坏 Agent 隔离**：单个 Agent 目录解析失败（YAML 语法错误、Zod 字段非法、缺少环境变量、引用未知 Provider 名）时，通过 `logger.error({ agentDir, err }, "Failed to load AGENT.md, skipping agent")` 记录清晰错误并记入返回结果的 `errors` 列表，**不阻断其余合法 Agent 注册进 `ProfileRegistry`**。

### 4.4 模型消息、`OryxTool` 与审计端口契约（`@oryxjs/core`）

```typescript
export type JsonSchemaObject = Readonly<Record<string, unknown>>;

export interface ToolResult {
  readonly success: boolean;
  readonly content: string;
  readonly error?: string;
  readonly retryable: boolean;
}

export interface OryxTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchemaObject;
  execute(input: Readonly<Record<string, unknown>>, options?: { readonly signal?: AbortSignal }): Promise<ToolResult>;
}

export interface ToolCallRequest {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly args: Readonly<Record<string, unknown>>;
}

export interface ToolResultPart {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly content: string;
  readonly isError?: boolean;
}

export type ModelMessage =
  | { readonly role: "user"; readonly content: string }
  | {
      readonly role: "assistant";
      readonly content: string; // 推理模型仅返回 tool_calls + reasoning_content 时允许为空串 ""
      readonly reasoningContent?: string; // Kimi kimi-k3.1-pro / DeepSeek Reasoner 等推理模型续轮必保字段
      readonly toolCalls?: ReadonlyArray<ToolCallRequest>;
    }
  | {
      readonly role: "tool";
      readonly results: ReadonlyArray<ToolResultPart>;
    };

export interface LlmPrompt {
  readonly systemPrompt: string;
  readonly messages: ReadonlyArray<ModelMessage>;
  readonly tools?: ReadonlyArray<OryxTool>;
}

export interface LlmUsage {
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
}

export interface LlmResponse {
  readonly text: string;
  readonly reasoningContent?: string;
  readonly toolCalls: ReadonlyArray<ToolCallRequest>;
  readonly finishReason: string;
  readonly usage: LlmUsage;
  readonly provider: string;
  readonly model: string;
  readonly durationMs: number;
}

export interface LlmCallAuditInput {
  readonly sessionId: string;
  readonly traceId?: string;
  readonly agentName: string;
  readonly provider: string;
  readonly model: string;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
  readonly success: boolean;
  readonly errorMessage: string | null;
  readonly durationMs: number;
}

export interface LlmCallAuditStore {
  record(entry: LlmCallAuditInput): Promise<void>;
}
```

> **反伪造约束（宪章原则 V）**：当底层网关未返回某项 Token 计数（为 `undefined` 或 `NaN`）或调用在响应前抛错时，`inputTokens` / `outputTokens` / `totalTokens` 必须如实记录为 `null`，严禁静默填 `0` 伪造零消耗数据。

### 4.5 Prisma 7 `LlmCall` 数据模型（`packages/storage/prisma/schema.prisma`）

在现有 `User` / `Session` / `Account` / `Verification` 四张模型之后追加 `LlmCall`：

```prisma
model LlmCall {
  id           String   @id @default(cuid())
  sessionId    String   @map("session_id")
  traceId      String?  @map("trace_id")
  agentName    String   @map("agent_name")
  provider     String
  model        String
  inputTokens  Int?     @map("input_tokens")
  outputTokens Int?     @map("output_tokens")
  totalTokens  Int?     @map("total_tokens")
  success      Boolean
  errorMessage String?  @map("error_message")
  durationMs   Int      @map("duration_ms")
  createdAt    DateTime @default(now()) @map("created_at")

  @@index([sessionId, createdAt])
  @@index([traceId])
  @@index([agentName, createdAt])
  @@map("llm_calls")
}
```

---

## 5. 关键流程、状态流转与异步并发设计

### 5.1 启动加载与单次 Provider 调用时序

```mermaid
sequenceDiagram
  autonumber
  participant Boot as "装配层 / 调用方"
  participant Loader as "@oryxjs/core (ConfigLoader + AgentLoader)"
  participant Registry as "@oryxjs/core (ProfileRegistry)"
  participant PS as "@oryxjs/provider (ProviderService)"
  participant SDK as "Vercel AI SDK (generateText, 单步无 execute)"
  participant Audit as "@oryxjs/storage (PrismaLlmCallAuditStore)"

  Boot->>Loader: "loadWorkspaceConfig(.oryxjs/config.yaml)"
  Loader-->>Boot: "WorkspaceConfig (已解析 ${ENV_VAR} + Zod 校验)"
  Boot->>PS: "createProviderService({ providers, auditStore })"
  PS->>PS: "构建显式 Map<providerName, LlmModelAdapter>"
  Boot->>Loader: "loadAgentProfiles(.oryxjs/agents, allowedProviderNames)"
  Loader->>Registry: "合法 AgentProfile 逐个 register()，坏目录记 error 日志跳过"

  Boot->>PS: "chat({ sessionId, profile, prompt, signal })"
  PS->>PS: "adapters.get(profile.provider.name)（未命中抛 OryxError NOT_FOUND）"
  PS->>PS: "toAiSdkToolSet(prompt.tools)（仅含 description + inputSchema，无 execute）"
  PS->>SDK: "generateText({ model, system, messages, tools, abortSignal })"

  alt "模型正常响应（纯文本或带 toolCalls 请求）"
    SDK-->>PS: "result (text, toolCalls, usage, finishReason)"
    PS->>Audit: "record({ sessionId, traceId, success: true, usage, durationMs })"
    PS-->>Boot: "返回 LlmResponse（toolCalls 原样上交，绝不在此执行）"
  else "调用异常（超时 / 401 / 429 / 网络中断）"
    SDK-->>PS: "throw Error"
    PS->>Audit: "record({ sessionId, traceId, success: false, errorMessage: redact(err), durationMs })"
    PS-->>Boot: "向上重抛结构化 OryxError（保留原始 cause）"
  end
```

### 5.2 异步控制、上下文透传与失败处理

- **`AsyncLocalStorage` 上下文读取**：
  - `ProviderService.chat` 自动调用 `@oryxjs/core` 的 `getTraceId()` 将当前异步链路 `traceId` 填入 `LlmCallAuditInput.traceId` 与 `pino` 日志上下文，无需在每层方法签名手工透传 `traceId`；
  - `packages/core/src/context/request-context.ts` 的 `ProfileContext` 扩展可选 ` readonly agentProfile?: AgentProfile` 字段并提供 `getCurrentAgentProfile(): AgentProfile | undefined` 辅助读取器，为切片二 `AgentService` 注入与切片三 `notify` 工具读取打好无侵入地基。
- **超时与取消（`AbortSignal`）**：
  - `ProviderService.chat` 接收可选 `signal?: AbortSignal` 与默认超时 `timeoutMs`（默认 `60_000` 毫秒）；未传外部 `signal` 时使用 `AbortSignal.timeout(timeoutMs)`，传入外部 `signal` 时使用 `AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])`，杜绝慢连接永久挂死 Node.js 事件循环。
- **物理关闭自动工具执行的双重保险**：
  1. `ToolSchemaAdapter` 调用 Vercel AI SDK 的 `tool({ description, inputSchema: jsonSchema(oryxTool.inputSchema) })` 时**不提供 `execute` 属性**（TS 类型与运行时对象均无 `execute` 键）；
  2. `generateText` 调用**不配置 `stopWhen` 多步停止条件**（保持默认单次 HTTP 请求即返回），并在单元测试中对转换产物与底层适配器入参做回归断言。
- **审计异常不吞错语义**：
  - 若模型请求抛错，`catch` 分支先 `await auditStore.record({ ..., success: false })` 留痕；若此时数据库本身也不可达导致 `auditStore.record` 抛错，使用 `logger.error` 记录审计落库失败详情，随后继续抛出模型调用错误（附带 `cause`），绝不因审计报错吞掉原始故障，也绝不把失败调用伪装成成功返回；
  - 若模型请求成功但 `auditStore.record` 失败，遵循宪章原则 V 审计硬约束，记录错误日志并向上抛出 `OryxError("INTERNAL_ERROR")`，禁止静默丢失审计账本。

---

## 6. 外部接口、CLI 与前端交互契约

本切片属于内核基础层建设，不新增 HTTP REST 路由、CLI 用户命令或 Web 管理台页面；对外交付契约为三个 Workspace 包的稳定模块导出与本地真实连通冒烟脚本：

### 6.1 Workspace 包公共导出契约

| 包名 | 新增核心导出符号 | 用途说明 |
| --- | --- | --- |
| `@oryxjs/core` | `resolveWorkspaceRoot`、`interpolateEnvVars`、`redactSensitiveText`、`loadWorkspaceConfig`、`workspaceConfigSchema`、`loadAgentProfiles`、`deriveAgentProfile`、`agentFrontmatterSchema`、`ProfileRegistry`、`getCurrentAgentProfile`、以及 `OryxTool` / `ToolResult` / `ModelMessage` / `LlmPrompt` / `LlmResponse` / `LlmCallAuditStore` 类型 | 供 `@oryxjs/provider`、`@oryxjs/storage` 及后续切片二/三统一复用 |
| `@oryxjs/provider` | `ProviderService`、`createProviderService`、`toAiSdkToolSet`、`toAiSdkMessages`、`createVercelAiModelAdapter`、`MockLlmModelAdapter`、`LlmModelAdapter` 类型 | 供切片二 `ReActLoop`、未来 `agents/generate` 及自动化测试调用 |
| `@oryxjs/storage` | `PrismaLlmCallAuditStore`、`createLlmCallAuditStore`、`LlmCall` Prisma 生成类型 | 在装配层注入 `createProviderService({ auditStore })` |

### 6.2 真实模型连通冒烟入口（对应原课件 `ProviderSmokeIT`）

- 在 `packages/provider/package.json` 提供独立脚本：
  - `"test": "vitest run"`（日常与 CI 默认运行，100% Mock 离线，毫秒级完成，零外部网络请求）；
  - `"test:smoke": "vitest run --config vitest.smoke.config.ts"`（本地手动联调入口：读取环境变量中的真实模型凭证如 `ORYX_SMOKE_API_KEY` / `ORYX_SMOKE_BASE_URL` / `ORYX_SMOKE_MODEL` 与本地 `DATABASE_URL`，真实发起一次模型调用并核验 `llm_calls` 表新增 `success = true` 记录；未配置环境变量时明确跳过或提示缺失项，绝不污染 CI 流水线稳定性）。

---

## 7. 安全、Sandbox 与审计设计

- **密钥零硬编码与零入库/入日志**：
  - `.oryxjs/config.yaml` 与 `AGENT.md` 示例及测试夹具中严禁出现真实 `sk-*` 等明文密钥，一律通过 `${ENV_VAR}` 从运行时环境注入；
  - `ProviderConnectionConfig` 中的 `apiKey` 仅在初始化底层 SDK 客户端时使用，禁止挂载到 `AgentProfile`、禁止出现在 `LlmResponse` 或序列化日志中；
  - 新增纯函数 `redactSensitiveText(text: string): string`（屏蔽 `Bearer <token>`、`sk-[A-Za-z0-9_-]+`、`key=...` 等敏感片段为 `[REDACTED]`），在写入 `llm_calls.error_message` 之前强制执行清洗，防止底层网络库在异常堆栈或消息中回显请求头凭证。
- **防 Prompt 密钥泄漏与防目录越界**：
  - 如 §4.2 规定，`${ENV_VAR}` 展开严禁作用于 `AGENT.md` 正文指令；
  - `AgentLoader` 仅读取 `<workspaceRoot>/agents/<dir>/AGENT.md`，使用 `fs.lstat` 拒绝软链接逃逸，且强制校验 `<dir>` 符合 `/^[a-z0-9][a-z0-9_-]{0,63}$/`，阻断 `../` 路径穿越。
- **防止绕过未来 Sandbox 的前置防线**：
  - `ProviderService` 与 `ToolSchemaAdapter` 只做工具描述与参数 JSON Schema 翻译，物理剥离执行能力，确保切片二/三接入 `ToolExecutor` 与 `WhitelistSandbox` 时不存在第二条暗箱工具执行通路。
- **数据库迁移安全纪律**：
  - `packages/storage` 新增 `llm_calls` 表必须通过 `prisma migrate dev --name add_llm_calls` 生成显式 SQL 迁移文件纳入版本控制，严禁运行时 `db push` 或容器启动自动迁移，保持 `DATABASE_URL` 与 `DIRECT_URL` 分离。

---

## 8. 已确认决策（Decision Log）

| 编号 | 关键决策 | 已确认结论 | 依据、影响与需同步文档 |
| --- | --- | --- | --- |
| **Q1** | `chapter3` 文档拆分与实施顺序 | **方案 A（已确认）**：拆为 3 份竖切设计文档，本文档为**第 1 份**（工作区 + `AGENT.md` + `@oryxjs/provider` + `llm_calls` 审计），后续依次为切片二（ReAct + Session + CLI）与切片三（Tool + MCP + Notify + 基础白名单沙箱） | 消除授课顺序与构建顺序倒挂，使每份文档对应的 Spec Kit 迭代均可独立通过 `pnpm verify` 与端到端验证 |
| **Q2** | `@oryxjs/provider` 底层模型 SDK 选型 | **方案 A（已确认）**：采用 **Vercel AI SDK**（`ai` + `@ai-sdk/openai-compatible` + `@ai-sdk/openai` + `@ai-sdk/anthropic`），仅调单步 `generateText` 且**不传入 tool `execute` 函数** | 统一屏蔽 OpenAI 兼容厂商（DeepSeek / Kimi / Qwen）、OpenAI 与 Anthropic 的工具 Schema 与 Token 字段差异，同时物理杜绝 SDK 自动工具循环，严守宪章原则 II |
| **Q3** | 工作区全局配置与 YAML / Frontmatter 解析 | **方案 A（已确认）**：统一使用 **`.oryxjs/config.yaml`** 承载全局配置（支持 `${ENV_VAR}` 占位），仅引入纯 JS 的 **`yaml`** 包解析 YAML 与 `AGENT.md` frontmatter + Zod v4 校验 | 零原生 C++ 编译依赖（无需修改 `pnpm-workspace.yaml` 的 `allowBuilds`），使 Web 与 CLI 共享同一工作区配置真源 |
| **D4（宪章继承）** | `llm_calls` 持久化底座与会话关联方式 | **沿用宪章 v2.0.0 与 `ADR-0001`**：落位 `@oryxjs/storage` PostgreSQL + Prisma 7 显式迁移；`sessionId` 设为普通索引列不加数据库强外键 | 允许切片一在 `agent_sessions` 表（切片二）创建前独立闭环验收，并兼容未来无状态单次模型调用审计 |

---

## 9. 待决问题（未决项显式登记）

| 编号 | 待决问题 / 尚未证实的推测 | 是否阻塞开发 | 后续确认人 / 处理方式 |
| --- | --- | --- | --- |
| **TBD-1** | 安装 `yaml`、`ai`、`@ai-sdk/openai-compatible`、`@ai-sdk/openai`、`@ai-sdk/anthropic` 时，在 `pnpm@11.5.2` 下确认精确兼容版本及是否存在传递依赖触发 `allowBuilds` 提示 | **否** | 预期均为纯 JS/ESM 包、零原生构建脚本；在实施阶段执行 `pnpm add` 与 `pnpm audit` 实测锁定精确版本 |
| **TBD-2** | 本地手工运行 `test:smoke` 真实联调时选用的具体厂商端点与测试 API Key（如 DeepSeek / OpenAI / Anthropic） | **否**（仅影响真实冒烟联调，不阻塞离线单测与 `pnpm verify`） | 由开发者在本地 `.env` 或终端环境变量按需注入，验收报告中显式区分 Mock 自动化结果与真实模型冒烟结果 |

---

## 10. 验收场景、测试分层与竖切分期

### 10.1 测试与门禁分层（对标原课件验收 Harness，严格区分 Mock 与真实网络）

1. **自动化单元测试（Vitest，100% 离线、零网络、默认纳入 `pnpm verify`）**：
   - **`workspace-and-agent-loader.test.ts`（`@oryxjs/core`）**：
     - `resolveWorkspaceRoot` 按 `显式参数 > ORYXJS_ROOT > <cwd>/.oryxjs` 正确解析；
     - 合法 `config.yaml` 与 `AGENT.md` 全字段解析并归一化为 `AgentProfile`；
     - `${ENV_VAR}` 从环境变量正确替换，缺失时抛 `VALIDATION_ERROR` 且报错文本不含其它密钥值；
     - **安全回归**：`AGENT.md` 正文中包含 `${SECRET_KEY}` 字面量时原样保留、不被展开为真实环境变量值；
     - `AGENT.md` 引用未在 `config.yaml` 声明的 `provider.name` 时报错并跳过；
     - 存在 1 个损坏的 `AGENT.md` 与 1 个合法的 `AGENT.md` 时，坏目录记 `error` 日志，好目录仍成功注册进 `ProfileRegistry`。
   - **`provider-service.test.ts`（`@oryxjs/provider`）**：
     - **双 Provider 显式路由不串台**：同时注册 `deepseek` 与 `kimi` 两个 Mock 适配器，`profile.provider.name = "kimi"` 时仅 `kimi` 被调用 1 次、`deepseek` 调用次数为 `0`；
     - **未知 Provider 拒绝回退**：请求未注册的 `provider.name` 直接抛 `OryxError`（`code: "NOT_FOUND"`）；
     - **成功审计**：调用成功（含纯文本返回与带 `toolCalls` 返回）后，`LlmCallAuditStore` 收到 `success: true`、准确的 `provider`/`model`/`usage`/`durationMs` 与 `AsyncLocalStorage` 中的 `traceId`；
     - **失败审计不吞异常（高价值回归）**：底层适配器抛出超时/限流异常时，`ProviderService.chat` **先写入一条 `success: false` 且 `errorMessage` 已脱敏的审计记录，再将异常继续向上抛出**；
     - **关闭自动执行回归**：带 `OryxTool` 调用时，捕获传给底层 SDK 的工具定义集合，断言工具 Schema 存在且所有工具项均**不含 `execute` 函数**；
     - **Kimi 推理模型兼容回归（`kimi-k3.1-pro` 协议坑防护）**：① 未配置 `temperature` 时发出的请求不含隐式默认温度值，且 `reasoning_effort: "low"` 正确透传；② 当首轮模型返回 `content: null` + `reasoning_content` + `tool_calls` 时，`LlmResponse.reasoningContent` 完整保留，且在第 2 轮携带历史消息调用 `toAiSdkMessages` / 发送请求时原样带回推理内容，不丢字段。
   - **`tool-schema-adapter.test.ts`（`@oryxjs/provider`）**：
     - 验证 `OryxTool`（名称、描述、嵌套 JSON Schema 参数与 `required` 字段）翻译为 AI SDK `ToolSet` 后结构一一对齐，且运行时 `tool.execute === undefined`。
2. **数据库集成测试（Vitest + 本地 Docker `postgres:16-alpine`，`pnpm --filter @oryxjs/storage test:integration`）**：
   - **`llm-call-audit-store.integration.test.ts`（`@oryxjs/storage`）**：
     - 基于 `prisma migrate deploy` 应用真实迁移脚本建出的 `llm_calls` 表（非内存伪造）；
     - 验证 `PrismaLlmCallAuditStore.record` 写入并回读 `success = true`（含完整 Token 字段）与 `success = false`（`inputTokens = null`、含脱敏 `errorMessage`）两条记录，列类型与索引查询符合预期。
3. **真实模型集成冒烟（本地手动执行，与自动化 Mock 显式分离）**：
   - **`provider-smoke.integration.test.ts`（`@oryxjs/provider` `pnpm --filter @oryxjs/provider test:smoke`）**：
     - 配置真实厂商 API Key 与本地 PostgreSQL 后，加载真实 `.oryxjs` 配置并发起单次 `ProviderService.chat`，验证返回非空响应且 PostgreSQL `llm_calls` 表落盘真实 `success = true` 与非空 Token 用量。
4. **全仓工程门禁**：
   - `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build` 100% 通过；仓库内搜索无任何硬编码明文 API Key。

### 10.2 面向 QA / 验收的白话场景

- **场景 1（双模型精准路由不串台）**：在 `.oryxjs/config.yaml` 同时配好 `deepseek` 和 `kimi` 两个模型源，将 Agent 的 `AGENT.md` 指定为 `kimi` 并发起调用 → 系统严格只请求 `kimi` 接口，`deepseek` 零调用；若将 `AGENT.md` 改成不存在的 `unknown-llm` → 启动加载或调用时直接明确报错，绝不悄悄回退到其它模型。
- **场景 2（工具只传说明书、绝不擅自执行）**：向 `ProviderService` 传入带 `http_get` 工具说明的请求，模型返回“我想调用 `http_get`” → `ProviderService` 原样把工具调用请求（含 `toolCallId`、工具名与参数）交回上层，自身绝不发起任何 `http_get` 网络请求。
- **场景 3（成功与故障全留痕且脱敏）**：模型调用成功时，`llm_calls` 表新增一条 `success = true` 及真实 Token 与耗时记录；拔掉网络或填错密钥导致调用报错时，调用方收到明确异常，同时 `llm_calls` 表依然留下一条 `success = false` 和已脱敏错误原因的事故记录。
- **场景 4（坏 Agent 配置隔离）**：`.oryxjs/agents/` 下存在一个语法写坏的 `broken/AGENT.md` 和一个正常的 `weather/AGENT.md` → 加载器为 `broken` 打印清晰错误日志，但 `weather` 依然正常加载可用，整个进程不会崩溃退出。

### 10.3 竖切分期（喂给 `/oryxjs-feature-dev`）

本文档本身即为 `chapter3` 的第 1 个最小可交付竖切单元，可在单次 Spec Kit 迭代内一步闭环：

| 分期 / 切片 | 可独立交付结果 | 依赖 | 涉及包 | 下游承接指令 |
| --- | --- | --- | --- | --- |
| **Slice 1（本文档全量）** | `.oryxjs/config.yaml` 与 `AGENT.md` 加载器、`ProfileRegistry`、跨包模型/工具契约、`@oryxjs/provider` 显式路由与单步 Vercel AI SDK 适配、Prisma 7 `llm_calls` 迁移与审计仓储、全套单测/PG 集成测试/真实冒烟脚本 | 现仓 `main`（含 PostgreSQL + Prisma 7 底座） | `@oryxjs/core`、`@oryxjs/provider`、`@oryxjs/storage` | `请用 /oryxjs-feature-dev 承接 docs/workspace-and-provider-design.md 开发` |

---

## 11. Java → JS/TS 翻译对照与差异裁决表

| Java (`OryxOS`) 原设计项 | 映射类型 | `oryxjs` 目标设计与包落位 | 差异理由 / 关联决策 |
| --- | --- | --- | --- |
| `.oryxos/` 工作区与 `ORYXOS_ROOT` | 语义保真 | `.oryxjs/` 工作区与 `resolveWorkspaceRoot`（显式参数 → `ORYXJS_ROOT` → `.oryxjs`），落位 `@oryxjs/core` | 宪章目录规范对齐 |
| `application.yaml` 全局 `oryxos.providers` + `SnakeYAML` | 选型差异重构 | `.oryxjs/config.yaml` + 纯 JS `yaml` 包解析 + `${ENV_VAR}` 展开 + Zod v4 校验，落位 `@oryxjs/core` | Q3：脱离后端单体框架默认配置，Web 与 CLI 共享同一工作区真源且零原生编译依赖 |
| `ProfileLoader` 扫描 `.oryxos/profiles/*.yaml` | 历史收敛重构 | `AgentLoader` 扫描 `.oryxjs/agents/<name>/AGENT.md`（frontmatter 派生 `AgentProfile` + 正文 `instructions`），落位 `@oryxjs/core` | C3：一步到位采用宪章 v2.0.0 与技术方案 §11 权威规范，不建废弃目录 |
| `Profile` Java Record + `ProfileRegistry` (`Map<String, Profile>`) | 语义保真+惯用法重构 | 只读接口 `AgentProfile`（一步建全字段，外层 YAML `snake_case` 归一化为 TS `camelCase`）+ `ProfileRegistry`，落位 `@oryxjs/core` | 保持类型严格性与后续切片扩展兼容 |
| `ProfileContext` (`ThreadLocal`) | 惯用法重构 | 扩展 `@oryxjs/core` 既有 `AsyncLocalStorage` `RequestContext` / `ProfileContext`，提供 `getCurrentAgentProfile()` | Node.js 异步调用链唯一安全上下文透传机制 |
| `Spring AI Alibaba` `ChatModel` + `@Qualifier` / Bean 映射 | 选型差异重构 | `@oryxjs/provider` 基于 Vercel AI SDK（`ai` + `@ai-sdk/openai-compatible` / `openai` / `anthropic`）显式构建 `Map<string, LlmModelAdapter>` | Q2：显式按名路由、禁隐式回退，统一多厂商协议适配 |
| `model.call(..., autoExecuteTools = false)` 禁用 `Spring AI` 自动工具执行 | 语义保真 | `toAiSdkToolSet` 仅转换 `description` + `jsonSchema(inputSchema)`、**不注入 `execute` 函数**，单步调用 `generateText` | Q2 & 宪章原则 II：物理阻断底层 SDK 自动循环执行工具 |
| `Spring Data JPA` `LlmCall` Entity + SQLite 手工 `schema.sql` | 宪章基线重构 | `@oryxjs/storage` Prisma 7 `model LlmCall`（`@@map("llm_calls")`）+ `prisma migrate dev` 显式 SQL 迁移 + `PrismaLlmCallAuditStore` | C1 & C2：遵循宪章 v2.0.0 PostgreSQL + Prisma 7 基线，`sessionId` 建索引不绑强外键 |
| `SLF4J` + `Logback` 错误日志 | 惯用法重构 | 复用 `@oryxjs/core` `pino` (`createLogger`) + `redactSensitiveText` 审计入库前脱敏 | 复用现仓第 15 节已就位工程地基 |
| JUnit 5 单测 + `@Tag("integration")` `ProviderSmokeIT` + `mvn test` | 惯用法重构 | Vitest 离线单测（`pnpm verify` 默认必跑）+ `@oryxjs/storage` PG 集成测试 + `@oryxjs/provider` `test:smoke` 手动真连冒烟 | 严守宪章原则 VI，隔离外部 LLM 网络波动对 CI 的影响 |
| `Maven` BOM / `spring-ai-alibaba-starter` 依赖树核验 | Java 专属剔除 (`N/A`) | 不适用；改为 `pnpm` 锁文件与 `pnpm audit --audit-level=high` 门禁校验 | 包管理器与生态机制差异 |
