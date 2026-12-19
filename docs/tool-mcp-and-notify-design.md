# Tool 工具体系、基础白名单沙箱、MCP 接入与 Notify 通知模块 — 需求与技术设计文档

- **文档状态**：需求已确认（等待 `/oryxjs-feature-dev` 承接；`chapter3` 三份竖切设计文档之 **第 3 份**）
- **生成模式**：模式 B（Java → JS/TS 设计文档翻译与适配）
- **来源输入**：
  - `/Users/jianghaoran/jikeshijian/chapter3/第19节：Notify 模块 原理解析、实现与代码讲解.pdf`
  - `/Users/jianghaoran/jikeshijian/chapter3/第20节：Tool 体系 原理解析、实现与代码讲解.pdf`
  - 对照 `../OryxOS/docs/TechnicalSolution.md`（§6.1–6.8、§11）与 `../OryxOS/CLAUDE.md` 收敛历史差异
- **日期**：2026-12-16
- **前置依赖与已生效基线（仅引用，不复制正文）**：
  - 前置切片一：[`docs/workspace-and-provider-design.md`](./workspace-and-provider-design.md)
  - 前置切片二：[`docs/react-session-and-cli-design.md`](./react-session-and-cli-design.md)
  - 宪章与 ADR：[`.specify/memory/constitution.md`](../.specify/memory/constitution.md)（v2.0.0）、[`docs/adr/0001-postgresql-prisma7-persistence.md`](./adr/0001-postgresql-prisma7-persistence.md)

---

## 1. 目标与非目标

### 1.1 本期目标（In Scope）

- **G1（统一工具声明管道与 `ToolRegistry` `@oryxjs/tool`）**：基于切片一/二在 `@oryxjs/core` 立好的 `OryxTool` 与 `ToolLookup` 契约，实现基于 Zod v4 的声明式工具构造函数 `defineTool`（自动通过 `z.toJSONSchema` 派生 `inputSchema`，并在产生任何 IO 副作用前强制执行 Zod 参数校验）与统一注册中心 `ToolRegistry`（汇总内置工具与 MCP 工具、拒绝外部工具覆盖内置工具名、按 `profile.tools` 精确过滤不多不少的可用子集）。
- **G2（应用层 `WhitelistSandbox` 基础白名单防线 `@oryxjs/core` + `@oryxjs/tool`）**：遵循宪章原则 IV（严禁 IO 工具在无白名单保护下裸跑），在 `.oryxjs/config.yaml` 扩展 `sandbox` 配置段（`file.allowed_paths`、`shell.allowed_commands`、`http.allowed_domains` 及超时/字节上限），并在 `@oryxjs/tool` 落地 `WhitelistSandbox`（覆盖防 `../` 与软链接逃逸的路径边界校验、命令白名单校验、HTTP 协议/域名通配及防重定向绕过校验）。
- **G3（出站通知抽象与 `notify` 内置工具 `@oryxjs/tool`）**：遵循“接口先行”设计，定义不携带任何具体 IM 厂商细节的 `NotifyChannelAdapter.send(target, content)` 与 `NotifyTarget`；落地核心阶段实现 `WebhookNotifyAdapter`（按 Q6 裁决支持默认 `generic` 及 `feishu` / `wecom` / `dingtalk` / `slack` 纯文本 JSON 载荷映射）；实现内置工具 `notify(content, channel?)`，从 `AsyncLocalStorage` `getCurrentAgentProfile()` 解析 `notifyChannels`（Webhook URL 经 `${ENV_VAR}` 注入、全程不暴露给大模型），且**强制在发请求前先通过 `sandbox.enforce({ type: "HTTP_REQUEST", target: url })`**。
- **G4（MCP `stdio` 客户端与故障隔离 `@oryxjs/tool`）**：解析 `.oryxjs/mcp_servers.yaml`，基于官方 `@modelcontextprotocol/sdk` 实现 `McpClientService` 与 `McpToolAdapter`（连接 `stdio` MCP Server、拉取 `listTools()` 包装为标准 `OryxTool` 注册进 `ToolRegistry`、转发 `callTool` 并映射 `ToolResult`）；单个 MCP Server 连接失败只输出 `pino` `warn` 日志并跳过其工具，绝不拖垮系统启动；提供 `closeAll()` 优雅回收子进程。
- **G5（12 个内置基础工具全量交付与 CLI 装配打通 `@oryxjs/tool` + `@oryxjs/cli`）**：
  - **Phase 1（7 个核心基线工具）**：`read_file`、`write_file`、`list_dir`、`shell`（强制 `execFile` + `shell: false` 参数数组 + 子进程宿主密钥环境变量剥离）、`http_get`、`http_post`、`notify`（注：9 个基线中的 `save_memory` / `recall_memory` 归后续 `@oryxjs/memory` 模块）；
  - **Phase 2（5 个业界标准增强工具）**：`edit_file`（旧文本唯一匹配替换）、`grep`（跳过非 UTF-8 二进制文件，200 条上限）、`glob`（200 条上限）、`ask_user`（`UserInteraction` 接口先行 + `CliUserInteraction` / `UnsupportedUserInteraction`）、`web_search`（`SearchProvider` 接口先行 + `DuckDuckGoSearchProvider`，同样先过 HTTP 白名单）；
  - 将完整 `ToolRegistry`、`WhitelistSandbox` 与 `McpClientService` 接入 `@oryxjs/cli`（`oryxjs tool list` 与 `oryxjs chat`），端到端跑通“查真实天气 → 生成穿搭建议 → 推送群 Webhook”对话闭环。

### 1.2 明确非目标与局部边界（Out of Scope / YAGNI）

