import { expect, it, vi } from "vitest";
import {
  getAgentRunContext,
  readAgentRunFailure,
  runWithAgentContext,
} from "../context/request-context.js";
import type { LlmChatPort } from "../contracts/agent-runtime.js";
import type { ModelMessage } from "../contracts/llm.js";
import { createLogger } from "../logger/logger.js";
import { deriveAgentProfile } from "../workspace/agent-loader.js";
import { ReActLoop } from "./react-loop.js";

function createCaptureLogger(level = "debug") {
  const lines: string[] = [];
  const logger = createLogger({
    level,
    pretty: false,
    destination: {
      write(chunk: string) {
        lines.push(chunk);
      },
    },
  });
  const records = () =>
    lines
      .join("")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { logger, records };
}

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

it("logs incrementing iterations, context summaries without prompt text, and rejects invalid batches before dispatch", async () => {
  const { logger, records } = createCaptureLogger("debug");
  const execute = vi.fn(async () => {
    expect(getAgentRunContext()?.toolIndex).toBe(1);
    return { success: true, content: "ok", retryable: false };
  });
  let step = 0;
  const chat = vi.fn<LlmChatPort["chat"]>(async () => {
    step += 1;
    return {
      text: "reply",
      provider: "p",
      model: "m",
      durationMs: 1,
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      finishReason: "stop",
      toolCalls:
        step === 1 ? [{ toolCallId: "t1", toolName: "test", args: { secret: "xyz" } }] : [],
    };
  });
  const loop = new ReActLoop({
    model: { chat },
    prompts: {
      build: async (_p, messages: readonly ModelMessage[]) => ({
        messages: [...messages],
        systemPrompt: "SECRET_SYSTEM_PROMPT",
        tools: [{ name: "test", description: "", inputSchema: {}, execute }],
      }),
    },
    executor: { execute },
    logger,
  });

  await runWithAgentContext({ agentName: "demo", channel: "cli" }, async () => {
    await loop.run({ ...input, message: "SECRET_USER_MESSAGE" });
    expect(getAgentRunContext()?.iteration).toBeUndefined();
    expect(getAgentRunContext()?.toolIndex).toBeUndefined();
  });

  const logs = records();
  expect(logs.filter((r) => r.event === "agent_iteration_started").map((r) => r.iteration)).toEqual(
    [1, 2],
  );
  expect(
    logs
      .filter((r) => r.event === "agent_context_loaded")
      .map((r) => ({ iteration: r.iteration, toolCount: r.toolCount })),
  ).toEqual([
    { iteration: 1, toolCount: 1 },
    { iteration: 2, toolCount: 1 },
  ]);
  expect(
    logs.some(
      (r) => String(r.event).startsWith("llm_call_") || String(r.event).startsWith("tool_call_"),
    ),
  ).toBe(false);
  expect(JSON.stringify(logs)).not.toContain("SECRET_SYSTEM_PROMPT");
  expect(JSON.stringify(logs)).not.toContain("SECRET_USER_MESSAGE");
  expect(JSON.stringify(logs)).not.toContain("xyz");

  // Batch validation failure cases
  for (const [badCall, expectedReason] of [
    [{ toolCallId: "", toolName: "test", args: {} }, "missing_id"],
    [{ toolCallId: "id1", toolName: "", args: {} }, "missing_name"],
    [{ toolCallId: "dup", toolName: "test", args: {} }, "duplicate_id"],
  ] as const) {
    const cap = createCaptureLogger("debug");
    const execSpy = vi.fn();
    const badLoop = new ReActLoop({
      model: {
        chat: vi.fn<LlmChatPort["chat"]>(async () => ({
          text: "",
          provider: "p",
          model: "m",
          durationMs: 1,
          usage: { inputTokens: null, outputTokens: null, totalTokens: null },
          finishReason: "tool_calls",
          toolCalls: expectedReason === "duplicate_id" ? [badCall, { ...badCall }] : [badCall],
        })),
      },
      prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
      executor: { execute: execSpy },
      logger: cap.logger,
    });
    let thrown: unknown;
    try {
      await badLoop.run(input);
    } catch (error) {
      thrown = error;
    }
    expect(execSpy).not.toHaveBeenCalled();
    expect(readAgentRunFailure(thrown)).toEqual({
      stage: "tool_validation",
      reason: expectedReason,
    });
    const rejected = cap.records().filter((r) => r.event === "agent_tool_calls_rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({ level: 50, reason: expectedReason });
  }

  // Prompt failure tagged with stage="prompt"
  const promptFailLoop = new ReActLoop({
    model: { chat },
    prompts: {
      build: async () => {
        throw new Error("prompt boom");
      },
    },
    executor: { execute },
  });
  let promptErr: unknown;
  try {
    await promptFailLoop.run(input);
  } catch (error) {
    promptErr = error;
  }
  expect(readAgentRunFailure(promptErr)).toEqual({
    stage: "prompt",
    reason: "prompt_build_failed",
  });
});
