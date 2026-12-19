import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { z } from "zod";
import { defineTool, failure, success } from "./define-tool.js";
import type { WhitelistSandbox } from "./whitelist-sandbox.js";

export function createEditFileTool(sandbox: WhitelistSandbox) {
  return defineTool({
    name: "edit_file",
    description:
      "Replace exactly one literal occurrence of oldText in a UTF-8 file. Supply more context if ambiguous.",
    parameters: z.strictObject({
      path: z.string().regex(/^[^\0]+$/),
      oldText: z.string().min(1),
      newText: z.string(),
    }),
    async execute({ path, oldText, newText }, options) {
      const target = sandbox.resolvePath(path);
      sandbox.enforce({ type: "FILE_READ", target });
      sandbox.enforce({ type: "FILE_WRITE", target });
      // Keep the same descriptor throughout; never truncate on open.
      const file = await open(target, constants.O_RDWR | constants.O_NOFOLLOW);
      try {
        const bytes = await file.readFile({ signal: options?.signal });
        if (bytes.includes(0)) return failure("Not a text file");
        let text: string;
        try {
          text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
        } catch {
          return failure("Not UTF-8 text");
        }
        const first = text.indexOf(oldText);
        if (first < 0) return failure("oldText not found");
        if (text.indexOf(oldText, first + 1) !== -1)
          return failure("Multiple matches; include more context in oldText");
        const output = Buffer.from(
          text.slice(0, first) + newText + text.slice(first + oldText.length),
        );
        options?.signal?.throwIfAborted();
        for (let offset = 0; offset < output.length; ) {
          const { bytesWritten } = await file.write(output, offset, output.length - offset, offset);
          if (!bytesWritten) throw new Error("File write stalled");
          offset += bytesWritten;
        }
        await file.truncate(output.length);
        return success("File edited");
      } finally {
        await file.close();
      }
    },
  });
}