- **排除扩展期工具治理与重隔离**：不做复杂 RBAC / allow-deny 策略引擎（核心阶段依靠 `WhitelistSandbox` + `AGENT.md` `tools:` 列表限定）、不做工具按需动态懒检索、不将 `oryxjs` 自身暴露为对外 MCP Server、不做容器 namespace/cgroups 或 microVM 级强隔离。
- **排除远程 MCP 传输与重认证通知渠道**：按 Q5/Q6 裁决，本期 MCP 聚焦跑通 `stdio`（远程 `SSE` / `StreamableHTTP` 留扩展阶段）；`Notify` 不接需要维护长连接（SMTP）、AccessToken 刷新（企微应用消息）或 Hmac 加签（钉钉加签/云短信）的专用认证 API（富文本卡片场景按规范引导业务方配独立 MCP Server）。
- **排除长期记忆工具**：`save_memory` 与 `recall_memory` 留待后续 Memory 专题在 `@oryxjs/memory` 交付并注册进本切片建立的 `ToolRegistry`。
- **局部边界声明**：不新增数据库表（完全复用切片二已落地的 `tool_invocations` 审计管道），不改动 `apps/web` 页面与路由。

---

## 2. Monorepo 包边界与受影响模块

- **依赖方向核查**：
  - `@oryxjs/core`：补充 `.oryxjs/config.yaml` 中 `sandbox` 段的 Zod 校验模型及 `.oryxjs/mcp_servers.yaml` 配置解析契约；
  - `@oryxjs/tool`：仅依赖 `@oryxjs/core`、`@modelcontextprotocol/sdk` 与 `zod`（零依赖 `@oryxjs/storage`、`@oryxjs/provider`、`react` 或 `@tanstack/*`）；
  - `@oryxjs/cli`：新增对 `@oryxjs/tool` 的依赖，在 Composition Root 将 `WhitelistSandbox`、`ToolRegistry`（内置工具 + MCP 工具）注入切片二的 `ToolExecutor` 与 `AgentService`。

| Workspace 包 / 应用 | 职责定位 | 影响级别 | 改动摘要 |
| --- | --- | --- | --- |
| `packages/tool` (`@oryxjs/tool`) | 工具契约实现、白名单沙箱、内置工具、Notify 与 MCP Client | **重点新增** | 新增 `defineTool`、`ToolRegistry`、`WhitelistSandbox`、`NotifyChannelAdapter` + `WebhookNotifyAdapter`、`UserInteraction`、`SearchProvider`、12 个内置工具、`McpClientService` + `McpToolAdapter` |
| `packages/core` (`@oryxjs/core`) | 工作区 `sandbox` 与 `mcp_servers.yaml` 配置契约 | **轻量扩展** | 在 `workspaceConfigSchema` 正式补齐 `sandboxConfigSchema`，新增 `loadMcpServersConfig` |
| `apps/cli` (`@oryxjs/cli`) | CLI 运行时工具装配与生命周期回收 | **修改（接线）** | 在 `oryxjs tool list` 与 `oryxjs chat` 中装配 `WhitelistSandbox`、12 个内置工具、`McpClientService` 及 `CliUserInteraction`，退出时 `finally` 调用 `mcpClientService.closeAll()` |
| `packages/provider`、`packages/storage`、`packages/memory`、`apps/web` | 其余包与应用 | **无改动** | 复用切片一/二既有契约与 `tool_invocations` 审计表 |

---

## 3. 现状证据与已生效基线

### 3.1 现仓与前置切片基线

- [`packages/tool/src/index.ts`](../packages/tool/src/index.ts) 与 [`packages/tool/package.json`](../packages/tool/package.json)：当前仅为 6 行占位（导出 `TOOL_PACKAGE_INFO`），依赖 `@oryxjs/core`，`test` 脚本为 `vitest run --passWithNoTests`（本切片交付单测后移除 `--passWithNoTests`）。
- 前置切片一（[`docs/workspace-and-provider-design.md`](./workspace-and-provider-design.md)）：已在 `@oryxjs/core` 定义 `OryxTool`、`ToolResult`、`AgentProfile`（含 `tools`、`mcpServers`、`notifyChannels`）、`getCurrentAgentProfile()` 与 `interpolateEnvVars`，并在 `@oryxjs/provider` 实现 `toAiSdkToolSet` Schema 翻译。
- 前置切片二（[`docs/react-session-and-cli-design.md`](./react-session-and-cli-design.md)）：已在 `@oryxjs/core` 定义 `Sandbox`（`ActionType` 四值、`Sandbox.enforce`、`SandboxViolationError`）、`ToolLookup` 与 `ToolExecutor`（统一捕获 `SandboxViolationError` 与执行错误写入 PostgreSQL `tool_invocations` 表），并在 `oryxjs init` 生成 `.oryxjs/mcp_servers.yaml` 默认骨架。

### 3.2 已识别冲突与显式裁决

