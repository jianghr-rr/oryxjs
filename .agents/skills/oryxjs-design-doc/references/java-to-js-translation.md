# Java (`OryxOS`) → TypeScript / Node.js (`oryxjs`) 设计文档翻译指南

本手册用于模式 B（将 Java / `OryxOS` 的 `TechnicalSolution.md`、逐节课件、Spec 或源码设计翻译适配为 `oryxjs` 设计文档）。核心原则：**保架构语义与安全不变量，换 TypeScript/Node.js 地道工程形态，绝不产出“穿着 JS 外衣的 Java Spring 方案”。**

---

## 1. 翻译四层法则（第 1 步摸底拆解标准）

读取 Java 源设计文档后，逐段归入以下四栏：

| 分类 | 处理原则 | 示例 |
| --- | --- | --- |
| **① 跨语言必保不变量** | 语义与约束 **100% 保留**，仅将标识符/目录从 `.oryxos` 改为 `.oryxjs` | 自实现 ReAct、禁用 SDK 自动工具执行、`Sandbox` 前置拦截、显式 Provider 映射、`ApiResponse` 信封 |
| **② Java → TS 必译惯用法** | **必须重构**为 Node.js >= 22.13 + TS ESM + Monorepo 习惯，禁留 Java 术语 | `ThreadLocal` → `AsyncLocalStorage`；Spring DI → 工厂/构造注入；Bean Validation → Zod v4 |
| **③ Java 专属废弃/N/A 项** | **明确剔除**并在 §11 对照表标明 `N/A` 与替代方案 | `SecurityManager`、GraalVM Native Image、Maven POM、P3C/ASM、Java `@Tool` 注解、Fat JAR |
| **④ JS 侧待拍板选型差异** | Java 生态有唯一默认但 JS 生态有多选时，**列入第 2 步逐轮请用户拍板** | SQLite 驱动与迁移库、LLM SDK（Vercel AI SDK vs 官方 SDK）、YAML/frontmatter 库、调度器库 |

---

## 2. 跨语言语义不变量（9 条必保契约）

无论翻译哪一章或哪一节，`oryxjs` 设计文档必须守住以下与 `OryxOS` 同构的语义红线：

1. **一个目录 = 一个 Agent**：唯一定义源为 `.oryxjs/agents/<name>/AGENT.md`（frontmatter 表达运行配置，正文表达任务指令，可附 `skills/*.md`、`scripts/`、`REFERENCE.md`）；运行时派生内存 `Profile`，不再独立建 `.oryxjs/profiles/*.yaml`，也不造全局 `SKILL.md` / `use_skill`。
2. **五大能力 + 三入口合一**：`Provider`、`ReAct`、`Memory`、`Tool`、`Web Service` 五大能力收敛于同一引擎；CLI（`oryxjs chat`）、Web Service（`/api/v1/*`）与 `AgentScheduler`（`scheduler` 钟推）共用同一 `AgentService` 内核，接入层绝不复制推理循环。
3. **自实现 ReAct + 禁用 SDK 自动工具执行**：禁用底层 LLM SDK 的自动多步工具循环（如 Vercel AI SDK 的 `maxSteps > 1` / `stopWhen` 多步自动执行），仅用其做协议转换与 Schema 传入；工具调度由 `ReActLoop` + `ToolExecutor` 掌控，严格保留 `assistant`/`tool` 结构化消息与 `tool-call ID` 配对及 `MAX_ITERATIONS` 上限。
4. **Provider 按名显式映射**：`ProviderService` 按配置中的唯一 provider name 显式路由到对应模型适配器，禁止隐式回退到未声明默认模型。
5. **统一 `OryxTool` 契约与 9 个基线工具**：内置工具与 MCP 工具统一实现 `OryxTool`（`name`、`description`、`inputSchema`、`execute` 返回 `ToolResult`）；基线 9 工具：`read_file`、`write_file`、`list_dir`、`shell`、`http_get`、`http_post`、`save_memory`、`recall_memory`、`notify`。
6. **应用层 `Sandbox` 前置与密钥零泄漏**：文件、Shell、HTTP（含 `notify` webhook）在任何 IO 副作用前必过 `Sandbox.enforce` 与 Zod 参数校验；Shell 必须参数数组传参（禁 `shell: true`）；密钥仅通过环境变量注入，绝不落 Prompt、日志、审计表或前端响应。
7. **SQLite 显式迁移 + 审计与 `MEMORY.md`**：核心阶段持久化 `sessions`、`llm_calls`、`tool_invocations`（后续含 `scheduled_tasks`、`task_executions`），失败与沙箱拒绝也必留痕、参数脱敏、不伪造 token/耗时；SQLite 变更必须走显式迁移脚本；长期记忆 `MEMORY.md` 分 `CORE`（全量注入不截断）与 `ARCHIVAL`（关键词检索/截断）。
8. **REST `/api/v1/*` 与统一信封**：沿用 `@oryxjs/core` 已定义的 `ApiResponse<T>`（`code`、`message`、`data`、`timestamp`）与 `OryxError`；核心阶段 10 个基础端点语义一致，请求体校验走 Zod。
9. **核心 / 扩展分期对齐**：首阶段严守 YAGNI——不做分布式协调、多租户、SSO/RBAC、Provider fallback/hedge racing、并行工具执行、情景记忆、容器/microVM 隔离。

