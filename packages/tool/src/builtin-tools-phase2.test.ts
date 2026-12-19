import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SandboxViolationError, sandboxConfigSchema } from "@oryxjs/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createEditFileTool } from "./edit-file.js";
import { createSearchFileTools } from "./file-search.js";
import {
  CliUserInteraction,
  createAskUserTool,
  UnsupportedUserInteraction,
} from "./user-interaction.js";
import { createWebSearchTool, DuckDuckGoSearchProvider } from "./web-search.js";
import { createWhitelistSandbox, type WhitelistSandbox } from "./whitelist-sandbox.js";

let root: string;
let sandbox: WhitelistSandbox;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "oryx-phase2-"));
  sandbox = createWhitelistSandbox(
    sandboxConfigSchema.parse({ file: { allowed_paths: [root] } }),
    join(root, ".oryxjs"),
  );
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

it("edits one literal match after both grants, preserving BOM, CRLF and replacement symbols", async () => {
  const path = join(root, "text");
  await writeFile(path, "\uFEFF你好\r\nabc\r\n");
  const tool = createEditFileTool(sandbox);
  const enforce = vi.spyOn(sandbox, "enforce");
  expect((await tool.execute({ path: "text", oldText: "abc", newText: "$&$1" })).success).toBe(
    true,
  );
  expect(enforce.mock.calls.slice(0, 2)).toEqual([
    [{ type: "FILE_READ", target: path }],
    [{ type: "FILE_WRITE", target: path }],
  ]);
  expect(await readFile(path, "utf8")).toBe("\uFEFF你好\r\n$&$1\r\n");
  expect((await tool.execute({ path, oldText: "$&$1", newText: "" })).success).toBe(true);
  expect(await readFile(path, "utf8")).toBe("\uFEFF你好\r\n\r\n");
});

it("keeps the original hash for missing, repeated, overlapping, invalid, or denied edits", async () => {
  const path = join(root, "text");
  const tool = createEditFileTool(sandbox);
  const hash = async () =>
    createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
  for (const input of ["aaa", Buffer.of(97, 97, 97, 255), Buffer.of(97, 97, 97, 0)]) {
    await writeFile(path, input);
    const before = await hash();
    for (const oldText of [
      "",
      "missing",
      "a",
      "aa",
      ...(typeof input === "string" ? [] : ["aaa"]),
    ]) {
      expect((await tool.execute({ path, oldText, newText: "x" })).success).toBe(false);
      expect(await hash()).toBe(before);
    }
  }
  await mkdir(sandbox.root);
  const config = join(sandbox.root, "config.yaml");
  await writeFile(config, "safe");
  await expect(tool.execute({ path: config, oldText: "safe", newText: "x" })).rejects.toThrow(
    SandboxViolationError,
  );
  expect(await readFile(config, "utf8")).toBe("safe");
});

it("filters files and literal lines, skipping links, protected files and non-text content", async () => {
  const [grep, glob] = createSearchFileTools(sandbox);
  await mkdir(join(root, "sub"));
  await writeFile(join(root, "sub", "a.txt"), "A.B\r\na.b\r\naxb");
  await writeFile(join(root, "b.md"), "a.b");
  await writeFile(join(root, ".env.local"), "a.b");
  await symlink(join(root, "sub"), join(root, "alias"));
  await symlink(join(root, "sub", "a.txt"), join(root, "link.txt"));
  await writeFile(join(root, "bin.txt"), "a.b\n\0");
  await writeFile(join(root, "bad.txt"), Buffer.concat([Buffer.from("a.b\n"), Buffer.of(255)]));
  const input = { path: ".", pattern: "a.b" };
  expect((await grep.execute({ ...input, include: "*.txt" })).content).toBe("sub/a.txt:2:a.b");
  expect((await grep.execute({ ...input, include: "sub/*.txt" })).content).toBe("sub/a.txt:2:a.b");
  expect((await grep.execute(input)).content).toBe("b.md:1:a.b\nsub/a.txt:2:a.b");
  expect((await glob.execute({ pattern: "**/*.txt" })).content).toBe("bad.txt\nbin.txt\nsub/a.txt");
  expect((await glob.execute({ path: "sub", pattern: "*" })).content).toBe("a.txt");
  expect((await glob.execute({ pattern: ".env*" })).content).toBe("");
  for (const tool of [grep, glob]) {
    await expect(tool.execute({ path: "..", pattern: "*" })).rejects.toThrow(SandboxViolationError);
    await expect(
      tool.execute({ path: ".", pattern: "*" }, { signal: AbortSignal.abort() }),
    ).rejects.toThrow();
  }
  const [, closed] = createSearchFileTools(createWhitelistSandbox(sandboxConfigSchema.parse({})));
  await expect(closed.execute({ pattern: "**" })).rejects.toThrow(SandboxViolationError);
});

