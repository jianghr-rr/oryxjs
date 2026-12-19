import { expect, it, vi } from "vitest";
import { getCurrentAgentProfile, getRequestContext } from "../context/request-context.js";
import type { LlmChatPort } from "../contracts/agent-runtime.js";
import { deriveAgentProfile } from "../workspace/agent-loader.js";
import { AgentService } from "./agent-service.js";
import { InMemoryAgentSessionStore } from "./in-memory-stores.js";
import { ReActLoop } from "./react-loop.js";
import { SessionManager } from "./session-manager.js";
import { ToolExecutor } from "./tool-executor.js";

const md = "---\ndescription: example\nprovider: {name: p, model: m}\ntools: [test]\n---\nfirst";
const profile = deriveAgentProfile({
  agentDir: "agents/demo",
  content: md,
  allowedProviderNames: new Set(["p"]),
});

const input = {
  profile,
  workspaceRoot: ".",
  channel: "cli",
  message: "hello",
  userId: "a",
} as const;
function setup() {
  const store = new InMemoryAgentSessionStore();
  const save = vi.spyOn(store, "upsert");
  const record = vi.fn(async () => {});
  const execute = vi.fn(async () => {
    await Promise.resolve();
    expect(getCurrentAgentProfile()?.name).toBe("demo");
    return { success: true, content: "ok", retryable: false };
  });
  const tool = { execute, name: "test", description: "", inputSchema: {} };
  const executor = new ToolExecutor(
    { listAll: () => [tool], getForProfile: () => [tool], getAllowedTool: () => tool },
    { record },
  );
  const chat = vi.fn<LlmChatPort["chat"]>(async ({ prompt }) => {
    await Promise.resolve();
    return {
      text: getRequestContext()?.userId ?? "",
      provider: "p",
      model: "m",
      durationMs: 0,
      usage: { inputTokens: null, outputTokens: null, totalTokens: null },
      finishReason: "stop",
      toolCalls:
        prompt.messages.at(-1)?.role === "user"
          ? [{ toolCallId: "one", toolName: "test", args: {} }]
          : [],
    };
  });
  const loop = new ReActLoop({
    model: { chat },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor,
  });
  return {
    store,
    save,
    chat,
    execute,
    record,
    service: new AgentService(new SessionManager(store), loop),
  };
}
it("scopes concurrent users across awaits and saves once on completion or cap", async () => {
  const { service, execute, save, record } = setup();
  const requests = await Promise.all(
    ["a", "b"].map((userId) => service.process({ ...input, userId })),
  );
  expect(requests.map((r) => r.reply)).toEqual(["a", "b"]);
  expect(execute).toHaveBeenCalledTimes(2);
  expect(record).toHaveBeenCalledTimes(2);
  expect(record).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ success: true, traceId: expect.any(String) }),
  );
  expect(record).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ success: true, traceId: expect.any(String) }),
  );
  expect(save).toHaveBeenCalledTimes(2);
  expect(getCurrentAgentProfile()).toBeUndefined();
  expect(
    (
      await service.process({
        ...input,
        profile: { ...profile, settings: { ...profile.settings, maxIterations: 1 } },
      })
    ).stopReason,
  ).toBe("max_iterations_reached");
  expect(save).toHaveBeenCalledTimes(3);
});
it("discards staged messages after model, audit or cancellation failure", async () => {
  const { service, store, save, record, chat } = setup();
  const first = await service.process(input);
  record.mockRejectedValueOnce(new Error("audit"));
  await expect(service.process(input)).rejects.toThrow("audit");
  expect(getCurrentAgentProfile()).toBeUndefined();
  chat.mockRejectedValueOnce(new Error("model"));
  await expect(service.process(input)).rejects.toThrow("model");
  await expect(service.process({ ...input, signal: AbortSignal.abort() })).rejects.toThrow();
  expect(getRequestContext()).toBeUndefined();
  expect(save).toHaveBeenCalledTimes(1);
  expect((await store.findById(first.sessionId))?.messages).toHaveLength(4);
  await service.process(input);
  expect((await store.findById(first.sessionId))?.messages).toHaveLength(8);
});
it("returns paired invalid argument failures instead of bypassing the audit", async () => {
  const { chat, execute, record, service, store } = setup();
  const response = await chat({
    profile,
    sessionId: "mock",
    prompt: { messages: [], systemPrompt: "" },
  });
  chat.mockResolvedValueOnce({
    ...response,
    toolCalls: [{ toolName: "test", toolCallId: "bad", args: { n: NaN } }],
  });
  const result = await service.process(input);
  expect(execute).not.toHaveBeenCalled();
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({ success: false, toolCallId: "bad" }),
  );
  expect((await store.findById(result.sessionId))?.messages[2]).toMatchObject({
    role: "tool",
    results: [{ toolCallId: "bad", isError: true }],
  });
});
it("cancels in flight without committing a partial turn", async () => {
  const { execute, record, service, save } = setup();
  const controller = new AbortController();
  execute.mockImplementationOnce(async () => {
    controller.abort();
    throw new Error("cancelled");
  });
  await expect(service.process({ ...input, signal: controller.signal })).rejects.toThrow();
  expect(record).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  expect(getRequestContext()).toBeUndefined();
});
