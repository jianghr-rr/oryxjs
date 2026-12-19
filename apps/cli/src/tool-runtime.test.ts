import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import {
  InMemoryAgentSessionStore,
  InMemoryLlmCallAuditStore,
  InMemoryToolInvocationAuditStore,
  type LlmPrompt,
} from "@oryxjs/core";
import { McpClientService } from "@oryxjs/tool";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCli } from "./program.js";

let root: string;
async function invoke(args: string[], input = "", interactive = false) {
  let out = "",
    err = "";
  const code = await runCli(args, {
    stdin: Object.assign(Readable.from([input]), { isTTY: interactive }),
    stdout: {
      write: (s) => {
        out += s;
      },
    },
    stderr: {
      write: (s) => {
        err += s;
      },
    },
  });
  return { code, out, err };
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "oryx-cli-tools-"));
  vi.stubEnv("ORYXJS_ROOT", root);
  vi.stubEnv("OPENAI_API_KEY", undefined);
  expect((await invoke(["init"])).code).toBe(0);
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.doUnmock("@oryxjs/provider");
  vi.doUnmock("@oryxjs/storage");
  await rm(root, { recursive: true, force: true });
});
it("lists without a model key and discovers configured stdio tools with diagnostics on stderr", async () => {
  const args = ["tool", "list", "--json"];
  expect(JSON.parse((await invoke(args)).out)).toHaveLength(12);
  expect(JSON.parse((await invoke([...args, "--agent", "default"])).out)).toEqual([]);
  const connect = vi.spyOn(McpClientService.prototype, "connectAll");
  const close = vi.spyOn(McpClientService.prototype, "closeAll");
  await invoke([...args, "--with-mcp"]);
  expect(connect).toHaveBeenCalledWith([]);
  const command = crypto.randomUUID();
  await writeFile(
    join(root, "mcp_servers.yaml"),
    JSON.stringify({ servers: [{ name: "bad", transport: "stdio", command }] }),
  );
  const result = await invoke(args);
  expect(result.code).toBe(0);
  expect(JSON.parse(result.out)).toHaveLength(12);
  expect(result.err).toContain("bad");
  expect(result.err).not.toContain(command);
  expect(close).toHaveBeenCalledTimes(2);
});
it("closes MCP even after a model failure", async () => {
  vi.stubEnv("OPENAI_API_KEY", crypto.randomUUID());
  vi.doMock("@oryxjs/provider", () => ({
    createProviderService: () => ({ chat: vi.fn().mockRejectedValue(new Error("failed")) }),
  }));
  const close = vi.spyOn(McpClientService.prototype, "closeAll");
  expect((await invoke(["chat", "--ephemeral"], "hello\n")).code).toBe(1);
  expect(close).toHaveBeenCalledOnce();
});

