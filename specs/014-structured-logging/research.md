# Phase 0 Research: 应用结构化日志与 Web 请求排查（L1 + L2）

**Feature**: `specs/014-structured-logging` | **Date**: 2026-12-19

本调研全部基于仓库当前真实源码、构建产物与已安装依赖版本，无猜测性结论。

---

### R1: Vite 开发、生产 `srvx` 与 SSR 产物的 `AsyncLocalStorage` 共享

- **实测发现**：检查现有构建产物 `apps/web/dist/server/assets/auth-BvXwpN6U.js:1298`，发现 Vite/Rolldown 已将 `packages/core/dist/context/request-context.js` 内联进 SSR 产物并创建了独立的 `new AsyncLocalStorage()`；而 `apps/web/server/start.mjs` 直接从 Node ESM 解析 `/app/packages/core/dist/index.js`。若只依赖模块级单例，生产入口与 SSR/API 路由不会共享同一上下文。
- **Decision**：采用三层保障：
  1. 在 `packages/core/src/context/request-context.ts` 使用 `globalThis[Symbol.for("oryxjs.core.requestContextStorage")]` 复用同进程单一 `AsyncLocalStorage` 实例（复用 `packages/storage/src/db.ts:17` 的既有模式）；
  2. 外层 HTTP 入口（`start.mjs` 与 `vite.config.ts`）选定 `traceId` 后显式写入下游可见的 `x-trace-id` 请求头；
  3. `withApiHandler`（`apps/web/src/server/http.ts`）优先读取 `getTraceId()`，缺失时再从已校验的 `x-trace-id` 请求头恢复，且**不再**重复记录访问事件。
- **Rationale**：即使开发 HMR 重载或生产打包重复内联模块，上下文依然不断链；请求头前传同时保证独立单测调用处理器时行为一致。`AsyncLocalStorage` 本身按异步执行链隔离，共享实例不会导致并发请求串号。
- **Alternatives considered**：
  - _仅在 `vite.config.ts` 配置 `ssr.external: ["@oryxjs/core"]`_：可减少产物体积，但在 `vite dev` / 测试 / 不同打包配置下容易受外部化策略影响；可作为后续优化补充，不作为唯一可靠性保证。
  - _仅靠请求头传递，不用 `AsyncLocalStorage`_：无法让深层无 `request` 参数的业务模块日志自动携带 `traceId`。

---

### R2: `srvx@1.0.8` 生产中间件生命周期与 `finish`/`close` 去重

- **实测发现**：查阅 `apps/web/node_modules/srvx/dist/_chunks/types.d.mts` 与 `adapters/node.mjs`（lines 400–430, 1142）：
  - 中间件签名为 `(request, next) => Response | Promise<Response>`；
  - `srvx/node` 暴露 `request.runtime.node`（含原生 Node `req` 与 `res`）；
  - `request.headers` 包装自 `NodeRequestHeaders`，底层关联原生 `req`。
- **Decision**：在 `apps/web/server/http-logging.mjs` 中提供 `createSrvxRequestLogger({ logger })`：
  - 若存在 `request.runtime?.node?.res`，尽早调用 `res.setHeader("x-trace-id", traceId)`（前提 `!res.headersSent && !res.writableEnded`），并用闭包布尔标记 `completed` 监听 `res.once("finish")`（记 `http_request`）和 `res.once("close")`（若未 `completed` 则记 `http_request_failed`，`reason: "aborted"`）；
  - 在 `catch (error)` 中若未 `completed` 则记 `http_request_failed`（`reason: "exception"`），随后原样 `throw error`；
  - 同时调用 `cloneResponseWithTraceId` 为返回的 Web `Response` 补写 `x-trace-id`；
  - 若无底层 `res`（如合成单元测或非 Node 运行时），以 `next()` 返回 `Response` 或抛错为界，仍经同一 `completed` 标记去重。
