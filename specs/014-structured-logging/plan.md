# Implementation Plan: 应用结构化日志与 Web 请求排查（L1 + L2）

**Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支） | **Date**: 2026-12-19 | **Spec**: [`specs/014-structured-logging/spec.md`](spec.md)

**Input**: [`specs/014-structured-logging/spec.md`](spec.md)（已完成 Clarify，PC-1 固化为 Option A）、[`docs/structured-logging-design.md`](../../docs/structured-logging-design.md) §1–10 与 §11（L1、L2）、[`specs/005-web-auth-linear-ui/spec.md`](../005-web-auth-linear-ui/spec.md) FR-005。

## Summary

在**不新增外部依赖、不改数据库表结构、不改部署流水线**的前提下，分两阶段交付：

1. **L1（公共日志与强脱敏）**：强化 `@oryxjs/core` 的结构化日志记录器（Pino 包装 + 递归字段脱敏 + 子 logger 绑定/插值/异常安全摘要 + 受保护公共字段 + 预留可选 `release` 校验），并让 `request-context.ts` 通过 `Symbol.for` 在同进程多打包实例间共享 `AsyncLocalStorage`；统一既有业务模块调用点的 `event`/`module` 并保留原 `msg`；隔离 `apps/web/src/server/email.ts` 的无 SMTP 显式开发预览（收紧 `005` FR-005）；保持 CLI `stderr`/`stdout` 严格分流。
2. **L2（Web 双入口请求关联与兼容查询）**：在 `@oryxjs/core` 沉淀纯函数契约（`resolveTraceId`、`normalizeHttpPath`、`getHttpAccessLevel`、`safeErrorSummary`、`formatDurationMs`），由生产入口（`apps/web/server/start.mjs`，`srvx/node` 中间件）与开发入口（`apps/web/vite.config.ts`，Vite `configureServer` 中间件）共享同一套规则；统一处理入站 ID 选择与前传、可写响应与只读重定向多 `Set-Cookie` 透传、`finish`/`close` 单次去重、异常与中断互斥计时及 `api_error` 分级；同步更新查询与排查文档（Docker + `jq` 兼容旧版与非 JSON 行）。

## Technical Context

**Language/Version**: TypeScript `^7.0.2`（`strict: true`、`noUncheckedIndexedAccess: true`）、Node.js `>=22.13`（ESM `"type": "module"`）、`pnpm@11.5.2` + Turborepo `^2.11.13`

**Primary Dependencies**（全部为现仓已有依赖，**零新增**）:

- `@oryxjs/core`：`pino@^10.4.0`、`pino-pretty@^13.2.0`、`zod@^4.6.7`、`node:async_hooks`（`AsyncLocalStorage`）、`node:crypto`（`randomUUID`）
- `@oryxjs/web`：`srvx@^1.0.8`、`vite@^8.3.8`、`@tanstack/react-start@^1.169.7`、`@tanstack/react-router@^1.170.46`、`better-auth@^1.7.30`、`nodemailer@^10.6.7`、`zod@^4.6.7`
- `@oryxjs/cli`：`commander@^15.1.0`、`zod@^4.6.7`
- `@oryxjs/provider`：`@oryxjs/core`、`zod@^4.6.7`
- `@oryxjs/tool`：`@oryxjs/core`、`zod@^4.6.7`、`@modelcontextprotocol/sdk@1.32.2`

**Storage**: 无新增存储、无 Schema 或迁移变更（复用已有 `llm_calls` / `tool_invocations` 的 `trace_id` 索引做按需核对；本批不改动 `@oryxjs/storage`）

**Testing**: Vitest `^5.1.1`（离线单测 + 双入口 HTTP 生命周期测试）+ Biome `^2.6.9` + `tsc --noEmit`；真实环境复核区分于 Mock 自动化

**Target Platform**: Linux / macOS Node.js >=22.13（本地 Vite 开发 + Docker 单容器生产 `srvx/node` + 独立 CLI）

**Project Type**: pnpm Monorepo（`packages/*` 核心包 + `apps/web` + `apps/cli`）

**Performance Goals**: 单条日志递归脱敏有最大深度/长度上限，访问日志仅在请求终态写一次，不引入同步网络 I/O、不读取响应体、不对整条 JSON 做二次解析

