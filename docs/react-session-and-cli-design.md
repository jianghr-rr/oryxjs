# ReAct 推理内核、会话审计持久化与 CLI 交互入口 — 需求与技术设计文档

- **文档状态**：需求已确认（等待 `/oryxjs-feature-dev` 承接；`chapter3` 三份竖切设计文档之 **第 2 份**）
- **生成模式**：模式 B（Java → JS/TS 设计文档翻译与适配）
- **来源输入**：
  - `/Users/jianghaoran/jikeshijian/chapter3/第17节：ReAct 原理解析、实现与代码讲解.pdf`
  - `/Users/jianghaoran/jikeshijian/chapter3/第18节：CLI 功能概述、实现思路与代码讲解.pdf`
  - 对照 `../OryxOS/docs/TechnicalSolution.md`（§4、§8.1–8.4、§8.6–8.7、§9.2、§11）与 `../OryxOS/CLAUDE.md` 收敛历史差异
- **日期**：2026-12-16
- **前置依赖与已生效基线（仅引用，不复制正文）**：
  - 前置切片一：[`docs/workspace-and-provider-design.md`](./workspace-and-provider-design.md)
  - 宪章与 ADR：[`.specify/memory/constitution.md`](../.specify/memory/constitution.md)（v2.0.0）、[`docs/adr/0001-postgresql-prisma7-persistence.md`](./adr/0001-postgresql-prisma7-persistence.md)
  - 既有认证与存储设计：[`docs/auth-and-database-design.md`](./auth-and-database-design.md)、[`docs/Deployment.md`](./Deployment.md)

---

## 1. 目标与非目标

### 1.1 本期目标（In Scope）

- **G1（自实现 `ReActLoop` 顺序推理循环 `@oryxjs/core`）**：完全自主实现「Reason → Act → Observe」主循环（严禁引入 LangChain / LangGraph 等接管控制流的编排框架）：追加用户消息 → 调 `PromptBuilder` 组装当前轮 `LlmPrompt` → 调切片一 `ProviderService.chat` 请求模型 → 将结构化 `assistant` 响应累积进会话 → 无 `toolCalls` 时立即返回最终文本；有 `toolCalls` 时**按顺序逐个**交由 `ToolExecutor` 执行并将带精确 `toolCallId` 的 `tool` 结果消息回填进会话；达到 `profile.settings.maxIterations`（默认 `10`）仍未结束时强制终止并返回明确的超限收尾提示。
- **G2（`ContextLoader` 零缓存实时读取与 `PromptBuilder` 四段式组装 `@oryxjs/core`）**：
  - `ContextLoader`：每次组装 Prompt 时**实时读取磁盘文件、不做内存缓存**（用户修改 `AGENT.md` 正文或工作区 Bootstrap 文件后下一轮对话立即生效）；读取工作区 Bootstrap 文件（默认 `AGENTS.md`、`SOUL.md`、`USER.md`，缺失时输出 `pino` `warn` 日志而不静默吞没；Agent 自身 `AGENT.md` 不可读或显式引用资源非法时抛结构化 `OryxError`）；
  - `PromptBuilder`：严格按「System Prompt（Bootstrap + `AGENT.md` 正文 + 当前带时区日期时间）→ 长期记忆插槽（通过可选 `LongTermMemoryReader` 端口注入，未启用时跳过）→ 按完整对话轮次裁剪后的最近 `maxHistoryTurns`（默认 `20`）轮会话历史 → 当前 Agent 授权的 `OryxTool` 列表」四段组装 `LlmPrompt`，保证截断绝不破坏 `assistant.toolCalls` 与 `tool.results` 的配对完整性，且绝不删改持久化的完整历史。
- **G3（`Sandbox` 前向契约、`ToolExecutor` 唯一执行入口与 `tool_invocations` 审计 `@oryxjs/core` + `@oryxjs/storage`）**：
  - 在 `@oryxjs/core` 定义中立的 `Sandbox` 前向接口（`ActionType` 四值、`SandboxAction`、`Sandbox.enforce`、`SandboxViolationError`）、工具查询端口 `ToolLookup` 与工具审计写入端口 `ToolInvocationAuditStore`；
  - `ToolExecutor` 作为全仓**唯一**的工具执行调度点：核验工具属于当前 `profile.tools` 授权范围、调用工具执行、将正常返回与业务失败/沙箱拒绝统一收敛为 `ToolResult`（保证 `toolCallId` 结果必回填），并在成功、失败、未授权或沙箱拒绝时**一律写入脱敏后的 `tool_invocations` 审计记录**；
  - 在 `@oryxjs/storage` 新增 Prisma 7 `model ToolInvocation`（映射物理表 `tool_invocations`）显式 SQL 迁移与 `PrismaToolInvocationAuditStore`。
- **G4（`SessionManager`、`AgentSession` 持久化与 `AgentService` 统一入口编排 `@oryxjs/core` + `@oryxjs/storage`）**：
  - `SessionManager` 唯一收口会话主键生成公式 `buildAgentSessionId({ workspaceId, channel, userId, agentName })`（引入基于归一化工作区路径派生的短 `workspaceId` 摘要，避免本机多 `--root` 工作区共用同一 PostgreSQL 时同名 Agent 串号；同一四元组幂等复用活跃会话，任一维度变化严格隔离）；
  - 在 `@oryxjs/storage` 新增 Prisma 7 `model AgentSession`（映射物理表 `agent_sessions`，与现仓 Web 登录 `model Session` 解耦，采用 PostgreSQL `Json` 列持久化完整结构化消息链，支持跨进程重启恢复）及 `PrismaAgentSessionStore`；同时在 `@oryxjs/core` 提供 `InMemoryAgentSessionStore` 与内存审计实现；
  - `AgentService.process` 作为 CLI、后续 Web API 与定时调度共用的统一编排入口，通过 `runWithRequestContext` 将 `traceId`、`userId` 与当前 `AgentProfile` 放入 `AsyncLocalStorage`（异常或结束自动退出作用域，零上下文串号泄漏），统一驱动 `ReActLoop` 与会话落盘。
