import { randomUUID } from "node:crypto";
import { deriveAgentProfile, type LlmCallAuditInput, runWithRequestContext } from "@oryxjs/core";
import { expect, it, vi } from "vitest";
import { createProviderService, MockLlmModelAdapter } from "./index.js";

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
  const logger = { error: vi.fn() };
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

it("does not dispatch an already cancelled request", async () => {
  const { service, kimi, record } = setup();
  const cause = new Error("cancelled");
  await expect(
    service.chat({ ...request, signal: AbortSignal.abort(cause) }),
  ).rejects.toMatchObject({ cause });
  expect(kimi).not.toHaveBeenCalled();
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
    expect(logger.error).toHaveBeenCalledTimes(1);
  },
);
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
