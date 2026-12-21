# 应用结构化日志设计

> 2026-12-19 · 设计稿，未实施、未验证。范围来自本次需求：全站 traceId、统一字段、脱敏、查询文档。
> 约束：[宪章 v2.0.0](../.specify/memory/constitution.md) · [持久化 ADR](adr/0001-postgresql-prisma7-persistence.md) · [控制台探测规格](../specs/003-web-console-shell/spec.md) · [认证规格](../specs/005-web-auth-linear-ui/spec.md)

**实施入口**：[三份日志设计的落地顺序](#11-日志落地顺序)。§1–10 定义应用日志，§11 统一安排 Web、Agent 和日志平台的交付与验收。

## 1. 目标与边界

运维人员拿到一个失败请求的响应头 `x-trace-id`，就能在当前容器查到这次请求的路径、状态、耗时和关联错误。开发者在本地复现时使用相同字段。统计请求次数只数访问事件，避免把同一故障的业务日志重复计入。

| 目标 | 可观察的结果 |
| --- | --- |
| G1 全站关联 | 应用收到的每个 HTTP 请求确定一个 ID，进入处理器前生效；可写响应返回同一个 ID。 |
| G2 统一查询 | 应用日志有固定的事件名和模块名；请求、异常、启动、工具及 Provider 告警可用同一方式筛选。 |
| G3 脱敏 | 普通日志不包含请求内容、身份凭据、会话标识、原始异常或带参数的 URL。 |
| G4 自助排查 | 提供从浏览器或 curl 取 ID，到 Docker 筛选日志、按需查审计的完整步骤。 |

本期只处理服务端和 CLI 的应用日志。浏览器异常上报、日志管理页面、集中采集、跨发布留存、告警、分布式追踪与数据库迁移另行规划。浏览器缓存命中、Nginx 直接返回的响应（例如公网 `/metrics` 的 403）、TLS 或协议解析阶段拒绝的连接没有经过应用，不能承诺有应用日志。Vite 的 HMR WebSocket 不属于 HTTP 访问事件。

## 2. 模块职责与边界

| 模块 | 设计职责 |
| --- | --- |
| [@oryxjs/core](../packages/core/src/logger/logger.ts) | 复用 Pino、请求上下文和现有文本脱敏能力；集中处理公共字段、保留字段、异常摘要与最终输出。 |
| [Web 生产入口](../apps/web/server/start.mjs) / [开发入口](../apps/web/vite.config.ts) | 生产在静态资源中间件之前接入，开发在 Vite 的 HTTP 中间件链前端接入。共享 ID 选择、路径归一化和访问事件规则；各自适配响应生命周期。 |
| [Web API](../apps/web/src/server/http.ts) / [认证](../apps/web/src/routes/api/auth/$.ts) | 复用外层 ID；API 保留错误信封，认证保留 Better Auth 原生响应和 Cookie。 |
| [CLI](../apps/cli/src/cli-io.ts) / [Agent](../packages/core/src/agent/agent-service.ts) | 命令结果与日志分流；已有请求触发的 Agent 处理继承外层 ID，独立调用再创建。 |
| [Provider](../packages/provider/src/provider-service.ts) / [Tool](../packages/tool/src/mcp-client-service.ts) | 给已有告警和异常补事件字段；不把完整调用载荷复制进运行日志。 |
| [Storage](../packages/storage/prisma/schema.prisma) | 复用已有两张审计表的 `trace_id` 索引，无新增表或写入链路。 |

保持应用依赖 core 的方向。Web 的路由、Vite、srvx 与认证细节留在应用层。沿用现有 Node.js、Zod、Pino 和 AsyncLocalStorage，无需新增依赖、构建许可或通用日志框架。

## 3. 现状及缺口（源码核对）

- [createLogger](../packages/core/src/logger/logger.ts) 默认级别为 `info`，生产按行输出 JSON，开发默认使用 pino-pretty；CLI 默认 `warn`，日志写 stderr。当前只按指定路径遮盖五类顶层或下一层字段，不能覆盖任意深度、消息插值及异常文本。
- [请求上下文](../packages/core/src/context/request-context.ts) 已支持自动注入 traceId。[ping](../apps/web/src/routes/api/v1/ping.ts) 和 [me](../apps/web/src/routes/api/v1/me.ts) 使用 `withApiHandler`，目前接受任意非空 ID。生产访问日志只在响应成功返回后读取响应头，异常路径可能没有 ID。开发命令走 Vite，不经过生产启动器。
- [Nginx 模板](../deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl) 已覆盖写入 `X-Request-ID`，应用目前未读取。[控制台探测](../apps/web/src/lib/console-api.ts) 已读取 `x-trace-id`。两个头的用途和优先级需要明确。
- API 目前把所有映射异常都记为 error，访问日志对返回的 4xx、5xx 又都记为 info。按日志级别看故障会混入预期的未登录请求。其他模块也混用自然语言和事件名作为 `msg`。
- [AgentService](../packages/core/src/agent/agent-service.ts) 目前在获取会话后才建立上下文，未传 ID 时会新建；[会话 ID](../packages/core/src/agent/session-manager.ts) 含用户标识，不能直接作为普通日志字段。现有 Web 探测请求没有调用 Agent，不会产生模型审计。
- [Prisma 诊断](../packages/storage/src/db.ts) 可能直接写进进程输出。应用日志契约只约束项目通过 logger 发出的记录，查询须容忍第三方非 JSON 行。以下是拟议行为，非运行实测。

## 4. 日志字段与事件约定

### 4.1 公共字段

生产环境每条应用日志为一行 JSON，保留 Pino 数字级别、毫秒时间和现有字段名。开发环境可以美化展示。以下字段约束适用于仓库内的应用调用点；不要求现有外部调用方改写 Pino API。

| 字段 | 类型与含义 | 约束 |
| --- | --- | --- |
| `time`、`level`、`name` | Unix 毫秒、数字级别、进程日志名 | Logger 提供。Web 为 `oryxjs-web`，沿用默认名 `oryxjs` 的其他入口保持兼容。保留 Pino 的 pid、hostname。 |
| `event`、`module` | 稳定事件名、所属模块 | 必填，使用固定小写名称，禁止拼入用户输入、ID、错误文本。调用点提供，避免从 msg 猜测。 |
| `msg` | 简短说明 | 保留已有固定事件文本，允许其他说明演进。查询优先用 event。 |
| `traceId` | 当前上下文关联标识 | HTTP 和 Agent 处理期间必填；启动、关闭等无上下文事件省略，不填空字符串。 |
| `release` | 可选的镜像版本，如 `sha-a1b2c3d` | L1 预留字段，L4 由部署入口注入。仅接受校验通过的实际镜像标签；缺失时省略，业务调用点不可覆盖。 |
| `method`、`path` | HTTP 方法和归一化路径 | 访问事件必填。只使用路径模板或已知静态路由，规则见 §7。 |
| `status`、`durationMs` | HTTP 状态码、毫秒耗时 | 有实际响应时记录状态码；访问耗时使用单调时钟，非负、最多两位小数。未取得状态码时省略。 |
| `code`、`err` | 业务错误码、安全异常摘要 | 有值时输出。沿用 ApiResponse.code；不把 HTTP 状态码写入 code，不透传原始 Error。 |

事件名、模块名和字段组合在调用点以 TypeScript 字面量约束；外部头值用 Zod 校验。日志字段和 HTTP 响应体相互独立。无需为每次输出做整条 JSON 的二次解析。

### 4.2 事件清单

| module | event | 何时记录 |
| --- | --- | --- |
| http | `http_request` | 请求获得正常 HTTP 响应，包括 3xx、4xx、5xx。 |
| http | `http_request_failed` | 未处理异常或响应提前中断；与上一行互斥，区分 `reason=exception` 和 `reason=aborted`。 |
| api | `api_error` | API 异常映射，包含 status、code；属于诊断事件，不计请求量。 |
| server | `server_started`、`server_stopping`、`server_stopped`、`server_shutdown_timeout`、`server_shutdown_failed` | 沿用现有生命周期事件；保留端口、信号、超时等必要字段。 |
| workspace / agent | `agent_load_failed` / `bootstrap_file_missing` | 加载失败或引导文件缺失，省略绝对路径。 |
| provider | `llm_audit_write_failed` | 审计写入失败，不能误报为模型请求失败。 |
| tool | `tool_duplicate_ignored`、`mcp_server_unavailable`、`mcp_close_failed` | 工具注册冲突、MCP 不可用、关闭失败；保留安全名称与原因分类。 |

**级别与计数**：访问事件 2xx/3xx 记 info（30），4xx 或客户端中断记 warn（40），5xx 或未处理异常记 error（50）。API 的 4xx 诊断为 warn、5xx 为 error，保留错误码便于排查。把访问事件作为请求统计的唯一来源；按 error 行数统计会重复计算。受 `LOG_LEVEL` 过滤的事件不会输出。保留健康检查和静态资源的访问记录，可在查询时过滤。

示例：未登录访问 `/api/v1/me`，默认级别下可能看到两行，算一次请求。为便于阅读省略 pid、hostname。

```jsonl
{"time":1797638400123,"level":40,"name":"oryxjs-web","module":"api","event":"api_error","traceId":"demo-me-01","status":401,"code":"UNAUTHORIZED","msg":"Authentication required"}
{"time":1797638400124,"level":40,"name":"oryxjs-web","module":"http","event":"http_request","traceId":"demo-me-01","method":"GET","path":"/api/v1/me","status":401,"durationMs":4.27,"msg":"http_request"}
```

## 5. 请求链路、并发与失败处理

```mermaid
flowchart LR
    A[HTTP 入口] --> B[选择并校验 ID]
    B --> C[建立请求上下文]
    C --> D[静态资源 / SSR / 认证 / API]
    D --> E[业务日志附带 traceId]
    D --> F[响应头 x-trace-id]
    F --> G[完成或中断时记录一次访问事件]
    D -->|异常| G
```

1. **选 ID**：依次选取合法的 `x-trace-id`、`x-request-id`、服务端生成的 UUID。入站值去首尾空白，限定为 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`，拒绝多值、含控制字符或明显凭据格式的输入。非法候选直接跳过，不回显、不写日志、不影响业务状态。透传值仅用于关联，可能被客户端重复使用，不能用作身份、权限或幂等凭证。查询时同时限定时间窗口。
2. **建立上下文**：在入口进入 `runWithRequestContext`，再调用下游。把选定值传入应用请求头，避免开发 SSR 或打包后不同模块实例各自生成 ID。API 优先复用当前上下文；单独调用处理器时按同一规则创建。确保生产启动器和 SSR 使用同一份 core，若构建产物隔离，在 SSR 边界以已选 ID 恢复上下文，不能再记访问事件。
3. **继承与隔离**：Agent 优先继承当前 ID，无上下文时再使用合法显式 ID 或新 UUID。会话获取也在关联范围内；加载会话后补充 profile 和 userId，保持父 ID。Logger 以当前上下文为准，拒绝业务字段覆盖。异步任务不共用可变全局 ID，独立请求并发结束后互不污染。
4. **写响应**：尽早设置响应头。对于只读重定向响应，通过可写响应头副本保留状态、Location、所有 Set-Cookie 及原始流，不读取响应体。未处理异常沿用框架错误处理，已发头或已断开的连接无法补写响应头，仍保留 ID 和安全诊断。
5. **一次结束**：Node 响应使用 finish / close 信号并由同一个完成标记去重，捕获抛错时记录失败原因，避免 catch 和 finish 双记。结束回调显式捕获本次 ID。耗时从入口到响应写完或提前关闭，不代表浏览器往返时间；相比旧版在获得 Response 时计时，流式请求的数字可能增大。没有底层响应对象时以返回 Response 或抛错为界。沿用原请求的取消信号和超时策略。

## 6. 查看和查询日志

### 6.1 接口与输出

- **Web**：只扩展响应头覆盖面。保留现有 API 信封、认证响应、重定向、静态资源缓存和控制台探测界面。浏览器开发者工具 → Network → 选中请求 → Response Headers 中复制 `x-trace-id`；控制台「接口探测」也能查看 ping 请求的 ID。
- **本地**：`pnpm dev` 看开发终端。当前版本完整访问日志只在生产入口输出；按[部署文档](Deployment.md)准备环境，运行 `pnpm build` 后用 `NODE_ENV=production pnpm start` 查看。当前就可以从另一终端请求 `curl -i http://127.0.0.1:3000/api/v1/ping`。
- **CLI**：`LOG_LEVEL=info oryxjs status --json 2>cli.log` 只将诊断流写到文件（前提是已安装 CLI）；stdout 仍是命令结果。没有符合级别的事件时文件可能为空。
- **服务器**：部署工作流把 `ORYX_LOG_LEVEL` 写入运行时 `LOG_LEVEL`，默认 info。生产容器叫 `oryxjs`，服务器回环端口是 3020。Docker 命令查询当前容器可用的历史；[部署工作流](../.github/workflows/deploy.yml) 会删除并替换容器，本方案不提供旧容器日志恢复。

### 6.2 排查一条失败请求

以下命令在部署主机执行，筛选命令需要 jq。先确认容器有输出，再从一次请求拿到 ID。生产排障应使用实际响应 ID，示例值只用于手动演示。

```sh
docker logs --tail 100 -f oryxjs
```

另开终端，或按 Ctrl+C 停止跟随。未登录且认证配置正常时，示例会返回 401。仅显示状态行和关联头：

```sh
curl -sS -D - -o /dev/null -H 'x-trace-id: demo-me-01' http://127.0.0.1:3020/api/v1/me |
  grep -Ei '^(HTTP/|x-trace-id:)'

docker logs --since 15m oryxjs 2>&1 |
  jq -Rc --arg id 'demo-me-01' 'fromjson? | objects | select(.traceId == $id)'
```

按时间和 ID 找到记录后，先看访问行的 status、durationMs，再看同一 ID 的 code 和模块。旧版只有部分路由返回 ID。当前版本与拟议版本都可使用以下查询；`event // .msg` 兼容已有访问日志，旧版的 5xx 可能仍为 info。

```sh
# 最近一小时的错误与 HTTP 5xx（含诊断行）
docker logs --since 1h oryxjs 2>&1 |
  jq -Rc 'fromjson? | objects | select((.level // 0) >= 50 or (.status // 0) >= 500)'

# 最近一小时耗时至少 1 秒的访问，排除探活和静态资源
docker logs --since 1h oryxjs 2>&1 |
  jq -Rc 'fromjson? | objects |
    select((.event // .msg) == "http_request" or (.event // .msg) == "http_request_failed") |
    select((.durationMs // 0) >= 1000 and .path != "/health" and ((.path // "") | startswith("/assets/") | not)) |
    {time, traceId, method, path, status, durationMs}'

# 实时跟随访问事件
docker logs --tail 50 -f oryxjs 2>&1 |
  jq -Rc --unbuffered 'fromjson? | objects | select((.event // .msg) == "http_request" or (.event // .msg) == "http_request_failed")'
```

如果没有匹配，先检查时间范围、日志级别、容器是否已替换以及请求是否到达应用。不要给上述管道加 `docker logs -t`，额外时间前缀会让整行不再是 JSON。

### 6.3 仅当请求确实触发了 Agent 调用

在有读取权限的 PostgreSQL 客户端执行，绑定参数 `$1` 为实际 traceId。只查摘要，按时间还原模型与工具调用；CLI 的 `--ephemeral` 模式只写内存。

```sql
SELECT created_at, 'llm' AS kind, model AS target, success, duration_ms
FROM llm_calls WHERE trace_id = $1
UNION ALL
SELECT created_at, 'tool', tool_name, success, duration_ms
FROM tool_invocations WHERE trace_id = $1
ORDER BY created_at;
```

## 7. 脱敏、异常和审计边界

**先选字段，再脱敏。** 敏感值一旦拼进任意文本，通用正则无法保证识别。普通事件只组装清单内的字段，不接收整个 Request、Response、用户对象、配置对象、Prompt、工具参数或模型输出。

| 输入 | 输出规则 |
| --- | --- |
| 路径与 HTTP 元数据 | 仅保留规范方法和路径，不记录 query、fragment、请求体、原始请求头、Referer、IP 或完整 URL。已知路径如 `/api/v1/me` 原样保留；认证通配路径记 `/api/auth/*`，资源记 `/assets/*`，未知路径记 `<unmatched>`。动态段用模板，避免把路径中的凭据写入日志。 |
| 对象、数组、附加绑定 | 大小写及常见分隔符归一化后，递归遮盖密码、各类 token、API key、secret、Authorization、Cookie / Set-Cookie、Webhook、数据库连接串等字段。按字段语义匹配，保留合法计数如 totalTokens。敏感字段整体替换为 `[REDACTED]`。 |
| 消息与异常 | 采用固定 msg。最终插值文本及允许的字符串字段使用现有 [redactSensitiveText](../packages/core/src/logger/redact-sensitive-text.ts) 和 [redactAuditText](../packages/core/src/logger/redact-audit-payload.ts) 的适用规则。异常只提取安全类型、已知错误码和受控摘要；默认不输出原始 message、stack、cause、请求配置或 SQL。 |
| 标识 | 不自动注入 userId、邮箱、原始 sessionId、工作区路径或 profile；traceId 仅按 §5 规则处理。 |
| 异常输入 | 不修改调用方对象。对循环引用、超深对象、过长文本和序列化失败使用固定占位符；先脱敏再截断，不回退到原始对象。 |

在 Pino 输出前覆盖普通对象、子 logger 绑定、Error 和最终 msg，保留已有路径脱敏作为兜底；开发美化、生产 JSON、自定义 destination 都必须经过同一普通日志策略。不要直接复用审计对象的宽泛 token 匹配来处理计数。日志故障不得改变原请求返回值或掩盖原异常。

**审计边界**：继续由 [LLM 审计](../packages/storage/src/llm-call-audit-store.ts)和[工具审计](../packages/storage/src/tool-invocation-audit-store.ts)执行各自的入库脱敏和失败处理。运行日志不能替代审计；Sandbox 拒绝、实际耗时和 token 计数仍按现有契约记录。日志不新增文件、命令、HTTP 或通知工具，不改变 Sandbox 授权与拦截顺序。

**开发登录链接（建议维持现有规格，待评审）**：[认证规格 FR-005](../specs/005-web-auth-linear-ui/spec.md) 要求开发者在无 SMTP 时能取到链接；这与对所有 URL 一律脱敏存在冲突。建议仅 [email.ts](../apps/web/src/server/email.ts) 在显式 `NODE_ENV=development` 且完全未配 SMTP 时通过专用本地 Pino 预览输出可用链接（`module=auth`、`event=magic_link_dev_preview`），省略邮箱。普通 logger 不能靠传入同名事件绕过脱敏。环境缺失不能视为显式开发；生产、测试、配置不完整均不得输出链接。该例外需独立验证，开发日志不可当作可分享的脱敏样本。

## 8. 决策记录

| 编号 | 状态 | 结论与影响 |
| --- | --- | --- |
| Q1 | 用户确认 | 先设计应用内日志，覆盖 G1–G4。本轮仅交付文档。 |
| Q2 | 现有工程约束 | 保留 Pino、AsyncLocalStorage、API 响应信封、CLI 流分离及 PostgreSQL 审计，无需修改数据库、依赖或部署拓扑。 |
| Q3 | 设计建议 | 沿用已有 snake_case 事件名，增加 event、module，保留固定 msg。旧查询可渐进迁移；按级别统计的规则需同步调整，尤其是 401 和 5xx。 |
| Q4 | 设计建议 | 接受受限的上游 ID，优先兼容现有 x-trace-id，回退到代理 ID。仅在 API 内生成会遗漏资源和认证；只在 Nginx 生成无法覆盖本地直连。 |

## 9. 待决问题与实施风险

| 事项 | 是否阻塞 | 收敛方式 |
| --- | --- | --- |
| 开发预览是否保留 | 不阻塞设计；变更现有登录行为前需确认 | §7 推荐保留专用预览。若要求所有环境隐藏链接，需要同步修订认证规格 FR-005、邮件验收和本地 SMTP 指南。 |
| Vite SSR 与生产打包后的异步上下文是否共用，以及响应头能否完整透传 | 不阻塞设计，阻塞 G1 验收 | 分别检查真实开发和生产入口。若模块隔离，按 §5 恢复上下文，避免创建第二个 ID。 |
| 历史查询与级别统计 | 不阻塞设计 | 先使用 §6 的兼容查询，再发布事件字段。回退旧版时沿用兼容查询；不承诺旧版拥有新增字段、覆盖面和脱敏能力。 |

## 10. 应用日志验收清单

以下均为后续验收计划，本次没有运行测试或部署。

| 验收项 | 自动化验收（Vitest） | 真实环境复核 |
| --- | --- | --- |
| 1 · G2/G3 公共字段及脱敏 | 捕获真实 Pino 输出，检查事件、保留字段、深层对象与数组、混合大小写、绑定、插值、Error、循环引用；敏感样本不出现在最终文本，计数仍为数字，输入对象未改变。 | 本地对比开发美化和生产 JSON；确认 CLI 的 stdout 可被 JSON 解析，错误仅进 stderr。 |
| 2 · G1/G2 HTTP 链路 | 覆盖合法/非法/重复头、ID 优先级、并发隔离、API 独立调用、重定向、多 Cookie、异常和中断；默认级别下每次只有一条访问事件。 | 分别通过 Vite 和生产入口检查首页、静态资源、认证、探活、指标、404、ping、未登录 me 及 500。复核响应与访问日志 ID 相同，响应体和缓存语义不变。 |
| 3 · G1/G3 Agent 和业务模块 | Mock Provider 与工具验证父 ID 继承、独立调用生成 ID、审计关联及失败事件分类；确认不会记录原始会话 ID。 | 配置 PostgreSQL 后用真实持久化调用核对两张审计表；真实 LLM、MCP、邮件联调与 Mock 分开登记。 |
| 4 · G4 查询交付 | 用新旧日志样本核对筛选结果，特别是旧版 info 级 500、非 JSON 行和同 ID 多条诊断。 | 在部署文档增加 §6 入口，按示例查一次 401，再排查一条慢请求。记录容器、时间窗口和实际命中结果。 |

查询说明随对应功能交付。按[贡献规范](Contributing.md)记录 `pnpm verify` 与 `pnpm build` 结果；真实联调与离线检查分别记录。

## 11. 日志落地顺序

建议按 L1 到 L6 推进。**第一版交付到 L2**：拿到一次 Web 请求的响应 ID，就能在 Docker 查到同一次请求的状态、耗时及可用的错误码。第二版补齐 Agent 的 CLI 运行日志。第三版让生产 Web 日志可以跨发布查询。下表是实施计划，各阶段尚未执行。

| 阶段 | 前置 | 本次交付 | 通过条件 |
| --- | --- | --- | --- |
| L1 公共日志 | 现有 Pino 和请求上下文 | 在 core 落实 §4、§7 的公共字段、保留字段、脱敏及异常摘要，统一已有调用点。用一组脱敏样本贯穿后续各阶段。 | 检查最终输出，嵌套凭据、异常原文和登录链接不进入普通日志；CLI 结果仍可独立解析，旧查询兼容。 |
| L2 Web 请求排查 | L1 | 同时接入 Vite 和生产入口，处理 API、认证、页面和静态资源。随版本交付 §6 的 Docker 与 jq 查询。 | 按 §10 检查两个入口。未登录 me 的响应头、诊断行和唯一访问行 ID 一致；异常、中断不重复计数；并发请求不串号。 |
| L3 Agent 运行排查 | L1 | 按 [Agent 运行日志设计](agent-runtime-logging-design.md)先接入运行上下文与终态，再补模型、工具、审计写入和会话保存事件。交付 CLI 查询示例。 | 同一会话两次提问可按 runId 分开；能区分工具拒绝后继续回答、模型失败、审计失败和保存失败。独立 CLI 在 stderr 验收。 |
| L4 Web 发布与轮转 | L2 | 同步修改[生产发布](../.github/workflows/deploy.yml)和[手动回滚](Deployment.md)的日志参数：注入实际镜像版本、限制 Docker 日志大小、优雅停止并给日志写出留时间。检查发布失败时输出到 CI 的日志是否脱敏。 | 在隔离环境完成一次替换及回滚。新旧容器均能按版本识别，轮转后仍能读取近期日志。此时旧容器被删除前仍须单独保留所需记录。 |
| L5 日志平台演练 | L2 的脱敏样本；换容器演练需 L4 | 按[日志平台设计](logging-platform-design.md)准备独立 Compose、持久卷和受限的采集权限。先验证 Loki 写入和 Alloy 过滤，再用 Grafana Explore 查询。 | 只采目标 Web 容器。演练替换前先查到旧 ID，替换后新旧 ID 均可查；重启平台后历史仍在，停用平台时 Web 独立可用。 |
| L6 生产接入与留存复核 | L4、L5 通过；主机资源、端口和采集权限已核实 | 独立部署日志平台，从完成脱敏的新 Web 容器开始采集。提供按 ID、版本、错误和慢请求查询的入口，并更新部署手册。 | 首次接入核对 Docker 与 Grafana 的同一请求；下一次真实发布复核新旧 ID。按 24–72 小时增量校准容量，保留期届满后再核对过期清理。 |

### 11.1 依赖与交付边界

- **共享规则只定义一次**：本文负责公共字段和 traceId；Agent 文档负责 runId、调用标识和事件顺序；平台文档负责采集、留存及 LogQL。L4 的 `release` 取实际运行的镜像标签，回滚时使用目标旧版本。未注入时省略；保留在 JSON 正文，不建 Loki 流标签。
- **两条查询路径独立**：L1 之后 L2、L3 可以分别推进。当前 [CLI 装配](../apps/cli/src/runtime.ts)在独立进程里执行 Agent，首期 Alloy 只采生产 Web 容器。L3 不阻塞 Web 集中查询，不能用 Grafana 查不到 CLI 日志判定 L3 失败。
- **按阶段验收**：L1–L3 在本地和隔离环境验证；L4、L5 完成后再接生产。真实换版和到期清理尚未发生时，分别标记为待复核，不能用一次查询成功代替。

### 11.2 遇到问题时停在哪一步

| 情况 | 处理 |
| --- | --- |
| 普通日志出现敏感样本，或开发预览例外未隔离 | 停在 L1，修复输出源并复核最终日志。已有不合规日志不得回灌。 |
| 两个 Web 入口的 ID 不一致、重复输出，或 CLI 日志污染 stdout | 分别退回 L2 或 L3 修复，保留对应请求或运行的脱敏样本。 |
| 主机资源、Docker API 授权或容器筛选不满足条件 | 暂停生产接入，继续使用 L2 的 Docker 查询和 L3 的 CLI 查询。 |
| 上线后采集异常，或 Web 需要回滚到未通过脱敏验收的版本 | 先暂停受影响的采集，保留卷和读取位置。恢复前确认目标版本与补读范围均符合要求；记录可能缺失的时间段。 |