- **G5（`@oryxjs/cli` 轻重命令分流与交互式 `CliChannel`）**：
  - 基于 `commander` 落地核心命令行体系（以 `agent` 为主命名并兼容 `profile` 别名）：
    - **轻命令（零数据库连接、零模型装配、纯文件操作秒回）**：`init`（幂等初始化 `.oryxjs/` 目录与模板，不覆盖已有文件）、`agent list|create|show|delete`（`delete` 归档至 `.oryxjs/archive/` 不硬删）、`provider list`、`tool list`、`status`（支持 `--json`）；
    - **重命令（按需懒连接 PostgreSQL，`finally` 必调 `disconnectDb()`）**：`chat [--agent <name>] [--user <id>] [--ephemeral]`（`CliChannel` 交互式多轮对话，`/quit` 或 `EOF` 退出；缺库时给出单行友好引导，`--ephemeral` 支持纯内存免库临时对话）、`session list [--agent <name>] [--json]`。

### 1.2 明确非目标与局部边界（Out of Scope / YAGNI）

- **排除扩展期推理特性**：不做同一轮多工具并行执行、不做 Agent 间委托调度、不做流式 Token 输出、不做基于 LLM 的历史摘要压缩。
- **排除具体工具、MCP 连接与完整白名单实现**：本切片仅定义 `Sandbox` / `ToolLookup` 接口与空/测试工具注册表支撑 `ReActLoop`、`ToolExecutor` 与 `oryxjs tool list` 跑通；12 个内置工具、MCP `stdio` 客户端、`Notify` 渠道适配器及 `WhitelistSandbox` 具体校验逻辑全部在切片三 `docs/tool-mcp-and-notify-design.md` 交付。
- **排除长期记忆后端与 Web / 守护入口**：`MEMORY.md`（`CORE` / `ARCHIVAL`）及 `save_memory` / `recall_memory` 归后续 `@oryxjs/memory` 模块；按 Q4 裁决，不在 `@oryxjs/cli` 另起第二套 HTTP Server（Web 服务统一由 `@oryxjs/web` 承载），也不在本期提前引入多入站通道守护命令 `gateway`。
- **局部边界声明**：不修改 `apps/web`、`packages/memory`、`packages/tool` 现有代码。

---

## 2. Monorepo 包边界与受影响模块

- **依赖方向核查**：
  - `@oryxjs/core`：承载 `ContextLoader`、`PromptBuilder`、`ReActLoop`、`ToolExecutor`、`SessionManager`、`AgentService` 及存储/沙箱/工具/模型调用纯接口（新增 `LlmChatPort` 薄接口以便 `ReActLoop` 面向契约编程，零反向依赖 `@oryxjs/provider` 或 `@oryxjs/storage`）；
  - `@oryxjs/provider`（切片一已建）：`ProviderService` 自然满足 `@oryxjs/core` 的 `LlmChatPort` 契约；
  - `@oryxjs/storage`：仅依赖 `@oryxjs/core`、Prisma 7 运行时与 `zod`，新增 `AgentSession` 与 `ToolInvocation` 迁移及仓储实现；
  - `@oryxjs/cli`（应用接入层）：作为 CLI 进程的 Composition Root，依赖 `@oryxjs/core`、`@oryxjs/provider`、`@oryxjs/storage` 与 `commander`，**轻命令分支通过动态按需加载（或纯文件模块隔离）确保执行时不初始化数据库连接池**；
  - `packages/*` 间零循环依赖，零 `react` / `@tanstack/*` 反向依赖。

| Workspace 包 / 应用 | 职责定位 | 影响级别 | 改动摘要 |
| --- | --- | --- | --- |
| `packages/core` (`@oryxjs/core`) | ReAct 内核、上下文组装与会话编排 | **重点新增** | 新增 `ContextLoader`、`PromptBuilder`、`ReActLoop`、`ToolExecutor`、`SessionManager`、`AgentService`、`Sandbox` 前向契约、`ToolLookup`、`AgentSessionStore`、`ToolInvocationAuditStore` 及内存 Store 实现 |
| `packages/storage` (`@oryxjs/storage`) | 会话与工具调用审计持久化 | **新增迁移与仓储** | `prisma/schema.prisma` 新增 `model AgentSession`（`@@map("agent_sessions")`）与 `model ToolInvocation`（`@@map("tool_invocations")`）及显式 SQL 迁移；新增 `PrismaAgentSessionStore`、`PrismaToolInvocationAuditStore` 与参数对象深度脱敏函数 |
| `apps/cli` (`@oryxjs/cli`) | 命令行入口、轻重分流与 `CliChannel` | **重点新增 / 修改** | `src/index.ts` 升级为 `parseAsync` 与统一异常退出码处理；新增工作区脚手架模板、`CliIo` 流抽象、轻重子命令树（`init` / `status` / `agent *` / `provider list` / `tool list` / `session list` / `chat`）与交互式 `CliChannel` |
| `packages/provider` (`@oryxjs/provider`) | 模型调用适配层 | **复用（必要时对齐类型）** | 复用切片一 `ProviderService`，对接 `AgentService` / `ReActLoop` |
| `packages/memory`、`packages/tool`、`apps/web` | 记忆、工具与 Web 应用 | **无改动** | 保持现仓状态，留待切片三及后续阶段 |

