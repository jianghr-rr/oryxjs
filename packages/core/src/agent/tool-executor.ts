import { z } from "zod";
import { getTraceId, recordAgentCounter, tagAgentRunFailure } from "../context/request-context.js";
import {
  SandboxViolationError,
  type ToolInvocationAuditStore,
  type ToolLookup,
  type ToolSource,
} from "../contracts/agent-runtime.js";
import type { OryxTool, ToolCallRequest, ToolResult } from "../contracts/llm.js";
import {
  isValidToolCallId,
  resolveSafeToolName,
  type ToolFailureReason,
} from "../logger/agent-log.js";
import { formatDurationMs } from "../logger/http-trace.js";
import type { AgentRuntimeLogger } from "../logger/logger.js";
import {
  boundedAuditText,
  redactAuditPayload,
  redactAuditText,
} from "../logger/redact-audit-payload.js";
import { sanitizeErrorSummary } from "../logger/sanitize-log.js";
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
function safeEmit(fn: () => void): void {
  try {
    fn();
  } catch {
    // Logging failures must never affect tool execution or audit writes.
  }
}
export class ToolExecutor {
  constructor(
    private readonly tools: ToolLookup,
    private readonly audit: ToolInvocationAuditStore,
    private readonly logger?: AgentRuntimeLogger,
  ) {}
  async execute({ profile, sessionId, call, signal }: Execution): Promise<ToolResult> {
    // Pre-cancelled calls must fail before counting or emitting tool_call_started (I1).
    signal?.throwIfAborted();
    const started = performance.now();
    const { toolCallId, toolName } = call;
    const args = argsSchema.safeParse(call.args);
    const logger = this.logger;

    recordAgentCounter("toolCalls");
    const authorized = profile.tools.includes(toolName);
    let allowedTool: OryxTool | undefined;
    let lookupFailed = false;
    if (authorized && args.success) {
      try {
        const candidate = this.tools.getAllowedTool(toolName, profile);
        if (candidate?.name === toolName) allowedTool = candidate;
      } catch {
        // Keep registry errors on the same failure and audit path as execution errors.
        lookupFailed = true;
      }
    }
    let source: ToolSource | undefined;
    if (allowedTool) {
      safeEmit(() => {
        source = this.tools.getToolSource?.(toolName, profile);
      });
    }
    const safeTool = resolveSafeToolName(toolName, profile.tools, Boolean(allowedTool));
    const safeCallId = isValidToolCallId(toolCallId) ? toolCallId : undefined;
    const baseFields = {
      module: "tool",
      tool: safeTool,
      ...(source !== undefined ? { source } : {}),
      ...(safeCallId !== undefined ? { toolCallId: safeCallId } : {}),
    };

    safeEmit(() =>
      logger?.debug?.({ ...baseFields, event: "tool_call_started" }, "tool_call_started"),
    );

    let result: ToolResult;
    let failureReason: ToolFailureReason | undefined;
    let unexpectedError = false;
    try {
      if (!authorized) {
        result = failure("Tool not authorized");
        failureReason = "unauthorized";
      } else if (!args.success) {
        result = failure("Invalid tool arguments");
        failureReason = "invalid_args";
      } else if (lookupFailed) {
        result = failure("Tool lookup failed");
        failureReason = signal?.aborted ? "cancelled" : "tool_failed";
        unexpectedError = !signal?.aborted;
      } else if (!allowedTool) {
        result = failure("Unknown tool");
        failureReason = "unavailable";
      } else {
        result = await allowedTool.execute(args.data, { signal });
        if (!result.success) {
          failureReason = signal?.aborted ? "cancelled" : "tool_failed";
        }
      }
    } catch (error) {
      if (error instanceof SandboxViolationError) {
        failureReason = "sandbox_denied";
      } else if (signal?.aborted) {
        failureReason = "cancelled";
      } else {
        failureReason = "tool_failed";
        unexpectedError = true;
      }
      result = failure(error instanceof Error ? error.message : "Tool execution failed");
    }

    const durationMs = formatDurationMs(started);
    if (result.success) {
      safeEmit(() =>
        logger?.info?.(
          { ...baseFields, event: "tool_call_completed", durationMs },
          "tool_call_completed",
        ),
      );
    } else {
      recordAgentCounter("toolFailures");
      const reason: ToolFailureReason = failureReason ?? "tool_failed";
      safeEmit(() => {
        const payload = {
          ...baseFields,
          event: "tool_call_failed",
          durationMs,
          reason,
          ...(result.retryable ? { retryable: true } : {}),
        };
        if (unexpectedError) {
          logger?.error(payload, "tool_call_failed");
        } else {
          logger?.warn?.(payload, "tool_call_failed");
        }
      });
    }

    const content = redactAuditText(result.content);
    const error = result.success
      ? undefined
      : redactAuditText(result.error || content || "Tool execution failed");
    try {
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
    } catch (auditError) {
      safeEmit(() =>
        logger?.error(
          {
            ...baseFields,
            event: "tool_audit_write_failed",
            callOutcome: result.success ? "succeeded" : "failed",
            err: sanitizeErrorSummary(auditError),
          },
          "tool_audit_write_failed",
        ),
      );
      tagAgentRunFailure(auditError, { stage: "tool_audit", reason: "audit_write_failed" });
      throw auditError;
    }
    signal?.throwIfAborted();
    return { ...result, content, error };
  }
}
