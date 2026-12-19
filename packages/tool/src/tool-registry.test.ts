import { deriveAgentProfile } from "@oryxjs/core";
import { expect, it, vi } from "vitest";
import { ToolRegistry } from "./tool-registry.js";

it("uses one authorization rule and prevents external overrides", () => {
  const warn = vi.fn();
  const registry = new ToolRegistry({ warn });
  const tool = { name: "shell", description: "original", execute: vi.fn(), inputSchema: {} };
  const external = { ...tool, name: "external" };
  registry.registerMany([tool, { ...tool, name: "hidden" }]);
  registry.register(external, "mcp");
  expect(registry.register({ ...external, name: "shell" }, "mcp")).toBe(false);
  expect(warn).toHaveBeenCalledOnce();
  const profile = deriveAgentProfile({
    agentDir: "default",
    content:
      "---\ndescription: demo\nprovider: {name: p, model: m}\ntools: [external, shell, unknown, shell]\n---\n",
    allowedProviderNames: new Set(["p"]),
  });
  expect(registry.getForProfile(profile)).toEqual([external, tool]);
  expect(registry.getForProfile({ ...profile, tools: [] })).toEqual([]);
  expect(registry.getAllowedTool("shell", profile)).toBe(tool);
  expect(registry.getAllowedTool("hidden", profile)).toBeUndefined();
  expect(registry.listAll()).toHaveLength(3);

  const serverScoped = { ...tool, name: "gh_issue" };
  registry.register(serverScoped, "mcp", "github");
  const ungrantedProfile = deriveAgentProfile({
    agentDir: "default",
    content: "---\ndescription: demo\nprovider: {name: p, model: m}\ntools: [gh_issue]\n---\n",
    allowedProviderNames: new Set(["p"]),
  });
  expect(registry.getForProfile(ungrantedProfile)).toEqual([]);
  expect(registry.getAllowedTool("gh_issue", ungrantedProfile)).toBeUndefined();
  const grantedProfile = { ...ungrantedProfile, mcpServers: ["github"] };
  expect(registry.getForProfile(grantedProfile)).toEqual([serverScoped]);
  expect(registry.getAllowedTool("gh_issue", grantedProfile)).toBe(serverScoped);
});
