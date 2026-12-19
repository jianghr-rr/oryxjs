import type { AgentProviderBinding, LlmPrompt, LlmResponse, OryxTool } from "@oryxjs/core";

export type ToolDescription = Pick<OryxTool, "name" | "description" | "inputSchema">;

export interface LlmModelAdapter {
  generate(input: {
    readonly provider: AgentProviderBinding;
    readonly signal: AbortSignal;
    readonly prompt: Omit<LlmPrompt, "tools"> & { readonly tools?: readonly ToolDescription[] };
  }): Promise<Omit<LlmResponse, "model" | "provider" | "durationMs">>;
}
