# 用户认证（GitHub + 邮箱）与 PostgreSQL 数据库底座 — 需求与技术设计文档

- **文档状态**：需求已确认（等待 `/oryxjs-feature-dev` 承接；**Phase 0 宪章修订为进入编码实现的前置门禁**）
- **生成模式**：模式 A（原生需求单会话直出）
- **来源输入**：用户需求「参照 `/Users/jianghaoran/github/monorepo-huashui-ai/apps/tanstack-app` 接入登录（GitHub + 邮箱 + 数据库）」
- **日期**：2026-12-15
- **已生效宪章与规格（仅引用，不复制正文）**：
  - [`.specify/memory/constitution.md`](../.specify/memory/constitution.md)（v1.0.0；按 Q1 裁决须在 Phase 0 修订为 v2.0.0）
  - [`specs/001-tencent-cloud-deploy/`](../specs/001-tencent-cloud-deploy/spec.md)、[`specs/002-web-linear-design-system/`](../specs/002-web-linear-design-system/spec.md)、[`specs/003-web-console-shell/`](../specs/003-web-console-shell/spec.md)
  - [`docs/Deployment.md`](./Deployment.md)、[`docs/web-linear-design-system.md`](./web-linear-design-system.md)、[`docs/tencent-cloud-deployment-design.md`](./tencent-cloud-deployment-design.md)

---

## 1. 目标与非目标

### 1.1 本期目标（In Scope）

- **G1（统一数据库底座）**：在 `packages/storage`（`@oryxjs/storage`）落地 **PostgreSQL + Prisma 7（`@prisma/adapter-pg` + `pg`）** 持久化底座与显式迁移工作流，承载 `User`、`Session`、`Account`、`Verification` 四张认证核心表，并为后续 Agent 内核表在同一 Schema 上演进预留结构。
- **G2（GitHub + 邮箱登录能力）**：在 `apps/web`（`@oryxjs/web`）接入 **Better Auth**（`prismaAdapter` + `github` OAuth + `magicLink` + `tanstackStartCookies()`），提供 GitHub OAuth 与无密码邮箱魔法链接（`nodemailer` SMTP）两种登录方式，以及 7 天有效期、1 天滑动续期的数据库 Session。
- **G3（路由守卫、纵深鉴权与白名单准入）**：`/console` 页面通过 `beforeLoad` 执行登录守卫（未登录跳转 `/login?redirect=/console`）；服务端提供统一的 `requireAuthUser()` 纵深校验函数与受保护端点 `GET /api/v1/me`（未登录返回标准 `ApiResponse` `401 UNAUTHORIZED`）；支持可选环境变量 `AUTH_ALLOWED_EMAILS` 邮箱白名单限制准入。
- **G4（Linear 风格认证 UI）**：遵循 [`docs/web-linear-design-system.md`](./web-linear-design-system.md) 交付 `/login` 登录页与 `UserMenu` 组件（接入首页 `Navbar` 与控制台 `ConsoleShell`），完整覆盖加载态、正常态、魔法链接已发送态、白名单拒绝态、失败提示与退出刷新状态。
- **G5（单机容器与腾讯云部署基线同步）**：本地 `docker-compose.yml` 补充 `postgres:16-alpine` 服务；生产环境对接外部托管 PostgreSQL（如 Supabase），且**应用容器启动时不自动跑迁移**（由独立步骤显式执行 `pnpm db:deploy`，`DIRECT_URL` 不进入生产容器 `.env`）；宝塔 Nginx 反代模板移除全站 `auth_basic`（保留强制 HTTPS 与 `/metrics` 公网 `403`）。

### 1.2 明确非目标与局部边界（Out of Scope / YAGNI）

- **排除复杂权限与企业能力**：严禁提前引入多租户、组织（Organization）、细粒度 RBAC 角色体系或企业级 SSO（SAML / 企业 OIDC）。
- **排除传统密码流与账户管理**：本期不实现邮箱 + 密码登录、忘记密码/重置密码、修改邮箱或用户资料编辑页。
- **排除 Agent 内核表**：本期不在 Prisma Schema 中提前创建 `llm_calls`、`tool_invocations`、`AgentSession` 等业务表，留待内核开发阶段在同一 `schema.prisma` 上通过新迁移演进。
- **局部边界声明**：不改动 `apps/cli`、`packages/provider`、`packages/memory`、`packages/tool` 源码；不破坏现有公开首页与探活端点（`/`、`/health`、`/info`、`/api/v1/ping` 保持公开可访问）；不在容器 `CMD` 中自动执行 `prisma migrate deploy`。

---

## 2. Monorepo 包边界与受影响模块

- **依赖方向核查**：
  - `@oryxjs/storage` 仅允许依赖 `@oryxjs/core`、Prisma 7 运行时（`@prisma/adapter-pg`、`pg`）与 `zod`，**严禁**依赖 `react`、`@tanstack/*` 或 `better-auth`；
  - `@oryxjs/web` 依赖 `@oryxjs/core` 与 `@oryxjs/storage`，承担 Better Auth 服务端实例、SMTP 发信、HTTP 路由、守卫及 React UI；
  - `packages/*` 间零循环依赖。