- **Rationale**：真实响应写完耗时覆盖流式传输，提前断开与异常严格互斥且仅记一条访问结果，符合 [设计 §5](../../docs/structured-logging-design.md#5-请求链路并发与失败处理) 与 FR-012。
- **Alternatives considered**：
  - _复用 `srvx/log` 自带的 `loggerMiddleware`_：其仅打印非结构化彩色文本到 `stdout`，不支持 `traceId`、Pino 脱敏、路径归一化、`finish`/`close` 去重或 `api_error` 分级。
  - _仅在 `await next()` 后记录（旧版 `start.mjs` 做法）_：丢失 `catch` 异常时的 `traceId`，且无法区分流式传输完成与客户端提前中断。

---

### R3: `vite@8.3.8` 开发入口中间件挂载与 HMR 排除

- **实测发现**：当前 `apps/web/vite.config.ts` 无任何 HTTP 访问日志中间件，开发终端无法验证 `x-trace-id` 与访问事件。
- **Decision**：在 `vite.config.ts` 添加自定义插件，于 `configureServer(server)` 内直接调用 `server.middlewares.use(createNodeRequestLogger({ logger }))`（位于 Vite 静态与 SSR 中间件之前）。
  - WebSocket upgrade（HMR）不走 Connect HTTP 中间件，天然不计入 HTTP 访问事件。
  - 对于开发模式下可能出现的 HTTP 内部路径（如 `/@fs/...`、`/@vite/...`、`/__vite_ping`、`/src/...`），统一经 `normalizeHttpPath` 归并，**禁止**把宿主机绝对路径记录进 `path`。
  - 复用 `apps/web/server/http-logging.mjs`，避免开发/生产规则漂移。
- **Rationale**：确保开发者在 `pnpm dev` 中即可按同一契约复核页面、静态资源、认证与 API 关联 ID。
- **Alternatives considered**：
  - _在 `configureServer` 返回的后置回调里挂载_：会晚于 Vite 静态资源与 SSR 拦截，遗漏大部分请求。
  - _把中间件写进 `apps/web/src/` 应用路由层_：无法覆盖静态资源和未匹配路由（404）。

---

### R4: 只读重定向响应与多条 `Set-Cookie` 保留

- **实测发现**：Fetch API 中 `Response.redirect()` 或 Better Auth 返回的部分 `Response` 具有不可变 `headers`（调用 `response.headers.set(...)` 会抛 `TypeError: Headers are immutable`）；而直接用 `Object.fromEntries(response.headers)` 会合并/丢失多条 `Set-Cookie`。
- **Decision**：实现 `cloneResponseWithTraceId(response, traceId)`：
  - 若已有完全相同的 `x-trace-id` 头，直接原样返回 `response`；
  - 否则尝试 `response.headers.set("x-trace-id", traceId)`；若抛 `TypeError`（只读头），构建 `new Headers(response.headers)`，通过标准 `response.headers.getSetCookie()` 核对确保所有 `Set-Cookie` 逐条保留（先 `delete("set-cookie")` 再 `append` 以防实现差异合并），设置 `x-trace-id`，对无响应体状态码（`101` / `204` / `205` / `304`）显式传 `null` 作为 body，其余状态码传入 `response.body`，并返回 `new Response(body, { status: response.status, statusText: response.statusText, headers })`；**绝不**调用 `response.text()` / `response.arrayBuffer()` / `response.clone()`。
- **Rationale**：Node.js >=22.13 原生支持 `Headers.prototype.getSetCookie()`；完整保留 `Location`、多条 `Set-Cookie` 与原始流，零缓冲开销。
- **Alternatives considered**：
  - _只依赖 `res.setHeader` 不修改 `Response`_：无法覆盖无 `res` 场景或单测直接检查返回 `Response.headers.get("x-trace-id")` 的用例。

---

### R5: `pino@10.4.0` + `pino-pretty@13.2.0` 输出前统一脱敏

- **实测发现**：现仓 `packages/core/src/logger/logger.ts` 仅配置了 10 条固定 `redact.paths`，不能覆盖任意深度嵌套、数组、键名大小写/分隔符变体、子 logger 绑定、消息插值与原始 `Error`。现有 `redactAuditPayload`（`redact-audit-payload.ts`）对 `token` 匹配过宽，会把 `totalTokens` 计数误脱敏成 `"[REDACTED]"`。
- **Decision**：新增 `packages/core/src/logger/sanitize-log.ts`：
  - 在 `createLogger` 中通过薄包装层（覆盖 `fatal`/`error`/`warn`/`info`/`debug`/`trace` 与 `child`）在进入 Pino 前统一执行：受保护公共字段锁定 → 非变异递归键名归一化脱敏（含合法计数白名单）→ 字符串 `redactAuditText` 脱敏后再截断 → `Error` 安全摘要 → 消息与插值参数脱敏 → 自故障 `try/catch` 降级；
  - 保留 Pino `redact.paths` 作为底层兜底；
  - 无论 `pretty: true`（`pino-pretty`）、生产 JSON 还是自定义 `destination`，都在进入 transport/stream 之前完成脱敏。
- **Rationale**：避免 Pino transport（worker 线程）绕过钩子或对循环引用序列化崩溃；复用既有 `redactAuditText` / `redactSensitiveText` 且不破坏审计表 `redactAuditPayload` 语义。
- **Alternatives considered**：
  - _扩展 `pino.redact.paths` 通配符_：无法覆盖任意深度、混合大小写、消息插值、子绑定与 `Error` 文本，也无法对 `totalTokens` 做语义放行。
  - _引入外部脱敏库或重写日志框架_：违反“不新增依赖”约束。

---

### R6: 开发魔法链接预览与普通日志彻底隔离（PC-1 Option A）

- **实测发现**：`apps/web/src/server/email.ts:83` 存在 `env.NODE_ENV ?? "development"` 默认回退，且第 89 行经普通 `webLogger.info({ to, url }, "magic_link_dev_preview")` 输出了邮箱和完整登录链接。
- **Decision**：
  - 移除 `?? "development"` 回退，缺失 `NODE_ENV` 时严格按非开发处理并抛出 `OryxError`；
  - 仅在 `nodeEnv === "development"` 且 `parseSmtpConfig(env) === null` 时，使用模块内私有 `createDevMagicLinkPreviewLogger()`（因 `apps/web/package.json` 未直接声明 `pino`，使用受控 `process.stdout.write(JSON.stringify(...) + "\n")` 保持零新增依赖且不调用 `console.log`，不暴露给普通业务）输出 `{ time, level: 30, name: "oryxjs-web", module: "auth", event: "magic_link_dev_preview", url, msg: "magic_link_dev_preview" }`，**省略邮箱 `to`**；
  - 普通 `createLogger` 不设置任何基于事件名的脱敏白名单，传入 `event: "magic_link_dev_preview"` 仍全量脱敏 URL。
- **Rationale**：落实 2026-12-19 Clarify Option A，既保留显式开发本地登录体验，又堵死环境缺失与普通日志绕过两个泄漏口。
- **Alternatives considered**：见 `spec.md` Clarifications 记录（Option B 改变开发登录体验，Option C 违背 G3 脱敏原则）。

---

### R7: 现有日志调用点与测试断言兼容性

- **实测发现**：
  - `packages/core/src/index.test.ts`：校验 `traceId` 注入、`apiKey: "[REDACTED]"`、`msg === "smoke log entry"` → 完全兼容。
  - `packages/core/src/workspace/workspace-and-agent-loader.test.ts:206-216`：传入 `{ error: vi.fn() }`，只断言 `toHaveBeenCalledTimes(7)` 与不含 `SECRET` → 补齐 `module`/`event` 且省略 `agentDir` 绝对路径后兼容。
  - `packages/provider/src/provider-service.test.ts:113,189`：只断言不含 `secret` 与 `toHaveBeenCalledTimes(1)` → 补齐 `module`/`event` 后兼容。
  - `apps/web/src/server/email.test.ts:69-72`：**当前精确断言 `{ to: "dev@example.com", url: ... }`** → 必须随 Option A 同步更新为不含 `to`，并补充缺失 `NODE_ENV` 抛错用例。
  - `apps/web/src/routes/api/v1/-me.test.ts`：校验 `401`/`200` 与 `x-trace-id` → 完全兼容，可扩展非法/回退 ID 用例。
- **Decision**：调用点全部保留原 `msg` 文本与现有最小 `Pick<Logger, ...>` 注入签名，最小化破坏面；仅更新 `email.test.ts` 以匹配已确认的 FR-007 安全收紧。

---

### R8: `release` 字段预留与 L4 解耦

- **实测发现**：`.github/workflows/deploy.yml` 当前未向容器注入镜像版本标签作为日志 `release`。
- **Decision**：`CreateLoggerOptions` 增加可选 `release?: string`；仅通过 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` 校验的值写入每条日志并锁定为受保护字段，未提供或非法时直接省略。本批不修改 `deploy.yml` 或 `Dockerfile`。
- **Rationale**：为 L4（Web 发布与轮转）预留稳定契约，避免 L4 再次改动 `@oryxjs/core` 接口。
