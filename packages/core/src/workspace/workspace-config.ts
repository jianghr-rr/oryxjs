import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { OryxError } from "../errors/oryx-error.js";
import { sandboxConfigSchema } from "./sandbox-config.js";

export function resolveWorkspaceRoot(
  rootDir?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return resolve(rootDir || env.ORYXJS_ROOT || ".oryxjs");
}

export function validationError(message: string) {
  return new OryxError(message, { code: "VALIDATION_ERROR" });
}

export function interpolateEnvVars(rawValue: string, env: NodeJS.ProcessEnv = process.env): string {
  return rawValue.replace(/\$\{([A-Z_][A-Z0-9_]*)\}/g, (_, name: string) => {
    const value = env[name];
    if (!value?.trim()) throw validationError(`Missing required environment variable: ${name}`);
    return value;
  });
}

// Never include the original YAML or a parser excerpt in diagnostics.
export function parseYaml(source: string): unknown {
  try {
    return parse(source, { prettyErrors: false, logLevel: "error", maxAliasCount: 100 });
  } catch {
    throw validationError("Invalid YAML syntax");
  }
}

export const reasoningEffortSchema = z.enum(["low", "medium", "high"]);
const optionsSchema = z
  .object({
    reasoning_effort: reasoningEffortSchema.optional(),
    timeout_ms: z.int().positive().max(2_147_483_647).optional(),
  })
  .transform(({ reasoning_effort, timeout_ms }) => ({
    ...(reasoning_effort && { reasoningEffort: reasoning_effort }),
    ...(timeout_ms && { timeoutMs: timeout_ms }),
  }))
  .readonly();

function configSchema(env: NodeJS.ProcessEnv) {
  const scalar = z.string().transform((value) => interpolateEnvVars(value, env));
  const connection = z
    .object({
      name: z.string().trim().min(1),
      protocol: z.enum(["openai-compatible", "openai", "anthropic"]),
      api_key: scalar.pipe(z.string().trim().min(1)),
      base_url: scalar.pipe(z.url({ protocol: /^https?$/ })).optional(),
      headers: z.record(z.string(), scalar).readonly().optional(),
      options: optionsSchema.optional(),
    })
    .superRefine((value, ctx) => {
      if (value.protocol === "openai-compatible" && !value.base_url)
        ctx.addIssue({ code: "custom", path: ["base_url"], message: "Missing base_url" });
    })
    .transform(({ api_key, base_url, ...rest }) => ({
      ...rest,
      apiKey: api_key,
      ...(base_url && { baseUrl: base_url }),
    }))
    .readonly();
  return z
    .object({
      providers: z.array(connection).readonly(),
      sandbox: sandboxConfigSchema,
      memory: z.unknown().optional(),
    })
    .superRefine(({ providers }, ctx) => {
      const names = new Set<string>();
      for (const { name } of providers) {
        if (names.has(name))
          ctx.addIssue({
            code: "custom",
            message: `Duplicate provider name in config.yaml: ${name}`,
          });
        names.add(name);
      }
    })
    .readonly();
}

export const workspaceConfigSchema = configSchema(process.env);
export type WorkspaceConfig = z.infer<typeof workspaceConfigSchema>;
export type ProviderConnectionConfig = WorkspaceConfig["providers"][number];
export type ProviderConnectionOptions = z.infer<typeof optionsSchema>;
export type ProviderProtocol = ProviderConnectionConfig["protocol"];
export type ReasoningEffort = z.infer<typeof reasoningEffortSchema>;

export async function loadWorkspaceConfig(
  rootDir?: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<WorkspaceConfig> {
  const path = join(resolveWorkspaceRoot(rootDir, env), "config.yaml");
  const source = await readFile(path, "utf8").catch((cause: NodeJS.ErrnoException) => {
    throw new OryxError("Cannot read config.yaml", {
      code: cause.code === "ENOENT" ? "NOT_FOUND" : "INTERNAL_ERROR",
      cause,
    });
  });
  const result = configSchema(env).safeParse(parseYaml(source));
  if (!result.success) {
    const issue = result.error.issues[0];
    if (issue?.code === "custom") throw validationError(issue.message);
    throw validationError(`Invalid config.yaml: ${issue?.path.slice(0, 3).join(".") || "root"}`);
  }
  return result.data;
}
