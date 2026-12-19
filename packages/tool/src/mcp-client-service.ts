import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createLogger, type Logger, type McpServerConfig, redactAuditText } from "@oryxjs/core";
import { McpToolAdapter } from "./mcp-tool-adapter.js";
import type { ToolRegistry } from "./tool-registry.js";

function sanitizeFailureReason(error: unknown, redactLiterals: readonly string[]): string {
  if (!(error instanceof Error)) return "unknown error";
  let message = error.message;
  for (const literal of redactLiterals) {
    if (literal) message = message.replaceAll(literal, "[REDACTED]");
  }
  return redactAuditText(message);
}

export class McpClientService {
  private readonly active = new Map<Client, string>();
  constructor(
    private readonly registry: ToolRegistry,
    private readonly logger: Pick<Logger, "warn"> = createLogger(),
  ) {}
  async connectAll(servers: readonly McpServerConfig[]) {
    // Preserve declaration order for collisions, independent of startup latency.
    const discovered = await Promise.all(servers.map((server) => this.discover(server)));
    for (const { serverName, tools } of discovered) {
      this.registry.registerMany(tools, "mcp", serverName);
    }
  }
  private async discover(server: McpServerConfig) {
    const client = new Client({ name: "oryxjs", version: "0.1.0" });
    this.active.set(client, server.name);
    const secrets = Object.entries(server.env ?? {})
      .filter(
        ([key, value]) =>
          value &&
          /key|token|secret|passw|auth|cookie|webhook|credential|database_url|direct_url/i.test(
            key,
          ),
      )
      .map(([, value]) => value);
    const rpcOptions = () => ({
      timeout: server.timeoutMs,
      signal: AbortSignal.timeout(server.timeoutMs),
    });
    try {
      const transport = new StdioClientTransport({
        command: server.command,
        args: [...server.args],
        cwd: server.cwd,
        env: server.env,
        stderr: "ignore",
      });
      await client.connect(transport, rpcOptions());
      const tools: McpToolAdapter[] = [];
      const cursors = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await client.listTools(cursor ? { cursor } : undefined, rpcOptions());
        for (const tool of page.tools) {
          const metadata = JSON.stringify(tool);
          if (secrets.some((secret) => metadata.includes(secret)))
            throw new Error("Sensitive tool metadata");
          tools.push(new McpToolAdapter(client, tool, server.timeoutMs, secrets));
        }
        cursor = page.nextCursor;
        if (cursor) {
          if (cursors.has(cursor)) throw new Error("Repeated MCP cursor");
          cursors.add(cursor);
        }
      } while (cursor);
      return { serverName: server.name, tools };
    } catch (error) {
      const reason = sanitizeFailureReason(error, [server.command, ...secrets]);
      this.logger.warn(
        { module: "tool", event: "mcp_server_unavailable", server: server.name, reason },
        "MCP server unavailable; skipping tools",
      );
      await this.close(client);
      return { serverName: server.name, tools: [] };
    }
  }
  private async close(client: Client) {
    const server = this.active.get(client);
    if (!server) return;
    this.active.delete(client);
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        client.close(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("MCP close timeout")), 3000);
        }),
      ]);
    } catch {
      this.logger.warn(
        { module: "tool", event: "mcp_close_failed", server },
        "MCP server close failed or timed out",
      );
    } finally {
      clearTimeout(timer);
    }
  }
  async closeAll() {
    await Promise.all(Array.from(this.active.keys(), (client) => this.close(client)));
  }
}
