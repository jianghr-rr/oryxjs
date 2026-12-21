# Tasks: 应用结构化日志与 Web 请求排查（L1 + L2）

**Input**: [`spec.md`](spec.md)、[`plan.md`](plan.md)、[`research.md`](research.md)、[`data-model.md`](data-model.md)、[`contracts/logging-and-http-trace.md`](contracts/logging-and-http-trace.md)、[`quickstart.md`](quickstart.md)  
**Feature Dir**: `specs/014-structured-logging`  
**Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支）  
**Prerequisites**: 宪章 v2.0.0、ADR-0001（零数据库表结构变更、零新增 npm 依赖）

**Tests**: 本批明确要求**测试先于对应实现**，且区分离线 Mock 自动化与真实本地环境复核。

**Organization**: 按用户指定阶段与独立可验收用户故事分组：

- **Phase 1 — L1a**：公共字段、纯合成脱敏样本与核心脱敏 / HTTP 关联纯函数（`US1` · P1）
- **Phase 2 — L1b**：既有事件迁移、开发预览隔离与 CLI 流分离（`US1` · P1，依赖 L1a）
- **Phase 3 — L2a**：Web 双入口 HTTP 请求关联与上下文（`US2` · P2，依赖 L1a）
- **Phase 4 — L2b**：兼容查询、文档及真实入口复核（`US3` · P3，依赖 L2a）
- **Phase 5 — Polish**：全仓门禁、逐文件评审与范围收口

## Format: `[ID] [P?] [Story?] Description`

- **`[P]`**：可并行（不同文件，无未完成前置依赖）
- **`[Story]`**：仅用户故事阶段任务标注（`[US1]` / `[US2]` / `[US3]`）；Phase 5 收口任务不标故事
- **路径**：全部为仓库相对真实路径

---

## Phase 1: L1a — 公共字段、脱敏样本与核心基础（US1 · P1）

**Goal**: 在 `@oryxjs/core` 建立受保护公共字段、非变异递归脱敏、异常安全摘要、可选 `release` 校验、进程内共享 `AsyncLocalStorage` 以及供 L2a 复用的纯 HTTP 关联函数，并沉淀一组可被后续各批（L2/L3/L5）复用的纯合成脱敏样本。

**Independent Test**: 仅运行 `@oryxjs/core` 离线 Vitest 单测（无需 Web 服务、数据库或网络），验证敏感样本 0% 泄漏、合法数值计数 100% 保持 number、调用方对象 0 变异、ID 校验与路径归一化规则正确。

### Tests & Fixtures（先于实现，测试需先失败）

- [x] T001 [P] [US1] 创建纯合成脱敏样本文件 `packages/core/src/logger/__fixtures__/redaction-samples.json`（零真实密钥；覆盖深层嵌套对象、数组、混合大小写/分隔符敏感键、`password`/`passwd`/`apiKey`/`secret`/`authorization`/`cookie`/`setCookie`/`webhook`/`connectionString`/`databaseUrl`/`directUrl`、合法数值计数白名单 `totalTokens`/`inputTokens`/`outputTokens`/`promptTokens`/`completionTokens`/`cachedTokens`/`tokenCount`/`maxTokens`、数据库连接串、`Bearer`/`Basic`/`sk-*`/`ghp_*`、带参数魔法链接 URL、消息插值与异常原文样本），供 L1/L2 及后续 L3/L5 批次复用。**验收**：合法 JSON、无真实凭据、被 T002/T009/T023 直接引用。
- [x] T002 [P] [US1] 编写核心日志脱敏与公共字段契约测试 `packages/core/src/logger/logger.test.ts`（先于 T005/T007 实现）：基于 T001 样本覆盖生产 JSON 保留 `time`/`level`/`pid`/`hostname`/`name`、`pretty: true` 与自定义 `destination` 统一脱敏、深层嵌套/数组（上限 50 项）/循环引用 `[CIRCULAR]`/超深 6 层 `[MAX_DEPTH]`/字符串先脱敏再 2048 字节截断 `[TRUNCATED]`、子 `child()` 绑定清洗、消息插值脱敏、`Error` 仅保留 `type`/可选 `code`/受控 `summary`（丢弃原始 `stack`/`cause`/SQL）、合法数值计数保持 number、调用方对象零变异、业务对象无法覆盖 `traceId`/`release`/`event`/`module`、无上下文省略 `traceId`、非法 `release` 省略、普通 logger 传 `event: "magic_link_dev_preview"` 仍脱敏 URL、以及内部脱敏/序列化失败降级 `[REDACTION_FAILED]`/`[UNSERIALIZABLE]` 不抛错。**验收**：实现前运行失败，T007 完成后全部通过。
- [x] T003 [P] [US1] 编写 HTTP 关联纯函数与响应头克隆测试 `packages/core/src/logger/http-trace.test.ts`（先于 T006 实现，为 L2a 提供契约保障）：覆盖 `x-trace-id` → `x-request-id` → UUID 优先级、`trim()` + `/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/`、多值逗号/控制字符/凭据前缀（`sk-`/`ghp_`/`gho_`/`Bearer`/`Basic`）跳过不回显、路径归一化剥离 query/fragment 及 `/` `/login` `/console` `/health` `/info` `/metrics` `/api/v1/ping` `/api/v1/me` `/api/auth/*` `/assets/*` 根静态文件与 `/@fs/...`→`<unmatched>`、2xx/3xx=`info` 4xx=`warn` 5xx=`error`、单调耗时非负最多两位小数、只读重定向 `Response` 克隆保留 `status`/`statusText`/`Location`/全部 `Set-Cookie`（`getSetCookie()`）及原始流不读取、以及 `204`/`304` 无响应体状态码克隆不抛错。**验收**：实现前运行失败，T006 完成后全部通过。

