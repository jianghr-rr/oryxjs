import {
  recordAgentCounter,
  tagAgentRunFailure,
  withAgentScope,
} from "../context/request-context.js";
import type { AgentProcessResult, LlmChatPort } from "../contracts/agent-runtime.js";
import type { ModelMessage, ToolResultPart } from "../contracts/llm.js";
import { OryxError } from "../errors/oryx-error.js";
import type { ToolBatchRejectReason } from "../logger/agent-log.js";
import { formatDurationMs } from "../logger/http-trace.js";
import type { AgentRuntimeLogger } from "../logger/logger.js";
import { redactAuditPayload, redactAuditText } from "../logger/redact-audit-payload.js";
import type { AgentProfile } from "../workspace/agent-loader.js";
import type { PromptBuilder } from "./prompt-builder.js";
import type { ToolExecutor } from "./tool-executor.js";

interface LoopInput {
  sessionId: string;
  profile: AgentProfile;
  messages: readonly ModelMessage[];
  message: string;
  signal?: AbortSignal;
}
interface LoopOptions {
  prompts: Pick<PromptBuilder, "build">;
  executor: Pick<ToolExecutor, "execute">;
  model: LlmChatPort;
  logger?: AgentRuntimeLogger;
}

function safeEmit(fn: () => void): void {
  try {
    fn();
  } catch {
    // Logging failures must never affect loop control flow.
  }
}

export class ReActLoop {
  constructor(private readonly options: LoopOptions) {}
  async run({
    sessionId,
    profile,
    messages: history,
    message,
    signal,
  }: LoopInput): Promise<AgentProcessResult & { messages: ModelMessage[] }> {
    const messages: ModelMessage[] = [
      ...history,
      { role: "user", content: redactAuditText(message) },
    ];
    const { model, prompts, executor, logger } = this.options;
    const { maxIterations } = profile.settings;
    const seen = new Set<string>();
    for (let iterations = 1; iterations <= maxIterations; iterations++) {
      signal?.throwIfAborted();
      const stepResult = await withAgentScope({ iteration: iterations }, async () => {
        recordAgentCounter("iterations");
        safeEmit(() =>
          logger?.debug?.(
            { module: "agent", event: "agent_iteration_started" },
            "agent_iteration_started",
          ),
        );
        const promptStart = performance.now();
        let prompt: Awaited<ReturnType<PromptBuilder["build"]>>;
        try {
          prompt = await prompts.build(profile, messages);
          safeEmit(() =>
            logger?.debug?.(
              {
                module: "agent",
                event: "agent_context_loaded",
                durationMs: formatDurationMs(promptStart),
                toolCount: prompt.tools?.length ?? 0,
              },
              "agent_context_loaded",
            ),
          );
        } catch (error) {
          tagAgentRunFailure(error, { stage: "prompt", reason: "prompt_build_failed" });
          throw error;
        }
        signal?.throwIfAborted();
        const response = await model.chat({ sessionId, profile, prompt, signal });
        signal?.throwIfAborted();
        const reply = redactAuditText(response.text);
        const { toolCalls, reasoningContent } = response;
        const rejectBatch = (reason: ToolBatchRejectReason): never => {
          safeEmit(() =>
            logger?.error(
              {
                module: "agent",
                event: "agent_tool_calls_rejected",
                reason,
                toolCallCount: toolCalls.length,
              },
              "agent_tool_calls_rejected",
            ),
          );
          const error = new OryxError("Invalid or repeated tool call ID", {
            code: "INTERNAL_ERROR",
          });
          tagAgentRunFailure(error, { stage: "tool_validation", reason });
          throw error;
        };
        const calls = toolCalls.map((call) => {
          if (!call.toolCallId) rejectBatch("missing_id");
          if (!call.toolName) rejectBatch("missing_name");
          if (seen.has(call.toolCallId)) rejectBatch("duplicate_id");
          seen.add(call.toolCallId);
          return { ...call, args: redactAuditPayload(call.args) };
        });
        messages.push({
          role: "assistant",
          content: reply,
          ...(reasoningContent !== undefined && {
            reasoningContent: redactAuditText(reasoningContent),
          }),
          ...(calls.length && { toolCalls: calls }),
        });
        if (!calls.length) {
          return {
            sessionId,
            reply,
            iterations,
            stopReason: "completed" as const,
            messages,
          };
        }
        const results: ToolResultPart[] = [];
        for (let idx = 0; idx < toolCalls.length; idx++) {
          const call = toolCalls[idx];
          if (!call) continue;
          signal?.throwIfAborted();
          const result = await withAgentScope({ toolIndex: idx + 1 }, () =>
            executor.execute({ sessionId, profile, call, signal }),
          );
          signal?.throwIfAborted();
          results.push({
            toolCallId: call.toolCallId,
            toolName: call.toolName,
            content: result.success ? result.content : result.error || result.content,
            isError: !result.success,
          });
        }
        messages.push({ role: "tool", results });
        return undefined;
      });
      if (stepResult) {
        return stepResult;
      }
    }
    const reply = `已达到最大迭代次数（${maxIterations}），本轮对话已停止。`;
    messages.push({ role: "assistant", content: reply });
    return {
      sessionId,
      reply,
      iterations: maxIterations,
      stopReason: "max_iterations_reached",
      messages,
    };
  }
}
