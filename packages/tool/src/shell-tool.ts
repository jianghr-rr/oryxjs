import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { defineTool, failure, success } from "./define-tool.js";
import type { WhitelistSandbox } from "./whitelist-sandbox.js";

const run = promisify(execFile);
const argument = z.string().refine((s) => !s.includes("\0"));
function minimalEnvironment() {
  const env: Record<string, string> = {};
  for (const name of ["PATH", "HOME", "USER", "LANG", "LC_ALL", "TZ", "TMPDIR"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}
export function createShellTool(sandbox: WhitelistSandbox) {
  return defineTool({
    name: "shell",
    description: "Run an approved executable with literal string arguments.",
    parameters: z.strictObject({
      command: z.string().min(1),
      args: z.array(argument).optional(),
      cwd: z.string().min(1).optional(),
    }),
    async execute({ command, args, cwd }, options) {
      sandbox.enforce({ type: "SHELL_COMMAND", target: command });
      const directory = cwd ? sandbox.resolvePath(cwd) : undefined;
      if (directory) sandbox.enforce({ type: "FILE_READ", target: directory });
      const { timeoutMs, maxOutputBytes } = sandbox.config.shell;
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
      try {
        const { stdout, stderr } = await run(command, args ?? [], {
          cwd: directory,
          env: minimalEnvironment(),
          shell: false,
          signal,
          killSignal: "SIGKILL",
          maxBuffer: maxOutputBytes,
          encoding: "buffer",
        });
        const output = Buffer.concat([stdout, stderr]);
        if (output.length > maxOutputBytes) return failure("Command output limit exceeded");
        return success(output.toString("utf8"));
      } catch (error) {
        options?.signal?.throwIfAborted();
        if (timeout.aborted) return failure("Command timed out");
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
        )
          return failure("Command output limit exceeded");
        // execFile errors may contain the entire command line and stderr.
        return failure("Command failed");
      }
    },
  });
}
