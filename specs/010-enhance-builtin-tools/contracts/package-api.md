# 010 公共契约增量

依据[上游 §4.2–3、§6.1、§6.3](../../../docs/tool-mcp-and-notify-design.md)，增量基于 [009](../../009-tool-mcp-and-notify/contracts/package-api.md)。

- `@oryxjs/tool` 导出 UserInteraction、CliUserInteraction、UnsupportedUserInteraction、SearchProvider、WebSearchResultItem 和 DuckDuckGoSearchProvider。ask 与 search 的参数、signal 及返回类型遵守 §4.2。
- 建议 `createBuiltinTools(sandbox, options?)` 允许注入 userInteraction 和成对的搜索 provider、目标 URL 构造函数；保留单参数调用，默认使用不支持交互的实现和 DuckDuckGo。注入仅在宿主装配时可用，模型无法指定搜索服务地址。
- 既有七项后追加 edit_file、grep、glob、ask_user、web_search。参数、Schema 和错误处理沿用 defineTool；权限拒绝保留 SandboxViolationError 供 ToolExecutor 审计。未授权的递归子项不得成为命中。
- CLI 保留 tool list 的 name/description 和 --json、--agent、--with-mcp。chat 和 chat --ephemeral 共用装配，显式 ToolLookup 仍优先，无新增命令、参数、Agent 字段或 API。
