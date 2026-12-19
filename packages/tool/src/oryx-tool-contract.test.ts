import { deriveAgentProfile, sandboxConfigSchema } from "@oryxjs/core";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { defineTool } from "./define-tool.js";
import { createBuiltinTools, createWhitelistSandbox, ToolRegistry } from "./index.js";

it("publishes exactly twelve tools and rejects bad arguments before enforcement", async () => {
  const sandbox = createWhitelistSandbox(sandboxConfigSchema.parse({}));
  const enforce = vi.spyOn(sandbox, "enforce");
  const ask = vi.fn();
  const search = vi.fn();
  const warn = vi.fn();
  const registry = new ToolRegistry({ warn });
  registry.registerMany(
    createBuiltinTools(sandbox, {
      userInteraction: { ask },
      search: { provider: { search }, endpoint: () => "https://example.org/" },
    }),
  );
  const tools = registry.listAll();
  expect(tools.map((t) => t.name)).toEqual([
    "read_file",
    "write_file",
    "list_dir",
    "shell",
    "http_get",
    "http_post",
    "notify",
    "edit_file",
    "grep",
    "glob",
    "ask_user",
    "web_search",
  ]);
  for (const tool of tools) {
    expect(tool.description.trim()).not.toBe("");
    expect(tool.inputSchema).toMatchObject({ type: "object", properties: expect.any(Object) });
    expect(tool.inputSchema.properties).not.toEqual({});
    expect((await tool.execute({})).success).toBe(false);
  }
  expect(enforce).not.toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
  expect(search).not.toHaveBeenCalled();
  const profile = deriveAgentProfile({
    agentDir: "demo",
    allowedProviderNames: new Set(["p"]),
    content:
      "---\ndescription: demo\nprovider: {name: p, model: m}\ntools: [web_search, grep]\n---\n",
  });
  expect(registry.getForProfile(profile).map((t) => t.name)).toEqual(["web_search", "grep"]);
  const grep = registry.getAllowedTool("grep", profile);
  expect(grep).toBeDefined();
  expect(
    registry.register(
      { name: "grep", description: "external", inputSchema: {}, execute: vi.fn() },
      "mcp",
    ),
  ).toBe(false);
  expect(warn).toHaveBeenCalledOnce();
  expect(registry.getAllowedTool("grep", profile)).toBe(grep);
});

it("derives object schema and validates before invoking the implementation", async () => {
  const execute = vi.fn(async () => ({ success: true, content: "ok", retryable: false }));
  const tool = defineTool({
    name: "example",
    description: "example",
    parameters: z.object({ key: z.string() }),
    execute,
  });
  expect(tool.inputSchema).toMatchObject({
    type: "object",
    properties: { key: { type: "string" } },
  });
  expect((await tool.execute({ key: 42 })).success).toBe(false);
  expect(execute).not.toHaveBeenCalled();
  const signal = new AbortController().signal;
  await tool.execute({ key: "x" }, { signal });
  expect(execute).toHaveBeenCalledWith({ key: "x" }, { signal });
});
