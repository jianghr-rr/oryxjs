import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  getAgentRunContext,
  getRequestContext,
  getTraceId,
  readAgentRunFailure,
  recordAgentCounter,
  resolveSafeToolName,
  runWithAgentContext,
  runWithRequestContext,
  tagAgentRunFailure,
  withAgentScope,
} from "../index.js";
import { isValidToolCallId } from "./agent-log.js";
import { createLogger } from "./logger.js";
import { sanitizeLogValue } from "./sanitize-log.js";

function createCaptureLogger(level = "debug") {
  const lines: string[] = [];
  const logger = createLogger({
    level,
    pretty: false,
    destination: {
      write(chunk: string) {
        lines.push(chunk);
      },
    },
  });
  const records = () =>
    lines
      .join("")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { logger, lines, records };
}

describe("L3 foundational agent logging primitives", () => {
  it("validates toolCallId against allowed charset, length, and credential prefixes", () => {
    expect(isValidToolCallId("call_abc-123")).toBe(true);
    expect(isValidToolCallId("a".repeat(128))).toBe(true);
    expect(isValidToolCallId("")).toBe(false);
    expect(isValidToolCallId("a".repeat(129))).toBe(false);
    expect(isValidToolCallId("call with space")).toBe(false);
    expect(isValidToolCallId("call:secret")).toBe(false);
    expect(isValidToolCallId("sk-proj-1234567890")).toBe(false);
    expect(isValidToolCallId("ghp_1234567890abcdef")).toBe(false);
    expect(isValidToolCallId("Bearer-abc")).toBe(false);
    expect(isValidToolCallId("Basic_abc")).toBe(false);
  });

  it("preserves safe tool names and replaces unknown or unauthorized names with 'unknown'", () => {
    expect(resolveSafeToolName("read_file", ["read_file", "shell"], true)).toBe("read_file");
    expect(resolveSafeToolName("read_file", ["shell"], true)).toBe("unknown");
    expect(resolveSafeToolName(`sk-${randomUUID()}`, ["read_file"], false)).toBe("unknown");
    expect(resolveSafeToolName("read_file", ["read_file"], false)).toBe("unknown");
  });

  it("preserves numeric and null token counts while redacting non-numeric values", () => {
    const secret = `tok-${randomUUID()}`;
    const sanitized = sanitizeLogValue({
      inputTokens: 0,
      outputTokens: 42,
      totalTokens: null,
      promptTokens: secret,
      apiKey: secret,
      nested: { total_tokens: null, access_token: secret },
    }) as Record<string, unknown>;

    expect(sanitized.inputTokens).toBe(0);
    expect(sanitized.outputTokens).toBe(42);
    expect(sanitized.totalTokens).toBeNull();
    expect(sanitized.promptTokens).toBe("[REDACTED]");
    expect(sanitized.apiKey).toBe("[REDACTED]");
    expect(sanitized.nested).toEqual({ total_tokens: null, access_token: "[REDACTED]" });
    expect(JSON.stringify(sanitized)).not.toContain(secret);
  });

  it("omits agent run fields outside an active agent run context", () => {
    const { logger, records } = createCaptureLogger();
    runWithRequestContext({ traceId: "trace-only-1" }, () => {
      logger.info({ module: "provider", event: "standalone_probe" }, "standalone");
    });

    const [entry] = records();
    expect(entry).toMatchObject({
      module: "provider",
      event: "standalone_probe",
      traceId: "trace-only-1",
    });
    for (const key of [
      "runId",
      "agentName",
      "channel",
      "storeMode",
      "iteration",
      "llmCallId",
      "toolIndex",
    ]) {
      expect(entry).not.toHaveProperty(key);
    }
  });

  it("injects and protects agent run context fields from business overrides", () => {
    const { logger, records } = createCaptureLogger();
    runWithAgentContext(
      {
        traceId: "parent-trace-01",
        agentName: "default",
        channel: "cli",
        storeMode: "memory",
      },
      () => {
        const ctx = getAgentRunContext();
        expect(ctx?.runId).toMatch(/^[0-9a-f-]{36}$/);
        withAgentScope(
          { iteration: 2, llmCallId: "11111111-1111-4111-8111-111111111111", toolIndex: 1 },
          () => {
            logger.info(
              {
                module: "tool",
                event: "tool_call_completed",
                traceId: "evil-trace",
                runId: "evil-run",
                agentName: "evil-agent",
                channel: "web",
                storeMode: "postgres",
                iteration: 99,
                llmCallId: "evil-llm",
                toolIndex: 99,
              },
              "done",
            );
          },
        );
      },
    );

    const [entry] = records();
    expect(entry?.traceId).toBe("parent-trace-01");
    expect(entry?.runId).not.toBe("evil-run");
    expect(entry?.agentName).toBe("default");
    expect(entry?.channel).toBe("cli");
    expect(entry?.storeMode).toBe("memory");
    expect(entry?.iteration).toBe(2);
    expect(entry?.llmCallId).toBe("11111111-1111-4111-8111-111111111111");
    expect(entry?.toolIndex).toBe(1);
  });

  it("isolates concurrent runs across awaits and restores parent context on exit/error", async () => {
    const seen: Array<{ traceId?: string; runId?: string; iterations?: number }> = [];
    await runWithRequestContext({ traceId: "shared-parent" }, async () => {
      const runOne = (agentName: string, extraIterations: number) =>
        runWithAgentContext({ agentName, channel: "cli" }, async () => {
          recordAgentCounter("iterations");
          for (let i = 0; i < extraIterations; i++) {
            await Promise.resolve();
            recordAgentCounter("iterations");
          }
          await withAgentScope({ iteration: 1 }, async () => {
            await Promise.resolve();
            expect(getAgentRunContext()?.iteration).toBe(1);
          });
          expect(getAgentRunContext()?.iteration).toBeUndefined();
          seen.push({
            traceId: getTraceId(),
            runId: getAgentRunContext()?.runId,
            iterations: getAgentRunContext()?.counters.iterations,
          });
        });

      await Promise.all([runOne("agent-a", 1), runOne("agent-b", 3)]);
      expect(getTraceId()).toBe("shared-parent");
      expect(getAgentRunContext()).toBeUndefined();
      expect(getRequestContext()?.traceId).toBe("shared-parent");

      await expect(
        runWithAgentContext({ agentName: "failing", channel: "cli" }, async () => {
          await Promise.resolve();
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      expect(getTraceId()).toBe("shared-parent");
      expect(getAgentRunContext()).toBeUndefined();
    });

    expect(seen).toHaveLength(2);
    expect(seen[0]?.traceId).toBe("shared-parent");
    expect(seen[1]?.traceId).toBe("shared-parent");
    expect(seen[0]?.runId).not.toBe(seen[1]?.runId);
    expect(seen.map((s) => s.iterations).sort()).toEqual([2, 4]);
  });

  it("tags and reads failure metadata without mutating enumerable error properties", () => {
    const err = new Error("secret message should stay untouched");
    const keysBefore = Object.keys(err);
    tagAgentRunFailure(err, { stage: "model_audit", reason: "audit_write_failed" });
    expect(Object.keys(err)).toEqual(keysBefore);
    expect(readAgentRunFailure(err)).toEqual({
      stage: "model_audit",
      reason: "audit_write_failed",
    });
    expect(readAgentRunFailure(new Error("untagged"))).toBeUndefined();
    expect(readAgentRunFailure("not-an-object")).toBeUndefined();
  });

  it("skips invalid explicit traceId without echoing it", () => {
    const invalid = "sk-secret invalid trace";
    const { logger, records } = createCaptureLogger();
    runWithAgentContext({ traceId: invalid, agentName: "default", channel: "cli" }, () => {
      logger.info({ module: "agent", event: "agent_run_started" }, "started");
    });
    const [entry] = records();
    expect(entry?.traceId).not.toBe(invalid);
    expect(JSON.stringify(entry)).not.toContain(invalid);
    expect(entry?.traceId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
