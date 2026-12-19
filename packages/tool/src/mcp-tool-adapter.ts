import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { CallToolResultSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import { type OryxTool, redactAuditText } from "@oryxjs/core";
import { z } from "zod";
import { failure, success } from "./define-tool.js";

const params = z.record(z.string(), z.json());
export class McpToolAdapter implements OryxTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Tool["inputSchema"];
  // Only descriptors belong in a serialized tool, never a transport or its environment.
  readonly #client: Client;
  readonly #secrets: readonly string[];
  private readonly validate;
  constructor(
    client: Client,
    tool: Tool,
    private readonly timeoutMs: number,
    secrets: readonly string[] = [],
  ) {
    this.#client = client;
    this.#secrets = secrets;
    this.name = tool.name;
    this.description = redactAuditText(tool.description || tool.name);
    this.inputSchema = tool.inputSchema;
    this.validate = new AjvJsonSchemaValidator().getValidator(tool.inputSchema);
  }
  async execute(
    input: Readonly<Record<string, unknown>>,
    options?: { readonly signal?: AbortSignal },
  ) {
    const parsed = params.safeParse(input);
    if (!parsed.success || !this.validate(parsed.data).valid)
      return failure("Invalid MCP tool arguments");
    const signal = options?.signal;
    signal?.throwIfAborted();
    try {
      const result = CallToolResultSchema.parse(
        await this.#client.callTool(
          { name: this.name, arguments: parsed.data },
          CallToolResultSchema,
          { signal, timeout: this.timeoutMs },
        ),
      );
      let content =
        result.content
          .map((part) => (part.type === "text" ? part.text : JSON.stringify(part)))
          .join("\n") || JSON.stringify(result.structuredContent ?? {});
      for (const secret of this.#secrets)
        if (secret) content = content.replaceAll(secret, "[REDACTED]");
      const safe = redactAuditText(content);
      return result.isError ? failure(safe || "MCP tool failed") : success(safe);
    } catch {
      signal?.throwIfAborted();
      return failure("MCP tool call failed");
    }
  }
}
