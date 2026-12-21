import { randomUUID } from "node:crypto";
import {
  type AgentProfile,
  type AgentRuntimeLogger,
  createLogger,
  formatDurationMs,
  getTraceId,
  type LlmCallAuditInput,
  type LlmCallAuditStore,
  type LlmFailureReason,
  type LlmPrompt,
  type LlmResponse,
  OryxError,
  type ProviderConnectionConfig,
  recordAgentCounter,
  redactSensitiveText,
  sanitizeErrorSummary,
  tagAgentRunFailure,
  withAgentScope,
} from "@oryxjs/core";
import type { LlmModelAdapter } from "./model-adapter.js";
import { createVercelAiModelAdapter } from "./vercel-ai-model-adapter.js";

interface ProviderOptions {
  readonly providers: readonly ProviderConnectionConfig[];
  readonly auditStore: LlmCallAuditStore;
  readonly adapters?: ReadonlyMap<string, LlmModelAdapter>;
  readonly timeoutMs?: number;
  readonly logger?: AgentRuntimeLogger;
}

interface ChatRequest {
  readonly sessionId: string;
  readonly profile: AgentProfile;
  readonly prompt: LlmPrompt;
  readonly signal?: AbortSignal;
}

const SENSITIVE_HEADER_NAME = /auth|key|token|secret|cookie|credential|password/i;
const MIN_OPAQUE_CREDENTIAL_LENGTH = 8;

