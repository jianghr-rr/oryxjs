import { lstatSync, realpathSync } from "node:fs";
import { BlockList, isIP } from "node:net";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  resolveWorkspaceRoot,
  type Sandbox,
  type SandboxAction,
  type SandboxConfig,
  SandboxViolationError,
} from "@oryxjs/core";

const local = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["127.0.0.0", 8],
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["169.254.0.0", 16],
] as const)
  local.addSubnet(address, prefix);
local.addAddress("::1", "ipv6");
local.addAddress("::", "ipv6");
local.addSubnet("fc00::", 7, "ipv6");
local.addSubnet("fe80::", 10, "ipv6");

function deny(kind: string): never {
  throw new SandboxViolationError(`Sandbox denied ${kind}`);
}
function canonical(path: string) {
  let ancestor = path;
  while (!lstatSync(ancestor, { throwIfNoEntry: false })) {
    const parent = dirname(ancestor);
    if (parent === ancestor) deny("file access");
    ancestor = parent;
  }
  // A dangling link exists according to lstat; realpath must fail closed for it.
  return join(realpathSync(ancestor), relative(ancestor, path));
}
function inside(root: string, path: string) {
  return path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);
}
function protectedPath(path: string, workspace: string, write: boolean) {
  const lower = path.toLowerCase();
  const parts = lower.split(sep);
  if (
    parts.some((p) => p === ".env" || p.startsWith(".env.")) ||
    lower.endsWith(join(sep, ".git", "config"))
  )
    return true;
  return (
    write &&
    ["config.yaml", "mcp_servers.yaml"].some(
      (file) =>
        lower === join(workspace, file).toLowerCase() ||
        lower.endsWith(sep + join(".oryxjs", file)),
    )
  );
}

// Application-level grants govern entry points, not the behavior of trusted scripts or MCP servers.
export class WhitelistSandbox implements Sandbox {
  readonly root: string;
  constructor(
    readonly config: SandboxConfig,
    rootDir?: string,
  ) {
    this.root = resolveWorkspaceRoot(rootDir);
  }
  resolvePath(path: string) {
    return resolve(dirname(this.root), path);
  }
  enforce({ type, target }: SandboxAction) {
    switch (type) {
      case "FILE_READ":
      case "FILE_WRITE":
        this.checkFile(target, type === "FILE_WRITE");
        return;
      case "SHELL_COMMAND":
        if (
          !/^[a-zA-Z0-9_][a-zA-Z0-9_.+-]*$/.test(target) ||
          !this.config.shell.allowedCommands.includes(target)
        )
          deny("command");
        return;
      case "HTTP_REQUEST":
        this.checkHttp(target);
        return;
      default:
        deny("unknown action");
    }
  }
  private checkFile(input: string, write: boolean) {
    if (!input.trim() || input.includes("\0")) deny("file access");
    const path = this.resolvePath(input);
    try {
      const roots = this.config.file.allowedPaths
        .map((p) => this.resolvePath(p))
        .filter((p) => inside(p, path));
      if (!roots.length || protectedPath(path, this.root, write)) deny("file access");
      const actual = canonical(path);
      if (
        !roots.some((p) => inside(canonical(p), actual)) ||
        protectedPath(actual, canonical(this.root), write)
      )
        deny("file access");
      const stat = lstatSync(actual, { throwIfNoEntry: false });
      if (stat && !stat.isDirectory() && (!stat.isFile() || (write && stat.nlink > 1)))
        deny("file access");
    } catch (error) {
      if (error instanceof SandboxViolationError) throw error;
      deny("file access");
    }
  }
  private checkHttp(input: string) {
    const url = URL.parse(input);
    if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password)
      deny("HTTP request");
    const host = url.hostname.replace(/\.$/, "");
    const ip = host.replace(/^\[|\]$/g, "");
    const version = isIP(ip);
    const { allowedDomains, allowPrivateNetwork } = this.config.http;
    if (
      !allowPrivateNetwork &&
      (host === "localhost" ||
        host.endsWith(".localhost") ||
        (version && local.check(ip, version === 6 ? "ipv6" : "ipv4")))
    )
      deny("HTTP request");
    if (
      !allowedDomains.some((entry) => {
        const rule = entry.toLowerCase().replace(/\.$/, "");
        return rule.startsWith("*.")
          ? !version && host.endsWith(rule.slice(1))
          : rule === host || rule === ip;
      })
    )
      deny("HTTP request");
  }
}
export function createWhitelistSandbox(config: SandboxConfig, rootDir?: string) {
  return new WhitelistSandbox(config, rootDir);
}
