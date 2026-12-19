import { randomUUID } from "node:crypto";
import { type ModelMessage, SessionManager } from "@oryxjs/core";
import { expect, it } from "vitest";
import {
  disconnectDb,
  getDb,
  PrismaAgentSessionStore,
  PrismaToolInvocationAuditStore,
} from "./index.js";

it("restores closed turns and independently sanitized audits after reconnect", async () => {
  const traceId = randomUUID();
  const key = { workspaceRoot: traceId, agentName: "demo", channel: "cli", userId: "u" } as const;
  const sessions = new SessionManager(new PrismaAgentSessionStore());
  const session = await sessions.getOrCreate(key);
  const call = { toolCallId: "call-1", toolName: "demo", args: { id: 123 } };
  const messages: ModelMessage[] = [
    { role: "user", content: "one" },
    { role: "assistant", content: "", reasoningContent: "reason", toolCalls: [call] },
    {
      role: "tool",
      results: [{ toolCallId: call.toolCallId, toolName: call.toolName, content: "ok" }],
    },
    { role: "assistant", content: "done" },
    { role: "user", content: "two" },
    { role: "assistant", content: "two" },
  ];
  const secret = randomUUID();
  try {
    const audit = new PrismaToolInvocationAuditStore();
    for (const success of [true, false]) {
      await audit.record({
        sessionId: session.id,
        agentName: key.agentName,
        traceId,
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        success,
        durationMs: 2,
        argsRedacted: { apiKey: secret, items: [{ Cookie: secret }] },
        resultRedacted: success ? `Bearer ${secret}` : null,
        errorMessage: success ? null : `token=${secret}`,
      });
    }
    await sessions.save(session, messages);
    await disconnectDb();
    const store = new PrismaAgentSessionStore();
    const restored = await new SessionManager(store).getOrCreate(key);
    expect(restored.messages).toEqual(messages);
    // A second terminal that started before this save must not erase the first turn.
    const other = new SessionManager(store);
    await expect(
      other.save(session, [
        { role: "user", content: "concurrent" },
        { role: "assistant", content: "second reply" },
      ]),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await store.list({
        workspaceId: session.workspaceId,
        status: "active",
        agentName: "demo",
        limit: 1,
      }),
    ).toEqual([restored]);
    expect(await store.list({ workspaceId: session.workspaceId, agentName: "other" })).toEqual([]);
    const db = getDb();
    const rows = await db.toolInvocation.findMany({
      where: { traceId },
      orderBy: { success: "desc" },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      success: true,
      argsRedacted: { apiKey: "[REDACTED]", items: [{ Cookie: "[REDACTED]" }] },
      resultRedacted: "[REDACTED]",
    });
    expect(rows[1]).toMatchObject({ success: false, errorMessage: "token=[REDACTED]" });
    expect(JSON.stringify(rows)).not.toContain(secret);
    const indexes = await db.$queryRaw<
      { indexdef: string }[]
    >`SELECT indexdef FROM pg_indexes WHERE schemaname=current_schema() AND tablename IN ('agent_sessions','tool_invocations')`;
    for (const cols of [
      "workspace_id, channel, user_id, agent_name",
      "workspace_id, status, last_active_at",
      "session_id, created_at",
      "trace_id",
      "agent_name, tool_name, created_at",
    ])
      expect(indexes.some((i) => i.indexdef.includes(`(${cols})`))).toBe(true);
    await db.agentSession.update({
      where: { id: session.id },
      data: { messages: [{ role: "unknown" }] },
    });
    await expect(store.findById(session.id)).rejects.toThrow();
    await expect(store.findById(session.id)).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
  } finally {
    try {
      await getDb().agentSession.deleteMany({ where: { id: session.id } });
      await getDb().toolInvocation.deleteMany({ where: { traceId } });
    } finally {
      await disconnectDb();
    }
  }
});
