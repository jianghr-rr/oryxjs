import {
  loadMcpServersConfig,
  type SandboxConfig,
  sandboxConfigSchema,
  type ToolLookup,
} from "@oryxjs/core";
import {
  createBuiltinTools,
  createWhitelistSandbox,
  McpClientService,
  ToolRegistry,
  type UserInteraction,
} from "@oryxjs/tool";
import type { CliContext } from "./cli-io.js";

export async function withTools(
  ctx: CliContext,
  options: {
    sandbox?: SandboxConfig;
    withMcp?: boolean;
    allowedMcpServers?: readonly string[];
    userInteraction?: UserInteraction;
  },
  run: (tools: ToolLookup) => Promise<void>,
) {
  if (ctx.tools) return run(ctx.tools);
  // Listing only needs descriptors. Never expand model credentials to build them.
  const sandbox = createWhitelistSandbox(
    options.sandbox ?? sandboxConfigSchema.parse({}),
    ctx.root,
  );
  const registry = new ToolRegistry(ctx.logger);
  registry.registerMany(createBuiltinTools(sandbox, { userInteraction: options.userInteraction }));
  const { servers: configuredServers } = await loadMcpServersConfig(ctx.root);
  const servers =
    options.allowedMcpServers === undefined
      ? configuredServers
      : configuredServers.filter((server) => options.allowedMcpServers?.includes(server.name));
  const mcp = new McpClientService(registry, ctx.logger);
  try {
    if (options.withMcp || servers.length) await mcp.connectAll(servers);
    await run(registry);
  } finally {
    await mcp.closeAll();
  }
}
