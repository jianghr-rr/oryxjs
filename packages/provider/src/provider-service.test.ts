import { randomUUID } from "node:crypto";
import {
  createLogger,
  deriveAgentProfile,
  getAgentRunContext,
  type LlmCallAuditInput,
  readAgentRunFailure,
  runWithAgentContext,
  runWithRequestContext,
} from "@oryxjs/core";
import { expect, it, vi } from "vitest";
import { createProviderService, MockLlmModelAdapter } from "./index.js";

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

const providers = ["deepseek", "kimi"].map((name) => ({
  name,
  protocol: "openai" as const,
  apiKey: randomUUID(),
}));
const profile = deriveAgentProfile({
  agentDir: "demo",
  content: "---\ndescription: Demo\nprovider: {name: kimi, model: m}\n---\nHello",
  allowedProviderNames: new Set(["kimi"]),
});
const request = { profile, sessionId: "s", prompt: { systemPrompt: "system", messages: [] } };
const result = {
  text: "ok",
  finishReason: "stop",
  toolCalls: [],
  usage: { inputTokens: 0, outputTokens: 5, totalTokens: 5 },
};
function setup() {
  const record = vi.fn<(entry: LlmCallAuditInput) => Promise<void>>().mockResolvedValue(undefined);
  const logger = { error: vi.fn(), debug: vi.fn(), warn: vi.fn() };
  const kimi = new MockLlmModelAdapter(async () => result);
  const deepseek = new MockLlmModelAdapter(async () => result);
  const service = createProviderService({
    providers,
    auditStore: { record },
    adapters: new Map([
      ["kimi", kimi],
      ["deepseek", deepseek],
    ]),
    logger,
    timeoutMs: 50,
  });
  return {
    service,
    record,
    logger,
    kimi: vi.spyOn(kimi, "generate"),
    deepseek: vi.spyOn(deepseek, "generate"),
  };
}
it("selects one provider and awaits an accurate trace-scoped success record", async () => {
  const { service, record, kimi, deepseek } = setup();
  const response = await runWithRequestContext({ traceId: "trace" }, () => service.chat(request));
  expect(kimi).toHaveBeenCalledTimes(1);
  expect(deepseek).not.toHaveBeenCalled();
  expect(response).toMatchObject({ ...result, model: "m", provider: "kimi" });
  expect(response.durationMs).toBeGreaterThanOrEqual(0);
  expect(record).toHaveBeenCalledExactlyOnceWith({
    sessionId: "s",
    traceId: "trace",
    agentName: "demo",
    provider: "kimi",
    model: "m",
    durationMs: response.durationMs,
    ...result.usage,
    success: true,
    errorMessage: null,
  });
});
it("passes tool requests to the caller without giving the model an executable tool", async () => {
  const { service, kimi, record } = setup();
  const calls = [{ toolCallId: "one", toolName: "read", args: {} }];
  const execute = vi.fn();
  kimi.mockResolvedValue({
    ...result,
    text: "",
    toolCalls: calls,
    usage: { inputTokens: NaN, outputTokens: 0, totalTokens: null },
  });
  const response = await service.chat({
    ...request,
    prompt: {
      ...request.prompt,
      tools: [{ name: "read", description: "read", inputSchema: { type: "object" }, execute }],
    },
  });
  expect(response.toolCalls).toEqual(calls);
  expect(kimi.mock.calls[0]?.[0].prompt.tools?.[0]).not.toHaveProperty("execute");
  expect(execute).not.toHaveBeenCalled();
  expect(record.mock.calls[0]?.[0]).toMatchObject({
    success: true,
    inputTokens: null,
    outputTokens: 0,
    totalTokens: null,
  });
});
it("never falls back", async () => {
  const { service, kimi, deepseek, record } = setup();
  await expect(
    service.chat({
      ...request,
      profile: { ...profile, provider: { name: "unknown", model: "m" } },
    }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(kimi).not.toHaveBeenCalled();
  expect(deepseek).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
});
it("redacts opaque credentials even when the gateway echoes them without a label", async () => {
  const { service, kimi, record, logger } = setup();
  const secret = providers[1]?.apiKey;
  expect(secret).toBeTruthy();
  const error = new Error(`invalid credential (${secret})`);
  kimi.mockRejectedValue(error);
  record.mockRejectedValue(error);
  await expect(service.chat(request)).rejects.toMatchObject({ cause: error });
  expect(record.mock.calls[0]?.[0].errorMessage).toBe("invalid credential ([REDACTED])");
  expect(JSON.stringify(logger.error.mock.calls)).not.toContain(secret);
});

it("does not corrupt status codes when non-sensitive short headers are configured", async () => {
  const record = vi.fn<(entry: LlmCallAuditInput) => Promise<void>>().mockResolvedValue(undefined);
  const service = createProviderService({
    providers: [
      {
        name: "kimi",
        protocol: "openai",
        apiKey: randomUUID(),
        headers: { "x-api-version": "1", "x-auth-token": "short" },
      },
    ],
    auditStore: { record },
    adapters: new Map([
      [
        "kimi",
        new MockLlmModelAdapter(async () => {
          throw new Error("HTTP 401 unauthorized (short)");
        }),
      ],
    ]),
  });
  await expect(service.chat(request)).rejects.toThrow();
  expect(record.mock.calls[0]?.[0]?.errorMessage).toBe("HTTP 401 unauthorized ([REDACTED])");
});

it("audits a pre-cancelled request without starting, counting or dispatching it", async () => {
  const { service, kimi, record, logger } = setup();
  const cause = new Error("cancelled");
  await runWithAgentContext({ agentName: "demo", channel: "cli" }, async () => {
    await expect(
      service.chat({ ...request, signal: AbortSignal.abort(cause) }),
    ).rejects.toMatchObject({ cause });
    expect(getAgentRunContext()?.counters.modelCalls).toBe(0);
  });
  expect(kimi).not.toHaveBeenCalled();
  expect(logger.debug).not.toHaveBeenCalled();
  expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ event: "llm_call_failed", reason: "cancelled" }),
    "llm_call_failed",
  );
  expect(record).toHaveBeenCalledTimes(1);
  expect(record.mock.calls[0]?.[0].success).toBe(false);
});
it.each(["401", "429", "timeout", "connection reset"])(
  "records sanitized %s before propagating the original failure",
  async (message) => {
    const { service, kimi, record } = setup();
    const cause = new Error(`${message} Bearer ${randomUUID()}`);
    kimi.mockRejectedValue(cause);
    const order: string[] = [];
    record.mockImplementation(async () => {
      await Promise.resolve();
      order.push("record");
    });
    await expect(service.chat(request).finally(() => order.push("throw"))).rejects.toMatchObject({
      cause,
      code: "INTERNAL_ERROR",
    });
    expect(order).toEqual(["record", "throw"]);
    expect(record.mock.calls[0]?.[0]).toMatchObject({
      success: false,
      errorMessage: `${message} [REDACTED]`,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    });
  },
);
it.each([true, false])(
  "fails closed on audit failure, preserving model cause when failed=%s",
  async (failed) => {
    const { service, kimi, record, logger } = setup();
    const modelError = new Error("model");
    const auditError = new Error("db");
    if (failed) kimi.mockRejectedValue(modelError);
    record.mockRejectedValue(auditError);
    await expect(service.chat(request)).rejects.toMatchObject({
      cause: failed ? modelError : auditError,
      code: "INTERNAL_ERROR",
    });
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0]?.[0].success).toBe(!failed);
    // Double failure (model + audit) emits llm_call_failed and llm_audit_write_failed once each.
    // Model success + audit failure emits llm_audit_write_failed once at error level (plus info completed).
    expect(logger.error).toHaveBeenCalledTimes(failed ? 2 : 1);
  },
);

