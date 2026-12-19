import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadMcpServersConfig, workspaceConfigSchema } from "../index.js";

it("defaults to no grants and normalizes partial workspace configuration", () => {
  const parse = (sandbox?: unknown) =>
    workspaceConfigSchema.parse({ providers: [], sandbox }).sandbox;
  expect(parse()).toEqual({
    file: { allowedPaths: [] },
    shell: { allowedCommands: [], timeoutMs: 15000, maxOutputBytes: 65536 },
    http: {
      allowedDomains: [],
      timeoutMs: 15000,
      maxResponseBytes: 262144,
      allowPrivateNetwork: false,
    },
  });
  expect(
    parse({ http: { allowed_domains: ["*.example.org"], allow_private_network: true } }).http,
  ).toMatchObject({ allowedDomains: ["*.example.org"], allowPrivateNetwork: true });
  for (const bad of [
    { shell: { timeout_ms: 999 } },
    { http: { timeout_ms: 120001 } },
    { http: { max_response_bytes: 0 } },
    { shell: { max_output_bytes: -1 } },
    { file: { allowed_paths: [""] } },
  ])
    expect(() => parse(bad)).toThrow();
});
it("loads only valid stdio servers and interpolates explicit env without leaking it", async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), "oryx-config-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const load = () => loadMcpServersConfig(root, { TOKEN: secret });
  const secret = crypto.randomUUID();
  expect(await load()).toEqual({ servers: [] });
  const save = (...servers: unknown[]) =>
    writeFile(join(root, "mcp_servers.yaml"), JSON.stringify({ servers }));
  const entry = { name: "local-1", command: "node", transport: "stdio", env: { KEY: `\${TOKEN}` } };
  await save(entry);
  expect((await load()).servers).toEqual([
    { ...entry, env: { KEY: secret }, args: [], timeoutMs: 30000 },
  ]);
  await expect(loadMcpServersConfig(root, {})).rejects.toThrow("TOKEN");
  for (const invalid of [
    [entry, entry],
    [{ ...entry, name: "Oops" }],
    [{ ...entry, transport: "sse" }],
    [{ ...entry, command: " " }],
    [{ ...entry, timeout_ms: 0 }],
  ]) {
    await save(...invalid);
    await expect(load()).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.not.stringContaining(secret),
    });
  }
});
