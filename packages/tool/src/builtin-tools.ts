import { createEditFileTool } from "./edit-file.js";
import { createSearchFileTools } from "./file-search.js";
import { createFileTools } from "./file-tools.js";
import { createHttpTools } from "./http-tools.js";
import { createNotifyTool } from "./notify.js";
import { createShellTool } from "./shell-tool.js";
import {
  createAskUserTool,
  UnsupportedUserInteraction,
  type UserInteraction,
} from "./user-interaction.js";
import { createWebSearchTool, type SearchSource } from "./web-search.js";
import type { WhitelistSandbox } from "./whitelist-sandbox.js";

export function createBuiltinTools(
  sandbox: WhitelistSandbox,
  options: { userInteraction?: UserInteraction; search?: SearchSource } = {},
) {
  return [
    ...createFileTools(sandbox),
    createShellTool(sandbox),
    ...createHttpTools(sandbox),
    createNotifyTool(sandbox),
    createEditFileTool(sandbox),
    ...createSearchFileTools(sandbox),
    createAskUserTool(options.userInteraction ?? new UnsupportedUserInteraction()),
    createWebSearchTool(sandbox, options.search),
  ];
}