### Implementation

- [x] T004 [US1] 更新 `packages/core/src/context/request-context.ts` 使用 `globalThis[Symbol.for("oryxjs.core.requestContextStorage")]` 复用同进程单一 `AsyncLocalStorage<RequestContext>` 实例（对齐 `packages/storage/src/db.ts:17` 先例），保持 `RequestContext` 字段、并发异步隔离与全部既有导出签名不变。**验收**：`packages/core/src/index.test.ts` 并发与上下文恢复断言通过。
- [x] T005 [P] [US1] 新增 `packages/core/src/logger/sanitize-log.ts`：实现 `validateReleaseTag`（`/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`）、`sanitizeLogValue`（非变异克隆、`WeakSet` 循环检测、深度 6、数组前 50 项、键名归一化去 `_-` 转小写语义匹配 `[REDACTED]`、数值计数白名单精确放行、字符串先复用 `redactAuditText` 再按 2048 字节 UTF-8 字符边界安全截断 `[TRUNCATED]`，复用 `redact-audit-payload.ts` 截断模式）与 `sanitizeErrorSummary`（仅 `type`/可选短 `code`/受控 `summary`，不含原始 `stack`/`cause`/SQL/请求对象）。**验收**：导出符合 `contracts/logging-and-http-trace.md` §1。
- [x] T006 [P] [US1] 新增 `packages/core/src/logger/http-trace.ts`：实现 `isValidTraceId`、`resolveTraceId`、`normalizeHttpPath`、`getHttpAccessLevel`、`formatDurationMs`、`cloneResponseWithTraceId`（对 `101`/`204`/`205`/`304` 无响应体状态码显式传 `null` 作为 body；零 React/TanStack/Web 框架依赖，Node >=22.13 ESM）。**验收**：T003 全部断言通过。
- [x] T007 [US1] 更新 `packages/core/src/logger/logger.ts` 接入 `sanitize-log.ts`（依赖 T004、T005）：扩展 `CreateLoggerOptions.release?: string`（校验通过才输出并锁定）；包装 `fatal`/`error`/`warn`/`info`/`debug`/`trace` 与 `child()` 在进入 Pino（含 pretty、生产 JSON、自定义 `destination`）前锁定受保护字段 `event`/`module`/`traceId`/`release`、清洗绑定与消息插值、安全提取 `err` 摘要并 `try/catch` 降级自故障（兜底绝不写 `stdout` 或调用 `console.*`，避免污染 CLI）；保留既有 `redact.paths` 兜底；无任何基于事件名的脱敏白名单。**验收**：T002 全部断言通过。
- [x] T008 [US1] 更新 `packages/core/src/index.ts` 导出 `sanitize-log.ts` 与 `http-trace.ts` 新增公共函数与类型（`SafeErrorSummary`、`validateReleaseTag`、`sanitizeLogValue`、`sanitizeErrorSummary`、`HttpAccessLevel`、`isValidTraceId`、`resolveTraceId`、`normalizeHttpPath`、`getHttpAccessLevel`、`formatDurationMs`、`cloneResponseWithTraceId`），并复核 `packages/core/src/index.test.ts`（依赖 T006、T007）。**验收**：`pnpm --filter @oryxjs/core build && pnpm --filter @oryxjs/core test` 全绿。