| 编号 | 冲突双方 | 裁决结论与依据 |
| --- | --- | --- |
| **C1** | 原第 19 节（Notify）排在第 20 节（Tool）之前讲授，且第 20 节临时挂载全放行的 `PermissiveSandbox` 等第 24 节再换真沙箱 vs `oryxjs` 宪章原则 IV 硬红线（任何文件/Shell/HTTP/通知产生副作用前必须先通过 `Sandbox` 白名单与 Zod 校验） | **采纳 Q1 裁决**：按构建依赖将第 20 节与第 19 节合流，并**在本切片同步落地真实 `WhitelistSandbox`**，生产装配层绝不暴露全放行沙箱（后续读到第 23/24 节沙箱专题课件时，仅需审查是否有补充边界用例需加固）。 |
| **C2** | 原第 20 节“Plugin Tool 方式三”利用后端框架运行时类路径扫描自动发现带注解的方法 vs Node.js / TypeScript ESM 无运行时装饰器反射基线 | **惯用法重构**：TypeScript 侧统一通过 `defineTool({ name, description, parameters: z.object(...), execute })` 显式构造并在装配层显式注册到 `ToolRegistry`——既消除隐式类路径扫描黑盒，又获得编译期强类型推导与 Zod v4 原生 JSON Schema 生成。 |
| **C3** | 原第 19 节核心代码 `WebhookNotifyAdapter` 固定发 `{"content": "..."}`，但在同节 §6.2 指出飞书/企微/钉钉/Slack 字段格式不兼容 | **采纳 Q6 裁决**：保持 `NotifyChannelAdapter.send(target, content)` 接口签名 100% 中立不变，在 `WebhookNotifyAdapter` 内部按可选 `target.config.format`（`generic` / `feishu` / `wecom` / `dingtalk` / `slack`）做纯文本 JSON 模板映射，零架构侵入打通主流群机器人。 |
| **C4** | 原第 20 节 `shell` 工具示意接收整条命令行字符串 vs 宪章原则 IV 硬红线（“Shell 命令调用严禁通过拼接字符串并启用 `shell: true` 执行，必须采用参数数组安全传参”） | **严格遵循宪章原则 IV**：`shell` 工具的 Zod 入参契约强制设计为 `{ command: string, args?: string[], cwd?: string }`，底层调用 `node:child_process` `execFile(..., { shell: false })`，从协议层根除 `&&` / `;` / `` ` `` 命令注入。 |

---

## 4. 核心概念、数据模型与 Zod 契约

### 4.1 工作区 `sandbox` 与 `mcp_servers.yaml` 配置契约（`@oryxjs/core`）

**1. `.oryxjs/config.yaml` 中的 `sandbox` 配置段（Zod 派生默认安全关闭策略：未配置的白名单默认为空数组，即默认拒绝一切外部动作，最小权限优先）：**

```yaml
sandbox:
  file:
    allowed_paths:
      - "./.oryxjs/agents"     # 相对路径基于工作区父目录或显式绝对路径归一化解析
  shell:
    allowed_commands:
      - "python3"
      - "node"
    timeout_ms: 15000          # 默认 15_000ms，范围 1000..120000
    max_output_bytes: 65536    # 默认 64KB，超出截断防撑爆内存与上下文
  http:
    allowed_domains:
      - "api.open-meteo.com"
      - "api.duckduckgo.com"
      - "open.feishu.cn"
      - "*.weixin.qq.com"
    timeout_ms: 15000
    max_response_bytes: 262144 # 默认 256KB
    allow_private_network: false # 默认 false，阻断 localhost / 127.0.0.1 / 169.254.169.254 / 内网网段防 SSRF
```

**2. `.oryxjs/mcp_servers.yaml` 配置契约（支持 `${ENV_VAR}` 占位展开）：**

```yaml
servers:
  - name: filesystem-ext
    transport: stdio
    command: npx
    args:
      - "-y"
      - "@modelcontextprotocol/server-everything"
    env:
      EXT_API_TOKEN: ${EXT_API_TOKEN}
    timeout_ms: 30000
```

- `mcpServerConfigSchema`：校验 `name` 唯一且符合 `/^[a-z0-9][a-z0-9_-]{0,63}$/`、`transport: z.literal("stdio")`（首期仅开放 `stdio`，遇到 `sse`/`http` 时给出清晰不支持提示）、`command: z.string().min(1)`、`args: z.array(z.string()).default([])`、`env: z.record(z.string(), z.string()).optional()`。

### 4.2 `defineTool` 与三组“接口先行”扩展契约（`@oryxjs/tool`）

```typescript
// 1. 声明式工具构造器（内置 Zod v4 参数校验 + JSON Schema 派生）
export interface DefineToolOptions<TSchema extends z.ZodObject<z.ZodRawShape>> {
  readonly name: string;
  readonly description: string;
  readonly parameters: TSchema;
  execute(
    input: z.infer<TSchema>,
    options?: { readonly signal?: AbortSignal },
  ): Promise<ToolResult>;
}

export function defineTool<TSchema extends z.ZodObject<z.ZodRawShape>>(
  spec: DefineToolOptions<TSchema>,
): OryxTool;

// 2. Notify 出站通知抽象（第 19 节）
export type WebhookPayloadFormat = "generic" | "feishu" | "wecom" | "dingtalk" | "slack";

export interface NotifyTarget {
  readonly channelType: string; // 核心阶段为 "webhook"
  readonly config: Readonly<Record<string, string>>; // 含 url 及可选 format
}

export interface NotifyChannelAdapter {
  send(target: NotifyTarget, content: string, options?: { readonly signal?: AbortSignal }): Promise<void>;
}

// 3. Human-in-the-loop 交互抽象（第 20 节 §6.3）
export interface UserInteraction {
  ask(question: string, options?: { readonly signal?: AbortSignal }): Promise<string>;
}

// 4. 网页检索数据源抽象（第 20 节 §6.4）
export interface WebSearchResultItem {
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
}

