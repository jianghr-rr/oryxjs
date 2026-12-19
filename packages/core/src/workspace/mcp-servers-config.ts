import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { OryxError } from "../errors/oryx-error.js";
import {
  interpolateEnvVars,
  parseYaml,
  resolveWorkspaceRoot,
  validationError,
} from "./workspace-config.js";

export const mcpServerConfigSchema = z
  .strictObject({
    name: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
    transport: z.literal("stdio"),
    command: z
      .string()
      .trim()
      .min(1)
      .regex(/^[^\0]+$/),
    args: z.array(z.string()).default([]).readonly(),
    cwd: z
      .string()
      .trim()
      .min(1)
      .regex(/^[^\0]+$/)
      .optional(),
    env: z
      .record(z.string().regex(/^[A-Za-z_][A-Za-z_0-9]*$/), z.string())
      .readonly()
      .optional(),
    timeout_ms: z.int().positive().max(2147483647).default(30000),
  })
  .transform(({ timeout_ms, ...server }) => ({ ...server, timeoutMs: timeout_ms }))
  .readonly();
export type McpServerConfig = z.infer<typeof mcpServerConfigSchema>;
const configSchema = z.strictObject({ servers: z.array(mcpServerConfigSchema) });
export async function loadMcpServersConfig(
  rootDir?: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ readonly servers: readonly McpServerConfig[] }> {
  const file = join(resolveWorkspaceRoot(rootDir, env), "mcp_servers.yaml");
  let source: string;
  try {
    source = await readFile(file, "utf8");
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT")
      return { servers: [] };
    throw new OryxError("Cannot read mcp_servers.yaml", { code: "INTERNAL_ERROR", cause });
  }
  const parsed = configSchema.safeParse(parseYaml(source));
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.slice(0, 3).join(".") || "root";
    throw validationError(
      "Invalid mcp_servers.yaml: " +
        path +
        (path.endsWith(".transport") ? " (only stdio is supported)" : ""),
    );
  }
  const seen = new Set<string>();
  const servers = parsed.data.servers.map((server) => {
    if (seen.has(server.name)) throw validationError("Duplicate server name in mcp_servers.yaml");
    seen.add(server.name);
    if (!server.env) return server;
    const variables = Object.entries(server.env).map(([key, value]) => [
      key,
      interpolateEnvVars(value, env),
    ]);
    return Object.freeze({ ...server, env: Object.freeze(Object.fromEntries(variables)) });
  });
  return { servers: Object.freeze(servers) };
}
