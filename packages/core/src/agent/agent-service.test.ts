import { expect, it, vi } from "vitest";
import {
  getAgentRunContext,
  getCurrentAgentProfile,
  getRequestContext,
  getTraceId,
  runWithRequestContext,
  tagAgentRunFailure,
} from "../context/request-context.js";
import { type LlmChatPort, SandboxViolationError } from "../contracts/agent-runtime.js";
import { createLogger } from "../logger/logger.js";
import { deriveAgentProfile } from "../workspace/agent-loader.js";
import { AgentService } from "./agent-service.js";
import { InMemoryAgentSessionStore } from "./in-memory-stores.js";
import { ReActLoop } from "./react-loop.js";
import { SessionManager } from "./session-manager.js";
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
  return { logger, lines, records };
}

const md = "---\ndescription: example\nprovider: {name: p, model: m}\ntools: [test]\n---\nfirst";
const profile = deriveAgentProfile({
  agentDir: "agents/demo",
  content: md,
  allowedProviderNames: new Set(["p"]),
});

const input = {
  profile,
  workspaceRoot: ".",
  channel: "cli",
  message: "hello",
  userId: "a",
} as const;
function setup() {
  const store = new InMemoryAgentSessionStore();
  const save = vi.spyOn(store, "upsert");
  const record = vi.fn(async () => {});
  const execute = vi.fn(async () => {
    await Promise.resolve();
    expect(getCurrentAgentProfile()?.name).toBe("demo");
    return { success: true, content: "ok", retryable: false };
  });
  const tool = { execute, name: "test", description: "", inputSchema: {} };
  const executor = new ToolExecutor(
    { listAll: () => [tool], getForProfile: () => [tool], getAllowedTool: () => tool },
    { record },
  );
  const chat = vi.fn<LlmChatPort["chat"]>(async ({ prompt }) => {
    await Promise.resolve();
    return {
      text: getRequestContext()?.userId ?? "",
      provider: "p",
      model: "m",
      durationMs: 0,
      usage: { inputTokens: null, outputTokens: null, totalTokens: null },
      finishReason: "stop",
      toolCalls:
        prompt.messages.at(-1)?.role === "user"
          ? [{ toolCallId: "one", toolName: "test", args: {} }]
          : [],
    };
  });
  const loop = new ReActLoop({
    model: { chat },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor,
  });
  return {
    store,
    save,
    chat,
    execute,
    record,
    service: new AgentService(new SessionManager(store), loop),
  };
}
it("scopes concurrent users across awaits and saves once on completion or cap", async () => {
  const { service, execute, save, record } = setup();
  const requests = await Promise.all(
    ["a", "b"].map((userId) => service.process({ ...input, userId })),
  );
  expect(requests.map((r) => r.reply)).toEqual(["a", "b"]);
  expect(execute).toHaveBeenCalledTimes(2);
  expect(record).toHaveBeenCalledTimes(2);
  expect(record).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ success: true, traceId: expect.any(String) }),
  );
  expect(record).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ success: true, traceId: expect.any(String) }),
  );
  expect(save).toHaveBeenCalledTimes(2);
  expect(getCurrentAgentProfile()).toBeUndefined();
  expect(
    (
      await service.process({
        ...input,
        profile: { ...profile, settings: { ...profile.settings, maxIterations: 1 } },
      })
    ).stopReason,
  ).toBe("max_iterations_reached");
  expect(save).toHaveBeenCalledTimes(3);
});
it("discards staged messages after model, audit or cancellation failure", async () => {
  const { service, store, save, record, chat } = setup();
  const first = await service.process(input);
  record.mockRejectedValueOnce(new Error("audit"));
  await expect(service.process(input)).rejects.toThrow("audit");
  expect(getCurrentAgentProfile()).toBeUndefined();
  chat.mockRejectedValueOnce(new Error("model"));
  await expect(service.process(input)).rejects.toThrow("model");
  await expect(service.process({ ...input, signal: AbortSignal.abort() })).rejects.toThrow();
  expect(getRequestContext()).toBeUndefined();
  expect(save).toHaveBeenCalledTimes(1);
  expect((await store.findById(first.sessionId))?.messages).toHaveLength(4);
  await service.process(input);
  expect((await store.findById(first.sessionId))?.messages).toHaveLength(8);
});
it("returns paired invalid argument failures instead of bypassing the audit", async () => {
  const { chat, execute, record, service, store } = setup();
  const response = await chat({
    profile,
    sessionId: "mock",
    prompt: { messages: [], systemPrompt: "" },
  });
  chat.mockResolvedValueOnce({
    ...response,
    toolCalls: [{ toolName: "test", toolCallId: "bad", args: { n: NaN } }],
  });
  const result = await service.process(input);
  expect(execute).not.toHaveBeenCalled();
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({ success: false, toolCallId: "bad" }),
  );
  expect((await store.findById(result.sessionId))?.messages[2]).toMatchObject({
    role: "tool",
    results: [{ toolCallId: "bad", isError: true }],
  });
});
it("cancels in flight without committing a partial turn", async () => {
  const { execute, record, service, save } = setup();
  const controller = new AbortController();
  execute.mockImplementationOnce(async () => {
    controller.abort();
    throw new Error("cancelled");
  });
  await expect(service.process({ ...input, signal: controller.signal })).rejects.toThrow();
  expect(record).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  expect(getRequestContext()).toBeUndefined();
});

