import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { type ModelMessage, OryxError, type ProviderConnectionConfig } from "@oryxjs/core";
import { type ModelMessage as AiMessage, type AssistantContent, generateText } from "ai";
import { z } from "zod";
import type { LlmModelAdapter } from "./model-adapter.js";
import { toAiSdkToolSet } from "./tool-schema-adapter.js";

export function toAiSdkMessages(messages: readonly ModelMessage[]): AiMessage[] {
  return messages.map((message): AiMessage => {
    switch (message.role) {
      case "user":
        return { role: "user", content: message.content };
      case "assistant": {
        const content: AssistantContent = [];
        if (message.reasoningContent)
          content.push({ type: "reasoning", text: message.reasoningContent });
        if (message.content) content.push({ type: "text", text: message.content });
        for (const call of message.toolCalls ?? []) {
          content.push({
            type: "tool-call",
            toolCallId: call.toolCallId,
            toolName: call.toolName,
            input: call.args,
          });
        }
        return { role: "assistant", content };
      }
      case "tool":
        return {
          role: "tool",
          content: message.results.map((result) => ({
            type: "tool-result",
            toolCallId: result.toolCallId,
            toolName: result.toolName,
            output: { type: result.isError ? "error-text" : "text", value: result.content },
          })),
        };
      default:
        throw new OryxError("Invalid message role", { code: "VALIDATION_ERROR" });
    }
  });
}

function createClient({
  protocol,
  name,
  apiKey,
  baseUrl: baseURL,
  headers,
}: ProviderConnectionConfig) {
  const settings = { apiKey, baseURL, headers };
  switch (protocol) {
    case "openai":
      return createOpenAI(settings).chat;
    case "anthropic":
      return createAnthropic(settings).languageModel;
    case "openai-compatible": {
      if (!baseURL)
        throw new OryxError("Missing compatible provider base URL", { code: "VALIDATION_ERROR" });
      return createOpenAICompatible({ ...settings, baseURL, name }).languageModel;
    }
  }
}

const argsSchema = z.record(z.string(), z.unknown());

const rawUsage = z.object({ usage: z.record(z.string(), z.unknown()) });
function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function createVercelAiModelAdapter(config: ProviderConnectionConfig): LlmModelAdapter {
  const model = createClient(config);
  return {
    async generate({ provider, prompt, signal }) {
      const result = await generateText({
        model: model(provider.model),
        system: prompt.systemPrompt,
        messages: toAiSdkMessages(prompt.messages),
        tools: prompt.tools?.length ? toAiSdkToolSet(prompt.tools) : undefined,
        temperature: provider.temperature,
        maxOutputTokens: provider.maxOutputTokens,
        reasoning: provider.reasoningEffort ?? config.options?.reasoningEffort,
        abortSignal: signal,
        maxRetries: 0,
      });
      const step = result.finalStep;
      // SDK-normalized usage can default missing counts to zero and compute its own total.
      const raw = rawUsage.safeParse(step.response.body).data?.usage ?? step.usage.raw;
      const anthropic = config.protocol === "anthropic";
      return {
        text: step.text,
        reasoningContent: step.reasoningText,
        finishReason: step.finishReason,
        toolCalls: step.toolCalls.map((call) => ({
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          args: argsSchema.parse(call.input),
        })),
        usage: {
          inputTokens: count(anthropic ? raw?.input_tokens : raw?.prompt_tokens),
          outputTokens: count(anthropic ? raw?.output_tokens : raw?.completion_tokens),
          totalTokens: count(raw?.total_tokens),
        },
      };
    },
  };
}