**Constraints**: 禁止裸 `console.log`；禁止硬编码或泄漏凭据；普通日志与 `stdout` 结果严格隔离；不改动 `.github/workflows/deploy.yml`、`Dockerfile`、`deploy/` 及 `specs/005-*`

**Scale/Scope**: 仅覆盖 L1（`@oryxjs/core` + 已有调用点 + `email.ts` 预览隔离）与 L2（Vite 开发入口 + `start.mjs` 生产入口 + `http.ts` + 查询文档），不含 L3/L4/L5–L6

## Constitution Check

_GATE: Phase 0 前核验 & Phase 1 设计后复核。依据 [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)（v2.0.0）与 [ADR-0001](../../docs/adr/0001-postgresql-prisma7-persistence.md)。_

| 宪章原则 / 约束                                               | Phase 0 前 | Phase 1 后 | 说明                                                                                                             |
| ------------------------------------------------------------- | ---------- | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| I. 单机内核优先（YAGNI）                                      | PASS       | PASS       | 不引入分布式追踪、集中采集或日志管理 UI                                                                          |
| II. ReAct 与工具由 oryxjs 掌控                                | PASS       | PASS       | 不涉及推理循环与工具调度                                                                                         |
| III. 能力职责分离，契约优先                                   | PASS       | PASS       | 公共日志/脱敏/ID/路径纯函数收口 `@oryxjs/core`；`apps/web` 与 `apps/cli` 保持单向依赖；不反向依赖 React/TanStack |
| IV. 工具操作受控，密钥零容忍                                  | PASS       | PASS       | 先选字段再脱敏，递归遮盖敏感键与文本；专用 dev 预览隔离于普通 logger 且省略 `to`                                 |
| V. 审计持久化与 Prisma 7 显式迁移                             | PASS       | PASS       | 不改动 `llm_calls` / `tool_invocations` 审计契约，无 Schema/迁移变更                                             |
| VI. 每个用户故事可演示、可检查                                | PASS       | PASS       | US1/US2/US3 均有独立自动化验收与真实环境复核，明确区分 Mock 与真实双入口                                         |
| VII. 规格、方案、任务与实现一致                               | PASS       | PASS       | FR-001–FR-016 全部映射到设计与验证；`005` FR-005 安全收紧已在 Clarify 留痕                                       |
| 技术栈约束（Node/ESM/pnpm/TS 严格/Zod/Biome/Vitest/Pino/ALS） | PASS       | PASS       | 零新增依赖；全部复用现有 `pino`、`zod`、`AsyncLocalStorage`、`vitest`、`biome`                                   |

**门禁结论**：无宪章违例，无须复杂度豁免。

## Key Technical Design

### 1. 公共日志、脱敏顺序与失败降级（L1）

详见 [`research.md`](research.md) R5/R6、[`data-model.md`](data-model.md) 与 [`contracts/logging-and-http-trace.md`](contracts/logging-and-http-trace.md)。

**脱敏与组装顺序（严格按序，不可逆）**：

1. **选字段**：调用点只传清单内字段，不传完整 `Request`、`Response`、`Error`、用户对象、配置、Prompt、工具参数或模型输出。
2. **受保护字段锁定**：`event`、`module`、`traceId`、`release` 由记录器统一裁决；业务附加对象中的同名键（除受控白名单调用方式外）不得覆盖上下文 `traceId` 或已验证 `release`；无上下文事件省略 `traceId`。
3. **非变异递归清洗**：基于 `WeakSet` 检测循环引用、限制最大递归深度（默认 6）与数组长度，克隆产出新对象而不修改调用方入参：
   - 键名归一化（去 `_-` 转小写）后按语义匹配敏感字段（密码、各类凭据 token、apiKey、secret、authorization、cookie/setCookie、webhook、connectionString/databaseUrl 等）→ 整体替换为 `[REDACTED]`；
   - **合法计数白名单优先放行**：`totalTokens`、`inputTokens`、`outputTokens`、`promptTokens`、`completionTokens`、`cachedTokens`、`tokenCount` 等保留原数值类型；
   - 字符串值先执行 `redactAuditText`（复用现有 `redactSensitiveText` + cookie/webhook 规则），**再**按字节/字符上限截断（附加 `[TRUNCATED]`）。