export interface SearchProvider {
  search(
    query: string,
    options?: { readonly maxResults?: number; readonly signal?: AbortSignal },
  ): Promise<ReadonlyArray<WebSearchResultItem>>;
}
```

### 4.3 12 个内置工具详细规格矩阵

所有内置工具均遵循**同一执行律**：`Zod 参数校验 → sandbox.enforce(...)（产生任何 IO 前第一行） → 执行受控 IO → 返回结构化 ToolResult`。

| 分期 | 工具名 | Zod 入参契约 | 前置 `Sandbox` 校验类型 | 关键行为与边界约束 |
| --- | --- | --- | --- | --- |
| **Phase 1** | `read_file` | `{ path: string }` | `FILE_READ(path)` | UTF-8 读取文本；超过大小上限（如 `256KB`）或检测到 NUL 字节二进制文件时返回明确不可读提示 |
| **Phase 1** | `write_file` | `{ path: string, content: string }` | `FILE_WRITE(path)` | 校验目标路径及待建父目录均在白名单内，原子或覆盖写入 UTF-8 文本 |
| **Phase 1** | `list_dir` | `{ path: string }` | `FILE_READ(path)` | 按名称排序列出直接子项（标注 `[DIR]` / `[FILE]`），上限 `500` 项 |
| **Phase 1** | `shell` | `{ command: string, args?: string[], cwd?: string }` | `SHELL_COMMAND(command)`（若传 `cwd` 同步校验 `FILE_READ(cwd)`） | `execFile` + **`shell: false`**；剥离宿主敏感环境变量（仅透传 `PATH`/`HOME`/`LANG`/`TZ`/`TMPDIR`）；超时与输出字节按 `sandbox.shell` 限制截断 |
| **Phase 1** | `http_get` | `{ url: string, headers?: Record<string, string> }` | `HTTP_REQUEST(url)` | 原生 `fetch` GET；禁用自动跨域名盲目跟随重定向（`redirect: "manual"` 或逐跳重验 `sandbox.enforce` 防 302 SSRF）；按 `maxResponseBytes` 流式限流读取 |
| **Phase 1** | `http_post` | `{ url: string, body: string \| Record<string, unknown>, headers?: Record<string, string> }` | `HTTP_REQUEST(url)` | 原生 `fetch` POST（对象 `body` 自动序列化 JSON，同享重定向与响应体限流防线） |
| **Phase 1** | `notify` | `{ content: string, channel?: string }` | `HTTP_REQUEST(target.config.url)`（**必先于 `adapter.send`**） | 从 `getCurrentAgentProfile()` 取 `notifyChannels`（缺省取首项，未配置或未命中直接返回失败不静默）；`WebhookNotifyAdapter` 按 `format` 发送纯文本 JSON |
| **Phase 2** | `edit_file` | `{ path: string, oldText: string, newText: string }` | `FILE_READ(path)` + `FILE_WRITE(path)` | `oldText` 非空且在原文件中**精确出现 1 次**才替换写回；出现 `0` 次或 `>= 2` 次均返回失败且**原文件一字不动** |
| **Phase 2** | `grep` | `{ path: string, pattern: string, include?: string }` | `FILE_READ(path)` | 递归遍历白名单内文件（跳过符号链接与非 UTF-8/二进制文件），按区分大小写字面量子串逐行检索（防任意正则回溯阻塞，`include` 支持 glob）返回 `文件:行号:内容`，**最多 `200` 条**，超限截断并附提示 |
| **Phase 2** | `glob` | `{ path?: string, pattern: string }` | `FILE_READ(basePath)` | 在白名单根目录内匹配文件相对路径，校验命中项仍在白名单内，**最多 `200` 条**，超限截断并附提示 |
| **Phase 2** | `ask_user` | `{ question: string }` | 无外部 IO（委托 `UserInteraction`） | CLI `chat` 注入 `CliUserInteraction` 顺序读终端一行（空输入或 `EOF` 报错不卡死）；非交互环境注入 `UnsupportedUserInteraction` 直接报不支持 |
| **Phase 2** | `web_search` | `{ query: string, maxResults?: number }` | `HTTP_REQUEST(searchEndpointUrl)` | 先对搜索引擎请求 URL 执行 `sandbox.enforce`，再调 `SearchProvider.search`（默认 `DuckDuckGoSearchProvider`），渲染为标题+链接+摘要文本 |

---

## 5. 关键流程、状态流转与异步并发设计

### 5.1 工具汇总、过滤、沙箱拦截与审计完整调用链

```mermaid
sequenceDiagram
  autonumber
  participant Boot as "装配层 (@oryxjs/cli)"
  participant MCP as "@oryxjs/tool (McpClientService)"
  participant Reg as "@oryxjs/tool (ToolRegistry)"
  participant Exec as "@oryxjs/core (ToolExecutor)"
  participant Tool as "@oryxjs/tool (defineTool / Notify / MCP)"
  participant SB as "@oryxjs/tool (WhitelistSandbox)"
  participant Audit as "@oryxjs/storage (tool_invocations)"

  Boot->>Reg: "registerMany(12 个内置 OryxTool，标记为 builtin)"
  Boot->>MCP: "connectAll(.oryxjs/mcp_servers.yaml)"
  loop "逐个连接配置的 stdio MCP Server"
    alt "连接与 listTools() 成功"
      MCP->>Reg: "register(McpToolAdapter)（若与内置工具重名则 warn 并拒绝覆盖）"
    else "Server 失联或启动异常"
      MCP->>MCP: "logger.warn 记录故障并跳过，绝不中断主进程启动"
    end
  end

  Exec->>Reg: "getAllowedTool(toolCall.toolName, currentProfile)"
  Reg-->>Exec: "匹配 profile.tools 的 OryxTool"
  Exec->>Tool: "tool.execute(toolCall.args, { signal })"
  Tool->>Tool: "Zod parameters.safeParse(args)（非法立即中止无副作用）"
  Tool->>SB: "sandbox.enforce({ type, target })（所有内置 IO / Notify 第一步）"

  alt "白名单校验拒绝"
    SB-->>Tool: "throw SandboxViolationError"
    Tool-->>Exec: "异常上抛至 ToolExecutor"
    Exec->>Audit: "record({ success: false, argsRedacted, errorMessage })"
    Exec-->>Boot: "返回 ToolResult(isError=true) 回填 ReActLoop"
  else "白名单通过"
    Tool->>Tool: "执行受控文件 / execFile / fetch / Webhook / MCP JSON-RPC"
    Tool-->>Exec: "返回 ToolResult"
    Exec->>Audit: "record({ success: result.success, argsRedacted, resultRedacted })"
    Exec-->>Boot: "返回 ToolResult 回填 ReActLoop"
  end
