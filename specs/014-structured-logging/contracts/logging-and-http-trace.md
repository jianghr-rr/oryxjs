# Contracts: 结构化日志、HTTP 关联与兼容查询（L1 + L2）

**Feature**: `specs/014-structured-logging` | **Date**: 2026-12-19

---

## 1. `@oryxjs/core` 新增/扩展内部契约（workspace 级，无破坏性变更）

所有新增导出统一自 `packages/core/src/index.ts` 暴露，供 `apps/web`、`apps/cli`、`packages/provider`、`packages/tool` 单向依赖。

```ts
// logger.ts（扩展选项）
export interface CreateLoggerOptions {
  readonly name?: string;
  readonly level?: string;
  readonly pretty?: boolean;
  readonly destination?: DestinationStream;
  /** Reserved for L4 deployment injection; validated before emission, omitted if missing/invalid. */
  readonly release?: string;
}

// sanitize-log.ts（新增）
export interface SafeErrorSummary {
  readonly type: string;
  readonly code?: string;
  readonly summary?: string;
}
export function validateReleaseTag(raw: string | undefined): string | undefined;
export function sanitizeLogValue(value: unknown): unknown;
export function sanitizeErrorSummary(error: unknown): SafeErrorSummary;

// http-trace.ts（新增）
export type HttpAccessLevel = "info" | "warn" | "error";
export function isValidTraceId(raw: string | undefined | null): raw is string;
export function resolveTraceId(
  headers: Headers | Readonly<Record<string, string | readonly string[] | undefined>>,
): string;
export function normalizeHttpPath(rawPath: string): string;
export function getHttpAccessLevel(status: number): HttpAccessLevel;
export function formatDurationMs(startedAt: number, endedAt?: number): number;
export function cloneResponseWithTraceId(response: Response, traceId: string): Response;
```

**向后兼容性**：既有 `createLogger(options)`、`Logger`、`runWithRequestContext`、`getTraceId` 签名全部保持兼容；`Pick<Logger, "warn">` / `Pick<Logger, "error">` / `Pick<Logger, "info">` 最小注入方无需改动。

---

## 2. HTTP 关联头与响应契约

| 项                   | 契约                                                                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 入站优先级           | `x-trace-id` → `x-request-id` → 新生成 UUID                                                                                                                           |
| 合法值校验           | `trim()` 后匹配 `/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/`，且拒绝明显凭据格式（如 `sk-`、`ghp_`、`gho_`、`Bearer`、`Basic`）与多值逗号拼接                                 |
| 非法候选处理         | 静默跳过，不回显、不写日志、不改变 HTTP 状态码                                                                                                                        |
| 出站响应头           | 所有可写响应返回 `x-trace-id: <选定 ID>`                                                                                                                              |
| 只读重定向/多 Cookie | 通过 `cloneResponseWithTraceId` 保留 `status`、`statusText`、`Location`、逐条 `Set-Cookie` 及原始 `body` 流（对 `101`/`204`/`205`/`304` 显式传 `null`），不读取响应体 |
| 已发头/断开连接      | 跳过补写响应头，仍保留对应访问/失败日志                                                                                                                               |
| 唯一访问事件         | 每请求仅记一条 `http_request` 或 `http_request_failed`（`reason`: `"aborted"` \| `"exception"`）                                                                      |
| API 业务诊断         | `withApiHandler` 异常时另记 `module="api"`, `event="api_error"`（4xx=`warn`, 5xx=`error`, 携带 `status` 与 `code`）；不计入请求量，响应体保持 `ApiResponse` 信封      |

---

## 3. HTTP 路径归一化表（`normalizeHttpPath`）

先剥离 query (`?...`) 与 fragment (`#...`)，再按下列顺序映射：

| 输入路径                                                  | 输出 `path`   |
| --------------------------------------------------------- | ------------- |
| `/`、`/login`、`/console`、`/health`、`/info`、`/metrics` | 原样保留      |
| `/api/v1/ping`、`/api/v1/me`                              | 原样保留      |
| `/api/auth` 或 `/api/auth/*`                              | `/api/auth/*` |
| `/assets/*`                                               | `/assets/*`   |
| 已知无参数根静态文件（如 `/favicon.ico`、`/robots.txt`）  | 原样保留      |
| 其他所有路径（含未知动态段、Vite `/@fs/...` 等）          | `<unmatched>` |

> 严禁记录 query、fragment、请求体、原始请求头、Referer、客户端 IP 或宿主机绝对路径。

---

## 4. 开发魔法链接专用预览契约（收紧 `005` FR-005）

- 仅当 `nodeEnv === "development"`（**显式判断，环境缺失不算开发**）且 `parseSmtpConfig(env) === null` 时触发。
- 默认通过 `apps/web/src/server/email.ts` 内私有专用预览通道（受控 `process.stdout.write` 单行 JSON，因 `apps/web/package.json` 未直接声明 `pino`，保持零新增依赖且不使用 `console.log`）输出：`{"time":...,"level":30,"name":"oryxjs-web","module":"auth","event":"magic_link_dev_preview","url":"...","msg":"magic_link_dev_preview"}`（**省略 `to`**）。
- 普通 `createLogger` / `webLogger` **禁止**通过传入 `event: "magic_link_dev_preview"` 绕过脱敏。
- 非显式开发、生产、测试或 SMTP 配置不完整时，严禁输出登录链接并抛出 `OryxError("INTERNAL_ERROR")`。

---

## 5. CLI 输出流契约

- 诊断日志：仅写入 `stderr`（受 `LOG_LEVEL` 控制，默认 `warn`）。
- 命令结果：仅写入 `stdout`（JSON 模式下须可被完整独立解析，零日志混入）。

---

## 6. 兼容查询契约（Docker + `jq`）

完整命令模板见 [`docs/structured-logging-design.md`](../../../docs/structured-logging-design.md) §6。须满足以下兼容保证：

- 对每行使用 `jq -Rc 'fromjson? | objects | ...'`，容忍第三方非 JSON 行不中断；
- 访问事件过滤使用 `(.event // .msg) == "http_request" or (.event // .msg) == "http_request_failed"`，兼容旧版无 `event` 日志；
- 错误排查使用 `(.level // 0) >= 50 or (.status // 0) >= 500`，兼容旧版 `info` 级别 5xx；
- 请求计数仅统计访问事件，排除 `api_error` 等诊断行；
- 禁止在管道前加 `docker logs -t`（会破坏 JSON 行结构）。
