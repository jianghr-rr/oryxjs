import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { deriveAgentProfile } from "../workspace/agent-loader.js";
import { ContextLoader } from "./context-loader.js";
import { PromptBuilder } from "./prompt-builder.js";

const md = "---\ndescription: example\nprovider: {name: p, model: m}\ntools: [test]\n---\nfirst";
const profile = deriveAgentProfile({
  agentDir: "agents/demo",
  content: md,
  allowedProviderNames: new Set(["p"]),
});

it("re-reads files, warns for missing bootstrap and rejects invalid references", async () => {
  const root = await mkdtemp(join(tmpdir(), "oryx-test-"));
  try {
    const dir = join(root, "agents/demo");
    await mkdir(dir, { recursive: true });
    const p = { ...profile, agentDir: dir };
    const warn = vi.fn();
    const loader = new ContextLoader(root, { warn });
    const builder = new PromptBuilder({
      context: loader,
      tools: { listAll: () => [], getAllowedTool: () => undefined, getForProfile: () => [] },
    });
    await expect(loader.load(p)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await writeFile(join(dir, "AGENT.md"), md);
    expect((await builder.build(p, [])).systemPrompt).toContain("first");
    expect(warn).toHaveBeenCalledTimes(3);
    await writeFile(join(dir, "AGENT.md"), md.replace("first", "second"));
    await writeFile(join(root, "SOUL.md"), "new style");
    expect((await builder.build(p, [])).systemPrompt).toMatch(/new style[\s\S]+second/);
    await symlink(dir, join(root, "link"));
    for (const file of ["../file", "/tmp/out", "link/AGENT.md", "missing.md"])
      await expect(loader.load({ ...p, bootstrap: [file] })).rejects.toHaveProperty("code");

    const scopedLoader = new ContextLoader(
      root,
      { warn },
      {
        allowedProviderNames: new Set(["p", "p2"]),
        env: { CUSTOM_HOOK: "https://hooks.example.org/test" },
      },
    );
    await writeFile(
      join(dir, "AGENT.md"),
      `---\ndescription: example\nprovider: {name: p2, model: m2}\nidentity: {prompt: updated-identity}\nnotify_channels:\n  - type: webhook\n    url: \${CUSTOM_HOOK}\n---\nhot-body`,
    );
    const reloaded = await scopedLoader.load(p);
    expect(reloaded).toContain("updated-identity");
    expect(reloaded).toContain("hot-body");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