---

## 3. 工程模块映射表（Maven 9 模块 → pnpm Monorepo）

| `OryxOS` Maven 模块 | `oryxjs` 目标包 / 应用 | 职责与依赖红线 |
| --- | --- | --- |
| `oryxos-core` | `packages/core` (`@oryxjs/core`) | 核心契约、错误、`ApiResponse`、`RequestContext`/`ProfileContext`、logger、`AgentLoader`、`ContextLoader`、`ReActLoop`、`PromptBuilder`、`ToolExecutor`、`AgentService`、`AgentScheduler`、`ScheduledTaskStore` 接口、`AgentLifecycleService` |
| `oryxos-provider` | `packages/provider` (`@oryxjs/provider`) | `ProviderService`、显式映射表、LLM SDK 协议适配与 Zod Schema 转换（只依赖 `@oryxjs/core`） |
| `oryxos-memory` | `packages/memory` (`@oryxjs/memory`) | `MemoryService` 统一门面、`LongTermMemoryStore`（Markdown / SQLite / 可选 Mem0）、`MemoryTools`（`save_memory` / `recall_memory`） |
| `oryxos-tool` | `packages/tool` (`@oryxjs/tool`) | `ToolRegistry`、内置工具（File / Shell / Http / Notify）、`McpClientService`、`Sandbox` + `WhitelistSandbox`、`NotifyChannelAdapter` |
| `oryxos-storage` | `packages/storage` (`@oryxjs/storage`) | SQLite 连接、显式 SQL 迁移、`SessionRepository`、`LlmCallRepository`、`ToolInvocationRepository`、`ScheduledTaskStore` 实现（实现 `core` 契约，避免 `core` 反向依赖 `storage`） |
| `oryxos-web` + `oryxos-boot` + `static/admin` | `apps/web` (`@oryxjs/web`) | TanStack Start（React 19 + Vite + Tailwind v4 + `srvx` + `prom-client`）：HTTP `/api/v1/*` 路由、Composition Root 装配（或独立启动组装模块）、同源 Web 管理台 UI |
| `oryxos-cli` + `oryxos-channel-cli` | `apps/cli` (`@oryxjs/cli`) | `commander` 命令行入口与子命令（轻命令不启动全量运行时）、`CliChannel` 交互式 `chat` |

> **依赖方向铁律**：`packages/*` 之间严禁循环依赖，且严禁反向依赖 `react` 或 `@tanstack/*`。

---

## 4. 技术栈与语言惯用法映射表

