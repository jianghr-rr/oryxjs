import { expect, it, vi } from "vitest";
import {
  getAgentRunContext,
  readAgentRunFailure,
  runWithAgentContext,
  withAgentScope,
} from "../context/request-context.js";
import {
  SandboxViolationError,
  type ToolInvocationAuditInput,
  type ToolSource,
} from "../contracts/agent-runtime.js";
import type { OryxTool } from "../contracts/llm.js";
import { createLogger } from "../logger/logger.js";
import { deriveAgentProfile } from "../workspace/agent-loader.js";
import { ToolExecutor } from "./tool-executor.js";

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
  return { logger, records };
}

const md = "---\ndescription: example\nprovider: {name: p, model: m}\ntools: [test]\n---\nfirst";
const profile = deriveAgentProfile({
  agentDir: "agents/demo",
  content: md,
  allowedProviderNames: new Set(["p"]),
});

const secret = crypto.randomUUID();
const call = {
  toolName: "test",
  toolCallId: "id",
  args: { nested: [{ api_key: secret }], link: `https://example.org/?access_token=${secret}` },
};
const input = { sessionId: "s", profile, call };
function setup(execute: OryxTool["execute"]) {
  const record = vi.fn(async (_entry: ToolInvocationAuditInput) => {});
  const tool = { name: "test", description: "", inputSchema: {}, execute };
  const executor = new ToolExecutor(
    {
      getAllowedTool: (name) => (name === "test" ? tool : undefined),
      getForProfile: () => [tool],
      listAll: () => [tool],
    },
    { record },
  );
  return { executor, record };
}
it("redacts nested arguments and bounds audit bytes without truncating replies", async () => {
  const { executor, record } = setup(async () => ({
    success: true,
    content: "🚀".repeat(5000),
    retryable: false,
  }));
  expect((await executor.execute(input)).content).toHaveLength(10000);
  const entry = record.mock.calls[0]?.[0];
  expect(entry?.success).toBe(true);
  expect(JSON.stringify(entry)).not.toContain(secret);
  expect(Buffer.byteLength(entry?.resultRedacted ?? "")).toBeLessThanOrEqual(16384);
  expect(entry?.resultRedacted).toContain("[TRUNCATED]");
});
it("audits denied, missing, invalid, rejected and failed requests once", async () => {
  const effect = vi.fn();
  const sandbox = {
    enforce: () => {
      throw new SandboxViolationError(`Bearer ${secret}`);
    },
  };
  const execute = vi.fn(async () => {
    sandbox.enforce();
    effect();
    return { success: true, content: "", retryable: false };
  });
  const { executor, record } = setup(execute);
  for (const req of [
    { ...input, profile: { ...profile, tools: [] } },
    {
      ...input,
      profile: { ...profile, tools: ["missing"] },
      call: { ...call, toolName: "missing" },
    },
    { ...input, call: { ...call, args: { bad: undefined } } },
    input,
  ]) {
    expect((await executor.execute(req)).success).toBe(false);
  }
  expect(execute).toHaveBeenCalledTimes(1);
  expect(effect).not.toHaveBeenCalled();
  expect(record).toHaveBeenCalledTimes(4);
  expect(JSON.stringify(record.mock.calls)).not.toContain(secret);
  for (const [row] of record.mock.calls)
    expect(row).toMatchObject({ success: false, errorMessage: expect.any(String) });
  const fail = setup(async () => ({
    success: false,
    error: "failure",
    content: "",
    retryable: false,
  }));
  expect((await fail.executor.execute(input)).error).toBe("failure");
});
it("skips lookup for rejected calls and audits a thrown lookup once without leaking it", async () => {
  const { logger, records } = createCaptureLogger();
  const record = vi.fn(async (_entry: ToolInvocationAuditInput) => {});
  const getAllowedTool = vi.fn(() => {
    throw new Error(`registry failure: ${secret}`);
  });
  const getToolSource = vi.fn();
  const executor = new ToolExecutor(
    { getAllowedTool, getToolSource, listAll: () => [], getForProfile: () => [] },
    { record },
    logger,
  );

  await executor.execute({ ...input, profile: { ...profile, tools: [] } });
  await executor.execute({ ...input, call: { ...call, args: { bad: undefined } } });
  expect(getAllowedTool).not.toHaveBeenCalled();
  expect(getToolSource).not.toHaveBeenCalled();
  record.mockClear();

  await runWithAgentContext({ agentName: "demo", channel: "cli" }, async () => {
    const result = await executor.execute({ ...input, call: { ...call, toolCallId: "lookup" } });
    expect(result).toMatchObject({ success: false, retryable: false });
    expect(getAgentRunContext()?.counters).toMatchObject({ toolCalls: 1, toolFailures: 1 });
  });
  expect(getAllowedTool).toHaveBeenCalledTimes(1);
  expect(getToolSource).not.toHaveBeenCalled();
  expect(record).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ success: false, toolCallId: "lookup" }),
  );
  expect(records().filter((r) => r.toolCallId === "lookup")).toMatchObject([
    { event: "tool_call_started", tool: "unknown" },
    { event: "tool_call_failed", tool: "unknown", reason: "tool_failed", level: 50 },
  ]);
  expect(JSON.stringify([records(), record.mock.calls])).not.toContain(secret);
});
it("propagates cancellation and audit outage without retrying", async () => {
  const execute = vi.fn(async () => ({ success: true, content: "ok", retryable: false }));
  const { executor, record } = setup(execute);
  await expect(executor.execute({ ...input, signal: AbortSignal.abort() })).rejects.toThrow();
  expect(execute).not.toHaveBeenCalled();
  record.mockClear().mockRejectedValueOnce(new Error("offline"));
  await expect(executor.execute(input)).rejects.toThrow("offline");
  expect(record).toHaveBeenCalledTimes(1);
});

