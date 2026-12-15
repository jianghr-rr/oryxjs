# oryxjs 宪章与工程底线速查（SSOT 摘要）

本文件提炼自 `.specify/memory/constitution.md`（v1.0.0）、`docs/Contributing.md`、`docs/Deployment.md` 与当前仓库真实代码骨架，供 `oryxjs-design-doc` 在调研、翻译与方案设计时直接核对。若与仓库原文件冲突，以仓库原文件为准。

---

## 1. 宪章七大红线（`.specify/memory/constitution.md` v1.0.0）

| 原则 | 核心约束（MUST / MUST NOT） |
| --- | --- |
| **I. 单机内核优先（YAGNI）** | 首阶段聚焦单机内核（Provider、ReAct、Memory、Tool、Web Service + 基础 Web 管理台）。业务场景用 `AGENT.md` + 工具组合表达，禁写死在引擎。**严禁**提前引入分布式协调、多租户、SSO、容器/microVM、复杂工作流编排。 |
| **II. ReAct 与工具由 oryxjs 掌控** | 推理循环与工具调度自实现，**严禁**引入 LangChain / LangGraph 等重型编排框架；调用底层模型 SDK 时**必须**关闭自动工具执行；保证 `tool-call ID` 配对完整性与最大迭代上限。 |
| **III. 职责分离与契约优先** | `packages/*` 间**严禁**循环依赖，且**严禁**反向依赖 React 或 TanStack；Provider 按名显式映射（禁隐式默认回退）；内置与 MCP 工具统一同一 `OryxTool` 契约；`apps/web`、`apps/cli`、Scheduler 复用同一内核。 |
| **IV. 操作受控与密钥零容忍** | 文件/Shell/HTTP/通知操作产生副作用前，**必须**过 `Sandbox` 白名单校验与 Zod 参数校验；Shell 禁 `shell: true` 拼串，必用参数数组；**严禁**硬编码明文密钥或让密钥进入 Prompt、日志、审计表、前端响应。 |
| **V. 审计与持久化可恢复** | 持久化 Session、`MEMORY.md` 与 `llm_calls` / `tool_invocations` 审计表；入库前脱敏，**严禁**伪造 token/耗时/状态；SQLite 表结构变更**必须**走显式可追踪迁移脚本，禁运行时隐式同步。 |
| **VI. 可演示、可检查** | 不得以“编译/类型检查通过”代替功能验收；每个故事须有可复现验证方式，并**明确区分 Mock Provider 自动化测试与真实模型 / 真实 MCP Server 联调结果**。 |
| **VII. 规格与实现一致** | 遵循 Spec-Driven Development；契约或范围调整须先同步 `spec.md`、`plan.md`、`tasks.md`。 |

---

## 2. 现仓真实工程骨架快照（设计前勿重复造轮子）

- **Monorepo 与工作区**：`pnpm@11.5.2` + `turbo`，工作区声明为 `apps/*` 与 `packages/*`（`pnpm-workspace.yaml` 显式管理 `allowBuilds`，当前仅放行 `esbuild: true`）。
- **`packages/core`（`@oryxjs/core`）已有底座**：
  - `src/context/request-context.ts`：基于 `AsyncLocalStorage` 的 `RequestContext` / `ProfileContext`，导出 `createTraceId`、`runWithRequestContext`、`getRequestContext`、`getTraceId`。
  - `src/http/api-response.ts`：统一信封 `ApiResponse<T>`（`code`、`message`、`data`、`timestamp`）、`createSuccessResponse`、`createErrorResponse`、`formatZodError`、`mapErrorToApiResponse`。
  - `src/errors/oryx-error.ts`：`OryxError`（`BAD_REQUEST` / `VALIDATION_ERROR` / `UNAUTHORIZED` / `FORBIDDEN` / `NOT_FOUND` / `CONFLICT` / `INTERNAL_ERROR`）与 `isOryxError`。
  - `src/logger/logger.ts`：基于 `pino` 的 `createLogger`，内置 `REDACT_PATHS`（自动脱敏 `password`、`token`、`apiKey`、`secret`、`authorization`）并通过 `mixin` 自动注入 `traceId`。
  - `src/contracts/index.ts`：`AppInfo`、`HealthPayload`。
- **其余能力包当前状态**：`packages/provider`、`packages/memory`、`packages/tool`、`packages/storage` 目前均为最小占位包（仅导出 `*_PACKAGE_INFO`，均依赖 `@oryxjs/core`）。
- **`apps/web`（`@oryxjs/web`）已有骨架**：
  - 技术栈：TanStack Start（React 19 + TanStack Router / Query + Vite + Tailwind CSS v4 + `srvx` + `prom-client` + `zod` v4）。
  - 既有端点：`GET /health`、`GET /info`、`GET /metrics`（Prometheus）、`GET /api/v1/ping`（使用 `withApiHandler` 与 Zod 校验）。
  - 端口与部署约定（`docs/Deployment.md`）：应用默认监听 `0.0.0.0:3000`；Docker Compose 映射 `3000:3000`；服务器部署默认宿主机 `127.0.0.1:3020` 映射容器 `3000`，数据目录挂 `.oryxjs`。
- **`apps/cli`（`@oryxjs/cli`）已有骨架**：基于 `commander`，`bin` 为 `oryxjs`，当前已装配名称、版本与标准输出配置（`src/program.ts`）。

---

## 3. 技术栈与代码门禁硬约束

- **运行时与模块**：Node.js `>= 22.13`，全仓 ESM（`"type": "module"`），`tsconfig.base.json` 使用 `"module": "NodeNext"`、`"moduleResolution": "NodeNext"`（相对导入必须使用 `.js` 后缀）。
- **TypeScript 严格性**：`strict: true`、`noUncheckedIndexedAccess: true`、`noImplicitOverride: true`、`verbatimModuleSyntax: true`、`isolatedModules: true`。
- **运行时校验**：所有外部输入（HTTP 请求、Tool 参数、配置文件、`AGENT.md` frontmatter）必须使用 **Zod**（当前 `^4.6.7`）校验并派生 TypeScript 类型。
- **代码规范与质量门禁**：
  - 格式化与 Lint 统一用 **Biome**（`biome.json` 开启 `noConsole: "error"` 与 `noExplicitAny: "error"`，严禁混用 ESLint/Prettier）；
  - 测试统一使用 **Vitest**；
  - 必过全量门禁：`pnpm verify`（依次执行 `pnpm check` → `pnpm typecheck` → `pnpm test` → `pnpm audit`）与 `pnpm build`。
- **运行时工作区目录**：`.oryxjs/`（已在 `.gitignore` 中忽略）。

---

## 4. 研发流、协作与授权边界

- **Spec-First 强制顺序**：`speckit-constitution → speckit-specify → speckit-clarify → speckit-plan → speckit-tasks → speckit-analyze → speckit-implement`。
- **设计阶段只读边界**：`oryxjs-design-doc` 不修改 `packages/*`、`apps/*` 生产代码，不擅自清理或回退工作区已有未提交改动。
- **Git 与发布规范**（`docs/Contributing.md`）：`main` 分支采用 PR-only 保护策略，提交信息与 PR 标题须符合 Conventional Commits；设计/开发任务均不自动执行 `git commit`、`git push` 或生产部署。