it("logs llmCallId consistency, null tokens, controlled failure reasons, and omits runId when standalone", async () => {
  const { logger, records } = createCaptureLogger("debug");
  const record = vi.fn<(entry: LlmCallAuditInput) => Promise<void>>().mockResolvedValue(undefined);
  const secret = providers[1]?.apiKey ?? "secret-key";
  const kimi = new MockLlmModelAdapter(async () => ({
    text: "SECRET_MODEL_TEXT",
    reasoningContent: "SECRET_REASONING_TEXT",
    finishReason: "stop",
    toolCalls: [],
    usage: { inputTokens: 0, outputTokens: NaN, totalTokens: null },
  }));
  const service = createProviderService({
    providers,
    auditStore: { record },
    adapters: new Map([["kimi", kimi]]),
    logger,
    timeoutMs: 50,
  });

  // 1. Standalone call omits runId/iteration and preserves null tokens + strips text/reasoningContent
  await service.chat({
    ...request,
    prompt: { systemPrompt: "SECRET_SYS_PROMPT", messages: [] },
  });
  const standalone = records();
  const completed = standalone.find((r) => r.event === "llm_call_completed");
  expect(completed).toMatchObject({
    provider: "kimi",
    model: "m",
    inputTokens: 0,
    outputTokens: null,
    totalTokens: null,
    toolCallCount: 0,
  });
  expect(completed).not.toHaveProperty("runId");
  expect(completed).not.toHaveProperty("iteration");
  expect(JSON.stringify(standalone)).not.toContain("SECRET_MODEL_TEXT");
  expect(JSON.stringify(standalone)).not.toContain("SECRET_REASONING_TEXT");
  expect(JSON.stringify(standalone)).not.toContain("SECRET_SYS_PROMPT");

  // 2. Missing adapter emits zero llm_call_* events and tags provider_not_found
  const missCap = createCaptureLogger("debug");
  const missService = createProviderService({
    providers,
    auditStore: { record },
    adapters: new Map([["kimi", kimi]]),
    logger: missCap.logger,
  });
  let missErr: unknown;
  await runWithAgentContext({ agentName: "demo", channel: "cli" }, async () => {
    try {
      await missService.chat({
        ...request,
        profile: { ...profile, provider: { name: "missing", model: "m" } },
      });
    } catch (err) {
      missErr = err;
    }
    expect(getAgentRunContext()?.counters.modelCalls).toBe(0);
  });
  expect(missCap.records()).toHaveLength(0);
  expect(readAgentRunFailure(missErr)).toEqual({
    stage: "model",
    reason: "provider_not_found",
  });

  // 3. Double failure shares llmCallId and keeps stage="model"; success+audit failure sets stage="model_audit"
  const dualCap = createCaptureLogger("debug");
  const dualRecord = vi.fn().mockRejectedValue(new Error(`audit secret ${secret}`));
  const rateErr = Object.assign(new Error(`raw upstream ${secret}`), { statusCode: 429 });
  const dualKimi = new MockLlmModelAdapter(async () => {
    throw rateErr;
  });
  const dualService = createProviderService({
    providers,
    auditStore: { record: dualRecord },
    adapters: new Map([["kimi", dualKimi]]),
    logger: dualCap.logger,
  });
  let dualThrown: unknown;
  try {
    await dualService.chat(request);
  } catch (err) {
    dualThrown = err;
  }
  const dualLogs = dualCap.records();
  const callFail = dualLogs.find((r) => r.event === "llm_call_failed");
  const auditFail = dualLogs.find((r) => r.event === "llm_audit_write_failed");
  expect(callFail?.reason).toBe("rate_limited");
  expect(callFail?.llmCallId).toBe(auditFail?.llmCallId);
  expect(auditFail?.callOutcome).toBe("failed");
  expect(readAgentRunFailure(dualThrown)).toEqual({ stage: "model", reason: "rate_limited" });
  expect(JSON.stringify(dualLogs)).not.toContain(secret);
  expect(JSON.stringify(dualLogs)).not.toContain("raw upstream");

  const succAuditCap = createCaptureLogger("debug");
  const succAuditService = createProviderService({
    providers,
    auditStore: { record: dualRecord },
    adapters: new Map([["kimi", kimi]]),
    logger: succAuditCap.logger,
  });
  let succAuditThrown: unknown;
  try {
    await succAuditService.chat(request);
  } catch (err) {
    succAuditThrown = err;
  }
  const succLogs = succAuditCap.records();
  expect(succLogs.some((r) => r.event === "llm_call_failed")).toBe(false);
  expect(succLogs.map((r) => r.event)).toEqual([
    "llm_call_started",
    "llm_call_completed",
    "llm_audit_write_failed",
  ]);
  expect(succLogs[1]?.llmCallId).toBe(succLogs[2]?.llmCallId);
  expect(succLogs[2]?.callOutcome).toBe("succeeded");
  expect(readAgentRunFailure(succAuditThrown)).toEqual({
    stage: "model_audit",
    reason: "audit_write_failed",
  });

  // 4. Upstream cancel wins over timeout & classifies auth_failed from numeric status
  const cancelCap = createCaptureLogger("debug");
  const controller = new AbortController();
  const abortingKimi = new MockLlmModelAdapter(async ({ signal }) => {
    controller.abort();
    const err = new Error("abort");
    err.name = "AbortError";
    signal?.throwIfAborted();
    throw err;
  });
  const cancelService = createProviderService({
    providers,
    auditStore: { record },
    adapters: new Map([["kimi", abortingKimi]]),
    logger: cancelCap.logger,
    timeoutMs: 5,
  });
  await expect(cancelService.chat({ ...request, signal: controller.signal })).rejects.toThrow();
  expect(cancelCap.records().find((r) => r.event === "llm_call_failed")).toMatchObject({
    level: 40,
    reason: "cancelled",
  });

  const authCap = createCaptureLogger("debug");
  const authService = createProviderService({
    providers,
    auditStore: { record },
    adapters: new Map([
      [
        "kimi",
        new MockLlmModelAdapter(async () => {
          throw Object.assign(new Error("denied"), { status: 401 });
        }),
      ],
    ]),
    logger: authCap.logger,
  });
  await expect(authService.chat(request)).rejects.toThrow();
  expect(authCap.records().find((r) => r.event === "llm_call_failed")).toMatchObject({
    level: 50,
    reason: "auth_failed",
  });
});
it.each([true, false])(
  "propagates combined timeout and external abort (cancel=%s)",
  async (cancel) => {
    const { service, kimi, record } = setup();
    const controller = new AbortController();
    kimi.mockImplementation(
      ({ signal }) =>
        new Promise((_, reject) => {
          signal.throwIfAborted();
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
    );
    const pending = service.chat({ ...request, signal: controller.signal });
    if (cancel) controller.abort();
    await expect(pending).rejects.toMatchObject({
      cause: { name: cancel ? "AbortError" : "TimeoutError" },
    });
    expect(record.mock.calls[0]?.[0].success).toBe(false);
  },
);