| Workspace 包 / 资产路径 | 职责定位 | 影响级别 | 改动摘要 |
| --- | --- | --- | --- |
| `.specify/memory/constitution.md` & `docs/adr/` | 宪章治理与架构决策记录（Phase 0） | **修订 / 新增** | 修订持久化约束（SQLite → PostgreSQL + Prisma 7 显式迁移，v1.0.0 → v2.0.0）并沉淀 ADR |
| `packages/storage` (`@oryxjs/storage`) | PostgreSQL + Prisma 7 数据库底座 | **重点新增** | 落地 `prisma/schema.prisma`、`prisma/migrations/`、`prisma.config.ts`、`PrismaClient` 单例工厂与优雅关闭、`AUTH_ALLOWED_EMAILS` 解析与校验纯函数 |
| `packages/core` (`@oryxjs/core`) | 公共契约、错误、上下文与脱敏日志 | **复用 / 轻量扩展** | 复用 `ApiResponse`、`OryxError`（`UNAUTHORIZED` / `FORBIDDEN`）、`createLogger`；按需在 `RequestContext` 扩展可选 `userId` 字段（不破坏现有签名） |
| `apps/web` (`@oryxjs/web`) | Better Auth 接入层、HTTP 端点与 Linear UI | **重点新增 / 修改** | 新增 `src/server/{auth,email,session,require-auth}.ts`、`src/lib/{auth-client,require-session,redirect}.ts`、`src/routes/api/auth/$.ts`、`src/routes/api/v1/me.ts`、`src/routes/login.tsx`、`src/components/layout/user-menu.tsx`；更新 `/console`、`Navbar`、`ConsoleShell`、`server/start.mjs` |
| `packages/{provider,memory,tool}`、`apps/cli` | 占位内核包与 CLI | **无改动** | 本期不涉及 |
| 根配置与部署资产 | 工程门禁、容器编排与 CI/CD | **修改** | 更新根 `package.json`（`db:*` 透传脚本）、`pnpm-workspace.yaml`（`allowBuilds` 按实测放行）、`biome.json` / `.gitignore`（排除生成产物）、`.env.example`、`Dockerfile`、`docker-compose.yml`、`.github/workflows/deploy.yml`、`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`、`docs/Deployment.md` |

---

## 3. 现状证据与已生效基线

### 3.1 现仓代码与运行证据（`oryxjs`）

- [`apps/web/package.json`](../apps/web/package.json)：已基于 TanStack Start（`^1.169.7`）+ TanStack Router（`^1.170.46`）+ React Query（`^5.108.4`）+ React 19 + Tailwind CSS v4 + `srvx` + `zod`（`^4.6.7`）。
- [`apps/web/src/routes/`](../apps/web/src/routes/)：已具备公开首页 [`index.tsx`](../apps/web/src/routes/index.tsx)、控制台 [`console.tsx`](../apps/web/src/routes/console.tsx)（当前无 `beforeLoad` 守卫）、[`health.ts`](../apps/web/src/routes/health.ts)、[`info.ts`](../apps/web/src/routes/info.ts)、[`metrics.ts`](../apps/web/src/routes/metrics.ts) 及 [`api/v1/ping.ts`](../apps/web/src/routes/api/v1/ping.ts)。
- [`apps/web/src/server/http.ts`](../apps/web/src/server/http.ts) 与 [`apps/web/server/start.mjs`](../apps/web/server/start.mjs)：`withApiHandler` 使用 `runWithRequestContext({ traceId })` 注入 `AsyncLocalStorage` 上下文并统一包装 `ApiResponse<T>` / `mapErrorToApiResponse`；`start.mjs` 使用 `srvx/node` 并监听 `SIGINT`/`SIGTERM` 执行 10s 超时优雅停机。
- [`apps/web/src/components/layout/navbar.tsx`](../apps/web/src/components/layout/navbar.tsx) 与 [`console-shell.tsx`](../apps/web/src/components/layout/console-shell.tsx)：分别承担首页顶部导航与控制台侧栏/顶栏布局，现阶段仅含 `ThemeToggle`，尚无用户登录态入口。
- [`packages/core/src/errors/oryx-error.ts`](../packages/core/src/errors/oryx-error.ts) 与 [`logger.ts`](../packages/core/src/logger/logger.ts)：`OryxError` 已内置 `UNAUTHORIZED`（401）与 `FORBIDDEN`（403）；`createLogger` 已内置 `REDACT_PATHS` 脱敏 `password` / `token` / `apiKey` / `secret` / `authorization`。
- [`packages/storage/package.json`](../packages/storage/package.json) 与 [`packages/storage/src/index.ts`](../packages/storage/src/index.ts)：当前为最小占位包，仅依赖 `@oryxjs/core` 并导出 `STORAGE_PACKAGE_INFO`。
- [`biome.json`](../biome.json) 与 [`pnpm-workspace.yaml`](../pnpm-workspace.yaml)：Biome 全局启用 `noConsole: "error"` 与 `noExplicitAny: "error"`；`pnpm-workspace.yaml` 当前 `allowBuilds` 仅放行 `esbuild: true`。
- [`Dockerfile`](../Dockerfile)、[`docker-compose.yml`](../docker-compose.yml)、[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) 与 [`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`](../deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl)：当前为三阶段 BuildKit 单容器部署（绑定 `127.0.0.1:3020:3000`、`node-app` `1001:1001`、挂载 `/app/.oryxjs`），宝塔 Nginx 模板开启了全站 `auth_basic` 与 `/metrics` 403。