---

## 3. 现状证据与已生效基线

### 3.1 现仓代码证据（`oryxjs`）

- [`apps/cli/package.json`](../apps/cli/package.json)、[`apps/cli/src/index.ts`](../apps/cli/src/index.ts) 与 [`apps/cli/src/program.ts`](../apps/cli/src/program.ts)：已装配 `commander`（`^15.1.0`）、`bin: { "oryxjs": "./dist/index.js" }`，且 `program.ts` 已通过 `configureOutput` 使用 `process.stdout.write` / `process.stderr.write`（满足 [`biome.json`](../biome.json) 的 `noConsole: "error"` 规范）；但 `src/index.ts` 当前调用的是同步 `parse(process.argv)`，接入异步 `chat` / `session list` 命令时须升级为 `await program.parseAsync(process.argv)`。
- [`packages/core/src/context/request-context.ts`](../packages/core/src/context/request-context.ts)：已提供 `AsyncLocalStorage<RequestContext>` 与 `runWithRequestContext`（配合切片一扩展的 `agentProfile` 字段，天然替代多线程框架中的线程局部变量且无线程池复用残留隐患）。
- [`packages/storage/prisma/schema.prisma`](../packages/storage/prisma/schema.prisma) 与 [`packages/storage/src/db.ts`](../packages/storage/src/db.ts)：`model Session` 已被 Better Auth 认证表占用；`db.ts` 已提供 `getDb()` 与 `disconnectDb()` 优雅断连函数。

### 3.2 已识别冲突与显式裁决

| 编号 | 冲突双方 | 裁决结论与依据 |
| --- | --- | --- |
| **C1** | 原第 18 节课件将对话会话表命名为 `Session` / `sessions` vs 现仓 `packages/storage/prisma/schema.prisma` 已存在 Better Auth 的 `model Session` | 对齐 [`docs/auth-and-database-design.md`](./auth-and-database-design.md) 预留约定：Prisma 模型命名为 **`model AgentSession`**（物理表名 **`agent_sessions`**），领域类型命名为 `AgentSession`，彻底消除与 Web 登录会话的命名冲突。 |
| **C2** | PostgreSQL 外置数据库下，同一台开发机若用 `--root ./ws-a` 与 `--root ./ws-b` 连接同一个 `DATABASE_URL`，仅用 `channel + user + agent` 三元组会导致两个工作区的同名 `default` Agent 会话撞车 | 在 `SessionManager` 内部将归一化工作区根路径的 SHA-256 前 12 位短摘要纳入主键：`buildAgentSessionId` 生成 `<workspaceId>:<channel>:<userId>:<agentName>`，既保留同一工作区内幂等续聊，又隔离多工作区测试数据。 |
| **C3** | 原第 17 节课件表格简写“工具失败异常不吞” vs 宪章原则 II 硬约束“每轮调用中保证 `tool-call ID` 与工具结果消息的配对完整性” | **分层处理**：工具不存在/未授权、参数非法、`SandboxViolationError` 或工具自身执行报错时，`ToolExecutor` **必写 `success = false` 审计到 `tool_invocations`**，同时封装为 `ToolResult { success: false, error }` 回填匹配的 `toolCallId` 结果消息，严禁让 `AgentSession` 留下有 `assistant.toolCalls` 却无对应 `tool` 消息的断裂状态；仅当外部 `AbortSignal` 取消或审计数据库自身写入失败时才中止整轮并回滚未闭合的当轮缓冲区（不把半截脏消息写入持久态）。 |
| **C4** | 原第 18 节早期课件使用 `profile list/create/show/delete` 管理独立 YAML 文件，并包含单体进程 `serve` / `gateway` vs 现仓收敛 `AGENT.md` 与独立 `@oryxjs/web` | **采纳 Q4 裁决**：主命令定为 `oryxjs agent list|create|show|delete` 与 `chat --agent`（兼容 `profile` / `--profile` 别名，`delete` 移至 `.oryxjs/archive/`）；Web 服务统一由 `@oryxjs/web` 承载，不另起 HTTP Server，`gateway` 暂按 YAGNI 排除。 |

---

## 4. 核心概念、数据模型与 Zod 契约

### 4.1 工作区初始化完整目录结构（`oryxjs init`）

`oryxjs init [--root <dir>]` 幂等创建以下工作区结构（已存在的文件跳过并提示 `skipped (exists)`，绝不覆盖用户修改）：

```text
.oryxjs/
├── config.yaml                 # 全局 providers（含环境变量占位示例）与 sandbox 默认白名单骨架
├── mcp_servers.yaml            # MCP Server 声明模板（默认空列表 servers: []，供切片三消费）
├── AGENTS.md                   # Bootstrap 1：工作区级通用行为准则
├── SOUL.md                     # Bootstrap 2：系统风格与边界设定
├── USER.md                     # Bootstrap 3：用户偏好设定（运行时只读）
├── memory/
│   └── MEMORY.md               # 长期记忆模板（含 ## 核心记忆 与 ## 归档记忆 空分区头，供后续 Memory 模块消费）
├── archive/                    # agent delete 归档目录
└── agents/
    └── default/
        └── AGENT.md            # 开箱示例默认 Agent
```

### 4.2 核心领域契约（`@oryxjs/core`）

