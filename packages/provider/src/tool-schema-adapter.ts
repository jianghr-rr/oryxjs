import { jsonSchema, type Tool, tool } from "ai";
import type { ToolDescription } from "./model-adapter.js";

type SchemaOnlyTool = {
  description: Tool["description"];
  inputSchema: ReturnType<typeof jsonSchema>;
};

export function toAiSdkToolSet(tools: readonly ToolDescription[]): Record<string, SchemaOnlyTool> {
  return Object.fromEntries(
    tools.map(({ name, description, inputSchema }) => {
      const schema = jsonSchema(inputSchema);
      const definition = tool({ description, inputSchema: schema });
      return [name, { description: definition.description, inputSchema: schema }];
    }),
  );
}
