import { Readable, Writable } from "node:stream";
import { Command } from "commander";
import { afterEach, describe, expect, it } from "vitest";
import { cliContext } from "./cli-io.js";

function createBuffers() {
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  return {
    stdoutChunks,
    stderrChunks,
    io: {
      stdin: Readable.from([]),
      stdout: {
        write(text: string) {
          stdoutChunks.push(text);
        },
      },
      stderr: {
        write(text: string) {
          stderrChunks.push(text);
        },
      },
    },
  };
}

describe("CLI stdout/stderr separation", () => {
  const originalLogLevel = process.env.LOG_LEVEL;

  afterEach(() => {
    if (originalLogLevel === undefined) {
      delete process.env.LOG_LEVEL;
    } else {
      process.env.LOG_LEVEL = originalLogLevel;
    }
  });

  it("writes diagnostic logs only to stderr and valid JSON results only to stdout when LOG_LEVEL=info", () => {
    process.env.LOG_LEVEL = "info";
    const { io, stdoutChunks, stderrChunks } = createBuffers();
    const ctx = cliContext(new Command(), io);

    ctx.logger.info({ module: "cli", event: "cli_diag_probe", apiKey: "synth-secret" }, "probe");
    ctx.print({ status: "ok", items: [1, 2] }, true);

    const stdout = stdoutChunks.join("");
    const stderr = stderrChunks.join("");

    expect(JSON.parse(stdout)).toEqual({ status: "ok", items: [1, 2] });
    expect(stdout).not.toContain("cli_diag_probe");
    expect(stdout).not.toContain("synth-secret");

    expect(stderr).toContain("cli_diag_probe");
    expect(stderr).not.toContain("synth-secret");
  });

  it("falls back to warn on invalid LOG_LEVEL and never writes logger self-failure to stdout", () => {
    process.env.LOG_LEVEL = "not-a-level";
    const { io, stdoutChunks, stderrChunks } = createBuffers();
    const badObj: Record<string, unknown> = {};
    Object.defineProperty(badObj, "boom", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });

    const ctx = cliContext(new Command(), io);
    ctx.logger.info({ module: "cli", event: "should_filter" }, "filtered");
    ctx.logger.warn({ badObj }, "warn_with_bad_obj");
    ctx.print({ ok: true }, true);

    const stdout = stdoutChunks.join("");
    const stderr = stderrChunks.join("");

    expect(JSON.parse(stdout)).toEqual({ ok: true });
    expect(stdout).not.toContain("REDACTION_FAILED");
    expect(stderr).not.toContain("should_filter");
    expect(stderr).toContain("[REDACTION_FAILED]");
  });

  it("keeps diagnostic stream on Writable stderr without touching stdout", () => {
    process.env.LOG_LEVEL = "warn";
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const stderrStream = new Writable({
      write(chunk, _encoding, callback) {
        stderrChunks.push(String(chunk));
        callback();
      },
    });
    const ctx = cliContext(new Command(), {
      stdin: Readable.from([]),
      stdout: { write: (text) => stdoutChunks.push(text) },
      stderr: stderrStream,
    });

    ctx.logger.warn({ module: "tool", event: "tool_duplicate_ignored" }, "Duplicate tool ignored");
    ctx.print({ ok: true }, true);

    expect(JSON.parse(stdoutChunks.join(""))).toEqual({ ok: true });
    expect(stderrChunks.join("")).toContain("tool_duplicate_ignored");
  });
});
