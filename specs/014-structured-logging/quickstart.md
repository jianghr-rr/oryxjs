# Quickstart & Validation Guide: 应用结构化日志与 Web 请求排查（L1 + L2）

**Feature**: `specs/014-structured-logging` | **Date**: 2026-12-19

> 本指南用于实施完成后的端到端验证与排障演练；字段与规则见 [`data-model.md`](data-model.md) 与 [`contracts/logging-and-http-trace.md`](contracts/logging-and-http-trace.md)。

---

## 1. 前置条件

- Node.js `>=22.13`、`pnpm@11.5.2`
- 查询命令需要安装 `jq`（`jq --version`）
- 本批验证**无需**集中日志平台（Loki/Grafana/Alloy）、**无需**变更部署流水线

---

## 2. 离线自动化验证与工程门禁

在仓库根目录执行：

```bash
# 全仓检查（Biome check → typecheck → Vitest → pnpm audit）
pnpm verify

# 全仓构建（含 @oryxjs/core 与 @oryxjs/web 产物）
pnpm build
```

预期结果：

- 全部单测（含新增 `logger.test.ts`、`http-trace.test.ts`、`http-logging.test.ts` 及更新后的 `email.test.ts`）通过，零跳过断言；
- 零裸 `console.*`、零新增未授权依赖、零类型错误。

---

## 3. 真实本地双入口复核（非 Mock）

### 3.1 开发入口（Vite）

终端 1 启动：

```bash
pnpm --filter @oryxjs/web dev
```

终端 2 发起测试请求并核对响应头 `x-trace-id`：

```bash
# 合法入站 x-trace-id
curl -sS -D - -o /dev/null -H 'x-trace-id: dev-ping-01' http://127.0.0.1:3000/api/v1/ping

# 回退 x-request-id
curl -sS -D - -o /dev/null -H 'x-request-id: dev-req-02' http://127.0.0.1:3000/health

# 非法入站值应被跳过并由服务端生成新 UUID
curl -sS -D - -o /dev/null -H 'x-trace-id: bad,value sk-secret' http://127.0.0.1:3000/info

# 页面、未登录 API（401 为 warn）、未知路径（<unmatched>）
curl -sS -D - -o /dev/null -H 'x-trace-id: dev-home-03' http://127.0.0.1:3000/
curl -sS -D - -o /dev/null -H 'x-trace-id: dev-me-04' http://127.0.0.1:3000/api/v1/me
curl -sS -D - -o /dev/null -H 'x-trace-id: dev-404-05' 'http://127.0.0.1:3000/not-exist?token=secret-demo'
```

预期结果：

- 终端 1 中每次请求只出现一条 `http_request`（`/api/v1/me` 另有一条 `warn` 级 `api_error`，共享 `dev-me-04`）；
- `dev-404-05` 的日志 `path` 为 `<unmatched>` 且**不含** `secret-demo`；
- 非法 `bad,value sk-secret` 不回显、不出现在日志中。

### 3.2 生产构建入口（`srvx`）

完成 `pnpm build` 后，在终端 1 以生产模式启动（需本地已配置必要环境变量或仅测无 DB 路由 `/health`、`/info`、`/api/v1/ping`、`/`）：

```bash
NODE_ENV=production LOG_LEVEL=info pnpm --filter @oryxjs/web start
```

终端 2 执行与 3.1 相同的 `curl` 请求，并用管道或日志重定向检验单行 JSON 与 `jq` 筛选：

```bash
# 并发发起多个不同 ID 请求，验证零串号
for i in 1 2 3 4 5; do
  curl -sS -D - -o /dev/null -H "x-trace-id: conc-$i" http://127.0.0.1:3000/api/v1/ping &
done
wait
```

预期结果：每个响应的 `x-trace-id` 与日志中的 `traceId` 一一对应，每请求恰好一条 `http_request`；无 `release` 注入时记录中省略该字段。

---

## 4. CLI 输出流分离验证

```bash
LOG_LEVEL=info pnpm --filter @oryxjs/cli start -- status --json 1>cli.out.json 2>cli.err.log
jq . cli.out.json
```

预期结果：`cli.out.json` 可被 `jq` 完整解析，零诊断日志混入；符合级别的诊断日志仅进入 `cli.err.log`。

---

## 5. 兼容查询演练（Docker + `jq`）

准备或截取包含以下三类行的样本文件 `mixed.log`：

1. 新版 `http_request` / `api_error`（带 `event`/`module`、401 为 `level: 40`、5xx 为 `level: 50`）；
2. 旧版日志（无 `event`/`module`、`msg: "http_request"`、`level: 30` 且 `status: 500`）；
3. 第三方非 JSON 诊断行（例如 Prisma 告警文本）。

运行与 [`docs/structured-logging-design.md`](../../docs/structured-logging-design.md) §6 一致的筛选命令：

```bash
# 按 traceId 查单次请求
jq -Rc --arg id 'demo-me-01' 'fromjson? | objects | select(.traceId == $id)' mixed.log

# 错误与 5xx（兼容旧版 info 级 500）
jq -Rc 'fromjson? | objects | select((.level // 0) >= 50 or (.status // 0) >= 500)' mixed.log

# 耗时 >= 1s 的访问（排除探活和静态资源）
jq -Rc 'fromjson? | objects |
  select((.event // .msg) == "http_request" or (.event // .msg) == "http_request_failed") |
  select((.durationMs // 0) >= 1000 and .path != "/health" and ((.path // "") | startswith("/assets/") | not)) |
  {time, traceId, method, path, status, durationMs}' mixed.log
```

预期结果：命令退出码均为 `0`，不因非 JSON 行报错；新旧两版记录均正确命中；统计请求数时排除 `api_error`。

> 仅当请求确实触发了 Agent 持久化调用时，按 [`docs/structured-logging-design.md` §6.3](../../docs/structured-logging-design.md#63-仅当请求确实触发了-agent-调用) 使用 `trace_id` 查询既有 `llm_calls` / `tool_invocations` 审计表。

---

## 6. Mock vs 真实环境验证分层清单（遵循宪章原则 VI）

| 验证项                                                     | 自动化（Mock / 离线）                                  | 真实环境复核                                           |
| ---------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------ |
| 公共字段、深层脱敏、Error 摘要、`release` 预留、自故障降级 | Vitest（`logger.test.ts`）                             | 开发 pretty 与生产 JSON 对照                           |
| `magic_link_dev_preview` 隔离与省略 `to`                   | Vitest（`email.test.ts`）                              | 显式 `NODE_ENV=development` 无 SMTP 本地触发           |
| ID 选择/校验、路径归一化、重定向多 `Set-Cookie`、去重      | Vitest（`http-trace.test.ts`、`http-logging.test.ts`） | Vite 开发 + `start.mjs` 生产真实 `curl`（含并发）      |
| CLI 分流                                                   | Vitest / 进程调用                                      | `status --json` 实际重定向 `stdout`/`stderr`           |
| Docker + `jq` 查询                                         | 混合样本管道演练                                       | **部署主机容器核验待后续专门授权执行**（本批不连生产） |