### 3.2 来源需求与参考设计（`/Users/jianghaoran/github/monorepo-huashui-ai/apps/tanstack-app`）

- 认证与守卫实现：`src/server/auth.ts`（`better-auth` + `prismaAdapter` + `github` + `magicLink` + `tanstackStartCookies()`，Session 7 天过期、1 天续期）、`src/server/db.ts`（`@prisma/adapter-pg` + `globalThis` 开发缓存）、`src/server/email.ts`（`nodemailer` SMTP 发信）、`src/server/session.ts`（`createServerFn` + `getRequest()` 读取请求 Cookie）、`src/server/require-user-id.ts`（服务端纵深校验）、`src/lib/auth-client.ts`（`createAuthClient` + `magicLinkClient()`）、`src/lib/require-session.ts`（`beforeLoad` 纯函数守卫）、`src/routes/api/auth/$.ts`（catch-all API route）、`src/routes/$locale/_app/login.tsx`（登录页）。
- 数据库与部署模式：`prisma/schema.prisma`（Prisma 7 `prisma-client` ESM 生成器、`User` / `Session` / `Account` / `Verification`）、`prisma.config.ts`（读取 `DIRECT_URL ?? ""`）、`docker-compose.yml`（本地 `postgres:16-alpine`）、`docs/docker.md`（容器不自动跑迁移、`DIRECT_URL` 不入容器运行时）与 `docs/006-auth-architecture-learning-guide.md`。

### 3.3 已识别冲突与显式裁决

| 编号 | 冲突双方 | 裁决结论与依据 |
| --- | --- | --- |
| **C1** | 现行 [`.specify/memory/constitution.md`](../.specify/memory/constitution.md)（v1.0.0）要求持久化必须使用「本地 SQLite」 vs 参考项目与用户需求要求对齐 PostgreSQL + Prisma 7 | **采纳 Q1 方案 B**：全仓持久化基线升级为 **PostgreSQL + Prisma 7（显式迁移）**。按宪章 Governance 条款，**Phase 0 必须先通过独立分支修订宪章（v1.0.0 → v2.0.0）并沉淀 ADR**，之后才允许进入 Phase 1 编码实现。 |
| **C2** | 现有宝塔 Nginx 模板 [`oryxjs-baota-vhost.conf.tpl`](../deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl) 的「全站 `auth_basic`」 vs Better Auth 登录页及 GitHub OAuth 回调 | **采纳 Q2 方案 A**：移除宝塔全站 `auth_basic`，保留强制 HTTPS 与 `/metrics` 公网 `403`，应用层由 Better Auth + 可选 `AUTH_ALLOWED_EMAILS` 白名单负责鉴权。 |
| **C3** | 参考项目 `email.ts` 无 SMTP 时使用 `console.log` 打印链接 vs `oryxjs` Biome `noConsole: "error"` 与生产密钥/Token 零泄漏红线 | **采纳 Q3 方案 A**：统一使用 `pino` 日志；**生产环境缺少完整 SMTP 配置时直接报错拒绝发送**；仅 `NODE_ENV === "development"` 允许在 `pino` 日志中输出本地魔法链接；测试环境通过依赖注入 Mock sender 验证。 |
| **C4** | Prisma 7 生成客户端（`src/generated/prisma`）与 `pnpm@11.5.2` `allowBuilds` / Biome 检查冲突 | 将 `packages/storage/src/generated` 加入 `.gitignore` 与 `biome.json` 的 `files.includes` 排除列表；`pnpm-workspace.yaml` 的 `allowBuilds` 在 Phase 1 安装依赖时按实测最小集合放行（详见 `TBD-2`）。 |

---

## 4. 核心概念、数据模型与 Zod 契约

### 4.1 PostgreSQL + Prisma 7 数据模型（`packages/storage/prisma/schema.prisma`）

生成器与数据源配置（Prisma 7 无 Rust 引擎模式）：

- `generator client`：`provider = "prisma-client"`、`output = "../src/generated/prisma"`、`moduleFormat = "esm"`、`runtime = "nodejs"`；
- `datasource db`：`provider = "postgresql"`（连接串不写入 `schema.prisma`，CLI 迁移由 `packages/storage/prisma.config.ts` 读取 `process.env.DIRECT_URL ?? ""`，运行时由 `@prisma/adapter-pg` 读取 `DATABASE_URL`）。

核心认证表结构（严格对齐 Better Auth Prisma Adapter 与 `tanstack-app`）：