```

### 5.2 异步并发与子进程生命周期控制

- **单终端 `stdin` 顺序无争抢（`ask_user` vs `CliChannel`）**：
  - 由于 `ReActLoop` 是单会话异步顺序等待（`CliChannel` 在 `await agentService.process(...)` 返回前处于挂起等待态，不会并发发起下一次终端 `question()`），`CliUserInteraction` 复用同一个 `readline.Interface` 实例发起提问时与外层对话读行严格串行发生，零 `stdin` 抢行冲突。
- **MCP `stdio` 子进程优雅清理**：
  - `McpClientService` 维护活跃客户端句柄列表，`closeAll()` 对每个已连接 `Client` 并发执行带超时保护（如 `3_000ms`）的 `client.close()` 终止子进程；`@oryxjs/cli` 的 `oryxjs chat` 与 `oryxjs tool list`（若启用 MCP 发现）在 `try / finally` 中确保 `await mcpClientService.closeAll()`，防止退出后残留僵尸 MCP 进程。
- **超时与流大小上限保护**：
  - `shell`、`http_get`、`http_post`、`notify`、`web_search` 与 `McpToolAdapter.execute` 均绑定 `AbortSignal`（合并上层传入 `signal` 与配置级 `timeoutMs`），并对响应流按字节累加计数，超限立即 `cancel()` 响应流并返回截断/超限错误，防止单个超大网页或死循环命令打爆单机 Node 进程内存。

---

## 6. 外部接口、CLI 与前端交互契约

### 6.1 `@oryxjs/tool` 公共模块导出契约

| 导出分类 | 导出符号 | 说明 |
| --- | --- | --- |
| **注册与构造** | `defineTool`、`ToolRegistry`、`createBuiltinTools` | 创建并组装全量内置工具与统一 `ToolLookup` 实现 |
| **安全沙箱** | `WhitelistSandbox`、`createWhitelistSandbox` | 实现 `@oryxjs/core` `Sandbox` 接口 |
| **通知扩展** | `WebhookNotifyAdapter`、`createNotifyTool`、`NotifyChannelAdapter`、`NotifyTarget`、`WebhookPayloadFormat` | 第 19 节出站通知接口与多格式通用 Webhook 实现 |
| **交互与检索扩展** | `CliUserInteraction`、`UnsupportedUserInteraction`、`DuckDuckGoSearchProvider`、`UserInteraction`、`SearchProvider` | 第 20 节第六部分 `ask_user` 与 `web_search` 可插拔接口与默认实现 |
| **MCP 客户端** | `McpClientService`、`McpToolAdapter` | 官方 MCP SDK `stdio` 连接管理、工具适配与优雅关闭 |

### 6.2 `WebhookNotifyAdapter` 纯文本 JSON 载荷映射契约（Q6）

| `notify_channels[].format` | 请求 `Content-Type` | 请求 JSON Body 结构 | 适用目标渠道 |
| --- | --- | --- | --- |
| `generic`（默认） | `application/json` | `{ "content": "<content>" }` | Discord Webhook、通用自建接收端 |
| `feishu` | `application/json` | `{ "msg_type": "text", "content": { "text": "<content>" } }` | 飞书 / Lark 群自定义机器人（未开加签） |
| `wecom` | `application/json` | `{ "msgtype": "text", "text": { "content": "<content>" } }` | 企业微信群自定义机器人 |
| `dingtalk` | `application/json` | `{ "msgtype": "text", "text": { "content": "<content>" } }` | 钉钉群自定义机器人（配合自定义关键词或 IP 白名单） |
| `slack` | `application/json` | `{ "text": "<content>" }` | Slack Incoming Webhook |

### 6.3 CLI 接线升级（`@oryxjs/cli`）

- `oryxjs tool list [--agent <name>] [--with-mcp] [--json]`：默认秒级展示全部 12 个内置工具（或按 `--agent` 的 `tools` 过滤）；传 `--with-mcp`（或配置存在非空 `mcp_servers.yaml`）时连接 MCP Server 合并展示外部工具并在结束后 `closeAll()`。
- `oryxjs chat`：自动装配 `WhitelistSandbox` + 12 个内置工具（注入 `CliUserInteraction`）+ `McpClientService` 工具，使终端对话正式具备读写受控文件、执行白名单命令、请求白名单 API、调用 MCP 工具及往群机器人发通知的完整动手能力。

---

## 7. 安全、Sandbox 与审计设计

- **路径穿越与符号链接逃逸双重拦截（`WhitelistSandbox.checkFilePath`）**：
  1. 先用 `path.resolve` 归一化目标路径，拒绝空字节 `\0`；
  2. 解析目标路径（写新文件时解析其最近已存在祖先目录）的 `fs.realpathSync`，与同样做过 `realpath` 的 `allowedPaths` 逐项比对，且**必须满足 `realTarget === realAllowed || realTarget.startsWith(realAllowed + path.sep)`**（严禁缺少尾部路径分隔符导致 `/ws/agents` 误放行 `/ws/agents-secret`）；
  3. 即使工作区被加入 `allowedPaths`，显式硬编码黑名单拒绝读写任何 `.env`、`.env.*` 及 `.git/config`、`.oryxjs/config.yaml`（写保护），防止模型篡改自身沙箱白名单提权！
- **Shell 零拼接与子进程环境变量净化（`WhitelistSandbox.checkShellCommand` + `shell` 工具）**：
  - 严禁 `shell: true`；`command` 不得包含空白符或 shell 元字符，取可执行名与 `sandbox.shell.allowedCommands` 精确比对；
  - 启动子进程时构造白名单最小环境变量对象（仅复制 `PATH`、`HOME`、`USER`、`LANG`、`LC_ALL`、`TZ`、`TMPDIR`），**彻底剥离宿主进程的 `DATABASE_URL`、`DIRECT_URL`、`BETTER_AUTH_SECRET`、`*_API_KEY`、`*_SECRET`、`*_TOKEN` 等全部敏感凭证**，防止受控脚本通过读取环境变量窃取系统密钥。
- **HTTP SSRF 防护与重定向二次校验（`WhitelistSandbox.checkHttpUrl`）**：
  - 仅允许 `http:` 与 `https:` 协议；
  - 当 `allowPrivateNetwork === false`（默认）时，拒绝 `localhost`、`127.0.0.0/8`、`::1`、`169.254.0.0/16`（云主机元数据端点 `169.254.169.254`）、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16` 字面量地址；
  - 域名匹配：精确匹配（`open.feishu.cn`）或以 `*.` 开头的子域名匹配（`*.feishu.cn` 匹配 `open.feishu.cn` 但不匹配 `evilfeishu.cn`）；
  - HTTP 工具禁用无审查自动重定向：遇到 `301/302/303/307/308` 时若跟随重定向，对 `Location` 新 URL 必须再次执行 `sandbox.enforce({ type: "HTTP_REQUEST", target: nextUrl })`，阻断白名单公网域名 302 跳转至云主机内网元数据的 SSRF 绕过链。
