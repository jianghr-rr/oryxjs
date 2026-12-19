import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SandboxViolationError, sandboxConfigSchema } from "@oryxjs/core";
import { expect, it } from "vitest";
import { createWhitelistSandbox } from "./whitelist-sandbox.js";

it("checks path segments, real ancestors, aliases and protected targets even for new files", async ({
  onTestFinished,
}) => {
  const parent = await mkdtemp(join(tmpdir(), "oryx-sb-"));
  onTestFinished(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "ws");
  await mkdir(root);
  await mkdir(`${root}-evil`);
  await writeFile(join(root, ".env"), "");
  await symlink(join(root, ".env"), join(root, "alias"));
  await symlink(`${root}-evil`, join(root, "outside"));
  await symlink(join(parent, "missing"), join(root, "dangling"));
  const sandbox = createWhitelistSandbox(
    sandboxConfigSchema.parse({ file: { allowed_paths: ["missing-dir/sub", "output", "ws"] } }),
    root,
  );
  const write = (target: string) => sandbox.enforce({ type: "FILE_WRITE", target });
  write("ws/new/inner/file");
  write("output/report.md");
  await writeFile(join(root, "hard-src.txt"), "hello");
  await link(join(root, "hard-src.txt"), join(root, "hard-link.txt"));
  sandbox.enforce({ type: "FILE_READ", target: "ws/hard-link.txt" });
  expect(() => write("ws/hard-link.txt")).toThrow(SandboxViolationError);
  for (const path of [
    "ws/../bad",
    "ws-evil",
    "ws/outside/new/file",
    "ws/dangling",
    "ws/alias",
    "ws/.env.local",
    "ws/.git/config",
    "ws/config.yaml",
    "ws/mcp_servers.yaml",
    "ws/a\0",
  ])
    expect(() => write(path)).toThrow(SandboxViolationError);
  expect(() => sandbox.enforce({ type: "FILE_READ", target: "ws/.env" })).toThrow(
    SandboxViolationError,
  );
});
it("matches exact commands, DNS labels and excludes private literals even when listed", () => {
  const denied = [
    "localhost",
    "127.1",
    "[::1]",
    "[::ffff:127.0.0.1]",
    "169.254.169.254",
    "10.0.1.1",
    "172.16.0.1",
    "192.168.0.1",
  ];
  const sandbox = createWhitelistSandbox(
    sandboxConfigSchema.parse({
      shell: { allowed_commands: ["node", "node;", "node x"] },
      http: {
        allowed_domains: ["*.feishu.cn", "example.org", ...denied, "127.0.0.1", "[::ffff:7f00:1]"],
      },
    }),
  );
  const request = (target: string) => sandbox.enforce({ type: "HTTP_REQUEST", target });
  request("https://open.feishu.cn/path");
  request("https://example.org");
  for (const url of [
    "file:///tmp",
    "https://evilfeishu.cn",
    "https://feishu.cn",
    ...denied.map((h) => `http://${h}`),
  ])
    expect(() => request(url)).toThrow(SandboxViolationError);
  sandbox.enforce({ type: "SHELL_COMMAND", target: "node" });
  for (const target of ["sh", "node;", "node x", "/bin/node"])
    expect(() => sandbox.enforce({ type: "SHELL_COMMAND", target })).toThrow(SandboxViolationError);
});
