import { readFileSync } from "node:fs";
import { isOryxError, type ToolLookup } from "@oryxjs/core";
import { Command, CommanderError } from "commander";
import { ZodError } from "zod";
import { type CliIo, cliContext, safeText } from "./cli-io.js";
import { registerHeavyCommands } from "./heavy-commands.js";
import { registerLightCommands } from "./light-commands.js";

interface CliPackageJson {
  readonly name: string;
  readonly version: string;
}

export function readCliPackageInfo(): CliPackageJson {
  const pkgUrl = new URL("../package.json", import.meta.url);
  const raw = readFileSync(pkgUrl, "utf-8");
  const parsed = JSON.parse(raw) as Partial<CliPackageJson>;
  return {
    name: parsed.name ?? "@oryxjs/cli",
    version: parsed.version ?? "0.0.0",
  };
}

export function createProgram(io: CliIo = process, tools?: ToolLookup): Command {
  const program = new Command()
    .name("oryxjs")
    .description("oryxjs — TypeScript-native AI Agent Harness OS CLI")
    .version(readCliPackageInfo().version, "-v, --version", "Output the current version")
    .option("--root <path>", "Workspace directory")
    .exitOverride()
    .configureOutput({
      writeOut: (s) => io.stdout.write(s),
      writeErr: (s) => io.stderr.write(`${safeText(s).trimEnd()}\n`),
    });
  const ctx = cliContext(program, io, tools);
  registerLightCommands(program, ctx);
  registerHeavyCommands(program, ctx);
  return program;
}
export async function runCli(args: string[], io: CliIo = process, tools?: ToolLookup) {
  try {
    await createProgram(io, tools).parseAsync(args, { from: "user" });
    return 0;
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode === 0 ? 0 : 2;
    const invalid =
      error instanceof ZodError ||
      (isOryxError(error) && ["VALIDATION_ERROR", "BAD_REQUEST"].includes(error.code));
    const message = isOryxError(error)
      ? error.message
      : invalid
        ? "Invalid arguments or configuration"
        : "Command failed; check workspace and service availability";
    io.stderr.write(`${safeText(message)}\n`);
    return invalid ? 2 : 1;
  }
}