| Java / `OryxOS` 形态 | `oryxjs` TS / Node.js 目标形态 | 翻译要点与现仓依据 |
| --- | --- | --- |
| JDK 21 + Virtual Thread 同步阻塞 | Node.js `>= 22.13` + `async/await` + `AbortSignal` | 保持单进程清晰控制流；I/O 全异步 `Promise`，禁止裸悬空 Promise（floating promises），超时/取消走 `AbortController`（如 60s invoke 超时） |
| `ThreadLocal<Profile>` | `AsyncLocalStorage` | **直接复用** `packages/core/src/context/request-context.ts` 的 `runWithRequestContext` / `getRequestContext` / `ProfileContext`（按需扩展 `profile` 字段并在作用域结束自动释放） |
| Spring IoC / `@Bean` / `@Qualifier` | 显式构造函数 / 工厂函数注入 + Composition Root | 用纯 TS 工厂函数（如 `createRuntime(...)`）在装配层组装依赖；Provider 映射用 `Map<string, ProviderAdapter>` / `Record<string, ...>` |
| Spring AI Alibaba + `@Tool` 注解 | LLM SDK（待拍板）+ **Zod v4** Schema + `OryxTool` | 严禁依赖装饰器/反射；工具入参用 `z.object(...)` 定义，兼具运行时校验、TS 类型派生与 JSON Schema 生成（Zod v4 原生支持 `z.toJSONSchema`） |
| Spring MVC + `@RestControllerAdvice` | TanStack Start Server Routes + `withApiHandler` | **直接复用** `packages/core/src/http/api-response.ts`（`mapErrorToApiResponse`、`createSuccessResponse`、`ApiResponse`）与 `oryx-error.ts` |
| Spring Data JPA + Hibernate | Node SQLite 驱动（待拍板）+ 显式 SQL 迁移脚本 | 宪章严禁运行时隐式同步表结构（`ddl-auto` 类行为）；使用显式版本化 `.sql` 迁移 + 明确 DTO/Repository 接口 |
| SnakeYAML + `application.yaml` | YAML/frontmatter 解析 + Zod 校验 + `.env` / 环境变量 | 配置解析后必须经 Zod `.parse()`；密钥不落配置示例与仓储，沿用 `.env` + 环境变量占位解析 |
| Picocli 12 子命令 | `commander` 子命令树 | **直接复用** `apps/cli/src/program.ts` 骨架；轻命令（`init` / `profile list`）只做文件/只读操作，避免无谓初始化运行时 |
| `ThreadPoolTaskScheduler` + `ReentrantLock` | Node 定时库（待拍板）+ 进程内 `Set<string>` 互斥锁 | 单实例防重叠锁用进程内 `runningTasks: Set<string>` + `try/finally` 释放；声明这不是分布式锁 |
| JDK `WatchService` | `node:fs` `watch` / `chokidar`（加 debounce） | 文件系统事件存在抖动/重复触发，设计文档须明确防抖窗口与幂等 `register(agentDir)` |
| `ProcessBuilder` | `node:child_process` `execFile` / `spawn` | **强制 `shell: false`**，命令与参数分数组传入，附 `timeout`、`maxBuffer` 与 `AbortSignal` |
| SLF4J + Logback | `pino`（生产纯 JSON，带 `REDACT_PATHS` 脱敏） | **直接复用** `packages/core/src/logger/logger.ts` 的 `createLogger`，Biome 已禁裸 `console.*` |
| Micrometer + Prometheus | `prom-client` | **直接复用** `apps/web/src/routes/metrics.ts` 与 `src/server/metrics.ts` |
| JUnit 5 + `mvn clean verify` + P3C/SpotBugs | **Vitest** + **Biome** + `tsc --noEmit` + `pnpm verify` | 文件命名 `kebab-case`；ESM 相对导入必须带 `.js` 后缀；开启 `strict`、`noUncheckedIndexedAccess`、`verbatimModuleSyntax` |

---

## 5. 反照搬与历史漂移检查清单

### 5.1 Java 专属死词红灯清单（出口核验必扫）

设计文档正文（除 §11 对照表左列“Java 原设计项”外）**不得遗留以下未转译词**：
- 框架与注解：`Spring Boot`、`Spring MVC`、`Spring AI`、`@Bean`、`@Configuration`、`@Qualifier`、`@RestController`、`@Service`、`@Tool`（Java 注解）、`@Scheduled`、`@Tag("integration")`
- 语言与运行时：`JDK`、`Virtual Thread`、`ThreadLocal`、`CompletableFuture`、`Reactor`、`SecurityManager`、`WatchService`、`ProcessBuilder`、`ReentrantLock`
- 持久化与工具：`JPA`、`Hibernate`、`hibernate.ddl-auto`、`Entity`、`Picocli`、`SnakeYAML`、`Logback`、`SLF4J`
- 构建与门禁：`Maven`、`pom.xml`、`mvn clean verify`、`Fat JAR`、`GraalVM`、`P3C`、`SpotBugs`、`FindSecBugs`、`PMD`、`application.yaml`（除非明确作为迁移前参考名）
- 目录与前缀：`oryxos-*` 模块名、`.oryxos/`、`oryxos.db`、`ORYXOS_ROOT`（应转为 `@oryxjs/*`、`.oryxjs/`、`oryxjs.db`、`ORYXJS_ROOT`）

### 5.2 `OryxOS` 历史差异防误译表（对照 `../OryxOS/CLAUDE.md`）

若源文档为 `OryxOS` 的早期文档（如 `DemandAnalysis.md`、`AiProgrammingGuide.md`、`TechnicalSolution.md` 旧表述），翻译时**直接采用收敛后最新口径，不把废止设计搬进 `oryxjs`**：

