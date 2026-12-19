import { expect, it } from "vitest";
import { modelMessageArraySchema } from "../contracts/model-message.js";
import { InMemoryAgentSessionStore } from "./in-memory-stores.js";
import { SessionManager } from "./session-manager.js";

const key = { workspaceRoot: "./root", channel: "cli", userId: "u", agentName: "demo" } as const;
it("isolates dimensions, snapshots and archived generations", async () => {
  const store = new InMemoryAgentSessionStore();
  const sessions = new SessionManager(store);
  const first = await sessions.getOrCreate(key);
  expect(first.id).toMatch(/^[a-f0-9]{12}:cli:u:demo$/);
  await sessions.save(first, [
    { role: "user", content: "q" },
    { role: "assistant", content: "a" },
  ]);
  const again = await sessions.getOrCreate({ ...key, workspaceRoot: "root/../root" });
  expect(again.id).toBe(first.id);
  await expect(
    sessions.save(first, [
      { role: "user", content: "stale" },
      { role: "assistant", content: "reply" },
    ]),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  again.createdAt.setTime(0);
  expect((await sessions.getOrCreate(key)).createdAt.getTime()).not.toBe(0);
  for (const change of [
    { workspaceRoot: "else" },
    { channel: "web" as const },
    { userId: "other" },
    { agentName: "other" },
  ]) {
    expect((await sessions.getOrCreate({ ...key, ...change })).id).not.toBe(first.id);
  }
  for (let i = 0; i < 2; i++) {
    const current = await sessions.getOrCreate(key);
    await store.upsert({ ...current, status: "archived", archivedAt: new Date() });
  }
  const active = await sessions.getOrCreate(key);
  expect(active.id).toBe(`${first.id}:2`);
  expect(active.messages).toEqual([]);
  await sessions.save(active, []);
  expect((await sessions.getOrCreate(key)).id).toBe(active.id);
  expect((await store.findById(first.id))?.messages).toHaveLength(2);
  expect(await store.list({ status: "archived" })).toHaveLength(2);
  expect(await store.list({ limit: 1 })).toHaveLength(1);
});
it("rejects incomplete, orphaned, mismatched or duplicated messages", () => {
  const user = { role: "user", content: "hello" };
  const call = { toolName: "test", toolCallId: "1", args: {} };
  const assistant = { role: "assistant", content: "", toolCalls: [call] };
  const tool = { role: "tool", results: [{ ...call, content: "ok", toolCallId: "2" }] };
  for (const input of [
    [user],
    [tool],
    [user, assistant],
    [user, assistant, tool, { role: "assistant", content: "a" }],
    [user, { ...assistant, toolCalls: [call, call] }],
  ])
    expect(modelMessageArraySchema.safeParse(input).success).toBe(false);
});
