export type JsonSchemaObject = Readonly<Record<string, unknown>>;

export interface ToolResult {
  readonly success: boolean;
  readonly content: string;
  readonly error?: string;
  readonly retryable: boolean;
}

export interface OryxTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchemaObject;
  execute(
    input: Readonly<Record<string, unknown>>,
    options?: { readonly signal?: AbortSignal },
  ): Promise<ToolResult>;
}

export interface ToolCallRequest {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly args: Readonly<Record<string, unknown>>;
}

export interface ToolResultPart {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly content: string;
  readonly isError?: boolean;
}

export type ModelMessage =
  | { readonly role: "user"; readonly content: string }
  | {
      readonly role: "assistant";
      readonly content: string;
      readonly reasoningContent?: string;
      readonly toolCalls?: ReadonlyArray<ToolCallRequest>;
    }
  | {
      readonly role: "tool";
      readonly results: ReadonlyArray<ToolResultPart>;
    };

export interface LlmPrompt {
  readonly systemPrompt: string;
  readonly messages: ReadonlyArray<ModelMessage>;
  readonly tools?: ReadonlyArray<OryxTool>;
}

export interface LlmUsage {
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
}

export interface LlmResponse {
  readonly text: string;
  readonly reasoningContent?: string;
  readonly toolCalls: ReadonlyArray<ToolCallRequest>;
  readonly finishReason: string;
  readonly usage: LlmUsage;
  readonly provider: string;
  readonly model: string;
  readonly durationMs: number;
}

export interface LlmCallAuditInput {
  readonly sessionId: string;
  readonly traceId?: string;
  readonly agentName: string;
  readonly provider: string;
  readonly model: string;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
  readonly success: boolean;
  readonly errorMessage: string | null;
  readonly durationMs: number;
}

export interface LlmCallAuditStore {
  record(entry: LlmCallAuditInput): Promise<void>;
}
