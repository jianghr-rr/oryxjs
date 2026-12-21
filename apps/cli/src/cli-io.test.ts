import { Readable, Writable } from "node:stream";
import {
  AgentService,
  deriveAgentProfile,
  InMemoryAgentSessionStore,
  InMemoryLlmCallAuditStore,
  InMemoryToolInvocationAuditStore,
  ReActLoop,
  SessionManager,
  ToolExecutor,
} from "@oryxjs/core";
import { createProviderService, MockLlmModelAdapter } from "@oryxjs/provider";
import { CliUserInteraction, ToolRegistry } from "@oryxjs/tool";
import { Command } from "commander";
import { afterEach, describe, expect, it } from "vitest";
import { CliChannel } from "./cli-channel.js";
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

  it("separates two chat turns by runId on stderr across warn/info/debug without polluting stdout", async () => {
    const profile = deriveAgentProfile({
      agentDir: "agents/default",
      content:
        "---\ndescription: demo\nprovider: {name: mock, model: mock-m}\ntools: [noop]\n---\nBe concise.",
      allowedProviderNames: new Set(["mock"]),
    });

    const runWithLevel = async (level: string) => {
      process.env.LOG_LEVEL = level;
      const stdoutChunks: string[] = [];
      const stderrChunks: string[] = [];
      const io = {
        stdin: Readable.from(["first secret question\n", "second secret question\n", "/quit\n"]),
        stdout: { write: (text: string) => stdoutChunks.push(text) },
        stderr: { write: (text: string) => stderrChunks.push(text) },
      };
      const ctx = cliContext(new Command(), io);
      const registry = new ToolRegistry(ctx.logger);
      registry.register({
        name: "noop",
        description: "noop",
        inputSchema: {},
        execute: async () => ({ success: true, content: "ok", retryable: false }),
      });
      // Simulate startup duplicate warning outside any run context
      registry.register(
        {
          name: "noop",
          description: "dup",
          inputSchema: {},
          execute: async () => ({ success: true, content: "dup", retryable: false }),
        },
        "mcp",
      );

      let callNum = 0;
      const adapter = new MockLlmModelAdapter(async () => {
        callNum += 1;
        return {
          text: `reply-${callNum}`,
          finishReason: "stop",
          toolCalls: [],
          usage: { inputTokens: 3, outputTokens: null, totalTokens: null },
        };
      });
      const model = createProviderService({
        providers: [{ name: "mock", protocol: "openai", apiKey: "mock-unused-key" }],
        auditStore: new InMemoryLlmCallAuditStore(),
        adapters: new Map([["mock", adapter]]),
        logger: ctx.logger,
      });
      const loop = new ReActLoop({
        model,
        prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
        executor: new ToolExecutor(registry, new InMemoryToolInvocationAuditStore(), ctx.logger),
        logger: ctx.logger,
      });
      const service = new AgentService(new SessionManager(new InMemoryAgentSessionStore()), loop, {
        logger: ctx.logger,
        storeMode: "memory",
      });
      const lines = ["first secret question", "second secret question", "/quit"];
      const terminal = new CliUserInteraction(
        (async function* () {
          for (const line of lines) yield line;
        })(),
        io.stdout,
      );
      await new CliChannel(io, service, terminal).run(".", profile, "cli-user-secret");
      return {
        stdout: stdoutChunks.join(""),
        stderr: stderrChunks.join(""),
        records: stderrChunks
          .join("")
          .split("\n")
          .filter((l) => l.trim().length > 0)
          .flatMap((line) => {
            try {
              return [JSON.parse(line) as Record<string, unknown>];
            } catch {
              return [];
            }
          }),
      };
    };

    const debugRun = await runWithLevel("debug");
    expect(debugRun.stdout).toContain("reply-1");
    expect(debugRun.stdout).toContain("reply-2");
    expect(debugRun.stdout).not.toContain("agent_run_");
    expect(debugRun.stderr).not.toContain("first secret question");
    expect(debugRun.stderr).not.toContain("second secret question");
    expect(debugRun.stderr).not.toContain("cli-user-secret");
    expect(debugRun.stderr).not.toContain("mock-unused-key");

    const startupDup = debugRun.records.find((r) => r.event === "tool_duplicate_ignored");
    expect(startupDup).toBeDefined();
    expect(startupDup).not.toHaveProperty("runId");

    const debugTerminals = debugRun.records.filter((r) => r.event === "agent_run_completed");
    expect(debugTerminals).toHaveLength(2);
    expect(debugTerminals[0]?.runId).not.toBe(debugTerminals[1]?.runId);
    expect(debugTerminals[0]?.traceId).not.toBe(debugTerminals[1]?.traceId);
    expect(debugTerminals[0]?.storeMode).toBe("memory");
    expect(debugRun.records.filter((r) => r.event === "agent_iteration_started")).toHaveLength(2);
    expect(debugRun.records.find((r) => r.event === "llm_call_completed")?.outputTokens).toBeNull();

    const infoRun = await runWithLevel("info");
    expect(infoRun.records.filter((r) => r.event === "agent_run_completed")).toHaveLength(2);
    expect(infoRun.records.filter((r) => r.event === "agent_iteration_started")).toHaveLength(0);

    const warnRun = await runWithLevel("warn");
    expect(warnRun.records.filter((r) => r.event === "agent_run_completed")).toHaveLength(0);
    expect(warnRun.records.filter((r) => r.event === "tool_duplicate_ignored")).toHaveLength(1);
  });
});
