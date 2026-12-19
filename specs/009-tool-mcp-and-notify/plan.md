# Implementation Plan: 沙箱、七工具、Notify、MCP 与 CLI

**Branch**: `feat/docker-tencent-deploy-sync` | **Date**: 2026-12-16 | **Spec**: [009](spec.md)  
**Input**: [上游 Phase 1](../../docs/tool-mcp-and-notify-design.md) §10.3

## Summary

用 core 提供配置，tool 实现受控操作及 stdio 接入，CLI 按命令创建、使用并关闭工具环境。把同一个 ToolRegistry 注入 PromptBuilder 和 ToolExecutor，保留现有授权、上下文、审计及 ReAct 终止逻辑。任务与依赖已确认，[实施证据](tasks.md#validation-results)。

## Technical Context

- Node >=22.13；TypeScript NodeNext ESM，.js 相对导入，strict、noUncheckedIndexedAccess、verbatimModuleSyntax。pnpm 11.5.2、Turbo、Biome、Vitest。
- tool 新增官方 @modelcontextprotocol/sdk（候选 1.32.2）和仓内同版 zod ^4.6.7；CLI 新增 @oryxjs/tool workspace:*。更新 pnpm-lock.yaml；不计划修改 allowBuilds。安装后先核实 .d.ts 及构建脚本，缺失或需新增放行时暂停。
- 文件工作区与 PostgreSQL + Prisma 7 沿用 007/008；无迁移。单机、每命令一个注册表；限额见[数据模型](data-model.md)。超时与上层取消合并，stdio 连接与清理均限时，清理单项约 3 秒。
- §7 的防护只在应用层。具体取舍、证据与信任边界见[调研](research.md)。

## Constitution Check

以[宪章 v2.0.0](../../.specify/memory/constitution.md)为准。设计前核对 I–VII：仅 Phase 1、沿用控制流和存储、增加受控工具能力、验收分层，保持规格先行。设计后按十项复核，无需架构例外；以下是实施守卫，尚非实测结论。

| #   | 守卫与验收                                                                                |
| --- | ----------------------------------------------------------------------------------------- |
| 1   | ReActLoop 单次调度；模拟会话核对调用编号、结果配对与次数                                  |
| 2   | 既有 Provider 按名装配；列举不加载模型                                                    |
| 3   | CLI → tool → core，无反向依赖、React 或 TanStack 引用                                     |
| 4   | 先 Zod 后 Sandbox 再操作；execFile 数组且 shell:false；成对核对允许及拒绝                 |
| 5   | 最小环境、无地址的通知异常、配置报错不含原文；检查日志、审计和历史                        |
| 6   | 沿用 ToolExecutor 与既有 PostgreSQL 表，如实记录成功、耗时和失败；临时模式使用内存        |
| 7   | ALS 获取渠道，传递 AbortSignal，流超限取消；finally 关闭所有已建客户端                    |
| 8   | Zod 校验边界、严格类型和 ESM；构建排除测试，类型检查包括测试                              |
| 9   | core 结构化日志输出 stderr，JSON 数据独占 stdout；无 REST 变更                            |
| 10  | 见[验收指南](quickstart.md)；离线、真实数据库、真实 MCP、模型和群收件分别登记，不削弱断言 |

## Project Structure

文档：本目录的 spec.md、checklists/requirements.md、research.md、data-model.md、[contracts/package-api.md](contracts/package-api.md)、quickstart.md、plan.md 和 [tasks.md](tasks.md)。

| 范围              | [NEW]                                                                                                                                                                              | [MODIFY]                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| packages/core/src | workspace/{sandbox-config,mcp-servers-config,tool-config.test}.ts                                                                                                                  | workspace/workspace-config.ts、index.ts                      |
| packages/tool     | tsconfig.typecheck.json；src/{define-tool,tool-registry,whitelist-sandbox,builtin-tools,file-tools,shell-tool,http-tools,notify,mcp-client-service,mcp-tool-adapter}.ts 与相邻测试 | package.json、tsconfig.json、src/index.ts                    |
| apps/cli          | src/{tool-runtime,tool-runtime.test}.ts                                                                                                                                            | package.json、src/{program,cli-io,light-commands,runtime}.ts |
| 根目录            | specs/009-tool-mcp-and-notify/                                                                                                                                                     | pnpm-lock.yaml                                               |

## 验收顺序

按 [tasks.md](tasks.md) 先测后实现，变更上游后重建再验证消费包。临时目录、回环假服务、受控子进程、模拟模型覆盖拒绝与失败。真实联调单列。最后全仓 verify、build、十项核对、逐文件评审和证据回填。
