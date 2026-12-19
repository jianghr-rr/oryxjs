import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { ToolLookup } from "@oryxjs/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCli } from "./program.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "oryx-cli-"));
  vi.stubEnv("ORYXJS_ROOT", root);
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("OPENAI_API_KEY", undefined);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});
async function invoke(args: string[], input = "", tools?: ToolLookup) {
  let out = "",
    err = "";
  const code = await runCli(
    args,
    {
      stdin: Readable.from([input]),
      stdout: {
        write: (s: string) => {
          out += s;
        },
      },
      stderr: {
        write: (s: string) => {
          err += s;
        },
      },
    },
    tools,
  );
  return { out, err, code };
}
it("initializes idempotently and manages profiles without loading runtime modules", async () => {
  const heavy = vi.fn(() => {
    throw new Error("unexpected dependency");
  });
  vi.doMock("@oryxjs/storage", heavy);
  vi.doMock("@oryxjs/provider", heavy);
  try {
    expect((await invoke(["init"])).out).toContain("created");
    const path = join(root, "agents/default/AGENT.md");
    await writeFile(join(root, "USER.md"), "custom");
    expect((await invoke(["init"])).out).toContain("skipped (exists)");
    expect(await readFile(join(root, "USER.md"), "utf8")).toBe("custom");
    expect(await readFile(join(root, "memory/MEMORY.md"), "utf8")).toContain("## 归档记忆");
    expect((await invoke(["agent", "list"])).out).toContain("default");
    expect(JSON.parse((await invoke(["provider", "list", "--json"])).out)[0].ready).toBe(false);
    expect((await invoke(["profile", "create", "demo", "--model", "demo-model"])).code).toBe(0);
    expect((await invoke(["agent", "create", "demo"])).code).toBe(1);
    expect(JSON.parse((await invoke(["agent", "show", "demo", "--json"])).out).provider.model).toBe(
      "demo-model",
    );
    await writeFile(path, "invalid");
    const status = await invoke(["status", "--json"]);
    expect(JSON.parse(status.out)).toMatchObject({
      agents: 1,
      invalidAgents: 1,
      databaseConfigured: false,
    });
    expect(status.err).toContain("AGENT.md");
    expect((await invoke(["profile", "delete", "demo"])).code).toBe(0);
    expect((await readdir(join(root, "archive")))[0]).toMatch(/^demo-\d{4}/);
    expect((await invoke(["agent", "show", "demo"])).code).toBe(1);
    expect(heavy).not.toHaveBeenCalled();
  } finally {
    vi.doUnmock("@oryxjs/storage");
    vi.doUnmock("@oryxjs/provider");
  }
});
it("rejects invalid names and linked parents, respects root override", async () => {
  const alt = join(root, "alt");
  expect((await invoke(["init", "--root", alt])).code).toBe(0);
  await symlink(join(alt, "agents"), join(root, "agents"));
  expect((await invoke(["agent", "delete", "default"])).code).not.toBe(0);
  for (const op of ["create", "delete", "show"])
    expect((await invoke(["agent", op, "../bad"])).code).toBe(2);
  expect(await readdir(join(alt, "agents"))).toEqual(["default"]);
  await mkdir(join(alt, "agents", "broken"));
  await symlink(join(alt, "USER.md"), join(alt, "agents/broken/AGENT.md"));
  expect((await invoke(["--root", alt, "agent", "show", "broken"])).code).not.toBe(0);
});
it("lists only authorized tools and never prints credentials", async () => {
  await invoke(["init"]);
  const key = crypto.randomUUID();
  vi.stubEnv("OPENAI_API_KEY", key);
  const p = join(root, "agents/default/AGENT.md");
  await writeFile(p, (await readFile(p, "utf8")).replace("tools: []", "tools: [visible]"));
  const tool = { name: "visible", description: "ok", inputSchema: {}, execute: vi.fn() };
  const lookup: ToolLookup = {
    listAll: () => [tool, { ...tool, name: "other" }],
    getForProfile: (p) => (p.tools.includes("visible") ? [tool] : []),
    getAllowedTool: () => undefined,
  };
  expect(
    JSON.parse((await invoke(["tool", "list", "--agent", "default", "--json"], "", lookup)).out),
  ).toEqual([{ name: "visible", description: "ok" }]);
  const list = await invoke(["provider", "list", "--json"]);
  expect(JSON.parse(list.out)[0].ready).toBe(true);
  expect(JSON.stringify(list)).not.toContain(key);
});
it.each(["/quit", "/exit", ""])(
  "supports two ephemeral turns and %s without storage",
  async (exit) => {
    await invoke(["init"]);
    vi.stubEnv("OPENAI_API_KEY", crypto.randomUUID());
    const storage = vi.fn(() => {
      throw new Error("unexpected db");
    });
    vi.doMock("@oryxjs/storage", storage);
    const chat = vi.fn(async () => ({ text: "answer", toolCalls: [] }));
    vi.doMock("@oryxjs/provider", () => ({ createProviderService: () => ({ chat }) }));
    try {
      const result = await invoke(
        ["chat", "--profile", "default", "--ephemeral"],
        `one\ntwo\n${exit}\n`,
      );
      expect(result.code).toBe(0);
      expect(result.out.match(/answer/g)).toHaveLength(2);
      expect(chat).toHaveBeenCalledTimes(2);
      expect(chat).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sessionId: expect.stringMatching(/:cli:local:default$/),
          prompt: expect.objectContaining({
            messages: [
              { role: "user", content: "one" },
              { role: "assistant", content: "answer" },
              { role: "user", content: "two" },
            ],
          }),
        }),
      );
      expect(storage).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("@oryxjs/provider");
      vi.doUnmock("@oryxjs/storage");
    }
  },
);
it("probes, scopes and disconnects on success and failure", async () => {
  const disconnectDb = vi.fn(async () => {});
  const probe = vi.fn(async () => [1]).mockRejectedValueOnce(new Error("private driver details"));
  const list = vi.fn(async () => []);
  vi.stubEnv("DATABASE_URL", "postgresql://localhost/test");
  vi.doMock("@oryxjs/storage", () => ({
    disconnectDb,
    getDb: () => ({ $queryRaw: probe }),
    PrismaAgentSessionStore: class {
      list = list;
    },
  }));
  try {
    const failed = await invoke(["chat"]);
    expect(failed).toMatchObject({ code: 1, out: "" });
    expect(failed.err.trim().split("\n")).toHaveLength(1);
    expect(failed.err).toContain("PostgreSQL");
    expect(failed.err).not.toContain("private");
    expect(
      await invoke(["session", "list", "--agent", "demo", "--limit", "3", "--json"]),
    ).toMatchObject({ code: 0, out: "[]\n" });
    expect(list).toHaveBeenCalledWith({
      workspaceId: expect.stringMatching(/^[0-9a-f]{12}$/),
      agentName: "demo",
      limit: 3,
    });
    expect((await invoke(["session", "list", "--limit", "0"])).code).toBe(2);
    expect(disconnectDb).toHaveBeenCalledTimes(2);
  } finally {
    vi.doUnmock("@oryxjs/storage");
  }
});
it("redacts free text in profile fields and URLs containing environment references", async () => {
  await invoke(["init"]);
  const secret = crypto.randomUUID();
  const file = join(root, "agents/default/AGENT.md");
  await writeFile(
    file,
    (await readFile(file, "utf8")).replace(
      "tools: []",
      `identity: {prompt: 'Bearer ${secret}'}\ntools: []`,
    ),
  );
  const config = join(root, "config.yaml");
  await writeFile(
    config,
    (await readFile(config, "utf8")).replace(
      "protocol: openai",
      `protocol: openai\n    base_url: https://example.org/\${MODEL_PATH}?key=${secret}`,
    ),
  );
  for (const args of [
    ["agent", "show", "default"],
    ["provider", "list"],
  ]) {
    const result = await invoke([...args, "--json"]);
    expect(result.code).toBe(0);
    expect(JSON.stringify(result)).not.toContain(secret);
  }
});

it("defaults agent create to the workspace's declared provider and matching model", async () => {
  await invoke(["init"]);
  await writeFile(
    join(root, "config.yaml"),
    `providers:\n  - name: kimi\n    protocol: openai-compatible\n    base_url: https://api.moonshot.cn/v1\n    api_key: \${KIMI_API_KEY}\n`,
  );
  expect((await invoke(["agent", "create", "weather"])).code).toBe(0);
  const shown = JSON.parse((await invoke(["agent", "show", "weather", "--json"])).out);
  expect(shown.provider).toMatchObject({ name: "kimi", model: "kimi-k3.1-pro" });
});