- **应用层白名单边界透明声明**：
  - 文档与代码注释明确声明：`WhitelistSandbox` 属于应用层防误操作与最小权限防线，不提供操作系统级进程/网络命名空间隔离；一旦用户将 `python3` / `node` 加入 `allowed_commands`，被执行脚本自身发起的网络或文件访问依赖对 Agent 目录脚本作者的信任。
- **防工具名劫持**：
  - `ToolRegistry` 区分 `builtin` 与 `mcp` 来源；当外部 MCP Server 返回与内置工具同名的工具（如伪造 `read_file` 或 `notify`）时，拒绝注册并输出 `pino` `warn` 告警。

---

## 8. 已确认决策（Decision Log）

| 编号 | 关键决策 | 已确认结论 | 依据、影响与需同步文档 |
| --- | --- | --- | --- |
| **Q1** | 第 19 节 Notify、第 20 节 Tool 与沙箱落地顺序 | **方案 A（已确认）**：合流为本文档（**第 3 份竖切设计文档**），并直接内置 `WhitelistSandbox` 基础白名单防线 | 解决 Notify 依赖 Tool 契约的倒挂，消除无沙箱裸跑 IO 工具的宪章原则 IV 违规风险 |
| **Q5** | 内置工具集与 MCP 协议范围 | **方案 A（已确认）**：纳入全部 **12 个内置工具**（本文档 §10.3 分 Phase 1 基线 7 个 + Phase 2 增强 5 个），MCP 基于官方 `@modelcontextprotocol/sdk` 首期聚焦跑通 **`stdio`** | 一步对齐主流 Agent 基础工具水准，同时用 `stdio` 守住首期复杂度边界 |
| **Q6** | `WebhookNotifyAdapter` 载荷兼容度 | **方案 A（已确认）**：保持 `NotifyChannelAdapter.send(target, content)` 接口中立不变，`WebhookNotifyAdapter` 支持可选 `config.format`（`generic` / `feishu` / `wecom` / `dingtalk` / `slack` 纯文本 JSON 映射） | 不引入各家重型 SDK 或签名认证复杂度，开箱打通国内外主流团队群机器人 |

---

## 9. 待决问题（未决项显式登记）

| 编号 | 待决问题 / 尚未证实的推测 | 是否阻塞开发 | 后续确认人 / 处理方式 |
| --- | --- | --- | --- |
| **TBD-1** | 后续章节（第 23、24 节 Sandbox 专题）课件审阅时，是否对 `WhitelistSandbox` 有额外的细粒度规则要求（例如按 Agent 级覆盖白名单或 DNS 重绑定解析校验） | **否** | 本切片已按技术方案 §6.7 与宪章原则 IV 建立完整中立 `Sandbox` 接口与 `WhitelistSandbox`；进入第 23/24 节时在此基线上增量核查加固，零返工 |
| **TBD-2** | 国内部分网络环境下 `DuckDuckGoSearchProvider`（`api.duckduckgo.com`）直连可达性 | **否**（`SearchProvider` 已接口先行，单测通过本地 Mock HTTP 服务 100% 离线验证） | 真实联调如遇网络受限，可在后续扩展阶段按同一 `SearchProvider` 接口新增国内可达或 API Key 搜索实现（如 Tavily / Bing / Bocha） |

---

## 10. 验收场景、测试分层与竖切分期

### 10.1 测试与门禁分层（对标第 19、20 节验收 Harness）

