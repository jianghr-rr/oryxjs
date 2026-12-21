import {
  type AgentProfile,
  createLogger,
  type Logger,
  type OryxTool,
  type ToolLookup,
  type ToolSource,
} from "@oryxjs/core";

type Source = ToolSource;
interface RegistryEntry {
  readonly tool: OryxTool;
  readonly source: Source;
  readonly serverName?: string;
}

function isAuthorized(entry: RegistryEntry, profile: AgentProfile): boolean {
  if (!profile.tools.includes(entry.tool.name)) return false;
  if (entry.source === "mcp" && entry.serverName !== undefined) {
    return profile.mcpServers.includes(entry.serverName);
  }
  return true;
}

export class ToolRegistry implements ToolLookup {
  private readonly entries = new Map<string, RegistryEntry>();
  constructor(private readonly logger: Pick<Logger, "warn"> = createLogger()) {}
  register(tool: OryxTool, source: Source = "builtin", serverName?: string) {
    const existing = this.entries.get(tool.name);
    if (existing) {
      this.logger.warn(
        {
          module: "tool",
          event: "tool_duplicate_ignored",
          source,
          existing: existing.source,
          tool: tool.name,
        },
        "Duplicate tool ignored",
      );
      return false;
    }
    this.entries.set(tool.name, {
      tool,
      source,
      ...(serverName !== undefined && { serverName }),
    });
    return true;
  }
  registerMany(tools: readonly OryxTool[], source: Source = "builtin", serverName?: string) {
    for (const tool of tools) this.register(tool, source, serverName);
  }
  listAll() {
    return Array.from(this.entries.values(), (entry) => entry.tool);
  }
  getForProfile(profile: AgentProfile) {
    const result: OryxTool[] = [];
    for (const name of new Set(profile.tools)) {
      const entry = this.entries.get(name);
      if (entry && isAuthorized(entry, profile)) result.push(entry.tool);
    }
    return result;
  }
  getAllowedTool(name: string, profile: AgentProfile) {
    const entry = this.entries.get(name);
    return entry && isAuthorized(entry, profile) ? entry.tool : undefined;
  }
  getToolSource(name: string, profile: AgentProfile): ToolSource | undefined {
    const entry = this.entries.get(name);
    return entry && isAuthorized(entry, profile) ? entry.source : undefined;
  }
}
