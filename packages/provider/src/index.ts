import type { AppInfo } from "@oryxjs/core";

export const PROVIDER_PACKAGE_INFO: AppInfo = {
  name: "@oryxjs/provider",
  version: "0.1.0",
};

export { MockLlmModelAdapter } from "./mock-llm-model-adapter.js";
export type { LlmModelAdapter } from "./model-adapter.js";
export { createProviderService, ProviderService } from "./provider-service.js";
export { toAiSdkToolSet } from "./tool-schema-adapter.js";
export { createVercelAiModelAdapter, toAiSdkMessages } from "./vercel-ai-model-adapter.js";