it("emits isolated runId/traceId across concurrent and sequential runs and restores parent context", async () => {
  const { logger, records } = createCaptureLogger("debug");
  const store = new InMemoryAgentSessionStore();
  const chat = vi.fn<LlmChatPort["chat"]>(async () => {
    await Promise.resolve();
    return {
      text: "secret-reply-text",
      provider: "p",
      model: "m",
      durationMs: 1,
      usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
      finishReason: "stop",
      toolCalls: [],
    };
  });
  const executor = new ToolExecutor(
    { listAll: () => [], getForProfile: () => [], getAllowedTool: () => undefined },
    { record: vi.fn(async () => {}) },
    logger,
  );
  const loop = new ReActLoop({
    model: { chat },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor,
    logger,
  });
  const service = new AgentService(new SessionManager(store), loop, {
    logger,
    storeMode: "memory",
  });

  await runWithRequestContext({ traceId: "parent-trace-01" }, async () => {
    await Promise.all([
      service.process({ ...input, userId: "alice-id", message: "secret-prompt-a" }),
      service.process({ ...input, userId: "bob-id", message: "secret-prompt-b" }),
    ]);
    expect(getTraceId()).toBe("parent-trace-01");
    expect(getAgentRunContext()).toBeUndefined();
  });

  const parentRuns = records().filter((r) => r.event === "agent_run_completed");
  expect(parentRuns).toHaveLength(2);
  expect(parentRuns[0]?.traceId).toBe("parent-trace-01");
  expect(parentRuns[1]?.traceId).toBe("parent-trace-01");
  expect(parentRuns[0]?.runId).not.toBe(parentRuns[1]?.runId);
  expect(parentRuns[0]?.storeMode).toBe("memory");
  expect(parentRuns[0]?.iterations).toBe(1);

  const raw = JSON.stringify(records());
  expect(raw).not.toContain("secret-prompt-a");
  expect(raw).not.toContain("secret-reply-text");
  expect(raw).not.toContain("alice-id");
  expect(raw).not.toContain("bob-id");

  // Two sequential standalone runs get distinct traceId and runId
  const prevLen = records().length;
  await service.process({ ...input, userId: "alice-id", message: "first" });
  await service.process({
    ...input,
    userId: "alice-id",
    traceId: "sk-invalid trace value",
    message: "second",
  });
  const seqRuns = records()
    .slice(prevLen)
    .filter((r) => r.event === "agent_run_completed");
  expect(seqRuns).toHaveLength(2);
  expect(seqRuns[0]?.traceId).not.toBe(seqRuns[1]?.traceId);
  expect(seqRuns[0]?.runId).not.toBe(seqRuns[1]?.runId);
  expect(JSON.stringify(records())).not.toContain("sk-invalid trace value");
});

