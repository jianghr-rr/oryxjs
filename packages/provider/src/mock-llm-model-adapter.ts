import type { LlmModelAdapter } from "./model-adapter.js";

export class MockLlmModelAdapter implements LlmModelAdapter {
  constructor(readonly generate: LlmModelAdapter["generate"]) {}
}