```typescript
// 1. Sandbox 前向中立契约（切片二在 @oryxjs/core 立接口，切片三在 @oryxjs/tool 落 WhitelistSandbox）
export type SandboxActionType =
  | "FILE_READ"
  | "FILE_WRITE"
  | "SHELL_COMMAND"
  | "HTTP_REQUEST";

export interface SandboxAction {
  readonly type: SandboxActionType;
  readonly target: string;
}

export interface Sandbox {
  enforce(action: SandboxAction): void; // 拒绝时同步抛出 SandboxViolationError（继承 OryxError, code: "FORBIDDEN"）
}

// 2. 工具查找与长期记忆只读扩展端口
export interface ToolLookup {
  listAll(): ReadonlyArray<OryxTool>;
  getForProfile(profile: AgentProfile): ReadonlyArray<OryxTool>;
  getAllowedTool(toolName: string, profile: AgentProfile): OryxTool | undefined;
}

export interface LongTermMemoryReader {
  loadForPrompt(context: { readonly workspaceRoot: string; readonly agentName: string }): Promise<string | null>;
}

// 3. AgentSession 会话模型与仓储端口
export type AgentSessionStatus = "active" | "archived";
export type InboundChannelType = "cli" | "web" | "scheduler";

export interface AgentSession {
  readonly id: string; // 仅由 SessionManager.buildSessionId 唯一生成：<workspaceId>:<channel>:<userId>:<agentName>
  readonly workspaceId: string;
  readonly agentName: string;
  readonly channel: InboundChannelType;
  readonly userId: string;
  readonly messages: ReadonlyArray<ModelMessage>; // 严格经 Zod modelMessageArraySchema 校验的结构化消息链
  readonly status: AgentSessionStatus;
  readonly createdAt: Date;
  readonly lastActiveAt: Date;
  readonly archivedAt: Date | null;
}

export interface AgentSessionStore {
  findById(id: string): Promise<AgentSession | null>;
  upsert(session: AgentSession): Promise<AgentSession>;
  list(filter?: {
    readonly workspaceId?: string;
    readonly agentName?: string;
    readonly status?: AgentSessionStatus;
    readonly limit?: number;
  }): Promise<ReadonlyArray<AgentSession>>;
}

// 4. 工具调用审计端口
export interface ToolInvocationAuditInput {
  readonly sessionId: string;
  readonly traceId?: string;
  readonly agentName: string;
  readonly toolCallId: string;
  readonly toolName: string;
  readonly argsRedacted: Readonly<Record<string, unknown>>;
  readonly resultRedacted: string | null;
  readonly success: boolean;
  readonly errorMessage: string | null;
  readonly durationMs: number;
}

export interface ToolInvocationAuditStore {
  record(entry: ToolInvocationAuditInput): Promise<void>;
}

// 5. ReAct 执行结果结构
export type ReActStopReason = "completed" | "max_iterations_reached";

export interface AgentProcessResult {
  readonly sessionId: string;
  readonly reply: string;
  readonly iterations: number;
  readonly stopReason: ReActStopReason;
}
```

### 4.3 `PromptBuilder` 四段组装与轮次对齐裁剪契约

1. **System Prompt 组装（`ContextLoader` + `PromptBuilder`）**：
   - 依序拼接：`profile.bootstrap` 存在的各文件内容 → `profile.identity?.prompt`（若有）→ `profile.instructions`（`AGENT.md` 正文）→ 当前时间戳行（格式示例：`Current Date & Time: 2026-12-16T19:35:00+08:00 (Asia/Shanghai)`，时钟通过可选 `now?: () => Date` 注入以保证单测 100% 确定性）；
   - **每次调用 `build()` 均重新执行磁盘读取**，严禁跨轮缓存文件内容。
2. **长期记忆段**：
   - 若注入了 `LongTermMemoryReader` 且返回非空文本，以明确的 `## Long-Term Memory` 区块拼入系统上下文；未注入或返回空时直接跳过。
3. **会话历史轮次对齐裁剪（`truncateMessagesByTurns`）**：
   - 将 `session.messages` 按 `role === "user"` 切分为若干完整对话回合（Turn）：每个 Turn 由 1 条 `user` 消息及其后紧跟的所有 `assistant` / `tool` 消息组成；
   - 仅截取末尾 `profile.settings.maxHistoryTurns`（默认 `20`）个完整 Turn 放入 `LlmPrompt.messages`；
   - **硬性不变量**：裁剪输出的首条消息必为 `role: "user"`，且任意含有 `toolCalls` 的 `assistant` 消息与其紧邻的 `tool` 结果消息永不被拆散。
4. **可用工具列表**：
   - 调用 `toolLookup.getForProfile(profile)` 精确取出 `profile.tools` 中声明且已注册的 `OryxTool` 子集（不多不少）。

### 4.4 Prisma 7 新增数据模型（`packages/storage/prisma/schema.prisma`）

在切片一 `model LlmCall` 之后新增 `AgentSession` 与 `ToolInvocation`：

```prisma
model AgentSession {
  id           String    @id
  workspaceId  String    @map("workspace_id")
  agentName    String    @map("agent_name")
  channel      String
  userId       String    @map("user_id")
  messages     Json
  status       String    @default("active")
  createdAt    DateTime  @default(now()) @map("created_at")
  lastActiveAt DateTime  @updatedAt @map("last_active_at")
  archivedAt   DateTime? @map("archived_at")

  @@index([workspaceId, channel, userId, agentName])
  @@index([workspaceId, status, lastActiveAt])
  @@map("agent_sessions")
}

model ToolInvocation {
  id             String   @id @default(cuid())
  sessionId      String   @map("session_id")
  traceId        String?  @map("trace_id")
  agentName      String   @map("agent_name")
  toolCallId     String   @map("tool_call_id")
  toolName       String   @map("tool_name")
  argsRedacted   Json     @map("args_redacted")
  resultRedacted String?  @map("result_redacted")
  success        Boolean
  errorMessage   String?  @map("error_message")
  durationMs     Int      @map("duration_ms")
  createdAt      DateTime @default(now()) @map("created_at")

  @@index([sessionId, createdAt])
  @@index([traceId])
  @@index([agentName, toolName, createdAt])
  @@map("tool_invocations")
}
```