**Checkpoint（L1a 完成）**: `@oryxjs/core` 公共日志、强脱敏、共享上下文与纯 HTTP 关联函数已就绪，可独立验收，并解除 L1b 与 L2a 的核心前置依赖。

---

## Phase 2: L1b — 既有事件迁移、预览隔离与 CLI 流分离（US1 · P1）

**Goal**: 统一既有业务模块日志调用点的 `module`/`event`（保留原 `msg`），落实 `PC-1` Option A（隔离无 SMTP 显式开发魔法链接预览并省略 `to`），并回归确认 CLI 的 `stderr`/`stdout` 严格分流。  
**前置依赖**: 依赖 **L1a（T007、T008）**。

**Independent Test**: 运行各包离线单测及 CLI 流分离回归测试，确认旧 `msg` 兼容、不含绝对路径或敏感样本、缺失 `NODE_ENV` 拒发预览链接、CLI `stdout` 可被 `JSON.parse` 独立解析。

### Tests（先于对应实现）

- [x] T009 [P] [US1] 更新 `apps/web/src/server/email.test.ts`（先于 T015 实现）：断言显式 `NODE_ENV="development"` 且无 SMTP 时输出 `magic_link_dev_preview` 且**不含 `to` 邮箱**；断言 `NODE_ENV` 缺失（`undefined`）、非 `"development"`（如 `"production"`/`"test"`）或 SMTP 不完整时抛 `OryxError` 且不记录链接；断言普通 `createLogger` 传入同名事件 `magic_link_dev_preview` 仍脱敏 URL。**验收**：实现前运行新断言失败，T015 完成后全绿。
- [x] T010 [P] [US1] 新增 CLI 流分离回归测试 `apps/cli/src/cli-io.test.ts`：覆盖 `LOG_LEVEL=info`、非法 `LOG_LEVEL`（回退 `"warn"`）及 logger 自故障场景下，调用 `cliContext` 写入诊断日志与 JSON 命令结果时，`stdout` 仅含可被 `JSON.parse` 独立解析的结果、诊断日志与兜底绝不进入 `stdout`。**验收**：`pnpm --filter @oryxjs/cli test` 通过。

### Implementation