| 表 / 模型 | 核心字段与类型 | 约束、索引与关系 |
| --- | --- | --- |
| **`User`** | `id` (`String @id @default(cuid())`)、`name` (`String`)、`email` (`String @unique`)、`emailVerified` (`Boolean @default(false)`)、`image` (`String?`)、`createdAt`、`updatedAt` | 唯一用户身份根表；关联 `sessions Session[]`、`accounts Account[]` |
| **`Session`** | `id` (`String @id @default(cuid())`)、`expiresAt` (`DateTime`)、`token` (`String @unique`)、`ipAddress` (`String?`)、`userAgent` (`String?`)、`userId` (`String`)、`createdAt`、`updatedAt` | 外键 `userId → User.id`（`onDelete: Cascade`）；索引 `@@index([userId])` |
| **`Account`** | `id` (`String @id @default(cuid())`)、`accountId` (`String`)、`providerId` (`String`)、`accessToken` (`String?`)、`refreshToken` (`String?`)、`idToken` (`String?`)、`accessTokenExpiresAt` (`DateTime?`)、`refreshTokenExpiresAt` (`DateTime?`)、`scope` (`String?`)、`password` (`String?`)、`userId` (`String`)、`createdAt`、`updatedAt` | 外键 `userId → User.id`（`onDelete: Cascade`）；索引 `@@index([userId])` |
| **`Verification`** | `id` (`String @id @default(cuid())`)、`identifier` (`String`)、`value` (`String`)、`expiresAt` (`DateTime`)、`createdAt`、`updatedAt` | 独立表（Magic Link 触发时用户可能尚未建档）；索引 `@@index([identifier])` |

> 迁移纪律：所有 DDL 变更必须通过 `prisma migrate dev` 生成显式 SQL 文件提交至 `packages/storage/prisma/migrations/`，并在目标环境通过 `prisma migrate deploy` 应用，严禁运行时 `db push` 或隐式同步。

### 4.2 环境变量与 Zod 校验契约

所有环境变量严禁添加 `VITE_` 前缀，严禁硬编码默认值泄露到浏览器包：

| 变量名 | 所属进程 | 必填性 | Zod 校验与用途 |
| --- | --- | --- | --- |
| `DATABASE_URL` | Web 运行时 | **必填** | `z.string().min(1)`（需校验 `postgresql://` / `postgres://` 协议），运行时连接池 URL |
| `DIRECT_URL` | 仅 CLI 迁移 | 迁移时必填 | `z.string().optional()`，供 `prisma.config.ts` 跑 `prisma migrate` 使用，**不进入生产容器 `.env`** |
| `BETTER_AUTH_SECRET` | Web 运行时 | **必填** | `z.string().min(32)`，会话 Cookie 签名密钥 |
| `BETTER_AUTH_URL` | Web 运行时 | **必填** | `z.string().url()`，应用对外可访问 origin（如 `http://localhost:3000` 或 `https://<your-domain>`） |
| `GITHUB_CLIENT_ID` | Web 运行时 | **必填**（启用 GitHub 时） | `z.string().min(1)`，GitHub OAuth App Client ID |
| `GITHUB_CLIENT_SECRET` | Web 运行时 | **必填**（启用 GitHub 时） | `z.string().min(1)`，GitHub OAuth App Client Secret |
| `EMAIL_HOST` / `EMAIL_PORT` / `EMAIL_FROM` / `EMAIL_PASSWORD` | Web 运行时 | 生产必填、Dev 可选 | SMTP 主机、端口（`z.coerce.number().int().min(1).max(65535)`）、发件地址与授权码；缺任一项在生产发信时抛明确错误 |
| `AUTH_ALLOWED_EMAILS` | Web 运行时 | **可选** | 逗号分隔允许登录的邮箱列表；未设置或空白表示不启用白名单限制，配置后仅允许列表内邮箱（大小写不敏感） |

### 4.3 领域契约与纯函数规范

- **白名单解析与判定（`@oryxjs/storage` 导出纯函数，零外部依赖）**：
  - `parseAllowedEmails(raw: string | undefined): ReadonlySet<string> | null`：拆分逗号并做 `trim().toLowerCase()`；空串或 `undefined` 返回 `null`（未开启白名单）。
  - `isEmailAllowed(email: string, allowed: ReadonlySet<string> | null): boolean`：`allowed === null` 时返回 `true`；否则校验 `allowed.has(email.trim().toLowerCase())`。
- **回跳路径净化（`@oryxjs/web` `src/lib/redirect.ts` 纯函数）**：
  - `sanitizeRedirectPath(raw: unknown, fallback = "/console"): string`：仅允许以单个 `/` 开头（禁止 `//`、`http:`、`https:`、`\r`、`\n` 等），不合法时回落至 `fallback`，彻底阻断 Open Redirect。
- **`GET /api/v1/me` 响应 Schema（Zod 派生）**：
  - `meResponseDataSchema = z.object({ user: z.object({ id: z.string(), name: z.string(), email: z.string().email(), image: z.string().nullable(), emailVerified: z.boolean() }) })`，通过 `withApiHandler` 封装为标准 `ApiResponse<MeResponseData>`。

---

## 5. 关键流程、状态流转与异步并发设计

### 5.1 认证、白名单拦截与受保护访问流程

