import { z } from "zod";
import { getTraceId } from "../context/request-context.js";
import type { ToolInvocationAuditStore, ToolLookup } from "../contracts/agent-runtime.js";
import type { ToolCallRequest, ToolResult } from "../contracts/llm.js";
import {
  boundedAuditText,
  redactAuditPayload,
  redactAuditText,
} from "../logger/redact-audit-payload.js";
import type { AgentProfile } from "../workspace/agent-loader.js";

interface Execution {
  profile: AgentProfile;
  sessionId: string;
  call: ToolCallRequest;
  signal?: AbortSignal;
}
const argsSchema = z.record(z.string(), z.json());
function failure(error: string): ToolResult {
  return { success: false, content: "", error, retryable: false };
}
export class ToolExecutor {
  constructor(
    private readonly tools: ToolLookup,
    private readonly audit: ToolInvocationAuditStore,
  ) {}
  async execute({ profile, sessionId, call, signal }: Execution): Promise<ToolResult> {
    signal?.throwIfAborted();
    const started = performance.now();
    const { toolCallId, toolName } = call;
    const args = argsSchema.safeParse(call.args);
    let result: ToolResult;
    try {
      if (!profile.tools.includes(toolName)) result = failure("Tool not authorized");
      else if (!args.success) result = failure("Invalid tool arguments");
      else {
        const tool = this.tools.getAllowedTool(toolName, profile);
        if (!tool || tool.name !== toolName) result = failure("Unknown tool");
        else result = await tool.execute(args.data, { signal });
      }
    } catch (error) {
      result = failure(error instanceof Error ? error.message : "Tool execution failed");
    }
    const content = redactAuditText(result.content);
    const error = result.success
      ? undefined
      : redactAuditText(result.error || content || "Tool execution failed");
    await this.audit.record({
      sessionId,
      traceId: getTraceId(),
      agentName: profile.name,
      toolName,
      toolCallId,
      argsRedacted: redactAuditPayload(args.success ? call.args : {}),
      resultRedacted: boundedAuditText(content || null),
      success: result.success,
      errorMessage: boundedAuditText(error ?? null),
      durationMs: Math.round(performance.now() - started),
    });
    signal?.throwIfAborted();
    return { ...result, content, error };
  }
}
