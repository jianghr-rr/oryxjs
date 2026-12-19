import { basename } from "node:path";
import { isOryxError, OryxError, redactSensitiveText } from "@oryxjs/core";
import type { Command } from "commander";
import type { CliContext } from "./cli-io.js";
import { archiveAgent, createAgent, init, nameSchema, profiles, providers } from "./workspace.js";

async function getAgent(ctx: CliContext, input: string) {
  const name = nameSchema.parse(input);
  const { registry } = await profiles(ctx, await providers(ctx.root));
  const profile = registry.get(name);
  if (!profile) throw new OryxError("Agent not found", { code: "NOT_FOUND" });
  return profile;
}
export function registerLightCommands(program: Command, ctx: CliContext) {
  program
    .command("init")
    .description("Initialize workspace")
    .action(() => init(ctx));
  program
    .command("status")
    .option("--json")
    .action(async (opts) => {
      let declared: Awaited<ReturnType<typeof providers>> = [];
      let config = "ok";
      try {
        declared = await providers(ctx.root);
      } catch (error) {
        if (!isOryxError(error) && !(error instanceof Error && error.name === "ZodError"))
          throw error;
        config = isOryxError(error) ? error.message : "Invalid config.yaml";
      }
      const { registry, errors } = await profiles(ctx, declared);
      ctx.print(
        {
          root: ctx.root,
          config,
          agents: registry.list().length,
          invalidAgents: errors.length,
          providers: declared.map((p) => p.name),
          databaseConfigured: Boolean(process.env.DATABASE_URL?.trim()),
        },
        opts.json,
      );
    });
  const agent = program.command("agent").alias("profile");
  agent
    .command("create <name>")
    .option("--provider <p>")
    .option("--model <m>")
    .action((name, opts) => createAgent(ctx, name, opts));
  agent
    .command("delete <name>")
    .description("Archive agent")
    .action((name) => archiveAgent(ctx, name));
  agent
    .command("list")
    .option("--json")
    .action(async (opts) => {
      const { registry, errors } = await profiles(ctx, await providers(ctx.root));
      ctx.print(
        {
          agents: registry.list().map((p) => ({
            name: p.name,
            provider: p.provider.name,
            model: p.provider.model,
            toolCount: p.tools.length,
          })),
          errors: errors.map((e) => ({
            directory: basename(e.agentDir),
            message: e.error.message,
          })),
        },
        opts.json,
      );
    });
  agent
    .command("show <name>")
    .option("--json")
    .action(async (name, opts) => {
      const p = await getAgent(ctx, name);
      ctx.print(
        {
          ...p,
          notifyChannels: p.notifyChannels.map(({ name, type }) => ({
            name,
            type,
            config: "[REDACTED]",
          })),
          instructions: redactSensitiveText(p.instructions).slice(0, 300),
        },
        opts.json,
      );
    });
  program
    .command("provider")
    .command("list")
    .option("--json")
    .action(async (opts) => ctx.print(await providers(ctx.root), opts.json));
  program
    .command("tool")
    .command("list")
    .option("--agent <name>")
    .option("--with-mcp", "Discover tools from configured local MCP servers")
    .option("--json")
    .action(async (opts) => {
      const profile = opts.agent !== undefined ? await getAgent(ctx, opts.agent) : undefined;
      const { withTools } = await import("./tool-runtime.js");
      await withTools(
        ctx,
        {
          withMcp: opts.withMcp,
          ...(profile !== undefined && { allowedMcpServers: profile.mcpServers }),
        },
        async (registry) => {
          const tools = profile ? registry.getForProfile(profile) : registry.listAll();
          ctx.print(
            tools.map(({ name, description }) => ({ name, description })),
            opts.json,
          );
        },
      );
    });
}