it.for([true, false])(
  "executes a weather request and notification exactly once (ephemeral=%s)",
  async (ephemeral, { onTestFinished }) => {
    const secret = crypto.randomUUID();
    const requests: string[] = [];
    const server = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      requests.push(`${req.method}:${body}`);
      res.end(req.method === "GET" ? "rain" : secret);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    onTestFinished(() => {
      server.close();
      server.closeAllConnections();
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const url = `http://127.0.0.1:${address.port}`;
    vi.stubEnv("TEAM_WEBHOOK_URL", `${url}/${secret}`);
    vi.stubEnv("OPENAI_API_KEY", crypto.randomUUID());
    await writeFile(
      join(root, "config.yaml"),
      `providers: [{name: p, protocol: openai, api_key: '\${OPENAI_API_KEY}'}]
sandbox: {http: {allowed_domains: ["127.0.0.1"], allow_private_network: true}}`,
    );
    await writeFile(
      join(root, "agents/default/AGENT.md"),
      `---
description: Weather
provider: {name: p, model: m}
tools: [http_get, notify]
notify_channels:
  - type: webhook
    url: \${TEAM_WEBHOOK_URL}
---
Weather assistant`,
    );
    const list = await invoke(["tool", "list", "--agent", "default", "--json"]);
    expect(JSON.parse(list.out).map((t: { name: string }) => t.name)).toEqual([
      "http_get",
      "notify",
    ]);
    const chat = vi
      .fn()
      .mockResolvedValueOnce({
        text: "",
        toolCalls: [{ toolName: "http_get", toolCallId: "a", args: { url } }],
      })
      .mockResolvedValueOnce({
        text: "",
        toolCalls: [
          { toolName: "notify", toolCallId: "b", args: { content: "bring an umbrella" } },
        ],
      })
      .mockResolvedValueOnce({ text: "done", toolCalls: [] });
    vi.doMock("@oryxjs/provider", () => ({ createProviderService: () => ({ chat }) }));
    const audit = vi.spyOn(InMemoryToolInvocationAuditStore.prototype, "record");
    const disconnectDb = vi.fn();
    vi.doMock("@oryxjs/storage", () => ({
      getDb: () => ({ $queryRaw: async () => [1] }),
      PrismaAgentSessionStore: InMemoryAgentSessionStore,
      PrismaLlmCallAuditStore: InMemoryLlmCallAuditStore,
      PrismaToolInvocationAuditStore: InMemoryToolInvocationAuditStore,
      disconnectDb,
    }));
    const close = vi.spyOn(McpClientService.prototype, "closeAll");
    const result = await invoke(ephemeral ? ["chat", "--ephemeral"] : ["chat"], "weather\n");
    expect(result.code, result.err).toBe(0);
    expect(result.out).toContain("done");
    expect(requests).toEqual(["GET:", 'POST:{"content":"bring an umbrella"}']);
    expect(chat).toHaveBeenCalledTimes(3);
    const prompts: LlmPrompt[] = chat.mock.calls.map(([call]) => call.prompt);
    expect(prompts[0]?.tools?.map((t) => t.name)).toEqual(["http_get", "notify"]);
    expect(prompts[2]?.messages).toMatchObject([
      {},
      {},
      { results: [{ toolCallId: "a", content: "rain" }] },
      {},
      { results: [{ toolCallId: "b", isError: false }] },
    ]);
    expect(audit.mock.calls.map(([e]) => [e.toolCallId, e.success])).toEqual([
      ["a", true],
      ["b", true],
    ]);
    expect(JSON.stringify([prompts, result, audit.mock.calls, list])).not.toContain(secret);
    expect(disconnectDb).toHaveBeenCalledTimes(ephemeral ? 0 : 1);
    expect(close).toHaveBeenCalledOnce();
  },
);

it.for([true, false])(
  "shares chat input with ask_user only in a terminal (ephemeral=%s)",
  async (ephemeral) => {
    vi.stubEnv("OPENAI_API_KEY", crypto.randomUUID());
    const agent = join(root, "agents/default/AGENT.md");

    await writeFile(
      agent,
      (await readFile(agent, "utf8")).replace("tools: []", "tools: [ask_user]"),
    );
    const chat = vi.fn();
    vi.doMock("@oryxjs/provider", () => ({ createProviderService: () => ({ chat }) }));
    vi.doMock("@oryxjs/storage", () => ({
      getDb: () => ({ $queryRaw: async () => [1] }),
      PrismaAgentSessionStore: InMemoryAgentSessionStore,
      PrismaLlmCallAuditStore: InMemoryLlmCallAuditStore,
      PrismaToolInvocationAuditStore: InMemoryToolInvocationAuditStore,
      disconnectDb: vi.fn(),
    }));
    const audit = vi.spyOn(InMemoryToolInvocationAuditStore.prototype, "record");
    const close = vi.spyOn(McpClientService.prototype, "closeAll");
    for (const [tty, input, expected] of [
      [true, "start\nanswer\nnext\n/quit\n", "answer"],
      [false, "start\nnext\n", "not supported"],
      [true, "start\n", "EOF"],
    ] as const) {
      chat
        .mockReset()
        .mockResolvedValueOnce({
          text: "",
          toolCalls: [{ toolName: "ask_user", toolCallId: "q", args: { question: "Which?" } }],
        })
        .mockResolvedValue({ text: "done", toolCalls: [] });
      const result = await invoke(ephemeral ? ["chat", "--ephemeral"] : ["chat"], input, tty);
      expect(result.code, result.err).toBe(0);
      expect(result.out.includes("Which?")).toBe(tty);
      const prompt: LlmPrompt = chat.mock.calls[1]?.[0].prompt;
      expect(prompt.messages.at(-1)).toMatchObject({
        results: [
          {
            toolCallId: "q",
            content: expect.stringContaining(expected),
            isError: expected !== "answer",
          },
        ],
      });
      expect(chat).toHaveBeenCalledTimes(input.includes("next") ? 3 : 2);
      if (input.includes("next"))
        expect(chat.mock.calls[2]?.[0].prompt.messages.at(-1)).toMatchObject({
          role: "user",
          content: "next",
        });
    }
    expect(audit.mock.calls.map(([e]) => [e.toolName, e.success])).toEqual([
      ["ask_user", true],
      ["ask_user", false],
      ["ask_user", false],
    ]);
    expect(close).toHaveBeenCalledTimes(3);
  },
);
it("lists only grants and pairs successful, failed and denied enhanced tools with redacted audits", async () => {
  vi.stubEnv("OPENAI_API_KEY", crypto.randomUUID());
  const agent = join(root, "agents/default/AGENT.md");
  const names = ["grep", "edit_file", "web_search"];
  await writeFile(
    agent,
    (await readFile(agent, "utf8")).replace("tools: []", `tools: [${names.join(", ")}]`),
  );
  await writeFile(
    join(root, "config.yaml"),
    JSON.stringify({
      providers: [{ name: "openai", protocol: "openai", api_key: `\${OPENAI_API_KEY}` }],
      sandbox: { file: { allowed_paths: [root] } },
    }),
  );
  const path = join(root, "sample.txt");
  const secret = crypto.randomUUID();
  await writeFile(path, `token=${secret}\nrepeat repeat`);
  const list = await invoke(["tool", "list", "--agent", "default", "--json"]);
  expect(JSON.parse(list.out).map((tool: { name: string }) => tool.name)).toEqual(names);
  const chat = vi
    .fn()
    .mockResolvedValueOnce({
      text: "",
      toolCalls: [
        { toolCallId: "find", toolName: "grep", args: { path, pattern: "token" } },
        {
          toolCallId: "edit",
          toolName: "edit_file",
          args: { path, oldText: "repeat", newText: "once" },
        },
        { toolCallId: "search", toolName: "web_search", args: { query: "demo" } },
      ],
    })
    .mockResolvedValueOnce({ text: "done", toolCalls: [] });
  vi.doMock("@oryxjs/provider", () => ({ createProviderService: () => ({ chat }) }));
  const audit = vi.spyOn(InMemoryToolInvocationAuditStore.prototype, "record");
  const result = await invoke(["chat", "--ephemeral"], "start\n");
  expect(result.code, result.err).toBe(0);
  expect(audit.mock.calls.map(([e]) => [e.toolCallId, e.success])).toEqual([
    ["find", true],
    ["edit", false],
    ["search", false],
  ]);
  expect(chat.mock.calls[1]?.[0].prompt.messages.at(-1)).toMatchObject({
    results: [
      { toolCallId: "find", isError: false, content: expect.stringContaining("[REDACTED]") },
      { toolCallId: "edit", isError: true, content: expect.stringContaining("Multiple matches") },
      { toolCallId: "search", isError: true, content: expect.stringContaining("Sandbox denied") },
    ],
  });
  expect(JSON.stringify([audit.mock.calls, chat.mock.calls, result])).not.toContain(secret);
});

it("does not connect unauthorized MCP servers for an agent with empty mcp_servers", async () => {
  vi.stubEnv("OPENAI_API_KEY", crypto.randomUUID());
  await writeFile(
    join(root, "mcp_servers.yaml"),
    JSON.stringify({
      servers: [{ name: "unpermitted", transport: "stdio", command: crypto.randomUUID() }],
    }),
  );
  const connect = vi.spyOn(McpClientService.prototype, "connectAll");
  vi.doMock("@oryxjs/provider", () => ({
    createProviderService: () => ({ chat: vi.fn(async () => ({ text: "hi", toolCalls: [] })) }),
  }));
  const result = await invoke(["chat", "--ephemeral"], "hello\n");
  expect(result.code).toBe(0);
  expect(connect).not.toHaveBeenCalled();
});
