# Implementation Plan: 工作区、Agent 与模型调用审计

**Branch**: `feat/docker-tencent-deploy-sync` · 2026-12-16 · [规格 007](spec.md) · [上游设计](../../docs/workspace-and-provider-design.md)

## Summary

按 Q1 交付完整 Slice 1。先在 core 加载并隔离配置，建立模型、工具和审计端口，再由 provider 按名调用单步模型，storage 负责真实落库。包外冒烟入口把三者装配在一起。方案已确认并实施，实测记录见 [任务清单](tasks.md)。

## Technical Context

- 服务端 Node.js ≥22.13，pnpm 11.5.2、Turbo、TypeScript NodeNext ESM（相对路径 `.js`），`strict`、`noUncheckedIndexedAccess`、`verbatimModuleSyntax`。Zod v4 校验外部输入，pino 结构化日志，Biome、Vitest。
- 工作区文本留在文件系统。按 Q3 在 core 新增 `yaml`；按 Q2 在 provider 新增 `ai`、`@ai-sdk/openai-compatible`、`@ai-sdk/openai`、`@ai-sdk/anthropic`，并显式声明仓内已有的 `zod` v4 以校验模型工具参数。更新 `pnpm-lock.yaml`。预计无新增原生构建；保留 `pnpm-workspace.yaml` 现有放行项。版本、peer 和 SDK 签名在安装后、写实现前核实。
- D4：复用 PostgreSQL 16、Prisma 7 ESM、adapter-pg 与 pg；仅向 schema 追加 LlmCall。开发库使用 `pnpm --filter @oryxjs/storage db:migrate --name add_llm_calls` 生成，独立测试库使用 `pnpm db:deploy` 验证。DIRECT_URL 仅迁移，DATABASE_URL 仅运行时。
- 单机、每次请求一次模型调用，默认超时 60 秒，可按连接 options.timeout_ms 配置。依当前上游 §4.3–4.4、§10.1 映射 reasoning_effort 与 reasoning_content，省略未指定温度。模型路由表只允许已声明名称；调用结束后等待审计，不允许重试引起重复请求。

## Constitution Check

以[宪章 v2.0.0](../../.specify/memory/constitution.md) 和 [ADR-0001](../../docs/adr/0001-postgresql-prisma7-persistence.md) 为准。设计前核对 I–VII：范围、控制流、依赖方向、密钥边界、迁移、验收、规格顺序均有对应措施。设计后复核：下列十项无方案冲突，代码检查留至实施。

| #   | 约束与实施检查点                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | 只传工具说明与 Schema，禁止 execute、自动多步；双向转换保留角色、顺序与 toolCallId。ReAct 留给下一切片。             |
| 2   | Provider 显式 Map，未命中 NOT_FOUND；双 Mock 断言无回退。                                                            |
| 3   | provider → core ← storage；core 无内部依赖，无反向 React/TanStack，无 provider → storage。                           |
| 4   | 加载限定工作区路径，lstat 拒绝链接，Zod 校验；没有工具 IO、Shell 或绕过未来 Sandbox 的调用点。                       |
| 5   | 仅允许的标量插值，按路径构造新值；正文、身份、描述和定时消息保持原文。异常摘要脱敏，禁止记录凭据、原 YAML 或 cause。 |
| 6   | 显式版本化迁移，无 db push；每次实际模型调用仅尝试记账一次，保留真实 0 和未知 null。                                 |
| 7   | 复用 AsyncLocalStorage 读 traceId 和 profile；组合外部信号与超时，等待审计和清理。                                   |
| 8   | 严格类型、ESM、Zod，无 any 或抑制注释；校验本地 SDK 类型。                                                           |
| 9   | createLogger + OryxError，脱敏后记录，保留原始 cause 供调用方处理；无 HTTP 变更。                                    |
| 10  | 核心测试先行，默认 Mock、真实 PG、人工真实 LLM 分账；不跳过断言。                                                    |

## Project Structure

### Documentation

[调研](research.md) · [数据与状态](data-model.md) · [包契约](contracts/package-api.md) · [验证指南](quickstart.md) · [任务](tasks.md)

### Source Code

下表路径相对于各行目录，花括号表示同级文件。迁移目录时间戳由 Prisma 生成。

| 目录                | [NEW]                                                                                                                                                                                                                                           | [MODIFY]                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `packages/core`     | `src/workspace/{workspace-config,agent-loader,profile-registry,workspace-and-agent-loader.test}.ts`、`src/contracts/llm.ts`、`src/logger/{redact-sensitive-text,redact-sensitive-text.test}.ts`                                                 | `package.json`、`src/context/request-context.ts`、`src/index.ts` |
| `packages/provider` | `src/{model-adapter,mock-llm-model-adapter,vercel-ai-model-adapter,tool-schema-adapter,provider-service}.ts`、`src/{provider-service,tool-schema-adapter,vercel-ai-model-adapter}.test.ts`、`tsconfig.typecheck.json`、`vitest.smoke.config.ts` | `package.json`、`tsconfig.json`、`src/index.ts`                  |
| `packages/storage`  | `prisma/migrations/<timestamp>_add_llm_calls/migration.sql`、`src/{llm-call-audit-store,llm-call-audit-store.integration.test}.ts`                                                                                                              | `prisma/schema.prisma`、`src/index.ts`                           |
| 仓库根              | `tools/provider-smoke/{provider-smoke.integration.test.ts,tsconfig.json}`                                                                                                                                                                       | `pnpm-lock.yaml`                                                 |

## 验收顺序

1. 每项实现伴随 Vitest，先构建被依赖的 core；分包 test、typecheck 和 Biome。验证 §10.2 四个场景与 §5.2 双失败，用注入的模拟适配器和 SDK 边界断言，不请求外网。
2. 新库真实迁移，验证数据库回读与既有认证行为；模型冒烟由 `test:smoke` 单独启动，缺项只提示。MCP、Webhook 属后续切片。
3. 按 [quickstart](quickstart.md) 运行全仓门禁，复查十项约束与代码变更，修复后重跑。在任务文档中登记六类证据。