4. **异常安全摘要**：检测到 `err` 或 `Error` 实例时，仅提取 `type`（安全名称）、`code`（若为已知/受控字符串码）与受控 `summary`（经脱敏截断或固定通用摘要），默认丢弃原始 `message`、`stack`、`cause`、SQL 与请求配置。
5. **消息文本与绑定**：对子 logger 绑定（`child(bindings)`）、`msg` 与 Pino 格式化插值参数执行同一清洗规则。
6. **Pino 底层兜底**：保留既有顶层/一层 `redact.paths` 作为最后防线；生产 JSON、开发 `pino-pretty` 与自定义 `destination` 共享完全相同的预处理钩子。
7. **自故障降级**：预处理、序列化或写入阶段任何异常均在 logger 内部捕获并替换为固定占位符（如 `[REDACTION_FAILED]` / `[UNSERIALIZABLE]`），**绝不**向外抛错、改变原请求返回或掩盖业务异常。

**`release` 字段预留（L4 前置，当前不改部署）**：

- `createLogger` 支持可选 `release` 参数（或读取预留环境变量并经严格标签正则校验，如 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`）；缺失或非法时省略，业务字段不可覆盖。本批不修改 `.github/workflows/deploy.yml` 或 `Dockerfile`。

**开发魔法链接预览隔离（`PC-1` Option A，收紧 `005` FR-005）**：

- `apps/web/src/server/email.ts`：
  - 修正第 83 行：移除 `?? "development"` 回退（`const nodeEnv = deps?.nodeEnv ?? env.NODE_ENV;`），缺失 `NODE_ENV` 严格视为非开发环境并抛 `OryxError`。
  - 新增模块内私有预览通道 `createDevMagicLinkPreviewLogger()`（因 `apps/web/package.json` 未直接声明 `pino`，保持零新增依赖，受控调用 `process.stdout.write(JSON.stringify({ time, level: 30, name: "oryxjs-web", module: "auth", event: "magic_link_dev_preview", url, msg: "magic_link_dev_preview" }) + "\n")`，且不触碰 `console.log`、不导出到公共包），仅在 `nodeEnv === "development"` 且 `parseSmtpConfig(env) === null` 时输出并**省略 `to` 邮箱**。
  - 注入的 `deps?.logger` 保持兼容（供测试断言），默认使用上述专用预览 logger；普通 `createLogger` / `webLogger` 即使传入 `event: "magic_link_dev_preview"` 也照常全量脱敏 URL 与凭据。

### 2. Vite、srvx 与 SSR 共享同一 `traceId` 的方案（L2）

**现仓实测关键发现**（见 [`research.md`](research.md) R1）：当前构建产物 `apps/web/dist/server/assets/auth-BvXwpN6U.js:1298` 已将 `@oryxjs/core` 的 `requestContextStorage = new AsyncLocalStorage()` **内联打包**，与 `apps/web/server/start.mjs` 直接导入的 `@oryxjs/core` 形成**两个独立实例**。

采用**三层协同防线**保证开发、生产与 SSR 边界 100% 共享同一 `traceId`：

1. **进程内单例 `AsyncLocalStorage`（`packages/core/src/context/request-context.ts`）**：
   - 使用 `globalThis[Symbol.for("oryxjs.core.requestContextStorage")]` 复用同一 `AsyncLocalStorage<RequestContext>` 实例（与 `packages/storage/src/db.ts:17` 同仓先例完全一致）。
   - 并发隔离性不受影响：`AsyncLocalStorage` 按异步调用链隔离，共享实例只解决同进程多打包副本断链问题，不共享可变全局状态。
2. **显式请求头前传（双入口统一）**：
   - 在外层入口选定并校验 `traceId` 后，将其写入下游可见的 `x-trace-id` 请求头（Node `IncomingMessage.headers["x-trace-id"]` / `srvx` `request.headers`），再在 `runWithRequestContext({ traceId }, ...)` 内调用 `next()`。
   - 若某测试或未来运行时无法共享 `AsyncLocalStorage`，下游边界仍能从已校验的 `x-trace-id` 请求头恢复同一 ID。
3. **SSR / API 边界恢复（不重复记录访问事件）**：
   - `apps/web/src/server/http.ts` `withApiHandler` 优先读取 `getTraceId()`；若当前上下文缺失，再按 `resolveTraceId(request.headers)` 从请求头校验恢复或生成新 ID，并在 `runWithRequestContext` 内执行处理器。
   - 认证路由 `/api/auth/$` 与页面 SSR 直接复用外层上下文；**访问事件只在最外层 HTTP 入口记录一次**，`withApiHandler` 仅在异常时记诊断事件 `api_error`。
   - 实施时同步评估 `vite.config.ts` 中 `ssr.external: ["@oryxjs/core"]` 是否可减少产物重复；不作为唯一依赖，避免绑定构建器特性。

### 3. HTTP 访问生命周期、只读重定向、多 `Set-Cookie` 与去重（L2）

- **生产入口 `apps/web/server/start.mjs`（`srvx@1.0.8` node 适配器）**：
  - 已核实 `srvx/node` 中间件入参 `request.runtime?.node` 提供原生 `{ req, res }`（见 [`research.md`](research.md) R2）。
  - 在 `staticAssetsMiddleware` 之前挂载 `requestLoggerMiddleware`：
    1. 记录 `startedAt = performance.now()`、校验并选定 `traceId`、计算 `method` 与归一化 `path`；
    2. 写入下游请求头 `x-trace-id`；若 `res` 存在且 `!res.headersSent && !res.writableEnded`，尽早调用 `res.setHeader("x-trace-id", traceId)`；
    3. 定义闭包去重函数 `finishOnce(kind, details)`（由 `let completed = false` 保护，显式捕获 `traceId`、`method`、`normalizedPath`、`startedAt`），并在其内部通过 `runWithRequestContext({ traceId }, () => logger[level](...))` 写入访问日志，确保 `finish`/`close` 在外层作用域退出后仍携带 `traceId` 且不放宽受保护字段规则；
    4. 若存在 `res`，绑定 `res.once("finish", ...)`（记 `http_request`）与 `res.once("close", ...)`（若 `!completed`，记 `http_request_failed`，`reason: "aborted"`）；
    5. 在 `runWithRequestContext({ traceId }, () => next())` 中执行下游：
       - 获得 `response` 后，调用 `cloneResponseWithTraceId(response, traceId)` 确保 Web `Response` 也携带 `x-trace-id`；**对只读/重定向响应**用 `new Headers(response.headers)` 复制、使用 `getSetCookie()` 逐条保留全部 `Set-Cookie`、完整保留 `status`、`statusText`、`Location` 与原始 `response.body` 流（对 `101`/`204`/`205`/`304` 无响应体状态码显式传 `null` 作为 body，绝不读取响应体）；若原 `res` 不存在（无底层 Node 响应对象的合成测试），在此处通过 `finishOnce("completed", { status: response.status })` 记录。
       - 捕获抛错时调用 `finishOnce("failed", { reason: "exception", err: safeErrorSummary(error) })` 后原样 `throw error`，不吞错、不二次记录。
- **开发入口 `apps/web/vite.config.ts`（Vite `^8.3.8`）**：
  - 注册轻量自定义插件 `oryxRequestLoggingPlugin()`，在 `configureServer(server)` 内**直接调用** `server.middlewares.use(middleware)`（在 Vite 内置静态与 SSR 中间件**之前**执行）。
  - WebSocket upgrade（HMR）不进入 HTTP Connect 中间件；HTTP 形式的内部路径（如 `/@fs/...`、`/@vite/...`、`/__vite_ping`）经 `normalizeHttpPath` 归并，**严禁**把宿主机绝对路径写入日志。
  - 复用同一套 `traceId` 选择、`res.setHeader("x-trace-id", traceId)`、`runWithRequestContext({ traceId }, ...)`、`finish`/`close` 去重与 `try/catch` 异常捕获辅助函数。
  - 开发模式下 `createLogger({ name: "oryxjs-web" })` 与生产模式共用脱敏策略；开发终端继续默认 `pino-pretty`。
- **路径归一化规则（双入口共享）**：详见 [`contracts/logging-and-http-trace.md`](contracts/logging-and-http-trace.md)（精确匹配现仓真实路由 `/`、`/login`、`/console`、`/health`、`/info`、`/metrics`、`/api/v1/ping`、`/api/v1/me`；前缀归并 `/api/auth/*`、`/assets/*`；其余一律 `<unmatched>`；严禁记录 query、fragment、Referer、IP、请求体）。

## Project Structure

### Documentation (this feature)

```text
specs/014-structured-logging/
├── spec.md                                 # 需求规格（已澄清）
├── checklists/
│   └── requirements.md                     # 规格质量清单（16/16）
├── plan.md                                 # 本文件
├── research.md                             # Phase 0 源码与依赖调研决策
├── data-model.md                           # 日志事件、上下文与策略数据结构（无 DB 表）
├── quickstart.md                           # 自动化与人工双入口/容器验收指南
├── contracts/
│   └── logging-and-http-trace.md           # 公共日志、HTTP 关联、预览隔离与查询契约
└── tasks.md                                # 下一阶段 speckit-tasks 产出（本次不创建）
```

### Source Code (repository root — 真实文件路径与依赖方向)

```text
packages/core/src/
├── context/request-context.ts              # [MODIFY] Symbol.for 进程内共享 AsyncLocalStorage 实例
├── logger/
│   ├── sanitize-log.ts                     # [NEW] 递归非变异脱敏、保留字段保护、Error 安全摘要、release 校验
│   ├── logger.ts                           # [MODIFY] 接入 sanitize-log、child 绑定清洗、自故障降级、可选 release
│   ├── http-trace.ts                       # [NEW] resolveTraceId、normalizeHttpPath、getHttpAccessLevel、formatDurationMs、cloneResponseWithTraceId
│   └── logger.test.ts                      # [NEW] L1 公共字段/嵌套/数组/绑定/插值/Error/循环引用/release/自故障测试
├── logger/http-trace.test.ts               # [NEW] ID 优先级与非法值、路径归一化、分级、只读重定向多 Set-Cookie 透传测试
├── agent/context-loader.ts                 # [MODIFY] 补齐 module="agent", event="bootstrap_file_missing"，保留 msg，省略绝对路径
├── workspace/agent-loader.ts               # [MODIFY] 补齐 module="workspace", event="agent_load_failed"，保留 msg，省略绝对路径与异常原文
├── index.ts                                # [MODIFY] 导出新增公共日志与 HTTP trace 纯函数/类型
└── index.test.ts                           # [VERIFY/ADJUST] 确认既有断言兼容

packages/provider/src/
├── provider-service.ts                     # [MODIFY] 补齐 module="provider", event="llm_audit_write_failed"，保留 msg
└── provider-service.test.ts                # [VERIFY] 核对脱敏与调用次数断言兼容

packages/tool/src/
├── mcp-client-service.ts                   # [MODIFY] 补齐 module="tool", event="mcp_server_unavailable" / "mcp_close_failed"，保留 msg
└── tool-registry.ts                        # [MODIFY] 补齐 module="tool", event="tool_duplicate_ignored"，保留 msg

apps/web/
├── server/
│   ├── http-logging.mjs                    # [NEW] 生产 start.mjs 与开发 vite.config.ts 复用的 Node HTTP 关联/去重适配层
│   ├── http-logging.d.mts                  # [NEW] 轻量类型声明（供 vite.config.ts 严格类型检查）
│   └── start.mjs                           # [MODIFY] 接入 http-logging、补齐 server_* 的 module="server"/event 字段
├── vite.config.ts                          # [MODIFY] configureServer 前置接入 http-logging 中间件
├── src/server/
│   ├── http.ts                             # [MODIFY] withApiHandler 优先复用上下文 ID、否则校验恢复；api_error 按 4xx=warn/5xx=error 分级
│   ├── email.ts                            # [MODIFY] 移除 NODE_ENV 缺省开发回退；改用专用本地预览 logger 且省略邮箱 to（005 FR-005 安全收紧）
│   ├── email.test.ts                       # [MODIFY] 更新为验证无 to、缺失 NODE_ENV 抛错、普通 logger 同名事件仍脱敏
│   └── http-logging.test.ts                # [NEW] 双入口中间件（srvx + Connect 模拟）、finish/close 去重、中断/异常、并发隔离、重定向多 Set-Cookie 测试
└── src/routes/api/v1/-me.test.ts           # [VERIFY/EXTEND] 确认合法/非法 x-trace-id 与 x-request-id 回退行为

apps/cli/src/
└── cli-io.ts                               # [VERIFY] 复核 stderr/stdout 分流与 LOG_LEVEL 校验（无需重构，必要时补回归断言）

docs/
├── structured-logging-design.md            # [VERIFY] 保持 §6 与最终实现一致（若路径/字段微调则同步）
└── Deployment.md                           # [MODIFY] 增加指向 §6 的 Docker + jq 排障查询入口（L2 查询交付，不改发布流程）
```

**依赖方向（严格单向）**：

- `apps/web`、`apps/cli`、`packages/provider`、`packages/tool` → `@oryxjs/core`（绝不反向依赖 React / TanStack / Better Auth）。
- `apps/web/server/http-logging.mjs` 仅依赖 `@oryxjs/core`（及 Node 内置模块），被 `apps/web/server/start.mjs` 和 `apps/web/vite.config.ts` 共同复用。
- 不修改：`packages/storage/**`、`Dockerfile`、`.github/workflows/deploy.yml`、`deploy/**`、`packages/core/src/agent/agent-service.ts`（L3）、`specs/005-*`。

### 4. FR → 设计位置 → 验证映射

| FR     | 设计位置                                                                                                                           | 主要验证方式                                                                   |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| FR-001 | `packages/core/src/logger/logger.ts`                                                                                               | `logger.test.ts`（生产 JSON 字段、开发美化）                                   |
| FR-002 | `context-loader.ts`、`agent-loader.ts`、`provider-service.ts`、`mcp-client-service.ts`、`tool-registry.ts`、`start.mjs`、`http.ts` | 各包单测 + `logger.test.ts`                                                    |
| FR-003 | `packages/core/src/logger/sanitize-log.ts`、`logger.ts`                                                                            | `logger.test.ts`（覆盖尝试、无上下文省略）                                     |
| FR-004 | `packages/core/src/logger/sanitize-log.ts`、`logger.ts`                                                                            | `logger.test.ts`（合法/非法/缺失 `release`）                                   |
| FR-005 | `packages/core/src/logger/sanitize-log.ts`、`logger.ts`                                                                            | `logger.test.ts`（深层/数组/绑定/插值/Error/循环/计数保留/不改入参/自故障）    |
| FR-006 | `apps/cli/src/cli-io.ts`                                                                                                           | CLI 单测 + 手动 `LOG_LEVEL=info ... 2>cli.log`                                 |
| FR-007 | `apps/web/src/server/email.ts`                                                                                                     | `email.test.ts` + `logger.test.ts`（普通 logger 同名事件仍脱敏）               |
| FR-008 | `apps/web/server/http-logging.mjs`、`start.mjs`、`vite.config.ts`                                                                  | `http-logging.test.ts` + 真实 Vite/生产双入口复核                              |
| FR-009 | `packages/core/src/logger/http-trace.ts`                                                                                           | `http-trace.test.ts`（优先级、正则、多值/凭据跳过）                            |
| FR-010 | `request-context.ts`（`Symbol.for`）、`http-logging.mjs`、`http.ts`                                                                | `http-logging.test.ts` + 真实双入口 SSR/API 关联核验                           |
| FR-011 | `http-trace.ts`（`cloneResponseWithTraceId`）、`http-logging.mjs`                                                                  | `http-trace.test.ts` + `http-logging.test.ts`（多 `Set-Cookie`/已发头/流透传） |
| FR-012 | `http-logging.mjs`、`http-trace.ts`（`getHttpAccessLevel`/`formatDurationMs`）                                                     | `http-logging.test.ts`（`finish`/`close` 去重、互斥、级别、单调耗时）          |
| FR-013 | `http-trace.ts`（`normalizeHttpPath`）                                                                                             | `http-trace.test.ts`（已知/认证/静态/`<unmatched>`/无 query）                  |
| FR-014 | `apps/web/src/server/http.ts`                                                                                                      | `-me.test.ts` / API 单测（`api_error` 4xx=warn / 5xx=error、保留信封）         |
| FR-015 | `docs/Deployment.md`、`docs/structured-logging-design.md` §6                                                                       | 混合样本 `jq` 演练 + 生产入口 curl 排查复核                                    |
| FR-016 | 全仓依赖与边界检查                                                                                                                 | `pnpm verify`、`pnpm build`、`git diff` 范围核验                               |

### 5. 备选方案、兼容与回退策略

- **备选方案与取舍**：详列于 [`research.md`](research.md)（如 `globalThis[Symbol.for]` vs 仅 `ssr.external`；共享 `http-logging.mjs` vs 两处复制中间件；`sanitize-log.ts` vs 仅靠 Pino `redact`）。
- **现有行为兼容**：
  - 保留原有 `msg` 文本、Pino 数字级别/毫秒时间/字段名、`ApiResponse` 信封、Better Auth 响应与 Cookie、静态缓存头及 `console-api.ts` 读取 `x-trace-id` 的行为。
  - 查询文档使用 `event // .msg` 兼容旧版输出与非 JSON 第三方行。
  - 唯一显式收紧的安全变更：`email.ts` 无 SMTP 时缺失 `NODE_ENV` 不再默认视为开发环境，且开发预览省略 `to`（已获 Clarify Option A 确认）。
- **失败回退**：
  - 日志脱敏或写入异常就地降级，不影响业务请求。
  - 本批无 DB 迁移、无新依赖、无部署流水线变更；若上线后发现问题，直接回退应用代码版本即可，旧查询（`event // .msg`）在回退版本同样可用。

### 6. 测试分层与人工验证

| 层级                    | 内容                                                                                                                                                                                                                           | 环境                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| 单元测试（离线）        | `logger.test.ts`、`http-trace.test.ts`、`email.test.ts`、`http-logging.test.ts`、`index.test.ts`、`-me.test.ts`、CLI 分流测试                                                                                                  | Vitest（Mock / 内存 Writable 流 / 无 DB/无网络） |
| 门禁检查                | `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build`                                                                                                                                                 | 本地完整执行                                     |
| 真实入口复核（非 Mock） | 按 [`quickstart.md`](quickstart.md) 分别启动 Vite 开发服务与生产构建服务（`NODE_ENV=production pnpm start`），检查首页、静态资源、认证路由、`/health`、`/api/v1/ping`、未登录 `/api/v1/me`、404 与并发请求的响应头与日志一致性 | 本地真实 Node 进程 + `curl`                      |
| 查询演练                | 使用含新版/旧版（info 5xx）/非 JSON 行的混合样本验证 `jq` 命令；若接容器则核对 `docker logs` + `jq`                                                                                                                            | 本地终端（无真实生产部署）                       |

### 7. 新公共契约与待核对项标记

- **新增 `@oryxjs/core` 内部导出（workspace 级公共契约，非外部 HTTP 破坏性变更）**：详见 [`contracts/logging-and-http-trace.md`](contracts/logging-and-http-trace.md)（`resolveTraceId`、`normalizeHttpPath`、`getHttpAccessLevel`、`formatDurationMs`、`cloneResponseWithTraceId`、`safeErrorSummary`、`validateReleaseTag`、`CreateLoggerOptions.release`）。无新增外部 npm 依赖，无阻断项。
- **仍待实施/验收阶段实测核对**：
  - **PC-2**：实施 L2 后须在真实 `pnpm dev` 与 `pnpm build && NODE_ENV=production pnpm start` 下验证 `Symbol.for` + 请求头前传在 Vite SSR 与打包产物中的端到端一致性。
  - **PC-4**：实施 L1 时逐一复核 `packages/core/src/index.test.ts`、`workspace-and-agent-loader.test.ts`、`provider-service.test.ts`、`apps/web/src/server/email.test.ts` 断言兼容。

## Complexity Tracking

> 无宪章违例，无需填写豁免项。