- [x] T011 [P] [US1] 迁移 `packages/core/src/agent/context-loader.ts`（依赖 T007）：为引导文件缺失日志补齐 `module: "agent"`, `event: "bootstrap_file_missing"`，保留 `msg: "Missing bootstrap file"`，仅传相对文件名（省略绝对路径），保留 `Pick<Logger, "warn">` 签名。**验收**：`pnpm --filter @oryxjs/core test` 通过。
- [x] T012 [P] [US1] 迁移 `packages/core/src/workspace/agent-loader.ts`（依赖 T007）：为加载失败日志补齐 `module: "workspace"`, `event: "agent_load_failed"`，保留 `msg: "Failed to load AGENT.md, skipping agent"`，使用 `sanitizeErrorSummary` 并省略 `agentDir` 绝对路径，保留 `Pick<Logger, "error">` 签名；复核 `packages/core/src/workspace/workspace-and-agent-loader.test.ts` 兼容（`PC-4`）。**验收**：测试 7 次调用与无密钥泄漏断言通过。
- [x] T013 [P] [US1] 迁移 `packages/provider/src/provider-service.ts`（依赖 T008）：为审计写入失败日志补齐 `module: "provider"`, `event: "llm_audit_write_failed"`，保留 `msg: "Failed to record LLM call"` 与 `Pick<Logger, "error">` 签名；复核 `packages/provider/src/provider-service.test.ts`（`PC-4`）。**验收**：`pnpm --filter @oryxjs/provider test` 通过。
- [x] T014 [P] [US1] 迁移 `packages/tool/src/mcp-client-service.ts` 与 `packages/tool/src/tool-registry.ts`（依赖 T008）：分别补齐 `module: "tool"` + `event: "mcp_server_unavailable"` / `"mcp_close_failed"`（仅配置名 `server`，非完整对象）与 `event: "tool_duplicate_ignored"`，均保留原 `msg` 与 `Pick<Logger, "warn">` 签名。**验收**：`pnpm --filter @oryxjs/tool test` 通过。
- [x] T015 [US1] 改造 `apps/web/src/server/email.ts`（依赖 T007、T009）：移除第 83 行 `?? "development"` 回退（`const nodeEnv = deps?.nodeEnv ?? env.NODE_ENV;`）；仅在 `nodeEnv === "development"` 且 `parseSmtpConfig(env) === null` 时通过模块内私有 `createDevMagicLinkPreviewLogger()`（因 `apps/web/package.json` 未直接声明 `pino`，保持零新增依赖，受控调用 `process.stdout.write` 输出单行 JSON 且不调用 `console.log`、不暴露给普通业务）输出 `{ time, level: 30, name: "oryxjs-web", module: "auth", event: "magic_link_dev_preview", url, msg: "magic_link_dev_preview" }`（**省略 `to`**），兼容测试注入 `deps?.logger`；在代码注释标明对 `specs/005-web-auth-linear-ui/spec.md` FR-005 的安全收紧（开发日志不可作为可分享脱敏样本）。**验收**：T009 全部断言通过。
- [x] T016 [US1] 复核 `apps/cli/src/cli-io.ts` 与 L1a `createLogger` 的衔接（依赖 T007、T010）：确认诊断日志仅写 `stderr`、命令结果仅写 `stdout`、默认 `warn` 且 Zod 校验不回归；无需无必要重构。**验收**：`pnpm --filter @oryxjs/cli test` 通过。

**Checkpoint（L1 完成）**: User Story 1（L1a + L1b）已完整且独立可验收，并满足 L2a 全部前置条件。

---

## Phase 3: L2a — Web 双入口 HTTP 请求关联与上下文（US2 · P2）

**Goal**: 生产 `srvx/node` 入口与开发 Vite 入口共享同一套关联 ID 选择、请求头前传、归一化路径、`finish`/`close` 去重及异常/中断互斥计时逻辑，覆盖页面、静态资源、认证、API、健康端点与错误，并确保并发零串号、只读重定向多 `Set-Cookie` 完整保留、`api_error` 正确分级。  
**前置依赖**: 依赖 **L1a（T004、T006、T007、T008）**（与 L1b 并行部分互不阻塞；建议 L1b 收口后再合入整批复核）。

**Independent Test**: 运行 `http-logging.test.ts` 与 `-me.test.ts` 验证全部生命周期、并发隔离、只读重定向与 `api_error` 分级。

### Tests（先于对应实现）

- [x] T017 [P] [US2] 编写 Web 双入口 HTTP 中间件测试 `apps/web/src/server/http-logging.test.ts`（先于 T019/T020/T022 实现）：模拟 `srvx` `request.runtime.node.{req,res}`、无 `res` 回退、以及 Vite Connect `(req, res, next)` 三种模式；覆盖入站 ID 优先级与非法值跳过、前传请求头 `x-trace-id`、早写响应头、只读重定向 `Location` + 多条 `Set-Cookie` 透传且不读 body、`finish`/`close` 单次去重、`aborted`（`warn`）与 `exception`（`error`）互斥及单调耗时、4xx=`warn`/5xx=`error`、已发头/断开不抛错、以及 ≥5 并发请求零串号。**验收**：实现前运行失败，T019 完成后全绿。
- [x] T018 [P] [US2] 扩展 `apps/web/src/routes/api/v1/-me.test.ts`（先于 T021 实现）：使用 `vi.spyOn(webLogger, ...)` 捕获诊断日志（不改动 `withApiHandler` 公共签名）；覆盖合法 `x-trace-id`、回退 `x-request-id`、非法/多值跳过生成 UUID、复用外层 `runWithRequestContext` `traceId`、以及 `api_error` 分级（`400` `VALIDATION_ERROR`→`warn`、`401` `UNAUTHORIZED`→`warn`、`500` `INTERNAL_ERROR`→`error`，均携带 `module: "api"`, `event: "api_error"`, `status`, `code`）且响应信封不变。**验收**：实现前新断言失败，T021 完成后全绿。

