import { expect, it, vi } from "vitest";
import type { ModelMessage } from "../contracts/llm.js";
import { deriveAgentProfile } from "../workspace/agent-loader.js";
import { PromptBuilder } from "./prompt-builder.js";

const md = "---\ndescription: example\nprovider: {name: p, model: m}\ntools: [test]\n---\nfirst";
const profile = deriveAgentProfile({
  agentDir: "agents/demo",
  content: md,
  allowedProviderNames: new Set(["p"]),
});

it("assembles ordered context, optional memory and the last 20 intact turns", async () => {
  const messages: ModelMessage[] = [];
  for (let i = 0; i < 25; i++) {
    const call = { toolName: "test", toolCallId: String(i), args: {} };
    messages.push(
      { role: "user", content: String(i) },
      { role: "assistant", content: "", toolCalls: [call] },
      { role: "tool", results: [{ ...call, content: "ok" }] },
      { role: "assistant", content: "ok" },
    );
  }
  const tool = { name: "test", description: "test", inputSchema: {}, execute: vi.fn() };
  const options = {
    context: { workspaceRoot: "root", load: async () => "bootstrap\nidentity\ninstructions" },
    tools: {
      getForProfile: vi.fn(() => [tool]),
      listAll: () => [],
      getAllowedTool: () => undefined,
    },
    now: () => new Date("2026-12-16T12:00:00Z"),
  };
  const prompt = await new PromptBuilder({
    ...options,
    memory: { loadForPrompt: async () => "mem" },
  }).build(profile, messages);
  expect(prompt.systemPrompt).toMatch(
    /bootstrap\nidentity\ninstructions\s+Current Date & Time: .*T.*\(.*\)\s+## Long-Term Memory\s+mem/,
  );
  expect(prompt.messages).toEqual(messages.slice(20));
  const timestamp = prompt.systemPrompt.match(/Current Date & Time: (\S+)/)?.[1];
  expect(Date.parse(timestamp ?? "")).toBe(options.now().getTime());
  expect(messages).toHaveLength(100);
  expect(prompt.tools).toEqual([tool]);
  expect(options.tools.getForProfile).toHaveBeenCalledWith(profile);
  expect((await new PromptBuilder(options).build(profile, [])).systemPrompt).not.toContain(
    "Memory",
  );
});
