# 008 验收指南（实施后执行）

仓库根使用 Node ≥22.13、pnpm 11.5.2。以下均为预期结果，[实测记录](tasks.md)另填。

## 离线与轻命令

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @oryxjs/core test
pnpm --filter @oryxjs/cli test
export ORYXJS_ROOT="$(mktemp -d)/.oryxjs"
node apps/cli/dist/index.js init
node apps/cli/dist/index.js init
node apps/cli/dist/index.js profile list --json
node apps/cli/dist/index.js agent create demo
node apps/cli/dist/index.js agent show demo --json
node apps/cli/dist/index.js agent delete demo
node apps/cli/dist/index.js provider list --json
node apps/cli/dist/index.js tool list --agent default --json
node apps/cli/dist/index.js status --json
env -u DATABASE_URL node apps/cli/dist/index.js session list --json
```

在空白工作区、无凭据下执行。第二次 init 跳过已有文件，默认 Agent 可查，demo 原文件移入 archive。JSON 可解析，无密钥。最后一条预期退出 1、stdout 为空、stderr 单行提示。离线模型替身验证热读、顺序、上限、取消、临时两轮与 EOF。

## 真实 PostgreSQL，模型离线

按 [004 指南](../004-postgres-prisma7-storage/quickstart.md) 准备 PostgreSQL 16 独立空测试库。迁移命令单独注入 DIRECT_URL，集成测试用同一库的 DATABASE_URL。

```sh
docker compose up -d postgres
pnpm db:deploy
pnpm --filter @oryxjs/storage test:integration
```

预期既有迁移和两张新表可应用；销毁客户端后重建，完整恢复消息与调用编号；直接读审计列核对脱敏、索引与状态，既有认证和模型审计仍通过。

## 真实模型，单独记录

在上面的临时工作区填入实际 Provider 与模型名，密钥只从环境注入。准备已迁移的本地库与 DATABASE_URL。

```sh
node apps/cli/dist/index.js chat --ephemeral
node apps/cli/dist/index.js chat --agent default --user local
node apps/cli/dist/index.js chat --profile default --user local
node apps/cli/dist/index.js session list --agent default --limit 5 --json
```

临时模式两轮后 /exit。第一次持久对话记住“青柠”，修改 AGENT.md 正文并在第二轮观察新指令，/quit 退出；重开询问暗号后 EOF。核对同一个会话、消息数和 llm_calls，临时对话不落库。缺真实环境时登记未验证。MCP、Webhook 不属于本切片。

## 收尾

```sh
pnpm verify
pnpm build
```

依次要求 Biome、类型检查、Vitest、audit 和全仓构建通过。评审修复后重跑，按 [计划](plan.md) 记录十项核查。