it("emits mutex terminal events for pre-cancel, invalid input, session load failure, and keeps counts under warn level", async () => {
  const { logger, records } = createCaptureLogger("debug");
  const store = new InMemoryAgentSessionStore();
  const save = vi.spyOn(store, "upsert");
  const findById = vi.spyOn(store, "findById");
  const chat = vi.fn<LlmChatPort["chat"]>(async () => ({
    text: "ok",
    provider: "p",
    model: "m",
    durationMs: 1,
    usage: { inputTokens: null, outputTokens: null, totalTokens: null },
    finishReason: "stop",
    toolCalls: [],
  }));
  const executor = new ToolExecutor(
    { listAll: () => [], getForProfile: () => [], getAllowedTool: () => undefined },
    { record: vi.fn(async () => {}) },
    logger,
  );
  const loop = new ReActLoop({
    model: { chat },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor,
    logger,
  });
  const service = new AgentService(new SessionManager(store), loop, { logger });

  // 1. Pre-cancelled
  await expect(service.process({ ...input, signal: AbortSignal.abort() })).rejects.toThrow();
  // 2. Invalid input
  await expect(service.process({ ...input, message: "   " })).rejects.toThrow();
  // 3. Session load failure
  findById.mockRejectedValueOnce(new Error("db down"));
  await expect(service.process(input)).rejects.toThrow("db down");

  expect(save).not.toHaveBeenCalled();
  const all = records();
  const terminals = all.filter(
    (r) => String(r.event).startsWith("agent_run_") && r.event !== "agent_run_started",
  );
  expect(
    terminals.map((r) => ({
      event: r.event,
      stage: r.stage,
      reason: r.reason,
      iterations: r.iterations,
    })),
  ).toEqual([
    { event: "agent_run_cancelled", stage: undefined, reason: undefined, iterations: 0 },
    { event: "agent_run_failed", stage: "input", reason: "invalid_input", iterations: 0 },
    {
      event: "agent_run_failed",
      stage: "session_load",
      reason: "session_load_failed",
      iterations: 0,
    },
  ]);
  expect(all.filter((r) => r.event === "agent_session_load_failed")).toHaveLength(1);
  expect(all.filter((r) => r.event === "agent_run_started")).toHaveLength(3);

  // Warn-level logger still reports accurate counters on cap terminal
  const warnCap = createCaptureLogger("warn");
  const warnLoop = new ReActLoop({
    model: {
      chat: vi.fn<LlmChatPort["chat"]>(async () => ({
        text: "",
        provider: "p",
        model: "m",
        durationMs: 1,
        usage: { inputTokens: null, outputTokens: null, totalTokens: null },
        finishReason: "tool_calls",
        toolCalls: [
          { toolCallId: `c-${Math.random().toString(36).slice(2)}`, toolName: "test", args: {} },
        ],
      })),
    },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor: new ToolExecutor(
      { listAll: () => [], getForProfile: () => [], getAllowedTool: () => undefined },
      { record: vi.fn(async () => {}) },
      warnCap.logger,
    ),
    logger: warnCap.logger,
  });
  const warnService = new AgentService(
    new SessionManager(new InMemoryAgentSessionStore()),
    warnLoop,
    {
      logger: warnCap.logger,
    },
  );
  await warnService.process({
    ...input,
    profile: { ...profile, settings: { ...profile.settings, maxIterations: 1 } },
  });
  const warnRecords = warnCap.records();
  expect(warnRecords.some((r) => r.event === "agent_run_started")).toBe(false);
  const capTerminal = warnRecords.find((r) => r.event === "agent_run_completed");
  expect(capTerminal).toMatchObject({
    level: 40,
    stopReason: "max_iterations_reached",
    iterations: 1,
    toolCalls: 1,
    toolFailures: 1,
  });

  // Logger throw never breaks process result or save
  const throwingLogger = {
    error: () => {
      throw new Error("logger boom");
    },
    warn: () => {
      throw new Error("logger boom");
    },
    info: () => {
      throw new Error("logger boom");
    },
    debug: () => {
      throw new Error("logger boom");
    },
  };
  const safeStore = new InMemoryAgentSessionStore();
  const safeSave = vi.spyOn(safeStore, "upsert");
  const safeService = new AgentService(new SessionManager(safeStore), loop, {
    logger: throwingLogger,
  });
  const res = await safeService.process(input);
  expect(res.stopReason).toBe("completed");
  expect(safeSave).toHaveBeenCalledTimes(1);

  // Upstream abort during model call wins over stage=model when reason=cancelled (I2)
  const cancelCap = createCaptureLogger("warn");
  const controller = new AbortController();
  const cancelLoop = new ReActLoop({
    model: {
      chat: vi.fn<LlmChatPort["chat"]>(async () => {
        controller.abort();
        const err = new Error("aborted");
        err.name = "AbortError";
        tagAgentRunFailure(err, { stage: "model", reason: "cancelled" });
        throw err;
      }),
    },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor,
    logger: cancelCap.logger,
  });
  const cancelService = new AgentService(
    new SessionManager(new InMemoryAgentSessionStore()),
    cancelLoop,
    {
      logger: cancelCap.logger,
    },
  );
  await expect(cancelService.process({ ...input, signal: controller.signal })).rejects.toThrow();
  expect(cancelCap.records().map((r) => r.event)).toEqual(["agent_run_cancelled"]);
});

