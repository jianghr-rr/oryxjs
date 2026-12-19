import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { basename, join, matchesGlob } from "node:path";
import { SandboxViolationError } from "@oryxjs/core";
import { z } from "zod";
import { defineTool, success } from "./define-tool.js";
import type { WhitelistSandbox } from "./whitelist-sandbox.js";

const limit = 200;
const path = z.string().regex(/^[^\0]+$/);
const pattern = z.string().min(1);

async function* files(sandbox: WhitelistSandbox, base: string, signal?: AbortSignal) {
  sandbox.enforce({ type: "FILE_READ", target: base });
  const stat = await lstat(base);
  if (stat.isFile()) {
    yield { target: base, name: basename(base) };
    return;
  }
  if (!stat.isDirectory()) throw new SandboxViolationError("Sandbox denied search root");

  async function* walk(
    directory: string,
    prefix: string,
  ): AsyncGenerator<{ target: string; name: string }> {
    signal?.throwIfAborted();
    const children = await readdir(directory, { withFileTypes: true });
    children.sort((a, b) => a.name.localeCompare(b.name));
    for (const child of children) {
      signal?.throwIfAborted();
      if (!child.isDirectory() && !child.isFile()) continue;
      const target = join(directory, child.name);
      try {
        sandbox.enforce({ type: "FILE_READ", target });
      } catch (error) {
        // Protected descendants must neither be opened nor appear in results.
        if (error instanceof SandboxViolationError) continue;
        throw error;
      }
      const name = prefix + child.name;
      if (child.isDirectory()) yield* walk(target, `${name}/`);
      else yield { target, name };
    }
  }
  yield* walk(base, "");
}

async function matchingLines(
  target: string,
  needle: string,
  remaining: number,
  signal?: AbortSignal,
) {
  const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const hits: string[] = [];
    let lineNumber = 0;
    const fragments: string[] = [];
    while (true) {
      signal?.throwIfAborted();
      const { bytesRead } = await file.read(buffer);
      const chunk = buffer.subarray(0, bytesRead);
      if (chunk.includes(0)) return [];
      let text: string;
      try {
        text = decoder.decode(chunk, { stream: bytesRead > 0 });
      } catch {
        return [];
      }
      // Validate the rest of the file even if this chunk already filled the result page.
      if (hits.length <= remaining) {
        const lines = text.split("\n");
        const tail = bytesRead ? lines.pop() : undefined;
        for (const part of lines) {
          lineNumber++;
          fragments.push(part);
          const line = fragments.join("").replace(/\r$/, "");
          fragments.length = 0;
          if (line.includes(needle)) hits.push(`${lineNumber}:${line}`);
          if (hits.length > remaining) break;
        }
        if (tail) fragments.push(tail);
      }
      if (!bytesRead) break;
    }
    return hits;
  } finally {
    await file.close();
  }
}

function render(hits: string[]) {
  if (hits.length > limit)
    hits.splice(limit, hits.length - limit, "[Results truncated to 200 matches]");
  return success(hits.join("\n"));
}

export function createSearchFileTools(sandbox: WhitelistSandbox) {
  const grep = defineTool({
    name: "grep",
    description:
      "Find case-sensitive literal text in UTF-8 files. Optional include glob. Returns up to 200 file:line:text matches.",
    parameters: z.strictObject({ path, pattern, include: pattern.optional() }),
    async execute(input, options) {
      const hits: string[] = [];
      const base = sandbox.resolvePath(input.path);
      for await (const { target, name } of files(sandbox, base, options?.signal)) {
        const { include } = input;
        if (include && !matchesGlob(include.includes("/") ? name : basename(name), include))
          continue;
        const lines = await matchingLines(
          target,
          input.pattern,
          limit - hits.length,
          options?.signal,
        );
        for (const line of lines) hits.push(`${name}:${line}`);
        if (hits.length > limit) break;
      }
      return render(hits);
    },
  });
  const glob = defineTool({
    name: "glob",
    description: "Match up to 200 relative file paths by glob. Defaults to the first allowed path.",
    parameters: z.strictObject({ path: path.optional(), pattern }),
    async execute(input, options) {
      const root = input.path ?? sandbox.config.file.allowedPaths[0];
      if (!root) throw new SandboxViolationError("No allowed search root");
      const hits: string[] = [];
      for await (const { name } of files(sandbox, sandbox.resolvePath(root), options?.signal)) {
        if (matchesGlob(name, input.pattern)) hits.push(name);
        if (hits.length > limit) break;
      }
      return render(hits);
    },
  });
  return [grep, glob] as const;
}
