# oryxjs 包矩阵、验证命令与验收记录模板

本速查表基于 `package.json`、`pnpm-workspace.yaml`、`turbo.json` 与 `docs/Deployment.md` 整理。

---

## 1. Monorepo 包清单与单包命令

| Workspace 包 | 目录 | 职责边界 | 单包验证命令 |
| --- | --- | --- | --- |
| `@oryxjs/core` | `packages/core` | 核心契约、错误、`ApiResponse`、`AsyncLocalStorage` 上下文、`pino` logger、ReAct/编排内核 | `pnpm --filter @oryxjs/core build && pnpm --filter @oryxjs/core typecheck && pnpm --filter @oryxjs/core test` |
| `@oryxjs/provider` | `packages/provider` | `ProviderService`、显式名称路由、LLM SDK 协议适配与 Schema 转换 | `pnpm --filter @oryxjs/provider build && pnpm --filter @oryxjs/provider typecheck && pnpm --filter @oryxjs/provider test` |
| `@oryxjs/memory` | `packages/memory` | `MemoryService` 门面、长期记忆后端（`MEMORY.md` / SQLite / 可选 Mem0）、记忆工具 | `pnpm --filter @oryxjs/memory build && pnpm --filter @oryxjs/memory typecheck && pnpm --filter @oryxjs/memory test` |
| `@oryxjs/tool` | `packages/tool` | `ToolRegistry`、内置工具、MCP Client、`Sandbox`、`NotifyChannelAdapter` | `pnpm --filter @oryxjs/tool build && pnpm --filter @oryxjs/tool typecheck && pnpm --filter @oryxjs/tool test` |
| `@oryxjs/storage` | `packages/storage` | SQLite 连接、显式 `.sql` 迁移、Session / 审计 / 调度持久化仓储实现 | `pnpm --filter @oryxjs/storage build && pnpm --filter @oryxjs/storage typecheck && pnpm --filter @oryxjs/storage test` |
| `@oryxjs/web` | `apps/web` | TanStack Start（React 19 + Vite + Tailwind v4 + `srvx` + `prom-client`）、`/api/v1/*` 与管理台 | `pnpm --filter @oryxjs/web typecheck && pnpm --filter @oryxjs/web test && pnpm --filter @oryxjs/web build` |
| `@oryxjs/cli` | `apps/cli` | `commander` 命令行入口与 `CliChannel`（`bin: oryxjs`） | `pnpm --filter @oryxjs/cli build && pnpm --filter @oryxjs/cli typecheck && pnpm --filter @oryxjs/cli test` |

> 注意：`turbo.json` 中 `typecheck` / `test` / `lint` 均配置 `"dependsOn": ["^build"]`。当修改被上游包依赖的底层包（如 `@oryxjs/core`）后，跑全仓命令或先 `build` 上游包，避免消费方读到旧 `dist/` 类型声明。

---

## 2. 全量门禁与工程校验命令

```bash
# 1. 全量必过门禁（依次执行：biome check -> turbo typecheck -> turbo test -> pnpm audit）
pnpm verify

# 2. 全仓构建（生成各包 dist/ 与 apps/web .output/ / dist/）
pnpm build

# 3. 单独执行格式化与 Lint（或直接调用仓内 biome 二进制）
pnpm check
./node_modules/.bin/biome check .

# 4. 核对 Spec Kit 工具链状态
./specifyw integration status
```

---

## 3. Web / CLI 本地冒烟命令

```bash
# CLI 基础冒烟
pnpm --filter @oryxjs/cli build
node apps/cli/dist/index.js --version

# Web 生产模式启动与基础探活（默认监听 0.0.0.0:3000）
pnpm build
NODE_ENV=production pnpm start
curl -fsS http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/info
curl -fsS http://127.0.0.1:3000/metrics
curl -fsS "http://127.0.0.1:3000/api/v1/ping?echo=ok"
```

---

## 4. 新增依赖与原生构建核对清单

如用户确认允许新增依赖，实施与收尾时必须同时核对：
1. 根 `package.json` 或目标子包 `package.json` 仅使用 `pnpm`（严禁出现 `package-lock.json` / `yarn.lock`）；
2. 若依赖包含原生构建脚本（如原生 SQLite 绑定），须在用户确认后显式加入 `pnpm-workspace.yaml` 的 `allowBuilds`；
3. 同步更新 `pnpm-lock.yaml`（CI 使用 `pnpm install --frozen-lockfile`）；
4. 跑通 `pnpm audit --audit-level=high`（已包含在 `pnpm verify` 中）。

---

## 5. 验收记录模板（Mock 自动化 vs 真实联调分层）

第 7 步收尾或写入 `specs/<dir>/tasks.md` 时使用下表结构，绝不把 Mock 通过写成真实联调已验证：

```markdown
### Validation Results
- **全量门禁**：`pnpm verify`（`biome check` / `typecheck` / `test` / `audit`）— <PASS / FAIL + 关键计数>
- **全仓构建**：`pnpm build` — <PASS / FAIL>
- **代码评审**：`open-code-review-delegate` / `git diff` 逐文件评审 — <发现与修复情况>
- **自动化验证（Mock / 临时工作区）**：
  - [x] <测试文件与断言覆盖点>
- **真实环境 / 人工验收（与自动化严格分层）**：
  - [ ] 真实 LLM API Key 连通性与工具调用闭环（未配置密钥时保持开放）
  - [ ] 真实 MCP Server / Webhook / Docker 部署冒烟
```
