import { constants } from "node:fs";
import { mkdir, open, readdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineTool, failure, success } from "./define-tool.js";
import type { WhitelistSandbox } from "./whitelist-sandbox.js";

const path = z
  .string()
  .min(1)
  .regex(/^[^\0]+$/);
const maxBytes = 256 * 1024;
export function createFileTools(sandbox: WhitelistSandbox) {
  const read = defineTool({
    name: "read_file",
    description: "Read a UTF-8 text file up to 256 KiB.",
    parameters: z.strictObject({ path }),
    async execute(input, options) {
      const target = sandbox.resolvePath(input.path);
      sandbox.enforce({ type: "FILE_READ", target });
      const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const data = Buffer.alloc(maxBytes + 1);
        let size = 0;
        while (size <= maxBytes) {
          options?.signal?.throwIfAborted();
          const { bytesRead } = await file.read(data, size, data.length - size, null);
          if (!bytesRead) break;
          size += bytesRead;
        }
        if (size > maxBytes) return failure("File exceeds 256 KiB");
        const bytes = data.subarray(0, size);
        if (bytes.includes(0)) return failure("Not a text file");
        try {
          return success(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        } catch {
          return failure("Not UTF-8 text");
        }
      } finally {
        await file.close();
      }
    },
  });
  const write = defineTool({
    name: "write_file",
    description: "Create or overwrite a UTF-8 file, creating parent directories.",
    parameters: z.strictObject({ path, content: z.string() }),
    async execute(input, options) {
      const target = sandbox.resolvePath(input.path);
      sandbox.enforce({ type: "FILE_WRITE", target });
      sandbox.enforce({ type: "FILE_WRITE", target: dirname(target) });
      await mkdir(dirname(target), { recursive: true });
      sandbox.enforce({ type: "FILE_WRITE", target });
      options?.signal?.throwIfAborted();
      const file = await open(
        target,
        constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
      );
      try {
        await file.writeFile(input.content, { encoding: "utf8", signal: options?.signal });
      } finally {
        await file.close();
      }
      return success("File written");
    },
  });
  const list = defineTool({
    name: "list_dir",
    description: "List up to 500 immediate directory entries by name.",
    parameters: z.strictObject({ path }),
    async execute(input) {
      const target = sandbox.resolvePath(input.path);
      sandbox.enforce({ type: "FILE_READ", target });
      const children = await readdir(target, { withFileTypes: true });
      children.sort((a, b) => a.name.localeCompare(b.name));
      return success(
        children
          .slice(0, 500)
          .map((e) => (e.isDirectory() ? "[DIR] " : "[FILE] ") + e.name)
          .join("\n"),
      );
    },
  });
  return [read, write, list] as const;
}
