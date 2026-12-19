# 009 公共契约增量

以[上游 §4、§6](../../../docs/tool-mcp-and-notify-design.md)为准。保留 007/008 已导出符号与签名。

- **@oryxjs/core**：导出 sandboxConfigSchema、SandboxConfig；workspaceConfigSchema 解析后的 sandbox 为有默认值的只读配置。新增 mcpServerConfigSchema、McpServerConfig 和 loadMcpServersConfig(rootDir?, env?)，返回包含只读 servers 的配置。复用现有工作区寻址、异常与占位处理。
- **@oryxjs/tool**：导出 defineTool、DefineToolOptions、ToolRegistry（register、registerMany、ToolLookup 三方法）、createBuiltinTools、WhitelistSandbox、createWhitelistSandbox、NotifyTarget、NotifyChannelAdapter、WebhookPayloadFormat、WebhookNotifyAdapter、createNotifyTool、McpClientService（connectAll、closeAll）、McpToolAdapter。七个工具的参数严格遵循 §4.3 Phase 1；Shell 的 cwd 也需 FILE_READ。执行参数支持 signal；继续导出 TOOL_PACKAGE_INFO。
- **CLI**：`oryxjs tool list [--agent <name>] [--with-mcp] [--json]` 输出 name/description 数组。显式选项或非空服务配置启用发现，空配置不启动进程。`chat` 使用同一套注册和过滤规则，保留 --ephemeral 与持久模式。注入的 ToolLookup 优先。诊断写 stderr，退出码沿用 008。
- **失败**：非法参数拒绝且不调用沙箱；白名单拒绝抛 SandboxViolationError，错误文本不拼接敏感目标。连接或发现失败隔离单个服务；调用失败映射 ToolResult。服务配置语法错误须可定位但不得回显原文。无新增 REST、数据库或 Agent 字段。
