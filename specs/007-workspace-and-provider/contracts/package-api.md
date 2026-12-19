# Phase 1：包入口与调用边界

[设计 §4、§5、§6.1](../../../docs/workspace-and-provider-design.md) 定义完整字段及导出清单。以下为调用约束，实施前与任务一起确认。保留三个 `src/index.ts` 原有导出。

- **core / US1**：`resolveWorkspaceRoot` 返回绝对路径，`loadWorkspaceConfig` 读取其下配置。`workspaceConfigSchema`、`agentFrontmatterSchema` 校验输入；`interpolateEnvVars` 限定凭证字段，`redactSensitiveText` 清洗自由文本。`deriveAgentProfile` 派生单项，`loadAgentProfiles` 接收根目录与允许的 Provider 名集合，返回 `{ registry, errors }`；`ProfileRegistry` 提供 `register/get/has/list/remove`。`ProfileContext.agentProfile` 可选；`getCurrentAgentProfile()` 在作用域外返回 undefined。
- **core / US2、US3**：导出 §4.3–4.4 的只读类型；`LlmCallAuditStore.record(entry)` 返回 `Promise<void>`，不暴露 SDK、数据库类型。`OryxTool.execute` 留给后续工具执行层。
- **provider / US2**：`createProviderService` 用 providers 和必需的 auditStore 创建 `ProviderService`，支持按声明名称注入 `LlmModelAdapter`（含 `MockLlmModelAdapter`）和设置 timeoutMs。`chat({ sessionId, profile, prompt, signal })` 返回 `Promise<LlmResponse>`。`createVercelAiModelAdapter` 经 `toAiSdkMessages` 和 `toAiSdkToolSet` 单步调用；不把可执行能力、连接凭证或整份 Profile 传给模型。
- **storage / US3**：`PrismaLlmCallAuditStore` 实现 core 的写入端口，`createLlmCallAuditStore` 复用现有数据库客户端；从入口导出生成类型 `LlmCall`。调用方负责连接生命周期。

| 条件                             | 对外结果                                                 | 审计行为                                |
| -------------------------------- | -------------------------------------------------------- | --------------------------------------- |
| 配置缺失变量、重复名称、非法地址 | VALIDATION_ERROR，安全提示                               | 未发起调用                              |
| 未声明 Provider                  | 加载时隔离 Agent；调用时 NOT_FOUND                       | 不伪造实际调用                          |
| 模型成功                         | 审计成功才返回结果；审计失败抛 INTERNAL_ERROR            | 一次成功写入尝试                        |
| 模型失败                         | 抛 OryxError，保留原始 cause；审计也失败时额外记脱敏日志 | 一次失败写入尝试，失败前无用量则为 null |
