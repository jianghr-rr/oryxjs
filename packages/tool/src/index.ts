import type { AppInfo } from "@oryxjs/core";

export { createBuiltinTools } from "./builtin-tools.js";
export { type DefineToolOptions, defineTool } from "./define-tool.js";
export { McpClientService } from "./mcp-client-service.js";
export { McpToolAdapter } from "./mcp-tool-adapter.js";
export * from "./notify.js";
export { ToolRegistry } from "./tool-registry.js";
export {
  CliUserInteraction,
  UnsupportedUserInteraction,
  type UserInteraction,
} from "./user-interaction.js";
export {
  DuckDuckGoSearchProvider,
  type SearchProvider,
  type WebSearchResultItem,
} from "./web-search.js";
export * from "./whitelist-sandbox.js";

export const TOOL_PACKAGE_INFO: AppInfo = {
  name: "@oryxjs/tool",
  version: "0.1.0",
};