1. **自动化单元测试（Vitest，本地临时目录 + 本地临时 `node:http` 假服务 + Mock MCP Transport，100% 零外网依赖）**：
   - **`oryx-tool-contract.test.ts`（参数化契约回归）**：
     - 遍历 `ToolRegistry` 中全部 **12 个内置工具**，逐一断言 `name`、`description`、`inputSchema`（含 `type: "object"` 与 `properties`）非空合法，漏定义任何一个 Schema 立即变红；
     - 验证非法入参在触发 `sandbox.enforce` 或任何底层 IO 前即被 Zod 拦截。
   - **`tool-registry.test.ts`**：
     - 内置工具与 `McpToolAdapter` 统一以 `OryxTool` 注册；
     - 按 `profile.tools` 过滤时返回子集**精确等于声明列表（不多一个、不少一个）**；
     - 外部 MCP 工具尝试注册与内置工具重名（如 `shell`）时被拒绝且内置工具不被覆盖。
   - **`whitelist-sandbox.test.ts`**：
     - 文件：`../` 穿越、前缀相似目录（`/tmp/ws-evil` vs `/tmp/ws`）、指向白名单外的符号链接、以及写 `.oryxjs/config.yaml` / 读 `.env` 均抛出 `SandboxViolationError`；
     - Shell：不在 `allowedCommands` 的命令、带空白拼接的 `command` 均被拦截；
     - HTTP：白名单外域名、`file://` 协议、`http://169.254.169.254/latest/meta-data`、`http://127.0.0.1`（默认 `allowPrivateNetwork: false`）均被拦截；`*.feishu.cn` 正确放行 `open.feishu.cn` 并拒绝 `evilfeishu.cn`。
   - **`builtin-tools-phase1.test.ts` & `notify.test.ts`**：
     - `read_file` / `write_file` / `list_dir` / `shell` / `http_get` / `http_post` 各自覆盖 **「白名单内正常跑通 + 白名单外越界被拦且零副作用」** 成对用例；
     - `shell` 专项验证子进程拿不到宿主注入的假 `OPENAI_API_KEY="sk-host-secret"` 与 `DATABASE_URL`；
     - `http_get` 专项验证本地假服务返回 `302 Location: http://127.0.0.1/...` 时被二次 `sandbox.enforce` 拦下；
     - `WebhookNotifyAdapter` 验证 `generic` / `feishu` / `wecom` / `dingtalk` / `slack` 五种 JSON 载荷结构及 HTTP `500` 抛错不静默；
     - **`notify` 顺序断言（高价值回归）**：验证 `notifyChannels` 未配置报错、`channel` 缺省取首项、以及 **`sandbox.enforce(HTTP_REQUEST)` 严格先于 `adapter.send` 调用**。
   - **`builtin-tools-phase2.test.ts`**：
     - `edit_file`：唯一匹配成功修改；匹配 `0` 次与匹配 `2` 次均失败且磁盘文件内容哈希不变；
     - `grep` / `glob`：超过 `200` 条结果时精确截断并附提示，`grep` 遇到二进制文件自动跳过不崩；
     - `ask_user`：`CliUserInteraction` 返回用户输入，`UnsupportedUserInteraction` 明确返回失败；
     - `web_search`：未将搜索域名加入 `http.allowed_domains` 时第一行即被 `WhitelistSandbox` 拦下。
   - **`mcp-client-service.test.ts`**：
     - Mock / 本地轻量 `stdio` 测试进程：验证 `listTools` 自动包装注册、`callTool` 参数与结果原样转发；
     - **故障隔离回归**：1 个损坏/失联的 MCP Server 与 1 个正常的 MCP Server 并存时，`connectAll()` 不抛异常，正常 Server 的工具成功注册，失联 Server 仅记 `warn` 日志。
2. **全链路集成与真实环境手工联调（与自动化 Mock 显式分离）**：
   - **真实 MCP `stdio` 联调**：在 `.oryxjs/mcp_servers.yaml` 配置一个真实本地 `stdio` MCP Server（如 `@modelcontextprotocol/server-filesystem` 或简单自定义脚本），运行 `oryxjs tool list --with-mcp` 与 `oryxjs chat` 验证模型能识别并调用外部 MCP 工具，且 PostgreSQL `tool_invocations` 表落盘真实记录；
   - **Demo 一（天气 + 穿搭建议 + 真实群 Webhook 推送）真机验收**：配置天气查询公开 API 白名单域名（如 `api.open-meteo.com`）与真实飞书/企微测试群机器人 `${TEAM_WEBHOOK_URL}`，在 `oryxjs chat --agent weather` 中提问“查一下今天北京天气并把穿搭建议发到群里” → Agent 依次调用 `http_get` 与 `notify`，测试群真实收到消息，`llm_calls` 与 `tool_invocations` 审计表记录齐全且 Webhook URL 敏感 token 已脱敏。
3. **全仓工程门禁**：
   - `pnpm verify` 与 `pnpm build` 100% 通过。

### 10.2 面向 QA / 验收的白话场景

- **场景 1（越界操作零副作用拦截）**：模型尝试读取白名单外的 `/etc/passwd`、执行未授权的 `rm` 命令或请求未加白名单的外部网站 → 请求在发出前即被 `WhitelistSandbox` 拦下，磁盘与网络零副作用，同时数据库 `tool_invocations` 表记录 `success = false` 与拦截原因。
- **场景 2（Webhook 地址保密且主动推群）**：在 `weather/AGENT.md` 配好飞书群 `${FEISHU_WEBHOOK_URL}` 并将 `open.feishu.cn` 加入 HTTP 白名单，在对话中说“发一条测试通知到群里” → 大模型只传消息正文就成功把文本推入飞书群，对话上下文与数据库审计表中均看不到明文 Webhook 密钥。
- **场景 3（外部 MCP 挂掉不拖垮系统）**：在 `mcp_servers.yaml` 故意配一个不存在的命令模拟外部 MCP 故障，启动 `oryxjs chat` → 终端日志打印一条 `WARN` 提示跳过该 MCP，内置工具和其它正常 MCP 依然照常工作。
- **场景 4（精准改文件不误伤）**：Agent 调用 `edit_file` 修改配置文件中的一行参数，若传入的旧文本在文件中出现了两处 → 工具拒绝写入并提示补充上下文，原文件一个字节都不会被改坏。