it("only reports truncation after an actual 201st match for grep and glob", async () => {
  const [grep, glob] = createSearchFileTools(sandbox);
  for (let i = 0; i < 200; i++) await writeFile(join(root, `${i}.txt`), "hit\n");
  for (const extra of [false, true]) {
    if (extra) await writeFile(join(root, "extra.txt"), "hit");
    for (const result of [
      await grep.execute({ path: ".", pattern: "hit" }),
      await glob.execute({ pattern: "*.txt" }),
    ]) {
      const lines = result.content.split("\n");
      if (extra) expect(lines.pop()).toMatch(/truncated/i);
      expect(lines).toHaveLength(200);
      expect(lines.every((line) => line.includes(".txt"))).toBe(true);
      expect(new Set(lines).size).toBe(200);
    }
  }
});

it("reads one answer per question, fails on blank input, EOF and unsupported environments", async () => {
  const write = vi.fn();
  async function* input() {
    yield " first ";
    yield " ";
    yield "second";
  }
  const tool = createAskUserTool(new CliUserInteraction(input(), { write }));
  const ask = () => tool.execute({ question: "Which?" });
  expect((await tool.execute({ question: " " })).success).toBe(false);
  expect(write).not.toHaveBeenCalled();
  expect((await ask()).content).toBe("first");
  expect((await ask()).success).toBe(false);
  expect((await ask()).content).toBe("second");
  expect((await ask()).error).toMatch(/EOF/);
  expect(write).toHaveBeenCalledTimes(4);
  const unsupported = createAskUserTool(new UnsupportedUserInteraction());
  expect((await unsupported.execute({ question: "Which?" })).error).toMatch(/not supported/i);
});

it("cancels a pending terminal question without discarding the next chat message", async () => {
  const next = vi.fn();
  let reply: (value: IteratorResult<string>) => void = () => {
    throw new Error("reader not started");
  };
  next.mockReturnValue(
    new Promise<IteratorResult<string>>((resolve) => {
      reply = resolve;
    }),
  );
  const terminal = new CliUserInteraction({ next }, { write: vi.fn() });
  const controller = new AbortController();
  const answer = terminal.ask("Which?", { signal: controller.signal });
  controller.abort();
  await expect(answer).rejects.toThrow();
  reply({ value: "next", done: false });
  expect(await terminal.readLine()).toBe("next");
  expect(next).toHaveBeenCalledOnce();
});
it("authorizes the actual search URL before calling a provider", async () => {
  const search = vi.fn(async () => []);
  const endpoint = (query: string) => `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}`;
  const tool = createWebSearchTool(sandbox, { provider: { search }, endpoint });
  const enforce = vi.spyOn(sandbox, "enforce");
  for (const args of [
    { query: " " },
    { query: "ok", maxResults: 0 },
    { query: "ok", maxResults: 1.5 },
  ]) {
    expect((await tool.execute(args)).success).toBe(false);
  }
  expect(enforce).not.toHaveBeenCalled();
  await expect(tool.execute({ query: "a b" })).rejects.toThrow(SandboxViolationError);
  expect(enforce).toHaveBeenCalledWith({ type: "HTTP_REQUEST", target: endpoint("a b") });
  expect(search).not.toHaveBeenCalled();
  await expect(createWebSearchTool(sandbox).execute({ query: "abc" })).rejects.toThrow(
    SandboxViolationError,
  );
  const allowed = createWhitelistSandbox(
    sandboxConfigSchema.parse({ http: { allowed_domains: ["api.duckduckgo.com"] } }),
  );
  const check = vi.spyOn(allowed, "enforce");
  const signal = new AbortController().signal;
  const result = await createWebSearchTool(allowed, { provider: { search }, endpoint }).execute(
    { query: "ok" },
    { signal },
  );
  expect(result.content).toMatch(/no results/i);
  expect(check).toHaveBeenCalledBefore(search);
  expect(search).toHaveBeenCalledWith("ok", { maxResults: 5, signal });
});