### Implementation

- [x] T019 [US2] 新增 `apps/web/server/http-logging.mjs` 与轻量类型声明 `apps/web/server/http-logging.d.mts`（依赖 T008、T017）：复用 `@oryxjs/core` 的 `resolveTraceId`、`normalizeHttpPath`、`getHttpAccessLevel`、`formatDurationMs`、`cloneResponseWithTraceId`、`sanitizeErrorSummary`、`runWithRequestContext`；导出 `createSrvxRequestLogger({ logger })` 与 `createNodeRequestLogger({ logger })`；单次 `completed` 守卫监听 `res.once("finish")` / `res.once("close")` 并与 `catch` 互斥（闭包捕获 `traceId`/`method`/`path`/`startedAt`，且 `finishOnce` 内用 `runWithRequestContext({ traceId }, () => logger[level](...))` 写入以防 ALS 退出丢失 `traceId`）；尽早 `res.setHeader("x-trace-id", traceId)` 并写入下游请求头 `x-trace-id`；异常原样 `throw`。**验收**：T017 全部断言通过。
- [x] T020 [P] [US2] 改造 `apps/web/server/start.mjs`（依赖 T019）：在 `staticAssetsMiddleware` 前接入 `createSrvxRequestLogger({ logger })`；为 `server_started`/`server_stopping`/`server_stopped`/`server_shutdown_timeout`/`server_shutdown_failed` 补齐 `module: "server"` 与 `event`（保留原 `msg`，移除不必要的完整 `url` 避免潜在凭据）；保持 `disconnectDb()` 与 10s 优雅停机逻辑不变。**验收**：语法检查、`pnpm --filter @oryxjs/web build` 及生产入口复核通过。
- [x] T021 [P] [US2] 改造 `apps/web/src/server/http.ts`（依赖 T008、T018）：`withApiHandler` 优先读取 `getTraceId()`，缺失时通过 `resolveTraceId(request.headers)` 恢复并进入 `runWithRequestContext`；异常映射记录 `module: "api"`, `event: "api_error"`, `status`, `code`（4xx=`warn`, 5xx=`error`，`msg` 沿用脱敏后 `mapped.body.message`）；保持 `ApiResponse` 信封与 `x-trace-id` 响应头，不重复记录 `http_request`。**验收**：T018 全部断言通过。
- [x] T022 [US2] 改造 `apps/web/vite.config.ts`（依赖 T008 构建产物 `packages/core/dist/index.js` 与 T019）：添加轻量自定义插件 `oryxRequestLoggingPlugin()`，在 `configureServer(server)` 内直接前置调用 `server.middlewares.use(createNodeRequestLogger({ logger: createLogger({ name: "oryxjs-web" }) }))`（先于静态与 SSR 中间件）；确认 HMR WebSocket upgrade 不计入访问事件、HTTP `/@fs/*` 等路径归并 `<unmatched>` 不泄漏绝对路径。**验收**：`pnpm --filter @oryxjs/web typecheck` 与 `T025` 开发入口复核通过。

**Checkpoint（L2a 完成）**: User Story 2（开发与生产双入口 HTTP 关联与唯一访问结果）已就绪并可独立验收。

---

## Phase 4: L2b — 兼容查询、文档及真实入口复核（US3 · P3）

**Goal**: 交付可执行、兼容旧版日志与非 JSON 行的 Docker + `jq` 查询文档，并完成真实本地双入口与 CLI 分流复核。  
**前置依赖**: 依赖 **L2a（T020–T022）**（文档复核可与 T023 并行准备）。

**Independent Test**: 混合样本 `jq` 命令退出码 0 且命中准确；本地开发/生产双入口 `curl` 与 CLI 重定向结果符合 `quickstart.md` §3–§5。