- **JSON 回读校验**：`PrismaAgentSessionStore` 从 PostgreSQL `Json` 列读取 `messages` 时，必须经过 Zod `modelMessageArraySchema.parse()` 校验，禁止使用裸 `as unknown as ModelMessage[]` 绕过运行时类型防线。

---

## 5. 关键流程、状态流转与异步并发设计

### 5.1 `AgentService` + `ReActLoop` + `ToolExecutor` 主流程

```mermaid
flowchart TD
  A["入口触发 (CLI chat / 未来 Web / Scheduler)"] --> B["SessionManager.getOrCreate(workspaceId, channel, userId, agentName)"]
  B --> C["AgentService.process: runWithRequestContext({ traceId, userId, profile })"]
  C --> D["基于 session.messages 拷贝本轮工作缓冲 workingMessages，追加 user 消息"]
  D --> E["iteration = 0"]
  E --> F{"iteration < maxIterations (默认 10)?"}
  F -- "否 (达到上限)" --> M["追加或生成超限收尾回复 stopReason = max_iterations_reached"]
  F -- "是" --> G["PromptBuilder.build (ContextLoader 实时读盘 + 记忆插槽 + 最近 20 轮裁剪 + 授权工具)"]
  G --> H["ProviderService.chat (单步调用，写 llm_calls 审计)"]
  H --> I["追加结构化 assistant 消息到 workingMessages"]
  I --> J{"resp.toolCalls 非空?"}
  J -- "无工具调用" --> K["得到最终回复 stopReason = completed"]
  J -- "有工具调用" --> L["按序遍历 toolCalls -> ToolExecutor.execute (写 tool_invocations 审计，返回 ToolResult)"]
  L --> N["汇总本轮 ToolResultPart[] (对齐 toolCallId) 作为 tool 消息追加到 workingMessages"]
  N --> O["iteration++"]
  O --> F
  K --> P["SessionManager.save(完整闭合后的 workingMessages)"]
  M --> P
  P --> Q["退出 AsyncLocalStorage 作用域，返回 AgentProcessResult"]
```

### 5.2 异步边界、上下文清理与事务性消息缓冲

- **`AsyncLocalStorage` 零泄漏保证**：
  - `AgentService.process` 通过 `await runWithRequestContext({ traceId, userId: session.userId, profile: { profileId: profile.name, workspaceDir: workspaceRoot, agentProfile: profile } }, async () => { ... })` 包裹整个推理与工具执行生命周期；
  - 即使 `ReActLoop` 或 `ProviderService` 中途抛出未捕获异常，`AsyncLocalStorage` 在 Promise 退出时自动解除当前异步上下文绑定，后续请求或外层作用域读取 `getCurrentAgentProfile()` 恒为 `undefined`（必须在单元测试中对抛错路径显式回归验证）。
- **本轮工作缓冲（Turn Staging）防脏会话**：
  - `ReActLoop` 在内存副本 `workingMessages` 上累积当轮消息；仅当本轮正常结束或触发 `maxIterations` 闭合配对后，才由 `AgentService` 调用 `sessionManager.save` 一次性持久化到 `agent_sessions`；
  - 若中途因模型网络故障、`AbortSignal` 取消或审计库断连抛出致命异常，未闭合的半截 `assistant(toolCalls)` 不会污染数据库中的既有 `AgentSession`，用户下一句重试仍可正常续聊（同时失败的那次 LLM 或 Tool 调用已在各自审计表中留痕）。
- **CLI 轻重分流与数据库连接池生命周期**：
  - **轻命令路径**：仅导入 `@oryxjs/core` 文件操作模块，**不调用 `getDb()`**，无 `DATABASE_URL` 时仍 100% 正常工作并毫秒级退出；
  - **重命令路径**（默认模式）：启动前先校验 `DATABASE_URL` 并执行轻量探活（`SELECT 1`），失败时捕获底层驱动错误并输出单行可操作提示（`PostgreSQL 未就绪：请检查 DATABASE_URL，或先执行 docker compose up -d postgres && pnpm db:deploy（临时免库调试可加 --ephemeral）`），以退出码 `1` 干净退出；重命令结束时在 `try / finally` 中强制 `await disconnectDb()`，确保 Node.js 事件循环立即排空退出、不挂起终端。

---

## 6. 外部接口、CLI 与前端交互契约

本切片不改动 `apps/web` HTTP 路由与前端 UI，外部交互契约集中于 `@oryxjs/cli` 命令规范：

### 6.1 CLI 子命令矩阵（`@oryxjs/cli`）

全局选项：`--root <path>`（覆盖工作区目录，高于 `ORYXJS_ROOT` 与默认 `./.oryxjs`）。