it("enforces save gate after max iterations, cancel-during-save outcomes, sandbox-denied continuation, and audit failure stages", async () => {
  // 1. Two-turn sandbox_denied -> next turn answers -> completed with toolFailures=1
  const sbCap = createCaptureLogger("debug");
  const sbStore = new InMemoryAgentSessionStore();
  let sbStep = 0;
  const guardedTool = {
    name: "test",
    description: "",
    inputSchema: {},
    execute: vi.fn(async () => {
      throw new SandboxViolationError("denied path /secret");
    }),
  };
  const sbLoop = new ReActLoop({
    model: {
      chat: vi.fn<LlmChatPort["chat"]>(async () => {
        sbStep += 1;
        return {
          text: sbStep === 2 ? "recovered answer" : "",
          provider: "p",
          model: "m",
          durationMs: 1,
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
          finishReason: sbStep === 1 ? "tool_calls" : "stop",
          toolCalls: sbStep === 1 ? [{ toolCallId: "sb_call_1", toolName: "test", args: {} }] : [],
        };
      }),
    },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor: new ToolExecutor(
      {
        listAll: () => [guardedTool],
        getForProfile: () => [guardedTool],
        getAllowedTool: () => guardedTool,
        getToolSource: () => "builtin",
      },
      { record: vi.fn(async () => {}) },
      sbCap.logger,
    ),
    logger: sbCap.logger,
  });
  const sbService = new AgentService(new SessionManager(sbStore), sbLoop, {
    logger: sbCap.logger,
    storeMode: "memory",
  });
  const sbRes = await sbService.process(input);
  expect(sbRes.stopReason).toBe("completed");
  const sbLogs = sbCap.records();
  expect(sbLogs.filter((r) => r.event === "tool_call_failed")).toHaveLength(1);
  expect(sbLogs.find((r) => r.event === "tool_call_failed")?.reason).toBe("sandbox_denied");
  expect(sbLogs.filter((r) => r.event === "agent_run_completed")).toHaveLength(1);
  expect(sbLogs.find((r) => r.event === "agent_run_completed")).toMatchObject({
    stopReason: "completed",
    iterations: 2,
    toolCalls: 1,
    toolFailures: 1,
  });
  expect(JSON.stringify(sbLogs)).not.toContain("/secret");

  // 2. Max iterations reached then save failure -> NO agent_run_completed
  const capFail = createCaptureLogger("debug");
  const capFailStore = new InMemoryAgentSessionStore();
  vi.spyOn(capFailStore, "upsert").mockRejectedValueOnce(new Error("disk full"));
  const capLoop = new ReActLoop({
    model: {
      chat: vi.fn<LlmChatPort["chat"]>(async () => ({
        text: "",
        provider: "p",
        model: "m",
        durationMs: 1,
        usage: { inputTokens: null, outputTokens: null, totalTokens: null },
        finishReason: "tool_calls",
        toolCalls: [
          { toolCallId: `cap-${Math.random().toString(36).slice(2)}`, toolName: "test", args: {} },
        ],
      })),
    },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor: new ToolExecutor(
      { listAll: () => [], getForProfile: () => [], getAllowedTool: () => undefined },
      { record: vi.fn(async () => {}) },
      capFail.logger,
    ),
    logger: capFail.logger,
  });
  const capFailService = new AgentService(new SessionManager(capFailStore), capLoop, {
    logger: capFail.logger,
  });
  await expect(
    capFailService.process({
      ...input,
      profile: { ...profile, settings: { ...profile.settings, maxIterations: 1 } },
    }),
  ).rejects.toThrow("disk full");
  const capFailLogs = capFail.records();
  expect(capFailLogs.some((r) => r.event === "agent_run_completed")).toBe(false);
  expect(capFailLogs.filter((r) => r.event === "agent_session_save_failed")).toHaveLength(1);
  expect(capFailLogs.find((r) => r.event === "agent_run_failed")).toMatchObject({
    stage: "session_save",
    reason: "session_save_failed",
    iterations: 1,
  });

  // 3. Cancel during save: return => completed; storage throw => session_save failed; pre-save abort => cancelled
  const saveOkCap = createCaptureLogger("debug");
  const saveOkCtrl = new AbortController();
  const saveOkStore = new InMemoryAgentSessionStore();
  vi.spyOn(saveOkStore, "upsert").mockImplementationOnce(async (s) => {
    saveOkCtrl.abort();
    return InMemoryAgentSessionStore.prototype.upsert.call(saveOkStore, s);
  });
  const simpleLoop = new ReActLoop({
    model: {
      chat: vi.fn<LlmChatPort["chat"]>(async () => ({
        text: "done",
        provider: "p",
        model: "m",
        durationMs: 1,
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        finishReason: "stop",
        toolCalls: [],
      })),
    },
    prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
    executor: new ToolExecutor(
      { listAll: () => [], getForProfile: () => [], getAllowedTool: () => undefined },
      { record: vi.fn(async () => {}) },
    ),
    logger: saveOkCap.logger,
  });
  await new AgentService(new SessionManager(saveOkStore), simpleLoop, {
    logger: saveOkCap.logger,
  }).process({ ...input, signal: saveOkCtrl.signal });
  expect(saveOkCap.records().filter((r) => r.event === "agent_run_completed")).toHaveLength(1);

  const saveErrCap = createCaptureLogger("debug");
  const saveErrCtrl = new AbortController();
  const saveErrStore = new InMemoryAgentSessionStore();
  vi.spyOn(saveErrStore, "upsert").mockImplementationOnce(async () => {
    saveErrCtrl.abort();
    throw new Error("write conflict");
  });
  await expect(
    new AgentService(new SessionManager(saveErrStore), simpleLoop, {
      logger: saveErrCap.logger,
    }).process({ ...input, signal: saveErrCtrl.signal }),
  ).rejects.toThrow("write conflict");
  expect(saveErrCap.records().find((r) => r.event === "agent_run_failed")).toMatchObject({
    stage: "session_save",
  });

  // 4. End-to-end terminal stage attribution for model_audit, model, tool_audit
  for (const [stage, reason] of [
    ["model_audit", "audit_write_failed"],
    ["model", "upstream"],
    ["tool_audit", "audit_write_failed"],
  ] as const) {
    const cap = createCaptureLogger("debug");
    const errLoop = new ReActLoop({
      model: {
        chat: vi.fn<LlmChatPort["chat"]>(async () => {
          const e = new Error("boom");
          tagAgentRunFailure(e, { stage, reason });
          throw e;
        }),
      },
      prompts: { build: async (_p, messages) => ({ messages: [...messages], systemPrompt: "" }) },
      executor: new ToolExecutor(
        { listAll: () => [], getForProfile: () => [], getAllowedTool: () => undefined },
        { record: vi.fn(async () => {}) },
      ),
      logger: cap.logger,
    });
    await expect(
      new AgentService(new SessionManager(new InMemoryAgentSessionStore()), errLoop, {
        logger: cap.logger,
      }).process(input),
    ).rejects.toThrow("boom");
    const term = cap.records().filter((r) => r.event === "agent_run_failed");
    expect(term).toHaveLength(1);
    expect(term[0]).toMatchObject({ stage, reason });
  }
});
