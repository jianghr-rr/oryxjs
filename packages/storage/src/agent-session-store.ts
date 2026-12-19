import { isDeepStrictEqual } from "node:util";
import {
  type AgentSession,
  type AgentSessionStore,
  modelMessageArraySchema,
  OryxError,
} from "@oryxjs/core";
import { z } from "zod";
import { getDb } from "./db.js";
import type { PrismaClient, AgentSession as Row } from "./generated/prisma/client.js";

function decode(row: Row): AgentSession {
  try {
    return {
      ...row,
      channel: z.enum(["cli", "web", "scheduler"]).parse(row.channel),
      status: z.enum(["active", "archived"]).parse(row.status),
      messages: modelMessageArraySchema.parse(row.messages),
    };
  } catch (cause) {
    throw new OryxError("Invalid stored session data", { code: "INTERNAL_ERROR", cause });
  }
}
export class PrismaAgentSessionStore implements AgentSessionStore {
  constructor(private readonly db: PrismaClient = getDb()) {}
  async findById(id: string) {
    const row = await this.db.agentSession.findUnique({ where: { id } });
    return row ? decode(row) : null;
  }
  async upsert(session: AgentSession) {
    const { id, status, lastActiveAt, archivedAt } = session;
    const messages = modelMessageArraySchema.parse(session.messages);
    // Serialize only the commit, never a model call or tool side effect.
    const conflict = () =>
      new OryxError("Session changed; reopen it and retry", { code: "CONFLICT" });
    try {
      return await this.db.$transaction(
        async (tx) => {
          const current = await tx.agentSession.findUnique({ where: { id } });
          if (current) {
            const previous = decode(current);
            if (
              previous.status === "archived" ||
              !isDeepStrictEqual(previous.messages, messages.slice(0, previous.messages.length))
            )
              throw conflict();
          }
          return decode(
            await tx.agentSession.upsert({
              where: { id },
              create: { ...session, messages },
              update: { status, lastActiveAt, archivedAt, messages },
            }),
          );
        },
        { isolationLevel: "Serializable" },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error.code === "P2034" || error.code === "P2002")
      )
        throw conflict();
      throw error;
    }
  }
  async list({
    workspaceId,
    agentName,
    status,
    limit,
  }: Parameters<AgentSessionStore["list"]>[0] = {}) {
    const rows = await this.db.agentSession.findMany({
      where: { workspaceId, agentName, status },
      orderBy: [{ lastActiveAt: "desc" }, { id: "asc" }],
      take: limit,
    });
    return rows.map(decode);
  }
}
