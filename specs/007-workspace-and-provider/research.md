# Phase 0：实施前核对

依据：[设计 §3、§8–9](../../docs/workspace-and-provider-design.md)、[宪章 v2.0.0](../../.specify/memory/constitution.md)、[ADR-0001 §4.1](../../docs/adr/0001-postgresql-prisma7-persistence.md)。2026-12-16，分支 `feat/docker-tencent-deploy-sync`，HEAD `cd31c68`，Node v24.4.1、pnpm 11.5.2。开始时仅三份 chapter3 设计文档未跟踪。无阻塞性需求歧义。

| 决定                                    | 现仓依据与原因                                                                                                                                                                                                      | 排除方案                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 复用 context、OryxError、pino           | [core 入口](../../packages/core/src/index.ts) 已导出所需底座。日志按字段脱敏，不能清洗错误字符串；只记录安全摘要                                                                                                    | 另建全局当前 Agent、直接序列化错误链或 YAML            |
| 先切正文，再解析 YAML，按字段复制并插值 | §4.2 要求隔离消息文本；先做全文替换会影响 YAML 结构，共享别名对象原地改写也会污染其他字段                                                                                                                           | 全文替换、递归展开任意配置                             |
| 单步模型适配与显式路由                  | [provider](../../packages/provider/package.json) 目前仅依赖 core，锁文件无目标 SDK。工具定义从零构造；关闭隐式重试以满足单请求预期                                                                                  | 透传工具对象、使用自动多步或缺省路由                   |
| 先判定模型结果，再等待一次审计          | 成功审计异常若进入模型失败分支，会把一次成功误写为第二条失败；两者必须分开                                                                                                                                          | 审计异步放任、捕获所有异常并重新记账                   |
| 追加 PostgreSQL 迁移                    | [004 数据模型](../004-postgres-prisma7-storage/data-model.md) 明确预留内核表演进；现有初始迁移只建四张认证表。[006](../006-docker-tencent-deploy-sync/spec.md) 要求运行容器无迁移权限。ADR 已解释技能旧 SQLite 措辞 | 改写初始迁移、依赖未建的会话表                         |
| 包外装配真实冒烟                        | [根 Vitest](../../vitest.config.ts) 仅收集 apps 和 packages；三包均导出 dist。用独立测试目录引用构建后的公共入口，避免不同 core 实例导致 traceId 丢失                                                               | provider 增加 storage 依赖、默认测试探测密钥后自动联网 |

**实施时才可核实**：TBD-1 依安装结果记录版本、peer、构建脚本和本地声明位置；若需额外依赖、放行构建或无法核实 SDK，按技能暂停。TBD-2 由本地环境提供；缺项只报告变量名，不作为通过证据。

## 安装核实（T001–T002）

pnpm 11.5.2：yaml 2.9.1、ai 7.1.5、@ai-sdk/openai-compatible 3.0.105、@ai-sdk/openai 4.0.134、@ai-sdk/anthropic 4.0.120，复用 zod 4.6.7。无新增原生放行或 peer 冲突，pnpm audit --audit-level=high 无已知漏洞。

- yaml/dist/public-api.d.ts:35 与 options.d.ts:37、185：parse、prettyErrors、maxAliasCount。
- ai/dist/index-rvUAbHsi.d.ts:348、1036、1835、5895、6274：usage、maxRetries、abortSignal、finalStep、reasoningText、generateText。@ai-sdk/provider-utils/dist/index.d.ts:335、363、907、1999、2606：工具消息、jsonSchema、ModelMessage、tool。
- 三个厂商包 dist/index.d.ts：openai-compatible:421、openai:5278、anthropic:2543 均提供命名工厂；兼容协议可通过 reasoning 片段和 reasoningEffort 传递推理信息。
