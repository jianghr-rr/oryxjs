import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import type { AgentSession, AgentSessionStore } from "../contracts/agent-runtime.js";
import type { ModelMessage } from "../contracts/llm.js";
import { modelMessageArraySchema } from "../contracts/model-message.js";

type Identity = Pick<AgentSession, "workspaceId" | "userId" | "channel" | "agentName">;
export function buildAgentSessionId({ workspaceId, channel, userId, agentName }: Identity) {
  return `${workspaceId}:${channel}:${userId}:${agentName}`;
}
const keySchema = z.object({
  workspaceRoot: z.string().min(1),
  channel: z.enum(["cli", "web", "scheduler"]),
  userId: z
    .string()
    .trim()
    .min(1)
    .regex(/^[^:\0]+$/),
  agentName: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
});
export class SessionManager {
  constructor(private readonly store: AgentSessionStore) {}
  static workspaceId(root: string) {
    return createHash("sha256").update(resolve(root)).digest("hex").slice(0, 12);
  }
  async getOrCreate(input: z.input<typeof keySchema>): Promise<AgentSession> {
    const { workspaceRoot, ...key } = keySchema.parse(input);
    const identity = { ...key, workspaceId: SessionManager.workspaceId(workspaceRoot) };
    const base = buildAgentSessionId(identity);
    for (let generation = 0; ; generation++) {
      const id = generation === 0 ? base : `${base}:${generation}`;
      const current = await this.store.findById(id);
      if (current?.status === "active") return current;
      if (!current) {
        const now = new Date();
        return {
          ...identity,
          id,
          createdAt: now,
          lastActiveAt: now,
          archivedAt: null,
          status: "active",
          messages: [],
        };
      }
    }
  }
  async save(session: AgentSession, messages: readonly ModelMessage[]) {
    return this.store.upsert({
      ...session,
      messages: modelMessageArraySchema.parse(messages),
      lastActiveAt: new Date(),
    });
  }
}
