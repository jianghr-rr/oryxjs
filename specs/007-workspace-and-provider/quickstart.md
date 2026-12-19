# 实施后验证指南

前提：Node ≥22.13、pnpm 11.5.2，实施和锁文件已就绪。在仓库根目录执行。本文是计划，实测结果记入 [tasks.md](tasks.md)。

## 1. 临时工作区与 Mock

```sh
pnpm install --frozen-lockfile
pnpm --filter @oryxjs/core build
pnpm --filter @oryxjs/core test
pnpm --filter @oryxjs/provider test
pnpm --filter @oryxjs/storage test
```

无需真实凭证。对照 [SC-001 至 SC-003](spec.md)：坏目录隔离、文本不展开、双模型计数 0/1、未知名称拒绝、工具执行 0 次，成功与失败各等待一次审计，双失败保留模型原因。

## 2. 本地 PostgreSQL 16

使用专用本地测试库。生成迁移的开发库和此处用于验证迁移的干净测试库分开。为迁移命令单独注入指向测试库的 `DIRECT_URL`，为集成命令注入同一库的 `DATABASE_URL`。沿用 [004 指南](../004-postgres-prisma7-storage/quickstart.md) 和本地 Compose 配置。

```sh
docker compose up -d --wait postgres
pnpm db:deploy
pnpm --filter @oryxjs/storage test:integration
```

预期：初始迁移与新增迁移应用成功；认证回归通过，唯一测试会话下可回读两条记录，核对索引、字段映射、真实用量与脱敏失败原因，测试只清理自身数据。

## 3. 手动真实模型冒烟

完成第 2 步，按[设计 §4.1、§6.2](../../docs/workspace-and-provider-design.md) 准备专用工作区，用 `ORYXJS_ROOT` 指向它。配置名为 `smoke` 的兼容连接与同名 Agent，连接中引用 `${ORYX_SMOKE_API_KEY}` 和 `${ORYX_SMOKE_BASE_URL}`，Agent 内填写与 `ORYX_SMOKE_MODEL` 一致的模型名。上述三个环境变量和 `DATABASE_URL` 均由本地注入。

```sh
pnpm --filter @oryxjs/core --filter @oryxjs/provider --filter @oryxjs/storage build
pnpm exec tsc -p tools/provider-smoke/tsconfig.json --noEmit
pnpm --filter @oryxjs/provider test:smoke
```

仅显式运行时调用一次。缺配置就报告缺项，不联网、不算通过。按唯一 `oneshot:<traceId>` 核对非空回复、同次成功记录和非空实际用量。完成后断开连接。

## 4. 全仓

```sh
pnpm verify
pnpm build
```

依次通过 Biome、类型检查、默认 Vitest、依赖审计与构建。依赖审计需访问注册表；默认模型测试离线。真实数据库与厂商结果单列。