function tokens(value: number | null) {
  return value !== null && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function safeEmit(fn: () => void): void {
  try {
    fn();
  } catch {
    // Logging failures must never affect model calls or audit propagation.
  }
}

function classifyLlmFailure(
  cause: unknown,
  upstreamSignal: AbortSignal | undefined,
  timeoutSignal: AbortSignal,
): LlmFailureReason {
  // Upstream cancellation always takes precedence over internal timeout (I2).
  if (upstreamSignal?.aborted) {
    return "cancelled";
  }
  if (timeoutSignal.aborted) {
    return "timeout";
  }
  if (typeof cause === "object" && cause !== null) {
    const name = Reflect.get(cause, "name");
    if (name === "AbortError") {
      return "cancelled";
    }
    if (name === "TimeoutError") {
      return "timeout";
    }
    const rawStatus = Reflect.get(cause, "statusCode") ?? Reflect.get(cause, "status");
    if (typeof rawStatus === "number" && Number.isInteger(rawStatus)) {
      if (rawStatus === 429) return "rate_limited";
      if (rawStatus === 401 || rawStatus === 403) return "auth_failed";
      if (rawStatus >= 500) return "upstream";
    }
  }
  if (cause instanceof Error) {
    return "upstream";
  }
  return "unknown";
}

export class ProviderService {
  readonly #credentials = new Set<string>();
  private readonly adapters = new Map<string, LlmModelAdapter>();
  private readonly timeouts = new Map<string, number>();
  private readonly auditStore: LlmCallAuditStore;
  private readonly logger: AgentRuntimeLogger;

  constructor({ providers, auditStore, adapters, logger, timeoutMs = 60_000 }: ProviderOptions) {
    this.auditStore = auditStore;
    this.logger = logger ?? createLogger();
    for (const config of providers) {
      if (config.apiKey) this.#credentials.add(config.apiKey);
      for (const [headerName, value] of Object.entries(config.headers ?? {})) {
        if (
          value &&
          (SENSITIVE_HEADER_NAME.test(headerName) || value.length >= MIN_OPAQUE_CREDENTIAL_LENGTH)
        ) {
          this.#credentials.add(value);
        }
      }
      if (this.adapters.has(config.name))
        throw new OryxError("Duplicate provider name", { code: "VALIDATION_ERROR" });
      this.adapters.set(
        config.name,
        adapters?.get(config.name) ?? createVercelAiModelAdapter(config),
      );
      this.timeouts.set(config.name, config.options?.timeoutMs ?? timeoutMs);
    }
  }

  private safeMessage(error: unknown): string {
    if (!(error instanceof Error)) return "Unknown failure";
    let message = error.message;
    for (const value of this.#credentials) message = message.replaceAll(value, "[REDACTED]");
    return redactSensitiveText(message);
  }

  async chat({ sessionId, profile, prompt, signal }: ChatRequest): Promise<LlmResponse> {
    const { name: provider, model } = profile.provider;
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      const error = new OryxError("Provider not found", { code: "NOT_FOUND" });
      tagAgentRunFailure(error, { stage: "model", reason: "provider_not_found" });
      throw error;
    }
    const timeoutMs = this.timeouts.get(provider) ?? 60_000;
    const timeout = AbortSignal.timeout(timeoutMs);
    const llmCallId = randomUUID();
    const context = { sessionId, traceId: getTraceId(), agentName: profile.name, provider, model };
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);

    return withAgentScope({ llmCallId }, async () => {
      let response: LlmResponse;
      try {
        signal?.throwIfAborted();
        const request = {
          provider: profile.provider,
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          prompt: {
            systemPrompt: prompt.systemPrompt,
            messages: prompt.messages,
            tools: prompt.tools?.map(({ name, description, inputSchema }) => ({
              name,
              description,
              inputSchema,
            })),
          },
        };
        recordAgentCounter("modelCalls");
        safeEmit(() =>
          this.logger.debug?.(
            {
              module: "provider",
              event: "llm_call_started",
              provider,
              model,
              timeoutMs,
            },
            "llm_call_started",
          ),
        );
        const result = await adapter.generate(request);
        response = {
          provider,
          model,
          text: result.text,
          reasoningContent: result.reasoningContent,
          finishReason: result.finishReason,
          toolCalls: result.toolCalls,
          usage: {
            inputTokens: tokens(result.usage.inputTokens),
            outputTokens: tokens(result.usage.outputTokens),
            totalTokens: tokens(result.usage.totalTokens),
          },
          durationMs: elapsed(),
        };
      } catch (cause) {
        const reason = classifyLlmFailure(cause, signal, timeout);
        safeEmit(() => {
          const payload = {
            module: "provider",
            event: "llm_call_failed",
            provider,
            model,
            durationMs: formatDurationMs(started),
            reason,
            err: sanitizeErrorSummary(cause),
          };
          if (reason === "cancelled") {
            this.logger.warn?.(payload, "llm_call_failed");
          } else {
            this.logger.error(payload, "llm_call_failed");
          }
        });
        await this.record({
          ...context,
          success: false,
          durationMs: elapsed(),
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          errorMessage: this.safeMessage(cause),
        });
        const wrapped = new OryxError("Model request failed", { code: "INTERNAL_ERROR", cause });
        tagAgentRunFailure(wrapped, { stage: "model", reason });
        throw wrapped;
      }

      safeEmit(() =>
        this.logger.info?.(
          {
            module: "provider",
            event: "llm_call_completed",
            provider,
            model,
            durationMs: formatDurationMs(started),
            finishReason: response.finishReason,
            toolCallCount: response.toolCalls.length,
            inputTokens: response.usage.inputTokens,
            outputTokens: response.usage.outputTokens,
            totalTokens: response.usage.totalTokens,
          },
          "llm_call_completed",
        ),
      );

      // A failed success audit must never enter the model failure path and be written twice.
      await this.record({
        ...context,
        ...response.usage,
        success: true,
        durationMs: response.durationMs,
        errorMessage: null,
      });
      return response;
    });
  }

  private async record(entry: LlmCallAuditInput): Promise<void> {
    try {
      await this.auditStore.record(entry);
    } catch (cause) {
      safeEmit(() =>
        this.logger.error(
          {
            module: "provider",
            event: "llm_audit_write_failed",
            err: sanitizeErrorSummary(cause),
            provider: entry.provider,
            model: entry.model,
            callOutcome: entry.success ? "succeeded" : "failed",
          },
          "Failed to record LLM call",
        ),
      );
      if (entry.success) {
        const wrapped = new OryxError("Failed to record LLM call", {
          code: "INTERNAL_ERROR",
          cause,
        });
        tagAgentRunFailure(wrapped, { stage: "model_audit", reason: "audit_write_failed" });
        throw wrapped;
      }
    }
  }
}
export function createProviderService(options: ProviderOptions): ProviderService {
  return new ProviderService(options);
}
