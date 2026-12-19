import {
  type AgentProfile,
  createLogger,
  getTraceId,
  type LlmCallAuditInput,
  type LlmCallAuditStore,
  type LlmPrompt,
  type LlmResponse,
  type Logger,
  OryxError,
  type ProviderConnectionConfig,
  redactSensitiveText,
} from "@oryxjs/core";
import type { LlmModelAdapter } from "./model-adapter.js";
import { createVercelAiModelAdapter } from "./vercel-ai-model-adapter.js";

interface ProviderOptions {
  readonly providers: readonly ProviderConnectionConfig[];
  readonly auditStore: LlmCallAuditStore;
  readonly adapters?: ReadonlyMap<string, LlmModelAdapter>;
  readonly timeoutMs?: number;
  readonly logger?: Pick<Logger, "error">;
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
export class ProviderService {
  readonly #credentials = new Set<string>();
  private readonly adapters = new Map<string, LlmModelAdapter>();
  private readonly timeouts = new Map<string, number>();
  private readonly auditStore: LlmCallAuditStore;
  private readonly logger: Pick<Logger, "error">;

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
    if (!adapter) throw new OryxError("Provider not found", { code: "NOT_FOUND" });
    const timeout = AbortSignal.timeout(this.timeouts.get(provider) ?? 60_000);
    const context = { sessionId, traceId: getTraceId(), agentName: profile.name, provider, model };
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    let response: LlmResponse;
    try {
      signal?.throwIfAborted();
      const result = await adapter.generate({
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
      });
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
      await this.record({
        ...context,
        success: false,
        durationMs: elapsed(),
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        errorMessage: this.safeMessage(cause),
      });
      throw new OryxError("Model request failed", { code: "INTERNAL_ERROR", cause });
    }
    // A failed success audit must never enter the model failure path and be written twice.
    await this.record({
      ...context,
      ...response.usage,
      success: true,
      durationMs: response.durationMs,
      errorMessage: null,
    });
    return response;
  }
  private async record(entry: LlmCallAuditInput): Promise<void> {
    try {
      await this.auditStore.record(entry);
    } catch (cause) {
      this.logger.error(
        {
          module: "provider",
          event: "llm_audit_write_failed",
          err: this.safeMessage(cause),
          provider: entry.provider,
        },
        "Failed to record LLM call",
      );
      if (entry.success)
        throw new OryxError("Failed to record LLM call", { code: "INTERNAL_ERROR", cause });
    }
  }
}
export function createProviderService(options: ProviderOptions): ProviderService {
  return new ProviderService(options);
}
