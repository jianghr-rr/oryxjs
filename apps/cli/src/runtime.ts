import { createInterface } from "node:readline/promises";
import {
  AgentService,
  type AgentSessionStore,
  ContextLoader,
  InMemoryAgentSessionStore,
  InMemoryLlmCallAuditStore,
  InMemoryToolInvocationAuditStore,
  type LlmCallAuditStore,
  loadAgentProfiles,
  loadWorkspaceConfig,
  OryxError,
  PromptBuilder,
  ReActLoop,
  SessionManager,
  ToolExecutor,
  type ToolInvocationAuditStore,
} from "@oryxjs/core";
import type { PrismaClient } from "@oryxjs/storage";
import { CliUserInteraction } from "@oryxjs/tool";
import { CliChannel } from "./cli-channel.js";
import type { CliContext } from "./cli-io.js";
import { withTools } from "./tool-runtime.js";

interface Stores {
  sessions: AgentSessionStore;
  llm: LlmCallAuditStore;
  tool: ToolInvocationAuditStore;
}
export async function withDatabase(
  run: (db: PrismaClient, storage: typeof import("@oryxjs/storage")) => Promise<void>,
) {
  const storage = await import("@oryxjs/storage");
  try {
    let db: PrismaClient;
    try {
      db = storage.getDb({ quiet: true });
      await db.$queryRaw`SELECT 1`;
    } catch (cause) {
      throw new OryxError(
        "PostgreSQL 未就绪：请检查 DATABASE_URL，或先执行 docker compose up -d postgres && pnpm db:deploy（临时免库调试可加 --ephemeral）",
        { code: "INTERNAL_ERROR", cause },
      );
    }
    await run(db, storage);
  } finally {
    await storage.disconnectDb();
  }
}
export async function chat(ctx: CliContext, agent: string, user: string, ephemeral: boolean) {
  const run = async (stores: Stores) => {
    const { providers, sandbox } = await loadWorkspaceConfig(ctx.root);
    const allowedProviderNames = new Set(providers.map((p) => p.name));
    const { registry, errors } = await loadAgentProfiles({
      rootDir: ctx.root,
      allowedProviderNames,
      logger: ctx.logger,
    });
    const profile = registry.get(agent);
    if (!profile) {
      const error = errors.find((e) => e.agentDir.endsWith(`/${agent}`));
      throw error?.error ?? new OryxError("Agent not found", { code: "NOT_FOUND" });
    }
    const { createProviderService } = await import("@oryxjs/provider");
    const lines = createInterface({ input: ctx.io.stdin, crlfDelay: Infinity });
    try {
      const terminal = new CliUserInteraction(lines[Symbol.asyncIterator](), ctx.io.stdout);
      const userInteraction =
        "isTTY" in ctx.io.stdin && ctx.io.stdin.isTTY === true ? terminal : undefined;
      await withTools(
        ctx,
        { sandbox, userInteraction, allowedMcpServers: profile.mcpServers },
        async (tools) => {
          const loop = new ReActLoop({
            model: createProviderService({ providers, auditStore: stores.llm, logger: ctx.logger }),
            prompts: new PromptBuilder({
              context: new ContextLoader(ctx.root, ctx.logger, { allowedProviderNames }),
              tools,
            }),
            executor: new ToolExecutor(tools, stores.tool, ctx.logger),
            logger: ctx.logger,
          });
          const service = new AgentService(new SessionManager(stores.sessions), loop, {
            logger: ctx.logger,
            storeMode: ephemeral ? "memory" : "postgres",
          });
          await new CliChannel(ctx.io, service, terminal).run(ctx.root, profile, user);
        },
      );
    } finally {
      lines.close();
    }
  };
  if (ephemeral)
    return run({
      sessions: new InMemoryAgentSessionStore(),
      llm: new InMemoryLlmCallAuditStore(),
      tool: new InMemoryToolInvocationAuditStore(),
    });
  await withDatabase((db, storage) =>
    run({
      sessions: new storage.PrismaAgentSessionStore(db),
      llm: new storage.PrismaLlmCallAuditStore(db),
      tool: new storage.PrismaToolInvocationAuditStore(db),
    }),
  );
}
