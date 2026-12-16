# ADR-0001: 持久化底座从本地 SQLite 升级为 PostgreSQL + Prisma 7 显式迁移

- **状态**：Accepted（已采纳，随 Constitution v2.0.0 生效）
- **日期**：2026-12-15
- **关联宪章**：[`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)（v1.0.0 → v2.0.0）
- **决策来源**：[`docs/auth-and-database-design.md`](../auth-and-database-design.md)（Q1、Q4、Q5 裁决）
- **关联文档**：[`docs/Deployment.md`](../Deployment.md)、[`docs/tencent-cloud-deployment-design.md`](../tencent-cloud-deployment-design.md)

## 1. 背景与问题（Context）

`oryxjs` 宪章 v1.0.0 最初规定持久化采用「本地 SQLite + 显式迁移脚本」，目的是在首阶段单机运行内核尚未展开前降低本地依赖与部署复杂度。

在启动用户认证与数据库底座建设时（参考 [`docs/auth-and-database-design.md`](../auth-and-database-design.md)），项目面临以下新的上下文与要求：

1. **认证与会话持久化需求**：`apps/web` 需要接入 Better Auth（GitHub OAuth + 无密码邮箱魔法链接 + 7 天有效期数据库 Session），管理 `User`、`Session`、`Account`、`Verification` 四张核心认证表，并作为后续 Agent 内核表（`llm_calls`、`tool_invocations`、`AgentSession` 等）演进的统一数据库底座。
2. **参考工程实践对齐**：参考工程（`monorepo-huashui-ai/apps/tanstack-app`）已验证 **PostgreSQL + Prisma 7（`@prisma/adapter-pg` + `pg`）** 与外部托管 PostgreSQL（如 Supabase）的组合，适合单机 Web 服务与未来多进程/后台任务共享持久化状态。
3. **现仓零存量迁移成本**：经核查当前仓库状态，`packages/storage`（`@oryxjs/storage`）仍为最小占位包（仅导出 `STORAGE_PACKAGE_INFO`），已交付的 `specs/001-tencent-cloud-deploy`、`specs/002-web-linear-design-system` 与 `specs/003-web-console-shell` 均未引入任何 SQLite 表或 `.sql` 迁移脚本，不存在历史数据迁出包袱，当前处于最理想的底座切换窗口。

由于上述选型与宪章 v1.0.0 中「本地 SQLite」的硬约束冲突，按宪章 Governance 条款，必须先完成宪章修订（MAJOR 版本升级至 v2.0.0）并沉淀本 ADR 作为架构决策依据与迁移说明。

## 2. 决策结论（Decision）

依据 [`docs/auth-and-database-design.md`](../auth-and-database-design.md) 中已确认的 Q1、Q4、Q5 裁决，确定以下持久化架构规范：

1. **引擎与 ORM 选型（Q1）**：
   - 全仓关系型持久化基线从本地 SQLite 升级为 **PostgreSQL + Prisma 7**。
   - 采用 Prisma 7 无 Rust 引擎模式：`provider = "prisma-client"`、`output = "../src/generated/prisma"`、`moduleFormat = "esm"`、`runtime = "nodejs"`；运行时驱动使用 `@prisma/adapter-pg` + `pg`。
2. **Monorepo 包边界落位（Q4）**：
   - PostgreSQL + Prisma 7 底座统一收敛在 `packages/storage`（`@oryxjs/storage`），集中维护 `prisma/schema.prisma`、`prisma/migrations/`、`prisma.config.ts`、`PrismaClient` 单例工厂（非生产环境挂载 `globalThis` 防止热重载耗尽连接池）及优雅停机函数 `disconnectDb()`。
   - 严守宪章原则 III：`@oryxjs/storage` 仅允许依赖 `@oryxjs/core`、Prisma 7 运行时驱动与 `zod`，**严禁**反向依赖 `react`、`@tanstack/*` 或 `better-auth`。
3. **显式迁移与凭据隔离（Q5）**：
   - 所有 DDL 变更必须通过 `prisma migrate dev` 生成版本化 SQL 迁移文件提交至 `packages/storage/prisma/migrations/`，目标环境通过独立步骤 `pnpm db:deploy`（`prisma migrate deploy`）显式应用。
   - **严禁**在运行时执行 `db push`、隐式表结构同步或在应用容器启动 `CMD` 中自动跑迁移。
   - 严格分离运行时连接池凭据 `DATABASE_URL` 与直连迁移凭据 `DIRECT_URL`：`prisma.config.ts` 仅在执行 CLI 迁移时读取 `DIRECT_URL`，**`DIRECT_URL` 严禁进入生产应用容器 `.env` 或运行时 Secrets**。
4. **环境拓扑与工作区边界**：
   - 本地开发通过 `docker-compose.yml` 提供 `postgres:16-alpine` 服务；生产环境对接外部托管 PostgreSQL（如 Supabase）。
   - Agent 工作区文本资产（如 `AGENT.md`、`MEMORY.md`）继续保留在工作区文件系统（`.oryxjs/`），不强制入库。

## 3. 备选方案与权衡（Alternatives Considered）

| 评估维度 | 方案 A：维持本地 SQLite（`node:sqlite` / `better-sqlite3` + Drizzle/手写 SQL） | 方案 B：PostgreSQL + Prisma 7（已采纳） |
| --- | --- | --- |
| **并发与多入口扩展** | 单文件写锁在 Web + CLI / 定时调度并发写入时存在锁竞争风险，难以跨容器共享 | 原生 MVCC 并发写安全，支持 Web 服务、CLI 与未来调度任务可靠共享同一数据库 |
| **认证与 Schema 演进** | 需自行维护 DDL 迁移工具与 Better Auth 适配器拼装 | Better Auth 官方原生支持 `prismaAdapter(db, { provider: "postgresql" })`，Prisma 7 ESM 生成器与显式 SQL 迁移成熟一致 |
| **生产运维与备份** | 依赖单机宿主机挂载卷备份与恢复 | 生产直接复用外部托管 PostgreSQL（如 Supabase）的连接池、自动备份与高可用能力，单机容器保持无状态数据库外置 |
| **开发/部署依赖成本** | 零外部进程依赖 | 本地通过 Docker Compose 启动 `postgres:16-alpine` 即可复用，代价可控且与生产同构（消除 SQLite 与 PG 语法差异） |

**权衡结论**：采纳方案 B。虽然本地开发需要启动一个轻量 `postgres:16-alpine` 容器，但彻底消除了开发/生产数据库引擎差异、单文件写锁瓶颈以及后续 Agent 审计表扩展时的迁移返工成本。

## 4. 影响范围说明（Impact Scope）

### 4.1 治理与文档资产

- **`.specify/memory/constitution.md`**：由 `v1.0.0` 升级至 `v2.0.0`（MAJOR），修订原则 V 及 `Architecture & Technology Stack Constraints` 中的运行时与存储条款。
- **既有规格文档**：`specs/001-tencent-cloud-deploy`、`specs/002-web-linear-design-system` 与 `specs/003-web-console-shell` 均不涉及数据库表结构或迁移脚本，本次变更对其无破坏性影响。
- **仓库内 Skills 参考文档同步提示**：`.agents/skills/oryxjs-design-doc/`、`.agents/skills/oryxjs-feature-dev/` 与 `.claude/skills/oryxjs-feature-dev/` 中仍存在历史 SQLite 措辞，将在后续独立的文档/Skills 维护 PR 中对齐更新（不在本次 Phase 0 治理变更范围内直接修改）。

### 4.2 后续待实施代码与部署资产（Phase 1–3）

以下资产将在后续开发分期中按规程落位，不在本 ADR 提交中直接改动：

- **数据库与根工程配置（Phase 1）**：`packages/storage`（Prisma 7 Schema、初始迁移、`prisma.config.ts`、连接与停机管理、白名单纯函数）、`docker-compose.yml`（新增 `postgres:16-alpine`）、根 `package.json`（`db:*` 脚本）、`pnpm-workspace.yaml`（按实测最小放行 `allowBuilds`）、`biome.json` / `.gitignore`（排除 `packages/storage/src/generated`）、`.env.example`。
- **认证接入层（Phase 2）**：`apps/web`（Better Auth、SMTP、`/api/auth/$`、`/api/v1/me`、路由守卫与 Linear 风格认证 UI）、`packages/core`（按需扩展可选上下文字段）。
- **容器与 CI/CD 部署（Phase 3）**：`Dockerfile`（适配 `@oryxjs/storage` 构建与生成产物）、`.github/workflows/deploy.yml`（注入运行时 Secrets 且排除 `DIRECT_URL`）、`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`、`docs/Deployment.md`。

## 5. 迁移与分期实施计划（Migration Plan）

- **存量数据迁移**：无历史 SQLite 数据库文件或业务数据需要迁移。
- **分期实施路线**（对齐 [`docs/auth-and-database-design.md`](../auth-and-database-design.md) §10.3）：
  1. **Phase 0（前置门禁，本期）**：在独立分支完成 Constitution v2.0.0 修订与本 ADR 沉淀，经 PR 评审合入 `main`。
  2. **Phase 1（数据库底座）**：在 `@oryxjs/storage` 落地 Prisma 7 Schema（`User`、`Session`、`Account`、`Verification`）、初始显式迁移、`@prisma/adapter-pg` 客户端工厂与 `disconnectDb()`、本地 `postgres:16-alpine` Compose 编排及 Vitest 集成测试。
  3. **Phase 2（认证闭环与 Linear UI）**：在 `@oryxjs/web` 接入 Better Auth（GitHub OAuth + Magic Link）、`nodemailer` SMTP、`/console` 守卫、`requireAuthUser()` 与 `UserMenu` / `/login`。
  4. **Phase 3（Docker 与腾讯云部署同步）**：更新 `Dockerfile`、部署工作流 Secrets（确保不含 `DIRECT_URL`）、宝塔 Nginx 反代模板与 `docs/Deployment.md`。

## 6. 验收与合规检查（Verification）

- **Phase 0 门禁（本次变更）**：
  - `.specify/memory/constitution.md` 版本号已升级为 `2.0.0`，`Last Amended` 为 `2026-12-15`，正文中无残留 SQLite 强制要求或未解释占位符。
  - 本 ADR 完整覆盖背景、决策、备选权衡、影响范围与迁移计划，相对链接全部有效。
- **Phase 1+ 门禁（后续实施阶段）**：
  - 对本地 `postgres:16-alpine` 执行 `prisma migrate deploy` 验证初始迁移可幂等干净建表。
  - `@oryxjs/storage` 集成测试、全仓 `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build` 全部通过。
  - 生产容器镜像入口与服务器 `.env` 核查确认不包含自动迁移命令及 `DIRECT_URL` 凭据。