| 命令（含兼容别名） | 分类 | 核心参数与选项 | 行为与输出约定 |
| --- | --- | --- | --- |
| `oryxjs init` | **轻命令** | `[--root <dir>]` | 幂等创建 `.oryxjs/` 目录树与默认模板文件，逐项输出 `created` 或 `skipped (exists)` |
| `oryxjs status` | **轻命令**（可选探库） | `[--json]` | 汇总工作区路径、`config.yaml` 状态、合法/损坏 Agent 数量、已配置 Provider 名称（不含密钥）及 `DATABASE_URL` 配置状态 |
| `oryxjs agent list`（别名 `profile list`） | **轻命令** | `[--json]` | 列出 `.oryxjs/agents/` 下所有已加载的 Agent（名称、绑定 `provider/model`、声明工具数）及加载失败的坏目录提示 |
| `oryxjs agent show <name>`（别名 `profile show`） | **轻命令** | `[--json]` | 展示指定 Agent 派生后的完整脱敏配置与指令摘要；不存在时退出码 `1` |
| `oryxjs agent create <name>`（别名 `profile create`） | **轻命令** | `[--provider <p>] [--model <m>]` | 校验 `<name>` 合法且未重名后，生成 `.oryxjs/agents/<name>/AGENT.md` 标准骨架 |
| `oryxjs agent delete <name>`（别名 `profile delete`） | **轻命令** | — | 将 `.oryxjs/agents/<name>` 移动归档至 `.oryxjs/archive/<name>-<UTC时间戳>`，防止误删用户手写指令与脚本 |
| `oryxjs provider list` | **轻命令** | `[--json]` | 读取 `config.yaml` 列出已声明的 Provider 名称、协议类型、`baseUrl` 及对应环境变量是否已就绪（严禁打印密钥值） |
| `oryxjs tool list` | **轻命令** | `[--agent <name>] [--json]` | 列出当前运行时已注册的 `OryxTool`（名称与描述；传 `--agent` 时展示该 Agent 过滤后的可用子集） |
| `oryxjs session list` | **重命令** | `[--agent <name>] [--limit <n>] [--json]` | 连接 PostgreSQL 查询当前工作区 `workspaceId` 下的 `agent_sessions` 摘要（会话 ID、渠道、Agent、状态、消息数、最后活跃时间） |
| `oryxjs chat` | **重命令** | `[--agent <name>] [--user <id>] [--ephemeral]` | 默认 `--agent default`、`--user local`；启动 `CliChannel` 进入 `> ` 交互循环，输入 `/quit`、`/exit` 或 `EOF` 优雅退出；若会话已归档则提示或新建 |

### 6.2 标准流隔离与退出码规范（适配 Biome `noConsole`）

- **流隔离（保证 `--json` 纯净可管道解析）**：
  - 所有命令面向用户或脚本的数据结果统一通过注入的 `CliIo.stdout`（默认 `process.stdout.write`）输出；
  - `pino` 结构化运行日志统一绑定至 `stderr`（`pino.destination(2)`，CLI 默认级别 `warn`，可通过 `LOG_LEVEL=info|debug` 展开），确保 `oryxjs status --json | jq` 的 `stdout` 永远是纯净 JSON，同时 100% 遵守 Biome `noConsole: "error"`；
- **标准退出码**：`0`（成功）、`1`（运行时/数据库/模型错误）、`2`（命令行参数或配置校验错误）。

---

## 7. 安全、Sandbox 与审计设计

- **唯一工具执行点与前置拦截位**：
  - `ReActLoop` 绝不直接调用 `tool.execute()`，所有工具调用必经 `ToolExecutor`；
  - `ToolExecutor` 强制先做 **Profile 工具白名单核验**（模型幻觉请求未在 `AGENT.md` `tools:` 声明的工具时直接拒绝并落 `success: false` 审计），为切片三具体工具内部的 `sandbox.enforce(...)` 提供统一异常捕获与失败审计收口。
- **审计入库前深度脱敏（`redactAuditPayload`）**：
  - 写入 `tool_invocations.args_redacted` 与 `result_redacted` / `error_message` 前，递归扫描对象键名（匹配 `password`、`token`、`apiKey`、`api_key`、`secret`、`authorization`、`cookie`、`webhook` 等不区分大小写敏感键）与字符串值（匹配 `sk-*`、`Bearer *`、URL 中的敏感 query token 参数如 `access_token=` / `key=`），统一替换为 `"[REDACTED]"`，并对超长 `result_redacted` 做安全长度截断（如上限 `16KB` 附截断标记）以防超大文件读取结果撑爆审计表。
- **Agent 目录创建与归档防穿越**：
  - `oryxjs agent create/show/delete` 强制校验 `<name>` 匹配 `/^[a-z0-9][a-z0-9_-]{0,63}$/`，且归一化目标路径必须严格位于 `<workspaceRoot>/agents/` 之下，阻断 `oryxjs agent delete ../../etc` 类路径穿越风险。

---

## 8. 已确认决策（Decision Log）

| 编号 | 关键决策 | 已确认结论 | 依据、影响与需同步文档 |
| --- | --- | --- | --- |
| **Q1** | `chapter3` 文档拆分与实施顺序 | **方案 A（已确认）**：将第 17 节（ReAct）与第 18 节（CLI & Session）合流为本文档（**第 2 份竖切设计文档**） | ReAct 依赖会话累积，CLI `chat` 为 ReAct 提供首个真实可交互的端到端演示闭环，满足宪章原则 VI |
| **Q4** | CLI 命令集命名、删除语义与 `serve`/`gateway` 边界 | **方案 A（已确认）**：以 `agent list/create/show/delete` 与 `chat --agent` 为主命名（兼容 `profile` 别名，`delete` 归档至 `.oryxjs/archive/`）；Web 服务统一由 `@oryxjs/web` 承载，本期排除 `gateway` | 对齐「一个目录 = 一个 Agent」权威规范，避免单仓出现两套 HTTP Server，严守 YAGNI |
| **D5（评审补充确认）** | CLI 在 PostgreSQL 底座下的体验与工作区隔离 | **已确认**：保持 PostgreSQL + Prisma 7 为唯一正式持久化底座；轻重命令严格懒连接 + 退出 `disconnectDb()` + 人性化缺库提示 + 支持 `--ephemeral` 临时内存模式；`sessionId` 纳入 `workspaceId` 短摘要防多工作区撞车 | 兼顾 Web/CLI/定时多进程并发共享数据库的架构一致性与本地 CLI 调试便利性 |