```mermaid
sequenceDiagram
  autonumber
  actor User as "用户浏览器"
  participant Web as "@oryxjs/web (TanStack Start)"
  participant Auth as "Better Auth (/api/auth/$)"
  participant Mail as "SMTP (nodemailer)"
  participant DB as "PostgreSQL (@oryxjs/storage)"

  User->>Web: "访问 /console"
  Web->>Auth: "beforeLoad: getSession(headers)"
  Auth->>DB: "查询 Session 与 User"
  DB-->>Auth: "null (未登录)"
  Web-->>User: "302 重定向至 /login?redirect=/console"

  alt "方式 A：GitHub OAuth"
    User->>Auth: "POST /api/auth/sign-in/social (github)"
    Auth-->>User: "跳转 GitHub 授权页并回调 /api/auth/callback/github"
    Auth->>DB: "databaseHooks 校验 AUTH_ALLOWED_EMAILS -> 写入 User / Account / Session"
  else "方式 B：邮箱 Magic Link"
    User->>Auth: "POST /api/auth/sign-in/magic-link (email)"
    Auth->>Auth: "sendMagicLink 前置校验 AUTH_ALLOWED_EMAILS"
    Auth->>DB: "写入 Verification Token"
    Auth->>Mail: "发送含转义 URL 的魔法链接邮件"
    User->>Auth: "点击邮件链接 /api/auth/magic-link/verify"
    Auth->>DB: "消费 Verification -> 写入 User / Session"
  end

  Auth-->>User: "Set-Cookie (httpOnly Session) 并跳回安全 redirect"
  User->>Web: "携带 Cookie 访问 /console 或 GET /api/v1/me"
  Web->>Auth: "auth.api.getSession({ headers })"
  Auth-->>Web: "返回有效 Session + User"
  Web-->>User: "渲染控制台或返回 200 ApiResponse"
```

### 5.2 服务端/客户端边界与异步控制

- **Server-only 运行时屏障**：`@oryxjs/storage` 数据库入口以及 `apps/web/src/server/{auth,email,session,require-auth}.ts` 顶部均强制校验 `if (typeof window !== "undefined") throw new Error(...)`，防止误入客户端 bundle 导致密钥或驱动泄漏。
- **异步上下文与客户端刷新**：
  - `GET /api/v1/me` 等 API 路由统一经过 [`withApiHandler`](../apps/web/src/server/http.ts)，在 `AsyncLocalStorage` 中透传 `traceId`，所有异常通过 `OryxError` 映射为标准 `ApiResponse`；
  - 客户端点击退出登录执行 `await authClient.signOut()` 后，必须调用 `await router.invalidate()` 并重定向回 `/` 或 `/login`，保证 SSR/CSR 路由上下文及时清空受保护状态。
- **连接池与优雅停机**：
  - `@oryxjs/storage` 在非生产环境将 `PrismaClient` 实例缓存在 `globalThis` 上，避免 Vite/HMR 热重载耗尽连接池；
  - [`apps/web/server/start.mjs`](../apps/web/server/start.mjs) 在 `SIGINT`/`SIGTERM` 停机流程中先关闭 HTTP server，再于 10s 超时保护内调用 `@oryxjs/storage` 的 `disconnectDb()` 释放 PG 连接。
- **单实例健康探活隔离**：`GET /health` 保持轻量进程探活（不强耦合数据库查询，避免外部 DB 短暂抖动触发 Docker/容器无限重启风暴）；可观测性或就绪探针如需检查 DB，应独立于 `/health` 之外规划。

---

## 6. 外部接口、CLI 与前端交互契约

### 6.1 HTTP 端点契约

| 方法与路径 | 鉴权策略 | 协议与响应格式 | 说明 |
| --- | --- | --- | --- |
| `GET / POST /api/auth/$` | Better Auth 自处理 | Better Auth 原生 JSON / 302 重定向 + `Set-Cookie` | 挂载 `auth.handler(request)`；`tanstackStartCookies()` 必须位于 `plugins` 数组末尾，确保 TanStack Start 正确转发 `Set-Cookie` |
| `GET /api/v1/me` | **必须已登录**（`requireAuthUser`） | `ApiResponse<{ user: ... }>` | 验证纵深鉴权：已登录返回 `200 OK` 与脱敏用户信息；未登录抛 `OryxError("UNAUTHORIZED")` 返回 `401` |
| `GET /health`、`GET /info`、`GET /api/v1/ping`、`GET /` | **公开** | 维持现仓既有格式不变 | 保障容器健康探活与公开首页不回归 |
| `GET /metrics` | 本机回环可读 | Prometheus `text/plain` | 生产环境由宝塔 Nginx 屏蔽公网访问（返回 `403`） |

### 6.2 Better Auth 服务端关键装配（`apps/web/src/server/auth.ts`）

- `database: prismaAdapter(db, { provider: "postgresql" })`（`db` 来自 `@oryxjs/storage`）；
- `session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 }`；
- `socialProviders.github` 读取 `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`；
- `plugins`: `[magicLink({ sendMagicLink }), tanstackStartCookies()]`（`tanstackStartCookies()` **必须置于末尾**）；
- **白名单双重拦截**：
  1. `magicLink.sendMagicLink` 发送前校验 `isEmailAllowed(email, allowedEmails)`，未命中直接抛出 `APIError("FORBIDDEN", ...)`，既不写 `Verification` 也不发信；
  2. Better Auth `databaseHooks.user.create.before` 与 `databaseHooks.session.create.before` 同步校验用户邮箱是否在 `AUTH_ALLOWED_EMAILS` 中，阻断未授权 GitHub 账号首次建档或已移除白名单的用户创建新会话。

### 6.3 CLI 边界

- 本期 `@oryxjs/cli` 无改动；数据库迁移脚本 `db:generate` / `db:migrate` / `db:deploy` 通过 `package.json` 的 `pnpm` scripts 暴露在 `@oryxjs/storage` 与仓库根目录。