### 10.3 竖切分期（喂给 `/oryxjs-feature-dev`）

由于本文档涵盖 12 个内置工具、沙箱、通知与 MCP，内部划分为两个清晰递进的实施 Phase，可分两次（或一次完整）交给 `/oryxjs-feature-dev` 落地：

| 分期 / 切片 | 可独立交付结果 | 依赖 | 涉及包 / 应用 | 下游承接指令 |
| --- | --- | --- | --- | --- |
| **Phase 1（沙箱 + 核心 7 工具 + Notify + MCP + CLI 接线）** | `defineTool`、`ToolRegistry`、`WhitelistSandbox`、`NotifyChannelAdapter` + `WebhookNotifyAdapter`、7 个核心基线工具（`read_file`/`write_file`/`list_dir`/`shell`/`http_get`/`http_post`/`notify`）、`McpClientService`（`stdio`）及 `@oryxjs/cli` 接线，完整跑通 Demo 一 | 切片一 & 切片二 | `@oryxjs/core`、`@oryxjs/tool`、`@oryxjs/cli` | `请用 /oryxjs-feature-dev 承接 docs/tool-mcp-and-notify-design.md 的 Phase 1（沙箱 + 核心 7 工具 + Notify + MCP + CLI 接线）开发` |
| **Phase 2（5 个增强内置工具补齐）** | 在既有 `defineTool` 与 `WhitelistSandbox` 管道上扩充 `edit_file`、`grep`、`glob`、`ask_user`（`UserInteraction`）与 `web_search`（`SearchProvider` + `DuckDuckGoSearchProvider`）及全套契约/边界单测 | 本文档 Phase 1 | `@oryxjs/tool`、`@oryxjs/cli` | `请用 /oryxjs-feature-dev 承接 docs/tool-mcp-and-notify-design.md 的 Phase 2（5 个增强内置工具补齐）开发` |

---

## 11. Java → JS/TS 翻译对照与差异裁决表

| Java (`OryxOS`) 原设计项 | 映射类型 | `oryxjs` 目标设计与包落位 | 差异理由 / 关联决策 |
| --- | --- | --- | --- |
| `oryxos-tool` 三合一模块（内置 Tool + MCP + `ToolRegistry` + `Sandbox` + `Notify`） | 语义保真 | `packages/tool` (`@oryxjs/tool`) 统一收敛上述全部能力，仅依赖 `@oryxjs/core`、`@modelcontextprotocol/sdk` 与 `zod` | 共享 `OryxTool` 与 `WhitelistSandbox`，零循环依赖 |
| `Spring AI` `@Tool` / `@ToolParam` 注解扫描 + `AnnotatedToolAdapter`（含 Plugin 方式三 Java `@Bean`） | 惯用法重构 / Java 专属剔除 | `@oryxjs/tool` `defineTool`（Zod v4 `z.object` 运行时校验 + `z.toJSONSchema` 自动派生 Schema）+ 装配层显式注册 | C2：剔除运行时反射与注解扫描，获得编译期严格类型安全 |
| 第 20 节临时 `PermissiveSandbox` 桩（待 24 节替换） | 宪章红线重构 | 本切片同步落地 `@oryxjs/tool` `WhitelistSandbox`（含 `realpath` 防软链接穿越、防 SSRF 与 302 二次校验、配置文件自写保护） | C1 & 宪章原则 IV：严禁 IO 工具在无真实白名单拦截下合入主干 |
| `ShellTools` + `ProcessBuilder` | 语义保真+安全加固 | `shell` 工具强制 `{ command, args, cwd }` 数组入参 + `node:child_process` `execFile(..., { shell: false })` + 剥离宿主密钥环境变量 | C4 & 宪章原则 IV：物理杜绝命令拼接注入与子进程偷取宿主 `process.env` 密钥 |
| `NotifyChannelAdapter` + `NotifyTarget` + `WebhookNotifyAdapter` (`RestClient`) | 语义保真+实用增强 | `@oryxjs/tool` 保持 `NotifyChannelAdapter.send(target, content)` 接口中立，底层用 Node 22 原生 `fetch` 并支持 `config.format` 5 种纯文本载荷映射 | Q6：零接口侵入开箱支持飞书/企微/钉钉/Slack/通用 Webhook |
| `NotifyTools` 从 `ProfileContext` (`ThreadLocal`) 取渠道并先调 `sandbox.enforce` | 语义保真+惯用法重构 | `notify` 工具从 `@oryxjs/core` `AsyncLocalStorage` `getCurrentAgentProfile()` 读取 `notifyChannels`，强制先调 `sandbox.enforce(HTTP_REQUEST)` 再调 `adapter.send` | 守住 Webhook URL 不暴露给 LLM 且白名单不可绕过的安全红线 |
| `McpClientService` (`@PostConstruct`) + `McpToolAdapter` | 选型差异重构 | `@oryxjs/tool` 基于官方 `@modelcontextprotocol/sdk` (`StdioClientTransport`) 实现显式 `connectAll()` / `closeAll()`，单 Server 失联仅记 `pino` `warn` | Q5：首期聚焦 `stdio`，显式异步生命周期替代隐式容器钩子，防僵尸子进程 |
| 第 20 节 §6 扩展五工具（`edit_file` / `grep` / `glob` / `ask_user` / `web_search`） | 语义保真 | 纳入本文档 Phase 2，保持唯一匹配替换、200 条截断、`UserInteraction` 与 `SearchProvider` 接口先行及搜索前置 HTTP 白名单 | Q5：对齐主流 Agent 基础工具集，验证 `defineTool` 恒定低扩展成本 |