---

## 9. 待决问题（未决项显式登记）

| 编号 | 待决问题 / 尚未证实的推测 | 是否阻塞开发 | 后续确认人 / 处理方式 |
| --- | --- | --- | --- |
| **TBD-1** | 后续切片接入 `@oryxjs/web` REST 会话接口时，已归档会话（`status === "archived"`）在 CLI `oryxjs chat` 再次命中同四元组时是自动重置激活还是要求 `--new` | **否**（本切片暂无归档写入命令，默认 `getOrCreate` 若遇 `archived` 可新建带世代后缀或重新激活并在 `SessionManager` 单测锁定明确契约） | 在 Web 会话归档接口设计前保持清晰行为并在文档注明（本切片约定：仅复用 `status === "active"` 会话） |

---

## 10. 验收场景、测试分层与竖切分期

### 10.1 测试与门禁分层（对标第 17、18 节验收 Harness）

1. **自动化单元测试（Vitest，100% 离线、零数据库、默认纳入 `pnpm verify`）**：
   - **`react-loop.test.ts`（`@oryxjs/core`）**：
     - 无工具调用时 1 轮直接返回最终文本；
     - 单轮单工具与单轮多工具**严格按序执行**，结果以匹配 `toolCallId` 的 `tool` 消息回填并进入下一轮，最终收敛返回；
     - **防死循环回归（坑一）**：Mock 模型每轮持续请求工具调用时，循环恰好执行 `maxIterations`（如 `10`）次后强制停止，底层 `ProviderService.chat` 调用次数精确等于 `10`；
     - **消息累积与失败回填回归（坑三）**：工具返回失败或抛 `SandboxViolationError` 时，`toolCallId` 对应的错误结果依然完整回填，会话历史配对不断裂。
   - **`prompt-builder.test.ts` & `context-loader.test.ts`（`@oryxjs/core`）**：
     - 四段顺序正确，System Prompt 末尾包含注入时钟对应的日期时间；
     - **零缓存热生效回归**：首次 `build()` 后修改临时目录下的 `AGENT.md` 正文或 `SOUL.md`，第二次 `build()` 立即读到新内容；
     - Bootstrap 文件缺失输出 `warn` 日志；
     - **轮次对齐截断回归（坑二）**：构造含 `assistant(toolCalls) + tool(results)` 的 25 轮历史，截断为 20 轮后首条必为 `user`，且无任何孤立的 `tool` 消息。
   - **`tool-executor.test.ts` & `agent-service.test.ts`（`@oryxjs/core`）**：
     - 工具成功写 `success: true` 审计；工具失败、未在 `profile.tools` 授权或触发 `SandboxViolationError` 均写 `success: false` + 脱敏原因审计；
     - **`AsyncLocalStorage` 异常清理回归**：工具执行期间 `getCurrentAgentProfile()` 可准确拿到当前 `AgentProfile`；当 `ReActLoop` 抛异常退出后，外层及后续调用读取 `getCurrentAgentProfile()` 恒为 `undefined`，且半截未闭合消息未写入 `AgentSessionStore`。
   - **`session-manager.test.ts` & `cli-commands.test.ts`（`@oryxjs/core` / `@oryxjs/cli`）**：
     - 同一 `(workspaceId, channel, userId, agentName)` 多次 `getOrCreate` 返回同一 `session.id`（幂等）；任一维度不同则生成不同 `session.id`；
     - 基于内存 `CliIo` 验证 `init`（二次运行幂等不覆盖）、`agent create/list/show/delete`（归档到 `archive/`）、`chat --ephemeral`（输入两轮问题 + `/quit` 正常往返退出）。
2. **数据库集成测试（Vitest + 本地 Docker `postgres:16-alpine`，`pnpm --filter @oryxjs/storage test:integration`）**：
   - **`agent-session-and-tool-audit.integration.test.ts`（`@oryxjs/storage`）**：
     - 基于 `prisma migrate deploy` 真实建出的 `agent_sessions` 与 `tool_invocations` 表；
     - 验证包含 `user` + `assistant(toolCalls)` + `tool(results)` + `assistant` 的完整会话写入后，**销毁客户端并新建 `SessionManager` 实例重新查询（模拟进程重启）**，多轮结构化消息与 `toolCallId` 100% 原样恢复；
     - 验证 `PrismaToolInvocationAuditStore` 写入含敏感字段（如 `apiKey: "sk-secret"`）的参数时，数据库 `args_redacted` JSON 列实际存储值为 `"[REDACTED]"`。
3. **真实环境手工联调（与自动化 Mock 显式区分）**：
   - 启动本地 `docker compose up -d postgres`、执行 `pnpm db:deploy` 并配置真实模型 API Key，在终端真实运行 `oryxjs init` → `oryxjs chat`，完成两轮上下文关联问答（如第 1 句自我介绍名字、第 2 句问“我叫什么”），输入 `/quit` 退出后**重新执行 `oryxjs chat`**，验证跨进程重启依然记得上一轮名字，且 `oryxjs session list` 与数据库 `llm_calls` 表可查到完整真实记录。
4. **全仓工程门禁**：
   - `pnpm verify` 与 `pnpm build` 100% 通过。

### 10.2 面向 QA / 验收的白话场景

