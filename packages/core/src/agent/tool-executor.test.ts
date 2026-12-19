import { expect, it, vi } from "vitest";
import {
  SandboxViolationError,
  type ToolInvocationAuditInput,
} from "../contracts/agent-runtime.js";
import type { OryxTool } from "../contracts/llm.js";
import { deriveAgentProfile } from "../workspace/agent-loader.js";
import { ToolExecutor } from "./tool-executor.js";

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
it("propagates cancellation and audit outage without retrying", async () => {
  const execute = vi.fn(async () => ({ success: true, content: "ok", retryable: false }));
  const { executor, record } = setup(execute);
  await expect(executor.execute({ ...input, signal: AbortSignal.abort() })).rejects.toThrow();
  expect(execute).not.toHaveBeenCalled();
  record.mockClear().mockRejectedValueOnce(new Error("offline"));
  await expect(executor.execute(input)).rejects.toThrow("offline");
  expect(record).toHaveBeenCalledTimes(1);
});
