import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  deriveAgentProfile,
  InMemoryToolInvocationAuditStore,
  SandboxViolationError,
  sandboxConfigSchema,
  ToolExecutor,
} from "@oryxjs/core";
import { expect, it, vi } from "vitest";
import { createFileTools } from "./file-tools.js";
import { createHttpTools } from "./http-tools.js";
import { createShellTool } from "./shell-tool.js";
import { ToolRegistry } from "./tool-registry.js";
import { createWhitelistSandbox } from "./whitelist-sandbox.js";

it("reads and writes bounded text, lists sorted children, rejects outside without creating directories", async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "oryx-fs-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const sandbox = createWhitelistSandbox(
    sandboxConfigSchema.parse({ file: { allowed_paths: [dir] } }),
    join(dir, ".oryxjs"),
  );
  const [read, write, list] = createFileTools(sandbox);
  await write.execute({ path: "folder/text", content: "你好" });
  expect((await read.execute({ path: "folder/text" })).content).toBe("你好");
  await writeFile(join(dir, "blob"), Buffer.of(0, 1));
  expect((await read.execute({ path: "blob" })).success).toBe(false);
  await writeFile(join(dir, "large"), Buffer.alloc(262145, 65));
  expect((await read.execute({ path: "large" })).success).toBe(false);
  expect((await list.execute({ path: "." })).content).toBe(
    "[FILE] blob\n[DIR] folder\n[FILE] large",
  );
  const outside = `${dir}-ungranted`;
  for (const tool of [read, write, list]) {
    await expect(
      tool.execute({ path: outside, ...(tool === write ? { content: "bad" } : {}) }),
    ).rejects.toThrow(SandboxViolationError);
  }
  expect(existsSync(outside)).toBe(false);
  expect(await readFile(join(dir, "folder/text"), "utf8")).toBe("你好");
});

it("runs argv literally, scrubs the environment and enforces cwd, output and timeout", async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "oryx-shell-"));
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });
  for (const key of ["OPENAI_API_KEY", "DATABASE_URL"]) vi.stubEnv(key, crypto.randomUUID());
  const config = sandboxConfigSchema.parse({
    shell: { allowed_commands: ["node"], max_output_bytes: 128, timeout_ms: 1000 },
    file: { allowed_paths: [dir] },
  });
  const shell = createShellTool(createWhitelistSandbox(config));
  const run = (script: string) =>
    shell.execute({ command: "node", args: ["-e", script, "x && y"], cwd: dir });
  expect(
    (
      await run(
        "process.stdout.write(JSON.stringify([process.argv[1],process.env.OPENAI_API_KEY,process.env.DATABASE_URL]))",
      )
    ).content,
  ).toBe('["x && y",null,null]');
  expect((await run("process.stdout.write('x'.repeat(256))")).success).toBe(false);
  expect((await run("setInterval(()=>{},1000)")).success).toBe(false);
  const marker = join(dir, "marker");
  for (const [command, cwd] of [
    ["node", "/"],
    ["node x", dir],
    ["sh", dir],
  ]) {
    await expect(
      shell.execute({
        command,
        cwd,
        args: ["-e", "require('fs').writeFileSync(process.argv[1],'bad')", marker],
      }),
    ).rejects.toThrow(SandboxViolationError);
  }
  expect(existsSync(marker)).toBe(false);
});

it("bounds GET and POST, checks each redirect before following and audits once per call", async ({
  onTestFinished,
}) => {
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    requests.push(String(req.url));
    if (req.url === "/jump") {
      res.writeHead(302, { location: `http://localhost:${port}/private` });
      res.end();
      return;
    }
    if (req.url === "/large") {
      res.end("x".repeat(100));
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    res.end(body || "weather");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const port = address.port;
  const url = `http://127.0.0.1:${port}`;
  const sandbox = createWhitelistSandbox(
    sandboxConfigSchema.parse({
      http: { allowed_domains: ["127.0.0.1"], allow_private_network: true, max_response_bytes: 32 },
    }),
  );
  const [get, post] = createHttpTools(sandbox);
  expect((await post.execute({ url, body: { value: 1 } })).content).toBe('{"value":1}');
  await expect(post.execute({ url: `http://localhost:${port}`, body: "x" })).rejects.toThrow(
    SandboxViolationError,
  );
  const audit = new InMemoryToolInvocationAuditStore();
  const registry = new ToolRegistry();
  registry.register(get);
  const executor = new ToolExecutor(registry, audit);
  const profile = deriveAgentProfile({
    agentDir: "test",
    allowedProviderNames: new Set(["p"]),
    content: "---\ndescription: a\nprovider: {name: p, model: m}\ntools: [http_get]\n---\n",
  });
  const secret = crypto.randomUUID();
  for (const path of ["/", "/jump", "/large"]) {
    await executor.execute({
      profile,
      sessionId: "test",
      call: {
        toolCallId: path,
        toolName: "http_get",
        args: { url: url + path, headers: { Authorization: secret } },
      },
    });
  }
  expect(audit.entries.map((e) => [e.toolCallId, e.success])).toEqual([
    ["/", true],
    ["/jump", false],
    ["/large", false],
  ]);
  expect(JSON.stringify(audit.entries)).not.toContain(secret);
  expect(requests).toEqual(["/", "/", "/jump", "/large"]);
  await expect(get.execute({ url }, { signal: AbortSignal.abort() })).rejects.toThrow();
});