it("logs toolIndex, safe toolCallId, source='mcp' via registry, controlled reasons, retryable, pre-cancel, and audit failure", async () => {
  const { logger, records } = createCaptureLogger("debug");
  const record = vi.fn(async (_entry: ToolInvocationAuditInput) => {});
  const mcpTool: OryxTool = {
    name: "mcp_echo",
    description: "",
    inputSchema: {},
    execute: async () => ({
      success: false,
      content: "",
      error: "timeout 429 unauthorized SECRET_ERR",
      retryable: true,
    }),
  };
  const crashTool: OryxTool = {
    name: "crash",
    description: "",
    inputSchema: {},
    execute: async () => {
      throw new Error(`boom ${secret}`);
    },
  };
  const sandboxTool: OryxTool = {
    name: "guarded",
    description: "",
    inputSchema: {},
    execute: async () => {
      throw new SandboxViolationError(`Bearer ${secret}`);
    },
  };
  const toolMap = new Map<string, { tool: OryxTool; source: ToolSource }>([
    ["mcp_echo", { tool: mcpTool, source: "mcp" }],
    ["crash", { tool: crashTool, source: "builtin" }],
    ["guarded", { tool: sandboxTool, source: "builtin" }],
  ]);
  const multiProfile = { ...profile, tools: ["mcp_echo", "crash", "guarded"] };
  const executor = new ToolExecutor(
    {
      listAll: () => Array.from(toolMap.values(), (e) => e.tool),
      getForProfile: () => Array.from(toolMap.values(), (e) => e.tool),
      getAllowedTool: (name) => toolMap.get(name)?.tool,
      getToolSource: (name) => toolMap.get(name)?.source,
    },
    { record },
    logger,
  );

  // 1. Pre-cancelled tool call emits NO dangling tool_call_started and does NOT increment toolCalls (I1)
  await runWithAgentContext({ agentName: "demo", channel: "cli" }, async () => {
    await expect(
      executor.execute({
        sessionId: "s",
        profile: multiProfile,
        call: { toolName: "mcp_echo", toolCallId: "pre", args: {} },
        signal: AbortSignal.abort(),
      }),
    ).rejects.toThrow();
    expect(getAgentRunContext()?.counters.toolCalls).toBe(0);

    // 2. MCP generic failure with retryable=true & unsafe toolCallId omitted in log (kept in audit!)
    await withAgentScope({ iteration: 1, toolIndex: 1 }, () =>
      executor.execute({
        sessionId: "s",
        profile: multiProfile,
        call: { toolName: "mcp_echo", toolCallId: "sk-secret-call-id", args: { token: secret } },
      }),
    );
    // 3. Sandbox denial (warn, sandbox_denied, no failure tag)
    await withAgentScope({ iteration: 1, toolIndex: 2 }, () =>
      executor.execute({
        sessionId: "s",
        profile: multiProfile,
        call: { toolName: "guarded", toolCallId: "safe_id-2", args: {} },
      }),
    );
    // 4. Unexpected non-sandbox throw -> error level + reason="tool_failed" (C1)
    await withAgentScope({ iteration: 1, toolIndex: 3 }, () =>
      executor.execute({
        sessionId: "s",
        profile: multiProfile,
        call: { toolName: "crash", toolCallId: "safe_id-3", args: {} },
      }),
    );
    expect(getAgentRunContext()?.toolIndex).toBeUndefined();
    expect(getAgentRunContext()?.counters.toolCalls).toBe(3);
    expect(getAgentRunContext()?.counters.toolFailures).toBe(3);
  });

  const logs = records();
  expect(logs.some((r) => r.event === "tool_call_started" && r.toolCallId === "pre")).toBe(false);

  const mcpFail = logs.find((r) => r.event === "tool_call_failed" && r.toolIndex === 1);
  expect(mcpFail).toMatchObject({
    level: 40,
    tool: "mcp_echo",
    source: "mcp",
    reason: "tool_failed",
    retryable: true,
  });
  expect(mcpFail).not.toHaveProperty("toolCallId");
  expect(record.mock.calls[0]?.[0]?.toolCallId).toBe("sk-secret-call-id");

  const sbFail = logs.find((r) => r.event === "tool_call_failed" && r.toolIndex === 2);
  expect(sbFail).toMatchObject({
    level: 40,
    tool: "guarded",
    source: "builtin",
    toolCallId: "safe_id-2",
    reason: "sandbox_denied",
  });

  const crashFail = logs.find((r) => r.event === "tool_call_failed" && r.toolIndex === 3);
  expect(crashFail).toMatchObject({
    level: 50,
    tool: "crash",
    source: "builtin",
    toolCallId: "safe_id-3",
    reason: "tool_failed",
  });

  // 5. Legacy minimal ToolLookup without getToolSource omits source & standalone omits iteration/toolIndex
  const legacyCap = createCaptureLogger("debug");
  const legacyExec = new ToolExecutor(
    {
      listAll: () => [mcpTool],
      getForProfile: () => [mcpTool],
      getAllowedTool: () => mcpTool,
    },
    { record },
    legacyCap.logger,
  );
  await legacyExec.execute({
    sessionId: "s",
    profile: multiProfile,
    call: { toolName: "mcp_echo", toolCallId: "legacy_1", args: {} },
  });
  const legacyFail = legacyCap.records().find((r) => r.event === "tool_call_failed");
  expect(legacyFail).toMatchObject({ tool: "mcp_echo", reason: "tool_failed" });
  expect(legacyFail).not.toHaveProperty("source");
  expect(legacyFail).not.toHaveProperty("iteration");
  expect(legacyFail).not.toHaveProperty("toolIndex");

  // 6. Tool success + audit write failure -> tool_call_completed -> tool_audit_write_failed, no re-run
  const okExecSpy = vi.fn(async () => ({
    success: true,
    content: "SECRET_RESULT",
    retryable: false,
  }));
  const auditCap = createCaptureLogger("debug");
  const auditExec = new ToolExecutor(
    {
      listAll: () => [{ ...mcpTool, execute: okExecSpy }],
      getForProfile: () => [{ ...mcpTool, execute: okExecSpy }],
      getAllowedTool: () => ({ ...mcpTool, execute: okExecSpy }),
      getToolSource: () => "mcp",
    },
    { record: vi.fn().mockRejectedValueOnce(new Error(`db secret ${secret}`)) },
    auditCap.logger,
  );
  let auditErr: unknown;
  try {
    await auditExec.execute({
      sessionId: "s",
      profile: multiProfile,
      call: { toolName: "mcp_echo", toolCallId: "ok_1", args: {} },
    });
  } catch (err) {
    auditErr = err;
  }
  expect(okExecSpy).toHaveBeenCalledTimes(1);
  expect(readAgentRunFailure(auditErr)).toEqual({
    stage: "tool_audit",
    reason: "audit_write_failed",
  });
  expect(auditCap.records().map((r) => r.event)).toEqual([
    "tool_call_started",
    "tool_call_completed",
    "tool_audit_write_failed",
  ]);
  expect(auditCap.records()[2]).toMatchObject({
    source: "mcp",
    callOutcome: "succeeded",
  });

  const combined = JSON.stringify([...logs, ...legacyCap.records(), ...auditCap.records()]);
  expect(combined).not.toContain(secret);
  expect(combined).not.toContain("SECRET_ERR");
  expect(combined).not.toContain("SECRET_RESULT");
});