- [x] T023 [P] [US3] 新增纯合成混合日志查询样本 `specs/014-structured-logging/fixtures/mixed-query-sample.log` 并执行 `quickstart.md` §5 全部 `jq` 筛选命令（样本含：新版 `http_request`/`api_error`、旧版无 `event`/`module` 且 `level: 30` 的 `status: 500`、第三方非 JSON 诊断行，且含 T001 脱敏验证确认零敏感样本）。**验收**：全部 `jq` 命令退出码 `0`、按 `traceId`/错误及 5xx/慢请求命中准确、请求计数排除 `api_error`。
- [x] T024 [P] [US3] 同步更新 `docs/Deployment.md` 与复核 `docs/structured-logging-design.md` §6（依赖 T020–T022）：在 `docs/Deployment.md` 增加指向 `docs/structured-logging-design.md` §6 的 Docker + `jq` 排障查询入口（含无命中原因清单、`docker logs -t` 禁令及按需查既有审计表 §6.3 提示），**不改动发布流程、容器参数或回滚命令**。**验收**：相对链接有效，命令与 `quickstart.md` §5 一致。
- [x] T025 [US3] 按 `specs/014-structured-logging/quickstart.md` §3–§4 执行**真实本地环境复核（非 Mock）**（前置先完成 `T008` 构建 `@oryxjs/core`，依赖 T020、T021、T022、T023）：分别启动 Vite 开发入口与生产构建入口（`NODE_ENV=production LOG_LEVEL=info pnpm --filter @oryxjs/web start`），用 `curl` 实测 `/`、静态资源、`/api/auth/*`、`/health`、`/info`、`/api/v1/ping`、未登录 `/api/v1/me`（401=`warn`）、404（`<unmatched>` 无 query）、非法入站头跳过及并发 5 请求零串号（实测验证 **PC-2**）；执行 `LOG_LEVEL=info` CLI `status --json` 重定向核验 `stdout`/`stderr` 分流；**将部署主机 Docker 容器核验明确标注为待后续授权执行**。**验收**：留存实测响应头、日志脱敏样本与 CLI 解析结果（区分 Mock 与真实环境）。

**Checkpoint（L2 完成）**: User Story 3（兼容查询与自助排查）与第一版交付终点（L1 + L2）全部完成。

---

## Phase 5: 工程门禁、逐文件评审与范围收口

**Purpose**: 强制质量门禁与最终证据汇总。

- [x] T026 执行全仓验证门禁 `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build`（依赖 T001–T024）。**验收**：两条命令退出码均为 `0`，零跳过断言、零新增裸 `console.*`、零类型错误、零未授权高危依赖。
- [x] T027 执行逐文件 diff 评审与交付核对（依赖 T025、T026）：检查 `git status` 与 `git diff`，确认未改动 `packages/storage/**`、`Dockerfile`、`.github/workflows/deploy.yml`、`deploy/**`、`packages/core/src/agent/agent-service.ts`、`specs/005-*` 及其他未跟踪功能目录；确认零新增 npm 依赖、零 DB 迁移；核对 T001/T023 样本零真实凭据；汇总 6 项证据（需求闭环、`pnpm verify`/`build`、Mock vs 真实环境分层、宪章与不变量核对、逐文件评审结论、部署主机待验项）。**验收**：评审清单全部通过，报告明确列出待授权的真实部署主机容器查询项。

---

## Dependencies & Execution Order

