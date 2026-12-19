# Implementation Plan: ReAct、会话审计与命令行对话

**Branch**: `feat/docker-tencent-deploy-sync` · 2026-12-16 · [规格 008](spec.md) · [上游设计](../../docs/react-session-and-cli-design.md)

## Summary

交付 Slice 2。先让用户免库管理工作区，再完成可单独运行的内存推理、持久化和终端对话。CLI 负责装配，AgentService 负责一次请求，只有 ToolExecutor 分派工具。状态：方案已确认并实施，验收见 [任务清单](tasks.md)。

## Technical Context

- Node.js ≥22.13、pnpm 11.5.2、Turbo、TypeScript NodeNext ESM（相对导入 .js），strict、noUncheckedIndexedAccess、noImplicitOverride、verbatimModuleSyntax。Zod v4、pino、Commander 15、node:readline/promises、Biome、Vitest。
- PostgreSQL 16、Prisma 7.10.1、adapter-pg。开发库用 migrate dev 生成版本化 SQL；独立测试库用 migrate deploy。DIRECT_URL 仅迁移，DATABASE_URL 仅运行时。
- CLI 新增 workspace:* 的 provider、storage，直接声明仓内已有 zod ^4.6.7 和 yaml ^2.9.1（输入校验、无凭据声明读取与安全序列化）。pnpm 更新锁文件，复用既有第三方包版本及原生构建配置，不改 allowBuilds。
- 给 storage 的 CreatePrismaClientOptions 增加可选 quiet，CLI 传 true 禁用 Prisma stdout 直写，保留默认调用行为。该增量契约与依赖已确认。
- 单机：轻命令只读写文件，不装配模型或连接池；临时模式仅连接模型；普通 chat 与 session list 探活、执行、finally 断连。每轮顺序执行，默认最多 10 次模型调用，提示保留最近 20 轮。

## Constitution Check

以[宪章 v2](../../.specify/memory/constitution.md)、[ADR-0001](../../docs/adr/0001-postgresql-prisma7-persistence.md) 为准。前置核对 I–VII：范围限单机、自控循环、单向依赖、受控操作、显式迁移、分层验收、先规格后实现。技能参考中的旧 SQLite 示例不适用。

| #   | 方案与实施核查点                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 复用单步 Provider，工具无 SDK 执行回调，按序回填，检查唯一编号及上限。                                                          |
| 2   | 显式按名路由，轻命令只检查配置声明；调用时缺凭据或未知来源不得降级。                                                            |
| 3   | CLI → provider/storage → core，CLI 也直接使用 core。无反向 UI 依赖，无循环。                                                    |
| 4   | 受限工作区路径、链接与名称验证先于 IO；工具经授权及参数校验，测试替身验证 Sandbox 拒绝无副作用。生产工具集为空，无 shell 执行。 |
| 5   | 不展开正文占位符，不打印连接配置，敏感键与文本递归脱敏，阻止凭据进入提示、日志、审计及展示。                                    |
| 6   | 独立审计，实际耗时与结果；会话只提交闭合轮次。显式 Prisma SQL，无启动迁移。                                                     |
| 7   | 请求作用域透传 traceId、userId、profile；逐步检查取消，等待所有异步写入与清理。                                                 |
| 8   | 严格 ESM，外部输入和数据库 JSON 经 Zod；禁止不安全断言与抑制。                                                                  |
| 9   | pino → stderr，数据 → stdout，OryxError 映射退出码；不新增 HTTP 路由。                                                          |
| 10  | 先列 Vitest，再做实现；离线、真实库和真实模型分记，保留全部断言。                                                               |

设计复核：以上十项有对应措施，无需宪章例外；实现证据见 [任务清单](tasks.md)。

## Project Structure

[调研](research.md) · [数据模型](data-model.md) · [契约](contracts/package-api.md) · [验收](quickstart.md) · [任务](tasks.md)。以下路径相对仓库根，测试与源码同目录，详见任务清单。

- [NEW] `packages/core/src/contracts/{agent-runtime,model-message}.ts`、`packages/core/src/agent/{context-loader,prompt-builder,tool-executor,react-loop,session-manager,agent-service,in-memory-stores}.ts`、`packages/core/src/logger/redact-audit-payload.ts`；[MODIFY] `packages/core/src/index.ts`。
- [NEW] `packages/storage/prisma/migrations/<timestamp>_add_agent_sessions_and_tool_invocations/migration.sql`、`packages/storage/src/{agent-session-store,tool-invocation-audit-store}.ts`；[MODIFY] `packages/storage/prisma/schema.prisma`、`packages/storage/src/{db,index}.ts`。
- [NEW] `apps/cli/src/{cli-io,workspace,light-commands,cli-channel,runtime,heavy-commands}.ts`；[MODIFY] `apps/cli/src/{program,index}.ts`、`apps/cli/package.json`、`pnpm-lock.yaml`。
- 复用 `packages/provider/src/provider-service.ts`，现有 chat 签名满足端口。范围不含 apps/web、packages/tool、packages/memory。

## Validation

各增量运行对应包 Vitest、typecheck 和 Biome，消费方前重建上游。独立库验证重连、索引和审计原值，真实模型另测终端跨进程续聊。最后执行 pnpm verify、pnpm build、十项自查和逐文件评审。详见 [quickstart](quickstart.md)。
