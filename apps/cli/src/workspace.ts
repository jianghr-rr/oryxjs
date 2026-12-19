import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadAgentProfiles, OryxError, redactSensitiveText } from "@oryxjs/core";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { CliContext } from "./cli-io.js";
export const nameSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const defaultBinding = { name: "openai", model: "gpt-4o-mini" };
const defaultModelByProvider: Readonly<Record<string, string>> = {
  openai: "gpt-4o-mini",
  kimi: "kimi-k3.1-pro",
  deepseek: "deepseek-chat",
  anthropic: "claude-sonnet-4-5",
};
function template(name: string, provider = defaultBinding) {
  return (
    "---\n" +
    stringify({ name, description: `Assistant ${name}`, provider, tools: [] }) +
    "---\nYou are a helpful assistant.\n"
  );
}
const files: Record<string, string> = {
  "config.yaml": stringify({
    providers: [{ name: "openai", protocol: "openai", api_key: `\${OPENAI_API_KEY}` }],
    sandbox: {
      file: { allowed_paths: [] },
      shell: { allowed_commands: [] },
      http: { allowed_domains: [] },
    },
  }),
  "mcp_servers.yaml": "servers: []\n",
  "AGENTS.md": "# Workspace instructions\n",
  "SOUL.md": "# Style and boundaries\n",
  "USER.md": "# User preferences\n",
  "memory/MEMORY.md": "## 核心记忆\n\n## 归档记忆\n",
  "agents/default/AGENT.md": template("default"),
};
function invalid(message: string): never {
  throw new OryxError(message, { code: "VALIDATION_ERROR" });
}
async function exists(path: string, dir: boolean) {
  const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (!stat) return false;
  if (dir ? !stat.isDirectory() : !stat.isFile())
    invalid("Invalid workspace path or symbolic link");
  return true;
}
async function ensureDir(path: string) {
  if (await exists(path, true)) return false;
  await mkdir(path);
  return true;
}
export async function init(ctx: CliContext) {
  const { root } = ctx;
  if (!(await exists(root, true))) await mkdir(root, { recursive: true });
  const report = (file: string, created: boolean) =>
    ctx.print((created ? "created " : "skipped (exists) ") + file);
  for (const dir of ["memory", "archive", "agents", "agents/default"])
    report(dir, await ensureDir(join(root, dir)));
  for (const [file, body] of Object.entries(files)) {
    const path = join(root, file);
    const present = await exists(path, false);
    if (!present) await writeFile(path, body, { flag: "wx" });
    report(file, !present);
  }
}
const scalar = z.string().trim().min(1);
const declarations = z.object({
  providers: z.array(
    z.object({
      name: scalar,
      protocol: z.enum(["openai", "openai-compatible", "anthropic"]),
      api_key: scalar,
      base_url: scalar.optional(),
      headers: z.record(z.string(), z.string()).optional(),
    }),
  ),
});
export async function providers(root: string) {
  const path = join(root, "config.yaml");
  if (!(await exists(path, false))) invalid("Missing config.yaml; run oryxjs init");
  const text = await readFile(path, "utf8");
  let raw: unknown;
  try {
    raw = parse(text, { prettyErrors: false, logLevel: "silent", maxAliasCount: 100 });
  } catch {
    invalid("Invalid config.yaml");
  }
  const seen = new Set<string>();
  return declarations.parse(raw).providers.map(({ name, protocol, api_key, base_url, headers }) => {
    if (seen.has(name)) invalid("Duplicate provider in config.yaml");
    seen.add(name);
    if (!base_url && protocol === "openai-compatible") invalid("Missing base_url");
    const vars = [api_key, base_url ?? "", ...Object.values(headers ?? {})].flatMap((v) =>
      Array.from(v.matchAll(/\$\{([A-Z_][A-Z0-9_]*)\}/g), (m) => m[1] ?? ""),
    );
    let baseUrl = base_url?.split(/[?#]/, 1)[0];
    if (base_url && !base_url.includes("${")) {
      const url = new URL(z.url({ protocol: /^https?$/ }).parse(base_url));
      baseUrl = redactSensitiveText(url.origin + url.pathname);
    }
    return {
      name,
      protocol,
      baseUrl,
      ready: vars.every((key) => Boolean(process.env[key]?.trim())),
    };
  });
}
export async function profiles(ctx: CliContext, declared: Awaited<ReturnType<typeof providers>>) {
  return loadAgentProfiles({
    rootDir: ctx.root,
    allowedProviderNames: new Set(declared.map((p) => p.name)),
    logger: ctx.logger,
    // Presentation-only: notification placeholders must never resolve to real URLs.
    env: new Proxy({}, { get: () => "[REDACTED]" }),
  });
}
export async function createAgent(ctx: CliContext, input: string, options: unknown) {
  const name = nameSchema.parse(input);
  const opts = z.object({ provider: scalar.optional(), model: scalar.optional() }).parse(options);
  const declared = await providers(ctx.root);
  const providerName =
    opts.provider ??
    (declared.some((p) => p.name === defaultBinding.name)
      ? defaultBinding.name
      : (declared[0]?.name ?? defaultBinding.name));
  const matchedProvider = declared.find((p) => p.name === providerName);
  if (!matchedProvider) invalid("Unknown provider; specify --provider");
  const model =
    opts.model ??
    defaultModelByProvider[providerName] ??
    (matchedProvider.protocol === "anthropic" ? "claude-sonnet-4-5" : defaultBinding.model);
  const binding = { name: providerName, model };
  const agents = join(ctx.root, "agents");
  await ensureDir(agents);
  const dir = join(agents, name);
  if (!(await ensureDir(dir))) throw new OryxError("Agent already exists", { code: "CONFLICT" });
  await writeFile(join(dir, "AGENT.md"), template(name, binding), { flag: "wx" });
  ctx.print(`created ${name}`);
}
export async function archiveAgent(ctx: CliContext, input: string) {
  const name = nameSchema.parse(input);
  const agents = join(ctx.root, "agents"),
    dir = join(agents, name);
  if (!(await exists(agents, true)) || !(await exists(dir, true)))
    throw new OryxError("Agent not found", { code: "NOT_FOUND" });
  const archive = join(ctx.root, "archive");
  await ensureDir(archive);
  const path = join(archive, `${name}-${new Date().toISOString().replaceAll(":", "-")}`);
  if (await exists(path, true)) throw new OryxError("Archive already exists", { code: "CONFLICT" });
  await rename(dir, path);
  ctx.print(`archived ${path}`);
}