```mermaid
flowchart LR
    subgraph L1a["Phase 1: L1a 公共字段与脱敏 (US1)"]
        T001["T001 脱敏样本"]
        T002["T002 logger 测试"]
        T003["T003 http-trace 测试"]
        T004["T004 ALS 共享"]
        T005["T005 sanitize-log"]
        T006["T006 http-trace"]
        T007["T007 logger 接入"]
        T008["T008 core index 导出"]
        T001 --> T002
        T004 --> T007
        T005 --> T007
        T002 -.-> T007
        T003 -.-> T006
        T006 --> T008
        T007 --> T008
    end

    subgraph L1b["Phase 2: L1b 迁移、预览隔离与 CLI (US1)"]
        T009["T009 email 测试"]
        T010["T010 cli-io 测试"]
        T011["T011 context-loader"]
        T012["T012 agent-loader"]
        T013["T013 provider-service"]
        T014["T014 tool/mcp"]
        T015["T015 email 隔离"]
        T016["T016 cli-io 复核"]
        T009 -.-> T015
        T010 -.-> T016
    end

    subgraph L2a["Phase 3: L2a HTTP 入口与上下文 (US2)"]
        T017["T017 http-logging 测试"]
        T018["T018 -me 测试"]
        T019["T019 http-logging.mjs"]
        T020["T020 start.mjs"]
        T021["T021 http.ts"]
        T022["T022 vite.config.ts"]
        T017 -.-> T019
        T018 -.-> T021
        T019 --> T020
        T019 --> T022
    end

    subgraph L2b["Phase 4: L2b 查询与真实复核 (US3)"]
        T023["T023 混合样本 jq"]
        T024["T024 Deployment.md"]
        T025["T025 本地双入口与 CLI 实测"]
    end

    subgraph Polish["Phase 5: 门禁与评审"]
        T026["T026 verify & build"]
        T027["T027 逐文件评审与报告"]
        T026 --> T027
    end

    T007 --> T011 & T012 & T015 & T016
    T008 --> T013 & T014 & T019 & T021
    T020 & T021 & T022 --> T024 & T025
    T023 --> T025
    T024 & T025 --> T027
    T001 & T015 & T016 & T020 & T021 & T022 & T023 & T024 --> T026
```

### 关键依赖说明

- **L1 → L2 硬依赖**：L2a（`T019`、`T021`）严格依赖 L1a 完成（`T004` 共享 `AsyncLocalStorage`、`T006` HTTP 关联纯函数、`T007` 核心脱敏与保护字段、`T008` `@oryxjs/core` 导出）。L1b 与 L2a 仅在测试/验收阶段汇合（均无相互源码冲突）。
- **真正可并行机会**：
  - Phase 1 内：`T001`、`T002`、`T003` 可并行；`T004`、`T005`、`T006` 可并行。
  - Phase 2 内（`T008` 后）：`T009`、`T010`、`T011`、`T012`、`T013`、`T014` 全部可并行。
  - Phase 3 内（`T008` 后）：`T017`、`T018` 可并行；`T019` 完成后 `T020`、`T022` 可并行（且 `T021` 与它们无文件冲突）。
  - Phase 4 内：`T023`、`T024` 可并行。

---

## FR / SC 覆盖表

| 需求 / 指标                                               | 覆盖任务                                       |
| --------------------------------------------------------- | ---------------------------------------------- |
| FR-001（单行 JSON 与开发美化统一）                        | T002, T007                                     |
| FR-002（稳定 `event`/`module`，保留旧 `msg`）             | T002, T007, T011, T012, T013, T014, T020, T021 |
| FR-003（受保护公共字段与无上下文省略）                    | T002, T005, T007                               |
| FR-004（预留可选 `release` 校验）                         | T002, T005, T007, T008                         |
| FR-005（递归/数组/绑定/插值/Error/计数/不改入参/自故障）  | T001, T002, T005, T007                         |
| FR-006（CLI `stderr`/`stdout` 分流与默认 `warn`）         | T010, T016, T025                               |
| FR-007（显式 dev 专用预览 + 省略 `to` + 隔离普通 logger） | T002, T009, T015                               |
| FR-008（Vite 与生产双入口共享规则）                       | T017, T019, T020, T022, T025                   |
| FR-009（ID 优先级、正则校验、非法跳过不回显）             | T003, T006, T017, T018, T025                   |
| FR-010（上下文建立/前传/边界恢复/不重复记访问）           | T004, T017, T018, T019, T021, T025             |
| FR-011（可写响应头、只读重定向多 `Set-Cookie`、流透传）   | T003, T006, T017, T019                         |
| FR-012（单次去重、互斥访问结果、分级与单调耗时）          | T003, T006, T017, T019, T025                   |
| FR-013（路径归一化，无 query/fragment/绝对路径）          | T003, T006, T017, T022, T025                   |
| FR-014（`api_error` 4xx=`warn`/5xx=`error`，保留信封）    | T018, T021, T025                               |
| FR-015（Docker + `jq` 兼容查询文档与排查指引）            | T023, T024                                     |
| FR-016（单向依赖、零新依赖、无 DB/Sandbox 变更）          | T008, T026, T027                               |
| SC-001（0% 敏感泄漏、100% 计数保型、0 对象变异）          | T001, T002, T005, T007, T015                   |
| SC-002（CLI `stdout` 100% 可解析、0 混入）                | T010, T016, T025                               |
| SC-003（100% ID 一致、0 并发串号、每请求 1 条访问事件）   | T017, T019, T020, T022, T025                   |
| SC-004（100% 路径归一化与正确分级）                       | T003, T017, T018, T021, T025                   |
| SC-005（混合样本 `jq` 零崩溃、100% 命中）                 | T023, T024                                     |
| SC-006（门禁/构建全过、L3/L4/L5–L6 零越界）               | T025, T026, T027                               |