- **场景 1（轻命令无数据库秒回）**：在未启动 PostgreSQL、也未配置 `DATABASE_URL` 的干净环境下执行 `oryxjs init` 和 `oryxjs agent list` → 命令在毫秒级完成目录初始化并列出 `default` Agent，零数据库报错。
- **场景 2（终端多轮对话与重启续聊）**：数据库就绪后执行 `oryxjs chat`，输入“你好，请记住暗号是青柠”，收到回复后输入 `/quit` 退出进程；重新执行 `oryxjs chat` 询问“刚才说的暗号是什么？” → Agent 准确答出“青柠”，证明会话跨进程持久化恢复生效。
- **场景 3（改 `AGENT.md` 免重启即时生效）**：在 `oryxjs chat` 对话中途打开 `.oryxjs/agents/default/AGENT.md` 修改正文指令（例如要求每句话结尾加上“喵”），保存后直接在终端发下一句话 → Agent 立即按新指令回复，无需重启会话。
- **场景 4（死循环强行刹车）**：当模型异常一直请求调用工具停不下来时 → 转满 `AGENT.md` 设定的最大轮数（默认 10 轮）立即停止并返回提示，不会无限刷爆 Token 账单。

### 10.3 竖切分期（喂给 `/oryxjs-feature-dev`）

| 分期 / 切片 | 可独立交付结果 | 依赖 | 涉及包 / 应用 | 下游承接指令 |
| --- | --- | --- | --- | --- |
| **Slice 2（本文档全量）** | `ContextLoader`、`PromptBuilder`、`ReActLoop`、`ToolExecutor`、`SessionManager`、`AgentService`、Prisma 7 `agent_sessions` + `tool_invocations` 迁移与脱敏仓储、`@oryxjs/cli` 完整轻重命令集与交互式 `chat` | 切片一（[`docs/workspace-and-provider-design.md`](./workspace-and-provider-design.md)） | `@oryxjs/core`、`@oryxjs/storage`、`@oryxjs/cli` | `请用 /oryxjs-feature-dev 承接 docs/react-session-and-cli-design.md 开发` |

---

## 11. Java → JS/TS 翻译对照与差异裁决表

| Java (`OryxOS`) 原设计项 | 映射类型 | `oryxjs` 目标设计与包落位 | 差异理由 / 关联决策 |
| --- | --- | --- | --- |
| `ReActLoop`（自实现循环，默认 10 轮上限） | 语义保真 | `@oryxjs/core` 自实现异步 `ReActLoop.run`，配合 Turn Staging 工作缓冲保护配对完整性 | 宪章原则 II：禁止引入重型 Agent 框架，防半截消息损坏会话 |
| `ContextLoader` + `PromptBuilder`（每次现读、默认 20 轮截断、末尾附时间） | 语义保真+增强 | `@oryxjs/core` `ContextLoader`（读 `AGENT.md` 正文与 Bootstrap）+ `PromptBuilder`（按完整 Turn 轮次边界裁剪） | 防止按裸消息条数截断切碎 `assistant/tool` 配对导致模型协议 400 报错 |
| `AgentService` + `ProfileContext` (`ThreadLocal` + `try/finally clear`) | 惯用法重构 | `@oryxjs/core` `AgentService.process` 复用 `AsyncLocalStorage` `runWithRequestContext` | Node.js 异步并发天然隔离，Promise 结束或抛错自动脱钩无泄漏 |
| `ToolExecutor` + `Spring Data JPA` `ToolInvocation` Entity | 宪章基线重构 | `@oryxjs/core` `ToolExecutor` + `@oryxjs/storage` Prisma 7 `model ToolInvocation`（`@@map("tool_invocations")`）+ 深度脱敏入库 | 宪章原则 IV & V：唯一工具执行点，成功/失败/拒绝全留痕且参数脱敏 |
| `Session` JPA Entity (`sessions` 表) + `SessionManager` 三元组 | 冲突消解+增强 | `@oryxjs/storage` Prisma 7 `model AgentSession`（`@@map("agent_sessions")`，PG `Json` 列）+ `SessionManager` 四元组（含 `workspaceId`） | C1 & C2：避开现仓 Better Auth `model Session` 冲突，隔离同机多工作区会话 |
| `Picocli` 12 子命令 + `CliChannel` (`Scanner(System.in)`) | 惯用法重构 | `@oryxjs/cli` `commander` `parseAsync` + `node:readline/promises` `CliChannel` + `CliIo` 流注入（`pino` 日志走 `stderr`） | Q4：适配 Biome `noConsole` 与 `--json` 纯净 `stdout` 输出 |
| 轻命令不启动 `Spring Boot` 上下文（防 2~4s 启动耗时） | 惯用法重构 | `@oryxjs/cli` 轻命令仅走纯文件系统模块，按需懒初始化运行时与 `PrismaClient`，重命令 `finally` 调 `disconnectDb()` + 支持 `--ephemeral` | D5：无数据库环境下轻命令毫秒级可用，重命令干脆退出不挂进程 |
| `profile list/create/show/delete`、独立 `serve` 与 `gateway` | 历史收敛重构 | 主命令收敛为 `agent list/create/show/delete`（兼容 `profile` 别名，`delete` 归档至 `.oryxjs/archive/`）；Web 服务归 `@oryxjs/web`，暂排除 `gateway` | Q4：对齐 `AGENT.md` 目录规范，避免双 HTTP Server，严守 YAGNI |
| `@SpringBootApplication` + `@EnableJpaRepositories` / `@EntityScan` 跨模块扫描坑 | Java 专属剔除 (`N/A`) | 不适用；TS 采用显式工厂函数在 `@oryxjs/cli` Composition Root 直接组装 Store 与 Service | 无运行时类路径注解反射扫描，编译期类型检查直接保证装配完整 |
