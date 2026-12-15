# oryxjs 10 条全局不变量与代码门禁自查

本清单将 `.specify/memory/constitution.md`（v1.0.0）与全仓工程门禁落地为实施期硬核对项。任何涉及对应边界的改动，第 7 步收尾前必须逐条核验。

---

## 10 条全局不变量

1. **ReAct 自控与禁用 SDK 自动工具执行**
   - 自实现 `ReActLoop` 与 `ToolExecutor`，严禁引入 LangChain / LangGraph 等编排框架。
   - 调用底层模型 SDK 时，必须禁用自动多步工具执行（如锁死 `maxSteps: 1` / 关闭自动 tool loop），只保留单步调用与 Schema 传入。
   - 必须保证 `MAX_ITERATIONS` 终止上限、单轮及跨轮 `assistant` / `tool` 结构化消息与 `tool-call ID` 配对完整性。

2. **Provider 显式映射**
   - 按配置的 `providerName` 显式路由到对应模型适配器，禁止隐式回退到未声明默认模型。
   - 单 Provider 配置错误仅影响引用它的 Agent，不掩盖错误或静默切到其他 Provider。

3. **Monorepo 包边界与依赖方向**
   - `packages/*`（`core`、`provider`、`memory`、`tool`、`storage`）间严禁循环依赖。
   - `packages/*` 严禁反向依赖 `react`、`react-dom` 或 `@tanstack/*`。
   - `apps/web`、`apps/cli` 与 `AgentScheduler` 只作为接入层复用同一 `AgentService` 内核，严禁复制推理循环或工具调度逻辑。

4. **Sandbox 前置与参数数组防注入**
   - 所有文件读写、Shell 执行、HTTP 请求与外部通知（`notify`）在产生任何 IO 副作用前，必须先过 `Sandbox.enforce` 与 Zod 参数校验；被拒绝时立即中止且无副作用，并记录工具失败审计。
   - Shell 执行严禁拼接字符串或设置 `shell: true`，必须使用 `node:child_process` `execFile` / `spawn` 参数数组传参并设置超时。

5. **密钥零泄漏**
   - 严禁在源码、示例配置、测试夹具或提交历史中硬编码明文密钥；凭证仅通过环境变量或 `.env`（不入库）注入。
   - 密钥严禁进入 Prompt、结构化日志（复用 `@oryxjs/core` `createLogger` 内置 `REDACT_PATHS`）、审计表（入库前脱敏）或前端响应。

6. **审计真实落库与 SQLite 显式迁移**
   - `llm_calls` 与 `tool_invocations` 成功、失败与沙箱拒绝均须真实落库，严禁伪造 token 用量、耗时或成功状态。
   - SQLite 表结构变更必须使用显式、可追踪的 `.sql` 迁移脚本，严禁在运行时隐式同步或静默改写表结构。

7. **`AsyncLocalStorage` 透传与异步卫生**
   - `traceId`、`ProfileContext` 等跨异步调用上下文必须使用 `@oryxjs/core` 的 `AsyncLocalStorage`（`runWithRequestContext` / `getRequestContext`）透传，并在作用域结束自然收敛。
   - 严禁未处理的悬空 Promise（floating promises）；超时与取消必须显式透传 `AbortSignal`。

8. **TypeScript 严格性与 ESM 规范**
   - 遵循 `tsconfig.base.json`：`strict: true`、`noUncheckedIndexedAccess: true`、`noImplicitOverride: true`、`verbatimModuleSyntax: true`。
   - 严禁新增 `any`、`@ts-ignore`、`@ts-expect-error`；所有外部输入（HTTP、Tool 入参、配置文件、`AGENT.md` frontmatter）必经 **Zod** 运行时校验并派生 TS 类型。
   - 全仓 ESM（`"type": "module"`）：相对导入必须使用 `.js` 扩展名（除 `apps/web` Vite/TS bundler 约定路径外）。

9. **结构化日志与统一 HTTP 响应信封**
   - 运行时与业务代码严禁使用裸 `console.log` / `console.error`（Biome 已设 `noConsole: "error"`），统一使用 `@oryxjs/core` `createLogger`。
   - REST 接口统一挂载 `/api/v1/*`，响应统一复用 `@oryxjs/core` 的 `ApiResponse<T>`（`createSuccessResponse` / `mapErrorToApiResponse`）与 `OryxError`。

10. **验收分层与反作弊**
    - 严禁删断言、加 `.skip` / `.only` 或放宽超时/阈值使测试变绿；核心路径必须有 Vitest 自动化测试。
    - 验收记录必须明确区分 **Mock Provider 自动化测试结果** 与 **真实 LLM / 真实 MCP Server 联调结果**，未实测项绝不标为已验证。

---

## 一键自查命令（第 7 步收尾前运行）

```bash
# 1. 检查是否出现 shell: true 或禁止的裸 console / @ts-ignore / as any
grep -rnE "shell:\s*true|console\.(log|warn|error)|@ts-ignore|@ts-expect-error|\bas any\b" packages apps --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.turbo || true

# 2. 检查 packages/* 是否反向依赖 react 或 @tanstack
grep -rnE "from ['\"](react|@tanstack)" packages --exclude-dir=node_modules --exclude-dir=dist || true

# 3. 检查是否误引入禁用 test skip/only 跳过门禁
grep -rnE "\b(it|test|describe)\.(skip|only)\(" packages apps --exclude-dir=node_modules --exclude-dir=dist || true

# 4. 检查是否误将 OryxOS 遗留标识符（.oryxos / ORYXOS_）写进 oryxjs 代码
grep -rnE "\.oryxos|ORYXOS_|oryxos\.db" packages apps --exclude-dir=node_modules --exclude-dir=dist || true
```

> 说明：以上命令命中真实生产/测试违例（非文档示例或合法类型守卫说明）时，必须修复后再宣布完成。