it("uses bounded HTTP for DuckDuckGo summaries, results, topic groups and failures", async ({
  onTestFinished,
}) => {
  const queries: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const q = url.searchParams.get("q") ?? "";
    queries.push(q);
    if (url.searchParams.get("format") !== "json") return res.writeHead(400).end();
    switch (q) {
      case "jump":
        return res.writeHead(302, { location: "https://not-allowed.example/" }).end();
      case "large":
        return res.end("x".repeat(2048));
      case "error":
        return res.writeHead(500).end();
      case "invalid":
        return res.end('{"RelatedTopics":false}');
      case "broken":
        return res.end("<html>");
      case "empty":
        return res.end('{"RelatedTopics":[]}');
      case "slow":
        return;
      default:
        return res.end(
          JSON.stringify({
            Heading: "Example",
            AbstractURL: "https://example.org/",
            AbstractText: "Overview",
            Results: [{ FirstURL: "https://example.org/one", Text: "One - description" }],
            RelatedTopics: [
              {
                Name: "Group",
                Topics: [{ FirstURL: "https://example.org/two", Text: "Two - detail" }],
              },
            ],
          }),
        );
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  const allowed = createWhitelistSandbox(
    sandboxConfigSchema.parse({
      http: {
        allowed_domains: ["127.0.0.1"],
        allow_private_network: true,
        max_response_bytes: 1024,
        timeout_ms: 1000,
      },
    }),
  );
  const provider = new DuckDuckGoSearchProvider(allowed, `http://127.0.0.1:${address.port}/`);
  const tool = createWebSearchTool(allowed, { provider, endpoint: provider.endpoint });
  const result = await tool.execute({ query: "a & b", maxResults: 2 });
  expect(queries).toEqual(["a & b"]);
  expect(result.content).toContain("Example\nhttps://example.org/\nOverview");
  expect(result.content).toContain("https://example.org/one");
  expect(result.content).not.toContain("detail");
  expect((await tool.execute({ query: "more" })).content).toContain("detail");
  expect((await tool.execute({ query: "empty" })).content).toMatch(/no results/i);
  for (const [query, error] of [
    ["large", "HTTP response limit exceeded"],
    ["error", "HTTP status 500"],
    ["invalid", "Web search failed"],
    ["broken", "Web search failed"],
    ["slow", "HTTP request timed out"],
  ] as const) {
    expect(await tool.execute({ query })).toMatchObject({ success: false, error });
  }
  await expect(tool.execute({ query: "jump" })).rejects.toThrow(SandboxViolationError);
  const controller = new AbortController();
  const pending = tool.execute({ query: "slow" }, { signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toThrow();
});

it("validates all grep chunks even after 201 hits and handles split UTF-8 and CRLF", async () => {
  const [grep] = createSearchFileTools(sandbox);
  await writeFile(join(root, "valid"), `${"x".repeat(65534)}\n你好\r\n你好`);
  const hits = Buffer.from("你好\n".repeat(15000));
  await writeFile(join(root, "incomplete"), Buffer.concat([hits, Buffer.of(0xe4)]));
  await writeFile(join(root, "binary"), Buffer.concat([hits, Buffer.of(0)]));
  expect((await grep.execute({ path: ".", pattern: "你好" })).content).toBe(
    "valid:2:你好\nvalid:3:你好",
  );
});

it("redacts terminal questions and strips terminal control sequences", async () => {
  const write = vi.fn();
  const secret = crypto.randomUUID();
  const terminal = new CliUserInteraction(
    { next: async () => ({ value: "ok", done: false }) },
    { write },
  );
  await terminal.ask(`\x1b[2JConfirm token=${secret}`);
  expect(write).toHaveBeenCalledWith("Confirm token=[REDACTED] ");
});
