import { expect, it, vi } from "vitest";
import type { LlmChatPort } from "../contracts/agent-runtime.js";
import type { ModelMessage } from "../contracts/llm.js";
import { deriveAgentProfile } from "../workspace/agent-loader.js";
import { ReActLoop } from "./react-loop.js";

const md = "---\ndescription: example\nprovider: {name: p, model: m}\ntools: [test]\n---\nfirst";
const profile = deriveAgentProfile({
  agentDir: "agents/demo",
  content: md,
  allowedProviderNames: new Set(["p"]),
});

const input = { profile, sessionId: "s", messages: [], message: "hi" };
function setup(ids: string[][]) {
  const order: string[] = [];
  const chat = vi.fn<LlmChatPort["chat"]>(async () => ({
    text: "answer",
    reasoningContent: "reason",
    toolCalls: (ids.shift() ?? []).map((toolCallId) => ({
      toolName: "test",
      toolCallId,
      args: {},
    })),
    usage: { inputTokens: null, outputTokens: null, totalTokens: null },
    finishReason: "stop",
    provider: "p",
    model: "m",
    durationMs: 1,
  }));
  const execute = vi.fn(async ({ call }: { call: { toolCallId: string } }) => {
    order.push(call.toolCallId);
    await Promise.resolve();
    order.push("done");
    return { success: false, error: "denied", retryable: false, content: "" };
  });
  const loop = new ReActLoop({
    model: { chat },
    prompts: {
      build: async (_p, messages: readonly ModelMessage[]) => ({
        messages: [...messages],
        systemPrompt: "",
      }),
    },
    executor: { execute },
  });
  return { order, chat, loop };
}
it("returns immediately for text", async () => {
  const { loop, chat } = setup([]);
  expect(await loop.run(input)).toMatchObject({
    reply: "answer",
    iterations: 1,
    stopReason: "completed",
  });
  expect(chat).toHaveBeenCalledTimes(1);
});
it("waits for ordered results and pairs failures before the next step", async () => {
  const { loop, chat, order } = setup([["a", "b"], ["c"]]);
  const result = await loop.run(input);
  expect(result.iterations).toBe(3);
  expect(order).toEqual(["a", "done", "b", "done", "c", "done"]);
  expect(chat.mock.calls[1]?.[0].prompt.messages).toMatchObject([
    { role: "user" },
    { role: "assistant", reasoningContent: "reason" },
    {
      role: "tool",
      results: [
        { toolCallId: "a", content: "denied", isError: true },
        { toolCallId: "b", isError: true },
      ],
    },
  ]);
  expect(input.messages).toEqual([]);
});
it.each([2, 10])("stops at exactly %i calls", async (maxIterations) => {
  const { loop, chat } = setup(Array.from({ length: 12 }, (_, i) => [String(i)]));
  const result = await loop.run({
    ...input,
    profile: { ...profile, settings: { ...profile.settings, maxIterations } },
  });
  expect(chat).toHaveBeenCalledTimes(maxIterations);
  expect(result.stopReason).toBe("max_iterations_reached");
  expect(result.messages.at(-1)).toMatchObject({ role: "assistant", content: result.reply });
});
it("does not dispatch a duplicate id or a cancelled request", async () => {
  const { loop, order, chat } = setup([["a"], ["a"]]);
  await expect(loop.run(input)).rejects.toThrow();
  expect(order).toEqual(["a", "done"]);
  await expect(loop.run({ ...input, signal: AbortSignal.abort() })).rejects.toThrow();
  expect(chat).toHaveBeenCalledTimes(2);
});
