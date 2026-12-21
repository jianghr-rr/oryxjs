# Feature Specification: 应用结构化日志与 Web 请求排查（L1 + L2）

**Feature Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支）  
**Feature Dir**: `specs/014-structured-logging`  
**Created**: 2026-12-19  
**Status**: Draft · 已完成 Plan / Tasks / Analyze，待进入 Implement  
**Input**: [docs/structured-logging-design.md](../../docs/structured-logging-design.md) §1–10 及 §11 的 L1、L2；认证预览兼容性参照 [specs/005-web-auth-linear-ui/spec.md](../005-web-auth-linear-ui/spec.md) FR-005。

**上游约束与链接引用（单一事实来源，不在此复制整份设计）**：

- 项目宪章：[`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)（v2.0.0 — 原则 I、III、IV、V、VI、VII 及技术栈约束）
- 持久化 ADR：[`docs/adr/0001-postgresql-prisma7-persistence.md`](../../docs/adr/0001-postgresql-prisma7-persistence.md)（无数据库表结构或迁移变更）
- 主设计稿：[`docs/structured-logging-design.md`](../../docs/structured-logging-design.md)
  - 目标与边界：§1（G1–G4）、§2（职责与边界）、§3（现仓缺口）
  - 字段与事件契约：§4（§4.1 公共字段、§4.2 事件清单与级别规则）
  - 请求链路、并发与失败处理：§5
  - 查询与排查步骤：§6（含 Docker/jq 示例及按需审计查询入口 §6.3）
  - 脱敏、异常与审计边界：§7
  - 决策记录与待决风险：§8、§9
  - 验收清单与落地顺序：§10、§11（仅本批 L1、L2）
- 兼容性参照：[`specs/005-web-auth-linear-ui/spec.md`](../005-web-auth-linear-ui/spec.md) FR-005（无 SMTP 开发环境魔法链接日志行为）

> **需求状态标注说明**：本规格核心需求均已确认（含 2026-12-19 澄清固化的 FR-007）；仅保留须在 Plan / 实施验收阶段核对的工程验证项（见「Pending Confirmations」PC-2–PC-4）。

## Clarifications

### Session 2026-12-19

- Q: 在完全未配置 SMTP 时，开发环境的无密码魔法链接预览日志应当如何处理？ (FR-007) → A: Option A — 仅当 `NODE_ENV` 显式等于 `"development"`（环境缺失不得视为开发）且完全未配置 SMTP 时，由邮件模块经专用本地 Pino 预览通道输出 `module=auth`、`event=magic_link_dev_preview` 的登录链接并省略 `to` 邮箱；普通日志记录器禁止凭同名事件绕过脱敏；同步调整 `email.ts`、`email.test.ts` 并注明对 `005` FR-005 的安全收紧。

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - 统一应用日志字段、强脱敏与 CLI 流分离（L1） (Priority: P1)

作为开发者与维护者，我希望所有应用日志具备稳定的事件名、模块名和受保护的公共字段，同时保留原有简短说明文本，并在最终输出前对嵌套对象、数组、子记录器绑定、消息插值和异常对象执行统一脱敏，且 CLI 的诊断日志与命令结果严格分流，使任何普通日志既便于自动化检索，又不会泄漏敏感凭据或破坏机器可读的 CLI 输出。

**Why this priority**: 公共字段与脱敏是全部后续阶段（L2 Web 排查、L3 Agent 运行日志、L4–L6 平台接入）的安全底线和契约前提。若源头存在敏感泄漏或字段漂移，上层关联与查询均不可靠。

**Independent Test**: 无需启动 Web 服务、数据库或外部网络，即可通过构造包含固定事件、深层嵌套凭据、数组、混合大小写键名、子记录器绑定、文本插值、异常对象与循环引用的测试样本，检查最终输出文本与输入对象不变性；并分别运行 CLI 命令校验标准输出与标准错误流是否彻底分离。

**Acceptance Scenarios**:

1. **Given** 应用模块发出符合契约的事件日志，**When** 在生产 JSON 模式下检查输出记录，**Then** 每条记录为单行 JSON，包含稳定的小写 `event`、`module`、`name`、`time`、`level` 与保留的 `msg`；存在合法上下文时携带 `traceId`；可选 `release` 字段在未提供或未通过校验时省略，业务附加字段不能覆盖 `traceId`、`release`、`event`、`module` 等受保护公共字段。
2. **Given** 业务调用传入深层嵌套对象、数组、混合大小写或分隔符的敏感键名、子记录器绑定字段、消息插值字符串或原始异常对象，**When** 经由普通日志记录器输出（无论开发美化、生产 JSON 还是自定义目标流），**Then** 最终输出中不出现测试敏感样本、原始异常堆栈/原文、数据库连接串或带参数的登录链接，同时合法计数（如 token 用量数值）保持原始数值类型，调用方原始对象不被原地修改。
3. **Given** 开发者执行 CLI 命令并开启诊断日志级别，**When** 命令产生结果与诊断事件，**Then** 命令结果仅输出到 `stdout` 且可独立解析（如 JSON 模式下直接解析成功），所有诊断日志仅输出到 `stderr`；存在不符合日志级别的事件时不影响 `stdout`。
4. **Given** 现有业务模块（工作区加载、引导文件检查、Provider 审计失败、MCP 不可用/关闭失败、工具重复注册）触发已有日志事件，**When** 查看输出，**Then** 保留原有可识别的 `msg` 兼容文本，并补齐稳定的 `event` 与 `module` 字段（事件清单见 [设计 §4.2](../../docs/structured-logging-design.md#42-事件清单)），不把绝对路径或完整调用载荷写入普通日志。

---

### User Story 2 - Web 双入口 HTTP 请求关联与唯一访问结果（L2） (Priority: P2)

作为开发者或运维人员，我希望无论通过本地开发入口还是生产运行入口访问页面、静态资源、认证端点、API 或健康端点，只需从响应头取得一个 `x-trace-id`，就能在同一环境的终端或容器日志中还原该请求的规范方法、归一化路径、状态码、耗时及关联业务诊断，且每次请求只计一条访问结果、并发请求互不串号。

**Why this priority**: 直接达成第一版交付核心目标（拿到一个 ID 就能查到同一次请求），覆盖开发与生产双入口并消除当前开发无访问日志、生产缺上下文、API 4xx 误报 error 以及异常/中断可能双记或丢 ID 的缺口。

**Independent Test**: 无需集中日志平台或真实 LLM，可在本地开发入口（Vite）与生产构建入口分别发起带合法/非法/重复请求头的页面、静态资源、认证、API（成功与未登录 401）、健康端点、404、模拟未处理异常与连接中断请求，核对响应头 `x-trace-id`、访问事件数量、分级、归一化路径及并发隔离性。

**Acceptance Scenarios**:

1. **Given** 入站请求携带合法 `x-trace-id`（或仅携带合法 `x-request-id`，或两者均无/非法），**When** 请求经过开发或生产 HTTP 入口，**Then** 系统按 `x-trace-id` → `x-request-id` → 新生成唯一标识的顺序选定关联 ID（规则见 [设计 §5](../../docs/structured-logging-design.md#5-请求链路并发与失败处理)），在进入业务处理前建立请求上下文，并在可写响应的 `x-trace-id` 响应头中返回同一个 ID；非法候选值被直接跳过，不回显、不写入日志、不影响业务状态码。
2. **Given** 请求访问首页、静态资源、认证通配路由、健康检查、API 成功或 API 401 拒绝，**When** 请求正常结束，**Then** 记录且仅记录一条访问结果事件 `http_request`（2xx/3xx 为 `info`，4xx 为 `warn`，5xx 为 `error`），并携带归一化 `path`（认证通配与静态资源、未知路径按 [设计 §7](../../docs/structured-logging-design.md#7-脱敏异常和审计边界) 归并，不含查询参数与片段）、`method`、`status`、`durationMs` 与同一 `traceId`；API 异常可另记一条诊断事件 `api_error`（4xx 为 `warn`，5xx 为 `error`，携带 `code`），与访问事件共享同一 `traceId` 但不重复计入请求量。
3. **Given** 请求触发未处理异常或客户端提前中断连接，**When** 响应结束或中止，**Then** 记录且仅记录一条 `http_request_failed` 事件（与 `http_request` 互斥，区分 `reason=exception` 与 `reason=aborted`；中断为 `warn`，未处理异常为 `error`），保留同一 `traceId` 与安全异常摘要；已发头或已断开的连接无法补写响应头时仍保留日志记录，不掩盖原异常或改变既有错误处理语义。
4. **Given** 请求触发认证重定向并携带多条 Cookie 设置头，**When** 入口补充 `x-trace-id` 响应头，**Then** 状态码、`Location`、所有 `Set-Cookie` 及原始响应流完整保留，不读取或损坏响应体。
5. **Given** 多个带不同（或无）关联 ID 的并发请求交错执行异步操作，**When** 全部请求完成，**Then** 每个响应头与对应访问日志、业务诊断日志中的 `traceId` 严格一致，无跨请求串号或状态污染。

---

### User Story 3 - 兼容查询与自助排查指引（L2） (Priority: P3)

作为排障人员，我希望获得一套可直接执行的文档与查询命令，能凭浏览器开发者工具、控制台探测界面或 curl 取得的 `x-trace-id` 在当前容器日志中定位该请求的状态、耗时与错误码，并能筛选近期错误与慢请求、兼容旧版日志格式与混杂的非 JSON 行，从而无需额外平台即可自助完成排障。

**Why this priority**: 交付可操作、可复核的自助排查闭环（G4），让新旧版本过渡期与第三方诊断行混杂时仍能可靠筛选。

**Independent Test**: 准备同时包含新版结构化日志、旧版日志（缺少 `event`/`module` 且 5xx 为 `info` 级别）以及非 JSON 诊断行的混合日志样本，按文档提供的查询命令执行筛选，核对命中结果与去重计数；并在隔离运行的生产入口执行一次真实请求（含未登录 `me` 的 401 排查）复核端到端步骤。

**Acceptance Scenarios**:

1. **Given** 日志流中混有新版事件、旧版仅带 `msg` 的访问日志（含 `info` 级别 5xx）及第三方非 JSON 行，**When** 执行文档提供的兼容查询命令（按 `traceId`、按错误与 5xx、按慢请求、实时跟随访问事件），**Then** 查询不因非 JSON 行报错中断，能正确命中新旧两版记录，且仅以访问事件统计请求数，不把 `api_error` 重复计入。
2. **Given** 排障人员从浏览器响应头或控制台「接口探测」获取一次请求（如未登录访问 `/api/v1/me`）的 `x-trace-id`，**When** 按同步后的部署/排查文档执行筛选步骤，**Then** 可在不依赖集中日志平台的情况下查到该请求的 `status`、`durationMs` 及关联 `code`（若请求确实触发了 Agent 持久化调用，文档提供按 `traceId` 转向既有审计表查询的入口，见 [设计 §6.3](../../docs/structured-logging-design.md#63-仅当请求确实触发了-agent-调用)）。
3. **Given** 查询无匹配记录，**When** 排查人员对照文档提示检查，**Then** 文档明确列出常见原因（时间窗口、日志级别过滤、容器已替换、请求未到达应用如缓存命中或 Nginx 直接返回 403、以及误加额外时间戳前缀破坏 JSON 行结构）。

---

### Edge Cases

- **非法、超长、多值或疑似凭据的入站关联头**：去除首尾空白后不符合 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` 或呈现明显凭据特征/含控制字符的值必须跳过，不回显、不写日志，继续尝试次优候选或生成新 ID。
- **循环引用、超深对象、超长文本与序列化失败**：脱敏处理不得抛错阻断业务或修改调用方输入；须以固定占位符兜底，先脱敏再截断，绝不回退输出原始对象。
- **重复写入的结束信号**：底层响应同时触发多种结束/关闭事件或与异常处理重叠时，必须由单次完成标记去重，确保每个请求只输出一条访问事件。
- **只读响应与已发头响应**：重定向等只读响应通过副本保留完整头部与原始流；响应头已发送或连接已关闭时跳过写头，仅记录日志与安全摘要。
- **未经过应用的请求**：浏览器缓存命中、反向代理直接拒绝（如公网 `/metrics` 返回 403）、TLS 或协议解析阶段失败的连接以及 Vite HMR WebSocket 均不产生应用 HTTP 访问日志，文档须如实声明边界。
- **认证开发预览例外与环境缺失**：无 SMTP 时缺失 `NODE_ENV` **不得**被视作显式开发环境；非显式开发、生产、测试或 SMTP 配置不完整时均不得输出登录链接。专用本地预览通道仅在显式 `NODE_ENV=development` 下启用且省略邮箱 `to`，开发日志不得作为可分享的脱敏样本；普通日志记录器即使传入同名事件名也不能绕过脱敏。
- **日志输出自身故障**：日志写入或格式化异常不得改变原请求响应体、状态码、业务返回值或掩盖原始业务异常。
- **非 JSON 第三方诊断行**：例如数据库连接层的告警或错误输出可能为非 JSON 文本；应用日志契约仅约束经项目 logger 发出的记录，查询示例须容忍此类行。

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**（已确认 · L1）：普通应用日志在生产模式下**必须**每条输出单行 JSON，保留 Pino 既有数字 `level`、Unix 毫秒 `time`、`pid`、`hostname` 与进程 `name`（Web 为 `oryxjs-web`，其他入口沿用 `oryxjs`）；开发环境允许美化展示，但仍须经过同一脱敏策略。
- **FR-002**（已确认 · L1）：仓库内应用日志调用点**必须**输出稳定的小写固定 `event` 与 `module` 字段（清单见 [设计 §4.2](../../docs/structured-logging-design.md#42-事件清单)），严禁将用户输入、动态 ID 或错误文本拼入 `event`/`module`；**必须**保留既有固定 `msg` 文本以兼容历史查询。
- **FR-003**（已确认 · L1）：记录器**必须**保护公共保留字段（`traceId`、`release`、`event`、`module` 等）：业务附加字段不得覆盖上下文中的 `traceId` 或受控保留字段；无请求上下文事件（如启动/关闭）省略 `traceId` 而非输出空串。
- **FR-004**（已确认 · L1）：日志契约**必须**预留可选 `release` 字段（仅接受通过校验的镜像标签格式），缺失或非法时省略，业务调用点不可覆盖；实际由部署流程注入属于 L4，本批不改造发布流水线。
- **FR-005**（已确认 · L1）：普通日志**必须**采用“先选字段，再脱敏”策略，在最终输出前（含生产 JSON、开发美化与自定义 destination）覆盖普通对象、任意深度嵌套对象、数组、子记录器绑定、消息插值文本与异常对象：
  - 按大小写与分隔符归一化后的字段语义遮盖密码、各类凭据 token、API key、secret、Authorization、Cookie / Set-Cookie、Webhook、数据库连接串等为 `[REDACTED]`，同时保留合法计数（如 `totalTokens`）为原数值；
  - 异常仅输出安全类型、已知错误码与受控摘要，默认不输出原始 `message`、`stack`、`cause`、请求配置或 SQL；
  - 不自动注入 `userId`、邮箱、原始 `sessionId`、工作区绝对路径或 `profile`；
  - 不修改调用方对象；对循环引用、超深对象、超长文本与序列化失败使用固定占位符，先脱敏再截断。
- **FR-006**（已确认 · L1）：CLI **必须**保持诊断日志仅写入 `stderr`、命令结果仅写入 `stdout`，确保在开启 `LOG_LEVEL=info` 等级别时 `stdout` 的机器可读输出（如 JSON）不受日志污染；沿用既有 `LOG_LEVEL` 校验回退机制（CLI 默认 `warn`，其他入口默认 `info`）。
- **FR-007**（已确认 · L1，收紧 `005` FR-005）：针对 [`specs/005-web-auth-linear-ui/spec.md`](../005-web-auth-linear-ui/spec.md) FR-005 的无 SMTP 开发登录链接预览，**必须**采用专用隔离方案：仅在**显式** `NODE_ENV === "development"`（环境缺失不得视为开发）且完全未配置 SMTP 时，由邮件模块通过**专用本地 Pino 预览通道**输出 `module=auth`、`event=magic_link_dev_preview` 的可用链接并**省略邮箱字段 `to`**；普通日志记录器禁止通过传入同名事件名绕过脱敏。非显式开发、生产、测试或 SMTP 配置不完整时均不得输出登录链接。实施时须同步调整 `email.ts`、`email.test.ts` 并标注对 `005` FR-005 的安全收紧（开发日志不可作为可分享的脱敏样本）。
- **FR-008**（已确认 · L2）：Web **必须**同时接入开发入口（Vite HTTP 中间件链前端）与生产入口（静态资源中间件之前），共享同一套关联 ID 选择、路径归一化与访问事件规则，覆盖页面、静态资源、认证通配路由、API、健康端点与错误处理，且不将 Vite HMR WebSocket 计为 HTTP 访问事件。
- **FR-009**（已确认 · L2）：HTTP 入口**必须**按 `x-trace-id` → `x-request-id` → 服务端生成 UUID 的优先级确定关联 ID；入站值去首尾空白并校验符合 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`（拒绝多值、控制字符及明显凭据格式），非法候选跳过且不回显。选定 ID 仅用于关联，不得用作身份、权限或幂等凭证。
- **FR-010**（已确认 · L2）：HTTP 入口**必须**在进入下游处理器前建立请求异步上下文并将选定 ID 传递给应用请求，确保开发 SSR、生产 SSR、API 处理器及认证路由复用同一关联 ID；若打包/开发模块隔离导致上下文未能自动共享，须在 SSR 边界按同一选定 ID 恢复上下文且**不得**重复记录访问事件。
- **FR-011**（已确认 · L2）：所有可写响应**必须**在 `x-trace-id` 响应头返回与日志一致的关联 ID；遇到只读重定向响应时，**必须**通过可写响应头副本完整保留状态码、`Location`、所有 `Set-Cookie` 与原始响应流，不读取响应体。已发头或已断开的连接跳过补写头，不影响既有响应体、API 错误信封、认证行为与缓存语义。
- **FR-012**（已确认 · L2）：每次进入 HTTP 入口的请求**必须**由单次完成标记去重，最终记录且仅记录一条互斥的访问结果事件：
  - 正常获得 HTTP 响应（含 3xx/4xx/5xx）记 `http_request`：2xx/3xx 为 `info`（30），4xx 为 `warn`（40），5xx 为 `error`（50）；
  - 未处理异常或客户端提前中断记 `http_request_failed`：区分 `reason=aborted`（`warn`）与 `reason=exception`（`error`）；
  - `durationMs` 使用单调时钟计算、非负、最多两位小数；访问事件为请求统计唯一来源。
- **FR-013**（已确认 · L2）：HTTP 访问事件中的 `path` **必须**使用归一化路径或路径模板，**严禁**记录 query、fragment、请求体、原始请求头、Referer、客户端 IP 或完整 URL：已知路径（如 `/api/v1/me`、`/api/v1/ping`、`/health`）原样保留，认证通配路径归并为 `/api/auth/*`，静态资源归并为 `/assets/*`，未知路径归并为 `<unmatched>`。
- **FR-014**（已确认 · L2）：API 异常处理**必须**复用外层请求上下文（独立调用处理器时按 FR-009 创建），保留既有错误响应信封，并记录 `module=api`、`event=api_error` 的诊断日志（含 `status`、`code`；4xx 为 `warn`，5xx 为 `error`），不得把 HTTP 状态码写入 `code`，也不计入请求量。
- **FR-015**（已确认 · L2）：**必须**同步更新仓库内的查询与排查文档（指向或整合 [设计 §6](../../docs/structured-logging-design.md#6-查看和查询日志)），提供可执行的本地开发终端查看说明、CLI 输出分离命令、Docker + `jq` 查询示例（按 ID 查请求、近期错误/5xx、慢请求、实时跟随访问事件），明确兼容旧版（`event // .msg`）、容忍非 JSON 行及无命中排查指引，并保留按需查既有审计表的入口链接。
- **FR-016**（已确认 · L1/L2）：日志相关改造**必须**保持应用依赖 `@oryxjs/core` 的单向架构，沿用现有 Node.js、Zod、Pino 与 `AsyncLocalStorage`，不新增运行时依赖、不新增工具、不改变 Sandbox 授权与拦截顺序、不改变既有 LLM/工具审计入库契约与数据库结构。

### Key Entities

- **StructuredLogEvent（结构化日志事件）**：单条应用日志记录，含基础元数据（时间、数字级别、进程名）、稳定分类（`module`、`event`、保留的 `msg`）、可选关联与版本字段（`traceId`、`release`）及受控事件负载。
- **TraceIdCandidate（关联标识候选）**：来自 `x-trace-id`、`x-request-id` 或服务端生成的关联字符串；仅通过格式与安全校验的候选生效。
- **AccessOutcomeEvent（访问结果事件）**：每个 HTTP 请求唯一产生的终态记录（`http_request` 或 `http_request_failed`），承载 `method`、归一化 `path`、`status`（如有）、`durationMs` 及失败原因分类（`exception` / `aborted`）。
- **DiagnosticEvent（诊断事件）**：非请求计数类的业务/框架事件（如 `api_error`、`server_*`、`agent_load_failed`、`bootstrap_file_missing`、`llm_audit_write_failed`、`mcp_server_unavailable`、`tool_duplicate_ignored` 等），可与访问事件共享同一 `traceId`。

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**（脱敏完整性）：针对预设敏感样本集合（覆盖深层嵌套对象、数组、大小写与分隔符变体、子记录器绑定、消息插值、异常原文、连接串及登录链接），最终普通日志输出中的敏感样本泄漏率为 **0%**；合法数值计数保持原数值类型的比例为 **100%**；调用方原始对象被修改的次数为 **0**。
- **SC-002**（流分离可靠性）：在开启诊断日志级别下执行 CLI 命令，标准输出可被独立完整解析的成功率为 **100%**，混入 `stdout` 的诊断日志行数为 **0**。
- **SC-003**（关联覆盖与一致性）：在开发入口与生产入口分别针对页面、静态资源、认证、健康端点、成功 API、未登录 API、404、未处理异常和提前中断发起的测试请求中，**100%** 的可写响应返回与日志完全一致的 `x-trace-id`，**0** 起并发请求发生 ID 串号，**100%** 的异常/中断路径与正常访问互斥且每请求访问事件计数严格等于 **1**。
- **SC-004**（归一化与诊断分级）：**100%** 的访问日志不含查询参数、片段或原始凭据，未知路径与认证通配路径全部按规则归并；预期 401 等 4xx 响应不再被误标为 `error` 级别，而 5xx 与未处理异常 **100%** 标记为 `error` 级别。
- **SC-005**（兼容查询可用性）：使用包含新版事件、旧版日志（含 `info` 级 5xx）及非 JSON 行的混合样本运行文档中的筛选命令，命令零解析崩溃且命中准确率达 **100%**；排查人员可依据响应头中的单一 `x-trace-id` 在 **1 分钟内**定位单次请求的状态、耗时与可用错误码。
- **SC-006**（工程门禁与范围洁净）：全仓离线检查门禁与构建 100% 通过（无跳过断言、无新增裸 `console.*`、无未授权依赖变更），且本地自动化验证与真实双入口/容器查询复核结果分别留档；Agent 运行事件（L3）、发布流水线（L4）与集中采集平台（L5/L6）变更数为 **0**。

---

## Non-Goals (Out of Scope)

以下内容明确不属于本批（L1 + L2）范围：

- **L3 Agent 运行日志**：不新增 `runId`、`llmCallId`、`toolIndex`、运行终态及模型/工具/会话生命周期事件，不调整 `AgentService` 建立上下文的时机（见 [`docs/agent-runtime-logging-design.md`](../../docs/agent-runtime-logging-design.md)）。
- **L4 发布流程与容器轮转**：不修改 `.github/workflows/deploy.yml`、不注入生产 `release` 镜像标签、不调整 Docker 日志驱动/大小轮转或生产优雅停机等待时间。
- **L5 / L6 集中日志平台**：不新增 `deploy/observability/`、Grafana、Loki、Alloy、跨发布留存、容量监控或告警规则（见 [`docs/logging-platform-design.md`](../../docs/logging-platform-design.md)）。
- **其他非本期项**：浏览器端异常上报、Web 日志管理页面、分布式追踪、Prometheus 指标改造、新增审计表或数据库迁移、新增通用日志框架或外部云服务依赖。

---

## Assumptions & Prerequisites (前置依赖与假设)

### 前置依赖

- 仓库现有依赖与能力已就绪：Node.js >= 22.13（ESM）、`pino` / `pino-pretty`、`zod`、`AsyncLocalStorage`、`srvx`、现有脱敏函数（`redactSensitiveText`、`redactAuditText`）及两张既有审计表（`llm_calls` / `tool_invocations`，含 `trace_id` 索引）。
- 无需安装新依赖、无需修改 `allowBuilds`、无需执行数据库迁移或变更反向代理配置（宝塔 Nginx 模板已透传 `X-Request-ID`）。
- 后续实施按 L1 → L2 顺序推进：L2 依赖 L1 先完成公共字段、保留字段与脱敏策略。

### 默认假设

- 生产环境部署继续使用单容器 Docker 日志作为本地查询来源，本批不承诺容器替换后的旧日志恢复。
- 查询命令假设排障主机或本地终端已安装 `jq`（已在设计 §6 说明）。
- 现有 `packages/storage` 的数据库连接层在非 `quiet` 模式下可能输出非 JSON 诊断文本，本批不强行重写第三方库输出。
- 既有 `apps/web/src/lib/console-api.ts` 已读取 `x-trace-id` 响应头，本批保持其接口契约不变。

---

## Pending Confirmations (待确认项)

以下事项来自 [设计 §7 与 §9](../../docs/structured-logging-design.md#9-待决问题与实施风险)，在进入实现前须明确决策或实测收敛：

| 编号 | 事项                                                                                                                                | 当前状态                                            | 选项与影响                                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PC-1 | **开发登录链接预览（`magic_link_dev_preview`）策略**（涉及 [005 FR-005](../005-web-auth-linear-ui/spec.md) 及现有 `email.test.ts`） | **已确认（2026-12-19，Option A）**                  | 保留无 SMTP 开发预览，但改为专用本地 Pino 预览通道、仅限显式 `NODE_ENV === "development"`（环境缺失不算开发）、省略邮箱 `to`；普通日志记录器禁止凭同名事件绕过脱敏。需在实现时同步更新 `email.ts`、`email.test.ts` 并注明对 `005` FR-005 的安全收紧。 |
| PC-2 | **Vite SSR 与生产打包产物的 `AsyncLocalStorage` 上下文共享与头透传**                                                                | 待实施/验收阶段实测（阻塞 G1 验收，不阻塞 Specify） | 若开发或生产构建存在模块隔离导致上下文断裂，需按 FR-010 在 SSR 边界恢复上下文且保证访问事件仅记一次；重定向响应头（`Location`、多条 `Set-Cookie`）须经真实双入口核验。                                                                                |
| PC-3 | **历史查询与 4xx/5xx 级别统计过渡**                                                                                                 | 设计建议已给出                                      | 旧版日志中 5xx 可能为 `info`、缺少 `event`/`module`；上线前过渡期统一使用文档 §6 的 `event // .msg` 兼容查询，按 `error` 行数统计请求量的旧口径须同步切换为只统计访问事件。                                                                           |
| PC-4 | **现有调用点测试断言兼容性**                                                                                                        | **已核对（2026-12-19，见 `research.md` R7）**       | 统一补齐 `event`/`module` 及收紧异常摘要后，`index.test.ts`、`workspace-and-agent-loader.test.ts`、`provider-service.test.ts` 断言保持兼容；仅 `apps/web/src/server/email.test.ts` 随 `PC-1` Option A 同步更新（无 `to`、缺失 `NODE_ENV` 抛错）。     |
