import type { Readable } from "node:stream";
import {
  createLogger,
  type Logger,
  redactAuditText,
  resolveWorkspaceRoot,
  type ToolLookup,
} from "@oryxjs/core";
import type { Command } from "commander";
import { z } from "zod";

interface Output {
  write(text: string): void;
}
export interface CliIo {
  stdin: Readable;
  stdout: Output;
  stderr: Output;
}
export function cliContext(program: Command, io: CliIo, tools?: ToolLookup): CliContext {
  const logger = createLogger({
    level: z
      .enum(["silent", "fatal", "error", "warn", "info", "debug", "trace"])
      .catch("warn")
      .parse(process.env.LOG_LEVEL),
    destination: io.stderr,
  });
  return {
    io,
    logger,
    tools,
    get root() {
      return resolveWorkspaceRoot(z.string().trim().min(1).optional().parse(program.opts().root));
    },
    print(value: unknown, json = false) {
      const data =
        !json && typeof value === "string"
          ? redactAuditText(value)
          : JSON.stringify(
              value,
              (_key, field: unknown) =>
                typeof field === "string" ? redactAuditText(field) : field,
              json ? undefined : 2,
            );
      io.stdout.write(`${data}\n`);
    },
  };
}
export interface CliContext {
  io: CliIo;
  logger: Logger;
  tools?: ToolLookup;
  readonly root: string;
  print(value: unknown, json?: boolean): void;
}
export function safeText(value: string) {
  return redactAuditText(value).replace(/[\r\n]+/g, " ");
}