### 6.4 Web 管理台与 Linear 风格 UI（`apps/web`）

严格遵循 [`docs/web-linear-design-system.md`](./web-linear-design-system.md) 与现仓 [`components/ui/`](../apps/web/src/components/ui/index.ts) 视觉规范（不引入与 Linear 冲突的多余装饰）：

- **`/login` 页面（`apps/web/src/routes/login.tsx`）**：
  - `validateSearch` 提取可选 `redirect`，经 `sanitizeRedirectPath` 过滤后作为 `callbackURL`（默认 `/console`）；
  - `beforeLoad` 若已存在有效 Session，直接重定向至 `callbackURL`；
  - 布局与状态：单栏居中 Linear 面板（适配深/浅主题），包含 **「使用 GitHub 登录」** 主按钮（`idle` / `loading` / `error`）与 **「邮箱魔法链接」** 表单（邮箱输入 + 提交按钮，`idle` / `sending` / `sent` / `error` / `forbidden` 白名单拒绝提示）。
- **`/console` 路由守卫（`apps/web/src/routes/console.tsx`）**：
  - 新增 `beforeLoad` 调用 `getSession()` → 纯函数 `requireSession({ session, redirectTo: "/console" })`，未登录即抛出 TanStack Router `redirect({ to: "/login", search: { redirect: "/console" } })`。
- **`UserMenu` 组件（`apps/web/src/components/layout/user-menu.tsx`）**：
  - 接入首页 [`Navbar`](../apps/web/src/components/layout/navbar.tsx) 与控制台 [`ConsoleShell`](../apps/web/src/components/layout/console-shell.tsx)；
  - 基于 `useSession()` 区分三态：`isPending` 显示等宽骨架占位防抖动；未登录显示「登录」入口跳转 `/login`；已登录展示用户名称/邮箱与「退出登录」按钮（触发 `signOut()` + `router.invalidate()`）。

---

## 7. 安全、Sandbox 与审计设计

- **密钥零容忍与日志脱敏**：
  - `BETTER_AUTH_SECRET`、`GITHUB_CLIENT_SECRET`、`EMAIL_PASSWORD`、`DATABASE_URL`、`DIRECT_URL` 仅服务端可见，禁止 `VITE_` 前缀、禁止硬编码、禁止返回给前端或打印进日志；
  - `pino` `REDACT_PATHS` 已覆盖 `password`/`token`/`apiKey`/`secret`/`authorization`；
  - Magic Link 邮件发送严格区分环境：**`NODE_ENV === "production"` 缺少 SMTP 环境变量时必须报错并中断发送**，严禁退化将魔法链接打印到生产容器日志；仅 `NODE_ENV === "development"` 允许无 SMTP 时经 `pino` 输出调试链接。
- **防注入与开放重定向**：
  - 邮件 HTML 模板中对 Better Auth 生成的 `url` 执行 HTML 实体转义（`&`、`"`、`'`、`<`、`>`），防止 HTML 属性注入；
  - `/login` 的 `redirect` 与 `callbackURL` 必须经 `sanitizeRedirectPath` 校验为安全的站内相对路径。
- **纵深防御（不信任前端态）**：
  - `useSession()` 仅作 UI 展示；私有页面依赖路由 `beforeLoad` 拦截；所有私有 REST API（如 `GET /api/v1/me` 及后续 Agent 接口）与 Server Functions 必须在服务端调用 `requireAuthUser()` 校验数据库 Session。
- **Docker 与腾讯云部署安全**：
  - [`Dockerfile`](../Dockerfile) 适配 Prisma 7：`builder` 阶段需安装 `openssl`（若 Prisma CLI 需要）、在执行 `pnpm --filter @oryxjs/web... build` 前完成 `@oryxjs/storage` 的 `prisma generate` 与 `tsc` 编译，并在 `runner` 阶段拷贝 `/app/packages/storage/{node_modules,dist,package.json}`（若生成客户端由 `tsc` 编译进 `dist`，确保运行时相对 symlink 完整解析）；
  - 生产容器仍绑定 `127.0.0.1:3020:3000`、以 `node-app`（`1001:1001`）运行；
  - 宝塔 Nginx 模板 [`oryxjs-baota-vhost.conf.tpl`](../deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl) 移除全站 `auth_basic` 与 `auth_basic_user_file`，保留强制 HTTPS、`/metrics` 返回 `403` 与代理头透传；
  - `.github/workflows/deploy.yml` 新增密钥位 `ORYX_DATABASE_URL`、`ORYX_BETTER_AUTH_SECRET`、`ORYX_BETTER_AUTH_URL`、`ORYX_GITHUB_CLIENT_ID`、`ORYX_GITHUB_CLIENT_SECRET`、`ORYX_EMAIL_FROM` / `ORYX_EMAIL_HOST` / `ORYX_EMAIL_PORT` / `ORYX_EMAIL_PASSWORD`、`ORYX_AUTH_ALLOWED_EMAILS`，统一通过 `umask 077` 写入 `0600` `.env` 并在 `if: always()` 步骤清理；**`DIRECT_URL` 不加入部署 Secrets，不写入服务器 `.env`**。

---

