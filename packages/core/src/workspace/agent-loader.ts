import { lstat, readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { z } from "zod";
import { OryxError } from "../errors/oryx-error.js";
import { createLogger, type Logger } from "../logger/logger.js";
import { sanitizeErrorSummary } from "../logger/sanitize-log.js";
import { ProfileRegistry } from "./profile-registry.js";
import {
  interpolateEnvVars,
  parseYaml,
  reasoningEffortSchema,
  resolveWorkspaceRoot,
  validationError,
} from "./workspace-config.js";

const nameSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const nonempty = z.string().min(1);
const strings = z.array(nonempty).readonly();
const binding = z
  .object({
    name: nonempty,
    model: nonempty,
    temperature: z.number().min(0).max(2).optional(),
    max_output_tokens: z.int().positive().optional(),
    reasoning_effort: reasoningEffortSchema.optional(),
  })
  .transform(({ name, model, temperature, max_output_tokens, reasoning_effort }) => ({
    name,
    model,
    ...(temperature !== undefined && { temperature }),
    ...(max_output_tokens !== undefined && { maxOutputTokens: max_output_tokens }),
    ...(reasoning_effort && { reasoningEffort: reasoning_effort }),
  }))
  .readonly();

const schedule = z
  .object({
    id: nonempty,
    cron: nonempty,
    message: nonempty,
    timezone: nonempty
      .refine((timeZone) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone });
          return !/^[+-]/.test(timeZone);
        } catch {
          return false;
        }
      })
      .default("Asia/Shanghai"),
  })
  .readonly();

const settings = z
  .object({
    max_iterations: z.int().min(1).max(50).default(10),
    max_history_turns: z.int().min(1).max(200).default(20),
  })
  .transform((v) => ({ maxIterations: v.max_iterations, maxHistoryTurns: v.max_history_turns }))
  .readonly();

const notification = z.object({ name: nonempty.optional(), type: nonempty }).catchall(z.string());
export const agentFrontmatterSchema = z.object({
  name: nameSchema.optional(),
  description: nonempty,
  provider: binding,
  identity: z.object({ agent_name: nonempty.optional(), prompt: z.string().optional() }).optional(),
  tools: strings.default([]),
  mcp_servers: strings.default([]),
  channels: strings.default(["cli", "web"]),
  notify_channels: z.array(notification).default([]),
  schedules: z.array(schedule).readonly().default([]),
  bootstrap: strings.default(["AGENTS.md", "SOUL.md", "USER.md"]),
  settings: settings.prefault({}),
});

interface AgentOptions {
  readonly allowedProviderNames: ReadonlySet<string>;
  readonly env?: NodeJS.ProcessEnv;
}

export function deriveAgentProfile({
  agentDir,
  content,
  allowedProviderNames,
  env,
}: AgentOptions & { agentDir: string; content: string }) {
  const dir = resolve(agentDir);
  const name = basename(dir);
  if (!nameSchema.safeParse(name).success) throw validationError("Invalid agent directory name");
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(content);
  if (!match) throw validationError("Invalid AGENT.md frontmatter delimiters");
  const parsed = agentFrontmatterSchema.safeParse(parseYaml(match[1] ?? ""));
  if (!parsed.success)
    throw validationError(
      `Invalid AGENT.md field: ${String(parsed.error.issues[0]?.path[0] ?? "frontmatter")}`,
    );
  const data = parsed.data;
  if (data.name !== undefined && data.name !== name)
    throw validationError("Agent name must match its directory");
  if (!allowedProviderNames.has(data.provider.name))
    throw validationError("Unknown provider in AGENT.md");
  const notifyChannels = data.notify_channels.map(({ name, type, ...config }, index) => {
    if (!name && index !== 0) throw validationError("Missing notification channel name");
    if (config.url !== undefined) config.url = interpolateEnvVars(config.url, env);
    return { name: name ?? "default", type, config: Object.freeze(config) } as const;
  });
  return {
    name,
    description: data.description,
    ...(data.identity && {
      identity: {
        ...(data.identity.agent_name && { agentName: data.identity.agent_name }),
        ...(data.identity.prompt !== undefined && { prompt: data.identity.prompt }),
      } as const,
    }),
    provider: data.provider,
    tools: data.tools,
    mcpServers: data.mcp_servers,
    channels: data.channels,
    notifyChannels: Object.freeze(notifyChannels),
    schedules: data.schedules,
    bootstrap: data.bootstrap,
    settings: data.settings,
    instructions: content.slice(match[0].length),
    agentDir: dir,
  } as const;
}
export type AgentProfile = ReturnType<typeof deriveAgentProfile>;
export type AgentProviderBinding = AgentProfile["provider"];
export type AgentSettings = AgentProfile["settings"];
export type AgentNotifyChannelConfig = AgentProfile["notifyChannels"][number];
export type AgentScheduleConfig = AgentProfile["schedules"][number];

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

export async function loadAgentProfiles({
  rootDir,
  logger = createLogger(),
  ...options
}: AgentOptions & { rootDir?: string; logger?: Pick<Logger, "error"> }) {
  const registry = new ProfileRegistry();
  const errors: { agentDir: string; error: OryxError }[] = [];
  const agents = join(resolveWorkspaceRoot(rootDir, options.env), "agents");
  const parent = await statIfPresent(agents);
  if (!parent) return { registry, errors };
  if (!parent.isDirectory()) throw validationError("Expected a real agents directory");
  for (const entry of await readdir(agents, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || (!entry.isDirectory() && !entry.isSymbolicLink())) continue;
    const agentDir = join(agents, entry.name);
    try {
      if (!nameSchema.safeParse(entry.name).success || !(await lstat(agentDir)).isDirectory())
        throw validationError("Invalid agent directory or symbolic link");
      const path = join(agentDir, "AGENT.md");
      const file = await statIfPresent(path);
      if (!file) continue;
      if (!file.isFile()) throw validationError("Expected a regular AGENT.md file");
      const content = await readFile(path, "utf8");
      registry.register(deriveAgentProfile({ agentDir, content, ...options }));
    } catch (cause) {
      const error =
        cause instanceof OryxError
          ? cause
          : new OryxError("Cannot read AGENT.md", { code: "INTERNAL_ERROR" });
      errors.push({ agentDir, error });
      logger.error(
        { module: "workspace", event: "agent_load_failed", err: sanitizeErrorSummary(error) },
        "Failed to load AGENT.md, skipping agent",
      );
    }
  }
  return { registry, errors };
}