---

## 改动范围、依赖变化与风险

### 改动范围（预计）

- **新增**：`packages/core/src/logger/{__fixtures__/redaction-samples.json,sanitize-log.ts,http-trace.ts,logger.test.ts,http-trace.test.ts}`、`apps/web/server/{http-logging.mjs,http-logging.d.mts}`、`apps/web/src/server/http-logging.test.ts`、`apps/cli/src/cli-io.test.ts`、`specs/014-structured-logging/fixtures/mixed-query-sample.log`
- **修改**：`packages/core/src/{context/request-context.ts,logger/logger.ts,index.ts,agent/context-loader.ts,workspace/agent-loader.ts}`、`packages/provider/src/provider-service.ts`、`packages/tool/src/{mcp-client-service.ts,tool-registry.ts}`、`apps/web/{server/start.mjs,vite.config.ts,src/server/http.ts,src/server/email.ts,src/server/email.test.ts,src/routes/api/v1/-me.test.ts}`、`docs/Deployment.md`（按需微调 `docs/structured-logging-design.md` §6）
- **明确不改**：`packages/storage/**`、`Dockerfile`、`.github/workflows/deploy.yml`、`deploy/**`、`packages/core/src/agent/agent-service.ts`（L3）、`specs/005-*`

### 依赖变化

- **外部 npm 依赖**：**无新增、无升级、无删除**，`pnpm-lock.yaml` 与 `allowBuilds` 不变。
- **内部 workspace 导出**：仅在 `@oryxjs/core`（`packages/core/src/index.ts`）新增 `sanitize-log.ts` 与 `http-trace.ts` 导出及 `CreateLoggerOptions.release?: string`，向后兼容。
- **数据库迁移**：**无**。

### 风险与缓解

| 风险                                                       | 影响                             | 缓解任务                                                                           |
| ---------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------- |
| **PC-2**：Vite SSR 与生产打包产物 `AsyncLocalStorage` 隔离 | 入口与 SSR/API `traceId` 不一致  | T004（`Symbol.for`）+ T019（请求头前传）+ T021（边界恢复）+ T025（真实双入口实测） |
| **PC-4**：既有测试精确断言旧日志字段                       | `email.test.ts` 等测试失败       | T009 同步 `email.test.ts`（已获 Option A 确认）；T012/T013 复核其余既有单测        |
| `magic_link_dev_preview` 安全回归                          | 普通日志绕过或泄漏邮箱/链接      | T002 反向断言 + T009 缺失 `NODE_ENV` 与无 `to` 断言 + T015 私有通道隔离            |
| Node `finish`/`close` 与 `catch` 重叠                      | 访问事件双记或耗时缺失           | T017 覆盖全部时序 + T019 单次 `completed` 守卫                                     |
| 部署主机容器环境未实测                                     | 无法在本地宣称生产容器查询已验证 | T025/T027 显式区分本地真实复核与待授权部署主机 Docker 查询                         |

---

## Implementation Strategy

- **MVP 路径**：先完成 **L1a + L1b（T001–T016）** 即获得全仓强脱敏、统一事件字段、安全开发预览隔离与 CLI 流分离；随后推进 **L2a + L2b（T017–T025）** 完成第一版完整 Web 请求排查闭环；最后执行 **T026–T027** 门禁与逐文件评审。
- **当前状态**：`tasks.md` 已生成，**未开始实现**，等待审阅。
