import { expect, it, vi } from "vitest";
import { toAiSdkToolSet } from "./tool-schema-adapter.js";

it("keeps nested required properties but never exposes execution", async () => {
  const inputSchema = {
    type: "object",
    properties: {
      location: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
    },
    required: ["location"],
  };
  const tool = { name: "weather", description: "forecast", inputSchema, execute: vi.fn() };
  const set = toAiSdkToolSet([tool]);
  expect(Object.keys(set)).toEqual(["weather"]);
  expect(set.weather?.description).toBe("forecast");
  expect(set.weather).not.toHaveProperty("execute");
  expect(await set.weather?.inputSchema.jsonSchema).toEqual(inputSchema);
  expect(tool.execute).not.toHaveBeenCalled();
});
