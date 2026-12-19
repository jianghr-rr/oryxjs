import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createLlmCallAuditStore, disconnectDb, getDb } from "./index.js";

it("persists real success and sanitized failure records across connections", async () => {
  const traceId = randomUUID();
  const sessionId = `oneshot:${traceId}`;
  const base = {
    sessionId,
    traceId,
    agentName: "demo",
    provider: "kimi",
    model: "m",
    durationMs: 17,
  };
  const success = {
    ...base,
    inputTokens: 3,
    outputTokens: 4,
    totalTokens: 7,
    success: true,
    errorMessage: null,
  };
  const failure = {
    ...base,
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    success: false,
    errorMessage: `429 Bearer ${randomUUID()}`,
  };
  const store = createLlmCallAuditStore();
  try {
    await store.record(success);
    await store.record(failure);
    await disconnectDb();
    const db = getDb();
    const rows = await db.llmCall.findMany({
      where: { sessionId, traceId, agentName: "demo" },
      orderBy: { success: "desc" },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      ...success,
      id: expect.any(String),
      createdAt: expect.any(Date),
    });
    expect(rows[1]).toMatchObject({ ...failure, errorMessage: "429 [REDACTED]" });
    const indexes = await db.$queryRaw<
      { indexdef: string }[]
    >`SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'llm_calls'`;
    expect(indexes.map((i) => i.indexdef)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("(session_id, created_at)"),
        expect.stringContaining("(trace_id)"),
        expect.stringContaining("(agent_name, created_at)"),
      ]),
    );
  } finally {
    try {
      await getDb().llmCall.deleteMany({ where: { sessionId, traceId } });
    } finally {
      await disconnectDb();
    }
  }
});