## 8. 已确认决策（Decision Log）

| 编号 | 关键决策 | 已确认结论 | 依据、影响与需同步文档 |
| --- | --- | --- | --- |
| **Q1** | 数据库引擎与宪章对齐 | **方案 B（已确认）**：采用 **PostgreSQL + Prisma 7（`@prisma/adapter-pg` + `pg`）**，对齐 `tanstack-app` | 偏离宪章 v1.0.0 本地 SQLite 约束；Phase 0 须先以独立 PR 修订 [`.specify/memory/constitution.md`](../.specify/memory/constitution.md)（v1.0.0 → v2.0.0）并新增 ADR，同步更新 `docker-compose.yml`、`.github/workflows/deploy.yml` 与 `docs/Deployment.md` |
| **Q2** | 路由保护、准入策略与宝塔反代 | **方案 A（已确认）**：移除宝塔全站 `auth_basic`（保留 `/metrics` 403）；`/console` 接入 `beforeLoad` 守卫；提供 `requireAuthUser` 与 `GET /api/v1/me`；支持可选 `AUTH_ALLOWED_EMAILS` 邮箱白名单 | 避免 Basic Auth 与 GitHub OAuth 回调冲突；`AUTH_ALLOWED_EMAILS` 为单机私有节点提供零复杂度准入保护，公开首页与探活路由保持畅通 |
| **Q3** | 邮箱登录形态与降级边界 | **方案 A（已确认）**：**Better Auth `magicLink`（无密码魔法链接）+ `nodemailer` SMTP**；HTML 链接转义；生产缺 SMTP 严格报错，仅 `NODE_ENV === "development"` 经 `pino` 输出调试链接 | 复用 Better Auth `Verification` 表与 `tanstack-app` 体验；满足 Biome `noConsole: "error"` 与生产零凭据/Token 泄漏要求 |
| **Q4** | Monorepo 包落位 | **方案 A（已确认）**：Prisma 7 底座落位 **`packages/storage`（`@oryxjs/storage`）**；Better Auth、SMTP、守卫与 UI 落位 **`apps/web`（`@oryxjs/web`）** | 严守宪章原则 III（`@oryxjs/storage` 零依赖 React/TanStack/Better Auth），为后续 Agent 审计表及 `@oryxjs/cli` 复用同一数据库打下基础 |
| **Q5** | 生产 PG 部署与迁移时机 | **方案 A（已确认）**：本地 Docker Compose 提供 `postgres:16-alpine`；生产连外部托管 PG（如 Supabase）；**容器不自动跑迁移**，Schema 变更由独立步骤执行 `pnpm db:deploy` | 避免容器首启超时、多实例写锁及运行时容器持有 `DIRECT_URL` 扩大凭据暴露面，对齐 `tanstack-app` 运维经验 |

---

## 9. 待决问题（未决项显式登记）

| 编号 | 待决问题 / 尚未证实的推测 | 是否阻塞开发 | 后续确认人 / 处理方式 |
| --- | --- | --- | --- |
| **TBD-1** | 生产外部托管 PostgreSQL 实例（如 Supabase 项目 `DATABASE_URL` 池化串与 `DIRECT_URL` 直连串）及生产域名 GitHub OAuth App Client ID / Secret | **否**（阻塞 Phase 3 生产上线） | 本地与 CI 开发可使用 `docker-compose.yml` 中的本地 Postgres 与本地 GitHub OAuth 测试 App；上线前由仓库管理员配置至 GitHub Secrets |
| **TBD-2** | 在 `pnpm@11.5.2` + `pnpm-workspace.yaml` `allowBuilds` 白名单机制下，引入 `prisma` / `@prisma/client` / `@prisma/adapter-pg` / `better-auth` 后精确需要放行的依赖构建脚本列表 | **否**（Phase 1 安装依赖时实测锁定） | 在 Phase 1 执行 `pnpm add` 与 `pnpm install` 时观测 pnpm 构建提示，只放行最小必要包并同步更新 `pnpm-workspace.yaml` |
| **TBD-3** | 生产环境 `ORYX_BETTER_AUTH_URL` 最终绑定的 HTTPS 域名与生产 SMTP 邮箱授权码配置 | **否**（阻塞 Phase 3 生产联调） | 确认生产子域名后填入 GitHub Secrets，并在 GitHub OAuth App 填写对应 `<ORYX_BETTER_AUTH_URL>/api/auth/callback/github` |

---

## 10. 验收场景、测试分层与竖切分期

### 10.1 测试与门禁分层（明确区分 Mock/本地自动化 vs 真实环境联调）

1. **自动化单元测试（Vitest，无外部依赖）**：
   - `requireSession` 未登录重定向与已登录放行；
   - `sanitizeRedirectPath` 阻断开放重定向（`//evil.com`、`https://...`、换行符等）；
   - `parseAllowedEmails` / `isEmailAllowed` 大小写、空白与空配置语义；
   - 邮件 HTML 链接转义与 `sendMagicLinkEmail`：Mock SMTP transport 验证发信参数，且校验 **`NODE_ENV=production` 缺 SMTP 严格抛错**；
   - `GET /api/v1/me`（Mock session reader）验证未登录返回 HTTP `401` + 标准 `ApiResponse` 信封，已登录返回 `200` 与用户信息。
