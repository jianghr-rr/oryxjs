# Phase 1：数据与状态

以[设计 §4.1–4.5](../../docs/workspace-and-provider-design.md) 的字段名、可空性、校验范围、默认值与映射为准。

| 对象                                       | 来源和约束                                                                                                 | 生命周期                                                                              |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| WorkspaceConfig / ProviderConnectionConfig | §4.3；名称唯一，连接凭证与 Agent 分离；保留可选 sandbox、memory                                            | 全局加载失败即停止；成功后按名称建索引                                                |
| AgentProfile                               | §4.3；目录名是唯一标识，绑定一个已声明连接；模型与生成参数归 Agent。通知配置沿用字符串字典，调度消息是文本 | 有效项进入 ProfileRegistry，坏项进入 errors。请求作用域结束释放当前引用               |
| ModelMessage / LlmPrompt / OryxTool        | §4.4；保留消息顺序和 toolCallId，工具仅投影名称、描述和输入 Schema                                         | 单步提交，返回文本或请求列表；结果由上层配对                                          |
| LlmResponse / LlmUsage                     | §4.4；用量逐项保留真实 0，缺失或非数值为 null                                                              | 模型完成后测量耗时，成功审计后返回                                                    |
| LlmCallAuditInput → LlmCall                | §4.4–4.5；一条实际调用对应一次写入，审计主键独立，traceId 可空，sessionId 非空无外键                       | 追加到 llm_calls；按 (sessionId, createdAt)、traceId、(agentName, createdAt) 索引查询 |

不持久化 Prompt、连接配置或原始异常。模型失败先尝试写失败记录；双失败保留模型原因。模型成功而审计失败时不补写虚假的模型失败记录。
