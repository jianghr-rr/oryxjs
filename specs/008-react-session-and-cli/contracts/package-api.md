# 008 包与命令契约索引

精确字段与参数见[设计 §4.2、§5、§6](../../../docs/react-session-and-cli-design.md)。本页列出落位和衔接点。

| 对外入口                                                                                                                                    | 消费者与约束                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| core：LlmChatPort、ToolLookup、LongTermMemoryReader、SandboxActionType、SandboxAction、Sandbox、SandboxViolationError                       | chat 接收与既有 ProviderService 相同的请求，返回 Promise<LlmResponse>；拒绝为同步 FORBIDDEN。记忆可缺省。        |
| core：ContextLoader、PromptBuilder、truncateMessagesByTurns、ToolExecutor、ReActLoop                                                        | 每次构建重读；授权工具子集；仅执行器分派；终止原因 completed 或 max_iterations_reached。                         |
| core：AgentSession、AgentSessionStore、AgentSessionStatus、InboundChannelType、SessionManager、buildAgentSessionId、modelMessageArraySchema | 统一身份和整轮校验；按设计 findById、upsert、list。                                                              |
| core：AgentService.process、AgentProcessResult、ReActStopReason                                                                             | 传入工作区、Agent、渠道、用户、消息及可选信号，返回 sessionId、reply、iterations、stopReason。                   |
| core：ToolInvocationAuditInput、ToolInvocationAuditStore、redactAuditPayload、InMemoryAgentSessionStore、内存工具及模型审计                 | 临时执行和测试使用内存实现，两个审计端口均异步 record。                                                          |
| storage：PrismaAgentSessionStore、PrismaToolInvocationAuditStore                                                                            | 接受 PrismaClient，复用已有 getDb、disconnectDb、PrismaLlmCallAuditStore。支持可选 quiet，默认 false。           |
| CLI：init、status、agent list/create/show/delete、provider list、tool list、session list、chat                                              | 全局 --root；兼容 profile 和 chat --profile；--json 仅在 §6 指定命令提供。正常 0、运行失败 1、参数或配置错误 2。 |

CLI 的 CliIo、CliChannel、空 ToolLookup 和命令装配留在应用内部。轻命令不初始化 provider 或 storage；chat --ephemeral 不需要数据库，仍需要有效的模型配置。