2. **数据库集成测试（Vitest + 本地 Docker `postgres:16-alpine`）**：
   - 执行 `prisma migrate deploy` 验证初始迁移干净建表；
   - 验证 `@oryxjs/storage` `db` 客户端读写 `User` / `Session` / `Account` / `Verification` 及级联删除行为；
   - 验证 Better Auth `databaseHooks` 在配置 `AUTH_ALLOWED_EMAILS` 时拦截白名单外邮箱建档/登录。
3. **全仓工程门禁**：
   - 每个 Phase 完成均必须通过 `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build`。
4. **真实环境手工联调与生产回归（不可用 Mock 替代）**：
   - 真实 GitHub OAuth App 本地/线上回调闭环；
   - 真实 QQ / 163 SMTP 服务器下发魔法链接点击登录闭环；
   - Docker 镜像本地 `docker compose up -d --build` 启停与腾讯云部署后 `/health`、`/metrics` 403、`/console` 登录回跳核验。

### 10.2 面向 QA / 验收的白话场景

- **场景 1（未登录访问控制台拦截）**：在无登录 Cookie 的浏览器直接访问 `/console` → 页面在服务端 `beforeLoad` 即重定向至 `/login?redirect=%2Fconsole`，不闪烁控制台私有界面。
- **场景 2（GitHub OAuth 登录与回跳）**：在 `/login` 点击「使用 GitHub 登录」完成授权 → 成功回调 `/api/auth/callback/github` 并写入 `Session` 与 httpOnly Cookie，自动跳回 `/console`，`UserMenu` 展示当前 GitHub 用户名称/邮箱。
- **场景 3（邮箱 Magic Link 登录）**：在 `/login` 输入允许登录的邮箱点击发送 → 页面切为「已发送登录链接」提示，点击邮件（或本地 dev 日志）中的验证链接 → 成功建立 Session 并跳回 `/console`。
- **场景 4（邮箱白名单拦截）**：当服务端设置 `AUTH_ALLOWED_EMAILS=owner@example.com` 时，使用未在列表中的邮箱请求魔法链接或授权 GitHub 登录 → 服务端直接拒绝（不发送邮件、不生成有效会话），前端展示明确的拒绝提示。
- **场景 5（退出登录与 API 纵深防御）**：已登录用户在首页或控制台点击「退出登录」 → 调用登出并刷新路由状态，`UserMenu` 恢复为「登录」；此时直接请求 `GET /api/v1/me` 返回 `401`（`code: "UNAUTHORIZED"`），再次访问 `/console` 跳回 `/login`。
- **场景 6（公开探活基线无回归）**：未登录状态下请求 `GET /`、`GET /health`、`GET /info`、`GET /api/v1/ping?echo=ok` → 均正常返回 `200 OK`；生产 Nginx 侧请求 `GET /metrics` 返回 `403`。

### 10.3 竖切分期（喂给 `/oryxjs-feature-dev`）

| 分期 / 切片 | 可独立交付结果 | 依赖 | 涉及包 / 资产 | 下游承接指令 |
| --- | --- | --- | --- | --- |
| **Phase 0（前置门禁：宪章与 ADR）** | 修订 `.specify/memory/constitution.md`（v1.0.0 → v2.0.0，确立 PostgreSQL + Prisma 7 显式迁移约束）并新增 `docs/adr/0001-postgresql-prisma7-persistence.md` | 无 | `.specify/memory/constitution.md`、`docs/adr/` | 请按宪章 Governance 流程在独立分支执行 `/speckit-constitution` 修订宪章并沉淀 ADR 后合入 `main` |
| **Phase 1（数据库底座）** | `@oryxjs/storage` 落地 Prisma 7 Schema、初始迁移、`@prisma/adapter-pg` 客户端与生命周期管理、白名单纯函数、本地 `docker-compose.yml` `postgres:16-alpine` 及集成测试 | Phase 0 | `packages/storage`、`docker-compose.yml`、根配置 | `请用 /oryxjs-feature-dev 承接 docs/auth-and-database-design.md 的 Phase 1（数据库底座）开发` |
| **Phase 2（认证闭环与 Linear UI）** | `@oryxjs/web` 接入 Better Auth（GitHub + Magic Link）、`nodemailer` SMTP、`/api/auth/$`、`/api/v1/me`、`/console` 路由守卫、Linear 风格 `/login` 页、`UserMenu` 及单测/集成测试 | Phase 1 | `apps/web`、`packages/core`（按需） | `请用 /oryxjs-feature-dev 承接 docs/auth-and-database-design.md 的 Phase 2（认证闭环与 Linear UI）开发` |
| **Phase 3（Docker 与腾讯云部署同步）** | 升级 `Dockerfile`（适配 `@oryxjs/storage` 与 Prisma 产物）、`.github/workflows/deploy.yml`（新增 Auth/DB Secrets）、宝塔模板移除全站 Basic Auth（保留 `/metrics` 403）与 `docs/Deployment.md` | Phase 2 | `Dockerfile`、`.github/workflows/deploy.yml`、`deploy/`、`docs/Deployment.md` | `请用 /oryxjs-feature-dev 承接 docs/auth-and-database-design.md 的 Phase 3（Docker 与腾讯云部署同步）开发` |
