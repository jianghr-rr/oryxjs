# 008 数据模型

字段、可空性、物理列与五个索引以[设计 §4.2、§4.4](../../docs/react-session-and-cli-design.md) 为准。仅新增以下两表，保留登录 Session 和既有 LlmCall。

## AgentSession → agent_sessions

- workspaceId 为归一化绝对根路径 SHA-256 前 12 位十六进制。基础 id 为 workspaceId:channel:userId:agentName，channel 为 cli、web 或 scheduler。名称沿用 007，用户标识非空。
- 缺失 → 内存暂存 active（空 messages）→ 成功或达到上限后 upsert。保存保留 createdAt，更新 lastActiveAt；archivedAt 可空。archived 不复用，[世代规则](research.md)保留原记录。
- messages 为 Json。按既有 ModelMessage 联合类型校验 user、assistant（可选 reasoningContent、toolCalls）、tool（results）。校验调用编号、名称、顺序和紧邻关系，拒绝孤立、重复及缺失结果；完成轮次以 assistant 收尾。工作缓冲可暂含当前用户输入，不能直接作为完成记录写入。
- 保存不允许截断或覆盖已经提交的历史。PostgreSQL 仅提交阶段使用 Serializable 事务，若现存记录已归档或并发写入造成历史冲突则报告 CONFLICT，不重试工具。
- 列表按工作区、Agent、状态筛选，最近活跃在前，应用正整数上限。内存与 PostgreSQL 保持相同筛选语义。

## ToolInvocation → tool_invocations

- 每次分派一条独立记录，关联 sessionId、可空 traceId、agentName、toolCallId 和 toolName。审计早于首轮保存，无会话外键。
- argsRedacted 为 Json 对象；resultRedacted、errorMessage 可空；success 和 durationMs 据实记录，createdAt 由库生成。递归处理敏感键和文本；结果限 16 KiB（含截断标记，按 UTF-8 边界）。
- 未授权、查无工具、参数或沙箱拒绝与工具出错均保留失败记录；记录写入失败向外传播。与 llm_calls 通过 sessionId、traceId 对照。
