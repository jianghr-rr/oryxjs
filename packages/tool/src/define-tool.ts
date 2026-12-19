import type { OryxTool, ToolResult } from "@oryxjs/core";
import { z } from "zod";

export interface DefineToolOptions<T extends z.ZodObject> {
  readonly name: string;
  readonly description: string;
  readonly parameters: T;
  execute(input: z.infer<T>, options?: { readonly signal?: AbortSignal }): Promise<ToolResult>;
}
export function success(content: string): ToolResult {
  return { success: true, content, retryable: false };
}
export function failure(error: string): ToolResult {
  return { success: false, content: "", error, retryable: false };
}
export function defineTool<T extends z.ZodObject>(spec: DefineToolOptions<T>): OryxTool {
  return {
    name: spec.name,
    description: spec.description,
    inputSchema: z.toJSONSchema(spec.parameters, { io: "input" }),
    async execute(input, options) {
      const parsed = spec.parameters.safeParse(input);
      if (!parsed.success) return failure("Invalid tool arguments");
      options?.signal?.throwIfAborted();
      return spec.execute(parsed.data, options);
    },
  };
}
