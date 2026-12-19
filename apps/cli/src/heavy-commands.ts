import { SessionManager } from "@oryxjs/core";
import type { Command } from "commander";
import { z } from "zod";
import type { CliContext } from "./cli-io.js";
import { nameSchema } from "./workspace.js";
export function registerHeavyCommands(program: Command, ctx: CliContext) {
  program
    .command("chat")
    .description("Chat with an agent; /quit or /exit to finish")
    .option("--agent <name>")
    .option("--profile <name>", "Alias for --agent")
    .option("--user <id>", "User identifier", "local")
    .option("--ephemeral", "Keep conversation and audits in memory")
    .action(async (opts) => {
      const agent = nameSchema.parse(opts.agent ?? opts.profile ?? "default");
      const user = z
        .string()
        .trim()
        .min(1)
        .regex(/^[^:\0]+$/)
        .parse(opts.user);
      const { chat } = await import("./runtime.js");
      await chat(ctx, agent, user, Boolean(opts.ephemeral));
    });
  program
    .command("session")
    .command("list")
    .option("--agent <name>")
    .option("--limit <n>")
    .option("--json")
    .action(async (opts) => {
      const agentName = nameSchema.optional().parse(opts.agent);
      const limit = z.coerce.number().int().positive().max(2147483647).optional().parse(opts.limit);
      const workspaceId = SessionManager.workspaceId(ctx.root);
      const { withDatabase } = await import("./runtime.js");
      await withDatabase(async (db, storage) => {
        const rows = await new storage.PrismaAgentSessionStore(db).list({
          workspaceId,
          agentName,
          limit,
        });
        ctx.print(
          rows.map(({ id, channel, agentName, status, messages, lastActiveAt }) => ({
            id,
            channel,
            agentName,
            status,
            messageCount: messages.length,
            lastActiveAt,
          })),
          opts.json,
        );
      });
    });
}