| 事项 | 废弃旧表述（禁止译入 `oryxjs`） | 收敛后权威语义（应译入 `oryxjs`） |
| --- | --- | --- |
| Agent 定义 | 独立 `.oryxos/profiles/*.yaml` + 全局 `SKILL.md` + `use_skill` 工具 | 一个目录 = 一个 Agent（`.oryxjs/agents/<name>/AGENT.md`），派生内存 `Profile`；子指令经 `read_file` 按需读取 |
| 示例 Demo 数量 | 早期 5 个 Demo（需求文档/编程指南旧提法） | §12 收敛为 **3 个定时 Demo**：每日天气、每日科技日报、每日 GitHub 日报 |
| 模块数量 | “9 个模块永久不可变” | 9 模块是 Java 起点；`oryxjs` 按 `packages/*`（5 个能力包）+ `apps/*`（2 个应用）职责划分，允许按需演进 |
| 记忆后端 | 仅靠 `MEMORY.md` 或自动抽取事实 | 核心范围支持 Markdown / SQLite / 可选 Mem0 协议，工作区共享；`CORE`/`ARCHIVAL` 分区，不做内置向量库与自动事实抽取 |
| 课件目录依赖 | 假设存在 `docs/class/` 全部课件 | 仅当用户提供具体课件路径且实读存在时才引用，不凭空假设本地有未检出文件 |

---

## 6. §11《Java → JS/TS 翻译对照与差异裁决表》标准格式

模式 B 产出的设计文档必须在文末附下表，确保每一项转换可追溯：

```markdown
## 11. Java → JS/TS 翻译对照与差异裁决表

| Java (`OryxOS`) 原设计项 | 映射类型 | `oryxjs` 目标设计与包落位 | 差异理由 / 关联决策 |
| --- | --- | --- | --- |
| `ReActLoop` + 禁用 Spring AI 自动执行 | 语义保真 | `packages/core` 自实现 `ReActLoop`，禁用 SDK 自动多步循环 | 宪章原则 II，防工具重复执行 |
| `ProfileContext` (`ThreadLocal`) | 惯用法重构 | 复用 `packages/core` `AsyncLocalStorage` (`request-context.ts`) | Node 异步上下文唯一透传机制 |
| `WhitelistSandbox` (替代 `SecurityManager`) | 语义保真+重构 | `packages/tool` `WhitelistSandbox` + Zod 参数校验 + `execFile` | 宪章原则 IV（Q2） |
| `Spring Data JPA` + `hibernate.ddl-auto` | 选型差异重构 | `packages/storage` `<已选 SQLite 驱动>` + 显式 SQL 迁移脚本 | 宪章原则 V（Q3） |
| `GraalVM Native Image` | Java 专属剔除 (`N/A`) | 不适用；保持 Node.js 22+ Docker / CLI 运行 | 目标运行时差异，见 `docs/Deployment.md` |
```

---

## 7. 模式 B 第 2 步常见待拍板选型问题库

摸底后如发现以下选型尚未在 `oryxjs` 宪章或既有文档拍板，在 `grill-with-docs` 第 2 步逐个发起单点决策：

1. **SQLite 驱动与迁移方案**：Node.js 22+ 内置 `node:sqlite`（零原生编译依赖、实验性标识） vs `better-sqlite3`（成熟稳定，需在 `pnpm-workspace.yaml` 的 `allowBuilds` 放行原生编译） vs 搭配 `drizzle-orm`（强类型查询 + 显式 SQL 迁移目录）。
2. **LLM Provider SDK 选型**：Vercel AI SDK（`ai` + `@ai-sdk/openai` / `@ai-sdk/anthropic` 等，统一多厂商协议且可将 `maxSteps` 锁为 `1` 以禁用自动执行） vs 直接封装各家官方 SDK（`openai`、`@anthropic-ai/sdk`）。
3. **YAML / Frontmatter 解析器**：`gray-matter` / `yaml`（搭配 Zod v4 校验）的选型与严格度要求。
4. **定时调度实现**：`croner`（零外部依赖、原生支持时区 `timezone`） vs `node-cron` vs 轻量自研 cron 解析。
5. **MCP Client SDK**：官方 `@modelcontextprotocol/sdk`（stdio 首阶段必通，SSE/Streamable HTTP 是否放扩展阶段）。
6. **端口与运行模式定位**：`apps/web` 默认监听 `3000`（生产 Docker 映射宿主 `3020`，见 `docs/Deployment.md`），CLI `oryxjs serve` 是直接启动 `@oryxjs/web` 同款服务还是独立启动器（避免出现 Java `oryxos-boot` 双端口或双装配逻辑）。
7. **Web 管理台 UI 范围**：复用 TanStack Start（React 19 + Tailwind v4）同构提供管理台页面时，首阶段只做只读查看 + 基础调用/启停控制，还是包含文件浏览器与一句生成 `AGENT.md`。
