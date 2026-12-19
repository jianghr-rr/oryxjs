# Implementation Plan: 补齐五个增强内置工具

**Branch**: `feat/docker-tencent-deploy-sync` | **Date**: 2026-12-16 | **Spec**: [010](spec.md)
**Input**: [设计 §10.3 Phase 2](../../docs/tool-mcp-and-notify-design.md)，继承 [009](../009-tool-mcp-and-notify/plan.md)。

## Summary

复用 defineTool、WhitelistSandbox、ToolRegistry 和 ToolExecutor。实现五个声明式工具与两组可注入接口，让临时和持久对话共用一套工具及一个输入源。清单已确认；见[实施与验收记录](tasks.md#validation-results)。

## Technical Context

- Node >=22.13、TypeScript NodeNext ESM、相对导入带 .js，strict、noUncheckedIndexedAccess、verbatimModuleSyntax。沿用 Zod v4、Biome、Vitest、pnpm 和 Turbo。
- 文件操作基于 Node fs 与 path，查找限 200 条；终端共享 readline；检索复用现有 HTTP 限流、超时和重定向检查。细节见[取舍](research.md)、[数据](data-model.md)、[接口](contracts/package-api.md)。
- 仅 CLI → tool → core；无第三方依赖增量，包清单、pnpm-lock.yaml、allowBuilds 无需调整。沿用 PostgreSQL + Prisma 7，未涉及迁移。

## Constitution Check

按[现行宪章 v2.0.0](../../.specify/memory/constitution.md)核对 I–VII：设计前确认单机范围、权限管道及前序依赖已具备；设计后无架构例外。以下十项为实施与评审要求。

1. 沿用 ReActLoop 顺序调度、迭代上限与调用编号配对，不开启模型自动执行。
2. 保留显式模型路由；列表免模型凭据。
3. tool 不依赖 CLI、provider、storage、React 或 TanStack。
4. Zod → 沙箱 → 操作，编辑读写双授权、查找逐项授权、搜索先授权再调用；不执行外部命令。
5. 提问、响应、错误和审计核对脱敏，禁止回显凭据。
6. 复用 ToolExecutor 和现有审计存储，成功、失败、拒绝各记一次。
7. 保留 ALS 上下文，传递 signal，取消时释放流与读行等待，finally 关闭终端和 MCP。
8. 严格类型、ESM、Zod 校验外部数据，测试纳入类型检查。
9. 沿用结构化日志与 stderr 诊断，列表 JSON 独占 stdout，无 REST 变更。
10. 保留七项断言并扩至十二项；离线验证与真实联调分开登记。

## Project Structure

- [NEW] packages/tool/src/{edit-file,file-search,user-interaction,web-search,builtin-tools-phase2.test}.ts
- [MODIFY] packages/tool/src/{builtin-tools,index,oryx-tool-contract.test}.ts
- [MODIFY] apps/cli/src/{cli-channel,runtime,tool-runtime,tool-runtime.test}.ts
- [NEW] specs/010-enhance-builtin-tools/ 下的规格、检查表、调研、方案、数据、契约、验收与任务清单。

## 验收分层

见[验收指南](quickstart.md)。每个切片先补 Vitest，再实现并跑包级测试、类型与 Biome，重建 tool 后验证 CLI。离线覆盖临时文件、模拟终端、回环 HTTP、模拟模型及审计。真实终端、DuckDuckGo、模型、数据库分别登记。最后全仓 verify、build、评审与证据回填。
