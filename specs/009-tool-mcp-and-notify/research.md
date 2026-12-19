# 009 前置核对与取舍

依据：[设计 §3–8](../../docs/tool-mcp-and-notify-design.md)、[宪章 v2](../../.specify/memory/constitution.md)、[ADR 0001](../../docs/adr/0001-postgresql-prisma7-persistence.md)。分支为 feat/docker-tencent-deploy-sync，前两切片包含未提交文件，按当前工作区增量修改。

| 决策                                   | 代码依据与理由                                                                                                                                                                                             | 排除的做法                                                           |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 沿用 008 的 ToolLookup 与 ToolExecutor | [执行器](../../packages/core/src/agent/tool-executor.ts) 先查 profile.tools，捕获异常并记录一次审计。[PromptBuilder](../../packages/core/src/agent/prompt-builder.ts) 同样筛选。可用工具取授权与已注册交集 | 用 mcpServers 隐式授权、让 SDK 调度、重复写审计                      |
| 命令级构造工具环境                     | [程序入口](../../apps/cli/src/program.ts) 默认注入 emptyTools，无法区分测试覆盖与生产。改可选注入，[轻命令](../../apps/cli/src/workspace.ts) 仍用声明视图，展示不执行工具                                  | 在解析命令前启进程；列表要求模型密钥或数据库                         |
| 使用官方 1.x SDK                       | 2026-12-16 查询 pnpm view：1.32.2 支持 Node >=18、Zod ^4.0，@cfworker/json-schema 为可选 peer。本地未安装，注册表元数据不能证明签名。授权安装后查本地 .d.ts                                                | 手写 JSON-RPC、引入远程传输或额外校验依赖                            |
| 配置与能力分离                         | [加载器](../../packages/core/src/workspace/agent-loader.ts) 已把 url 展开到 config，format 也是 config 字符串。[AgentService](../../packages/core/src/agent/agent-service.ts) 已提供 ALS。运行时按类型校验 | 新增 frontmatter 字段、把 URL 交给模型、依赖通用日志正则清理路径密钥 |
| 默认拒绝，白名单解析与实际操作同基准   | 工作区根是 .oryxjs 目录本身，§4.1 中相对路径基准为其父目录；保护实际根的配置和可启动程序的 mcp_servers.yaml。目录边界与敏感文件在规范化前后都核对                                                          | 直接用 process.cwd()、仅用字符串前缀、可改写自己的启动配置           |
| HTTP 统一手动跳转策略                  | GET 限跳且每跳重新检查，跨源不转发调用方头；POST 与通知遇跳转重验目标后拒绝重放，正文不会发给第二个站点。按字节限流并提前取消                                                                              | 自动跟随、完整缓冲后裁切                                             |

受信任范围：管理员维护的本地 stdio 声明决定可启动的服务，模型只能调用已注册授权工具；显式配置的环境值仅传对应进程。应用层白名单不约束已批准脚本及服务内部操作。DNS 重绑定按上游 TBD-1 留待后续。
