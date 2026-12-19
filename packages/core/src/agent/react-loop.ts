import type { AgentProcessResult, LlmChatPort } from "../contracts/agent-runtime.js";
import type { ModelMessage, ToolResultPart } from "../contracts/llm.js";
import { OryxError } from "../errors/oryx-error.js";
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
    const { model, prompts, executor } = this.options;
    const { maxIterations } = profile.settings;
    const seen = new Set<string>();
    for (let iterations = 1; iterations <= maxIterations; iterations++) {
      signal?.throwIfAborted();
      const prompt = await prompts.build(profile, messages);
      signal?.throwIfAborted();
      const response = await model.chat({ sessionId, profile, prompt, signal });
      signal?.throwIfAborted();
      const reply = redactAuditText(response.text);
      const { toolCalls, reasoningContent } = response;
      const calls = toolCalls.map((call) => {
        if (!call.toolCallId || !call.toolName || seen.has(call.toolCallId))
          throw new OryxError("Invalid or repeated tool call ID", { code: "INTERNAL_ERROR" });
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
      if (!calls.length) return { sessionId, reply, iterations, stopReason: "completed", messages };
      const results: ToolResultPart[] = [];
      for (const call of toolCalls) {
        signal?.throwIfAborted();
        const result = await executor.execute({ sessionId, profile, call, signal });
        signal?.throwIfAborted();
        results.push({
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          content: result.success ? result.content : result.error || result.content,
          isError: !result.success,
        });
      }
      messages.push({ role: "tool", results });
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
