import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { createVercelAiModelAdapter, toAiSdkMessages } from "./vercel-ai-model-adapter.js";

afterEach(() => vi.unstubAllGlobals());
const config = {
  name: "kimi",
  protocol: "openai-compatible",
  apiKey: randomUUID(),
  baseUrl: "https://model.invalid/v1",
  options: { reasoningEffort: "low" },
} as const;
const provider = { name: "kimi", model: "kimi-k3.1-pro" };
const signal = new AbortController().signal;
const prompt = {
  systemPrompt: "system",
  messages: [{ role: "user", content: "forecast" }],
} as const;

it("preserves reasoning and tool IDs across two explicit Kimi requests without implicit temperature", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              reasoning_content: "step",
              tool_calls: [
                {
                  id: "c",
                  type: "function",
                  function: { name: "weather", arguments: '{"city":"Shanghai"}' },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { role: "assistant", content: "sunny" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 0 },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const model = createVercelAiModelAdapter(config);
  const tool = {
    name: "weather",
    description: "forecast",
    inputSchema: { type: "object", properties: { city: { type: "string" } } },
    execute: vi.fn(),
  };
  const first = await model.generate({ provider, prompt: { ...prompt, tools: [tool] }, signal });
  expect(first).toMatchObject({
    text: "",
    reasoningContent: "step",
    toolCalls: [{ toolCallId: "c", toolName: "weather", args: { city: "Shanghai" } }],
    usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 },
  });
  expect(tool.execute).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
  expect(body).toMatchObject({
    reasoning_effort: "low",
    tools: [{ function: { name: "weather", parameters: tool.inputSchema } }],
  });
  expect(body).not.toHaveProperty("temperature");
  const second = await model.generate({
    provider: { ...provider, reasoningEffort: "high", temperature: 0, maxOutputTokens: 120 },
    signal,
    prompt: {
      ...prompt,
      tools: [tool],
      messages: [
        ...prompt.messages,
        {
          role: "assistant",
          content: first.text,
          reasoningContent: first.reasoningContent,
          toolCalls: first.toolCalls,
        },
        { role: "tool", results: [{ toolCallId: "c", toolName: "weather", content: "sunny" }] },
      ],
    },
  });
  expect(second).toMatchObject({
    text: "sunny",
    usage: { inputTokens: 0, outputTokens: null, totalTokens: null },
  });
  expect(fetch).toHaveBeenCalledTimes(2);
  const follow = JSON.parse(String(fetch.mock.calls[1]?.[1]?.body));
  expect(follow).toMatchObject({ reasoning_effort: "high", temperature: 0, max_tokens: 120 });
  expect(follow.messages[2]).toMatchObject({
    reasoning_content: "step",
    tool_calls: [{ id: "c" }],
  });
  expect(follow.messages[3]).toMatchObject({ role: "tool", tool_call_id: "c" });
});

it("preserves multiple results and errors in order", () => {
  const calls = ["a", "b"].map((toolCallId) => ({ toolCallId, toolName: "read", args: {} }));
  const messages = toAiSdkMessages([
    { role: "assistant", content: "check", toolCalls: calls },
    {
      role: "tool",
      results: calls.map((c) => ({ ...c, content: "x", isError: c.toolCallId === "b" })),
    },
  ]);
  expect(messages[0]?.content).toMatchObject([
    { type: "text", text: "check" },
    { type: "tool-call", toolCallId: "a" },
    { type: "tool-call", toolCallId: "b" },
  ]);
  expect(messages[1]?.content).toMatchObject([
    { toolCallId: "a", output: { type: "text" } },
    { toolCallId: "b", output: { type: "error-text" } },
  ]);
});

it.each([
  {
    protocol: "openai",
    body: {
      choices: [{ index: 0, message: { role: "assistant", content: "OK" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    },
    totalTokens: 4,
  },
  {
    protocol: "anthropic",
    body: {
      id: "message-id",
      type: "message",
      role: "assistant",
      model: "claude",
      content: [{ type: "text", text: "OK" }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 3, output_tokens: 1 },
    },
    totalTokens: null,
  },
] as const)(
  "keeps only the counts provided by $protocol",
  async ({ protocol, body, totalTokens }) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json(body));
    vi.stubGlobal("fetch", fetch);
    const model = createVercelAiModelAdapter({ ...config, protocol, options: undefined });
    const response = await model.generate({
      provider: {
        name: protocol,
        model: protocol === "anthropic" ? "claude-sonnet-4-5" : "gpt-4o",
        maxOutputTokens: 100,
      },
      prompt,
      signal,
    });
    expect(response).toMatchObject({
      text: "OK",
      usage: { inputTokens: 3, outputTokens: 1, totalTokens },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

it.each([
  ["openai", "/chat/completions"],
  ["anthropic", "/messages"],
  ["openai-compatible", "/chat/completions"],
] as const)("routes %s to its endpoint without retrying 429", async (protocol, path) => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ error: { message: "limited" } }, { status: 429 }));
  vi.stubGlobal("fetch", fetch);
  const model = createVercelAiModelAdapter({
    ...config,
    protocol,
    options: undefined,
    headers: { "x-test": "active" },
  });
  await expect(model.generate({ provider, prompt, signal })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(String(fetch.mock.calls[0]?.[0])).toContain(config.baseUrl + path);
  expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get("x-test")).toBe("active");
});
