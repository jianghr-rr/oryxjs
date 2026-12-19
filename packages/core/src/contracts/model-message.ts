import { z } from "zod";

const identity = { toolCallId: z.string().min(1), toolName: z.string().min(1) };
const call = z.object({ ...identity, args: z.record(z.string(), z.json()) });
const result = z.object({ ...identity, content: z.string(), isError: z.boolean().optional() });
const message = z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), content: z.string() }),
  z.object({
    role: z.literal("assistant"),
    content: z.string(),
    reasoningContent: z.string().optional(),
    toolCalls: z.array(call).optional(),
  }),
  z.object({ role: z.literal("tool"), results: z.array(result).min(1) }),
]);

// A persisted turn ends with a plain assistant reply. Call IDs are local to that turn.
export const modelMessageArraySchema = z.array(message).refine((messages) => {
  let expected: "user" | "assistant" | "tool" = "user";
  let pending: z.infer<typeof call>[] = [];
  const seen = new Set<string>();
  for (const item of messages) {
    if (item.role !== expected) return false;
    switch (item.role) {
      case "user":
        seen.clear();
        expected = "assistant";
        break;
      case "assistant":
        pending = item.toolCalls ?? [];
        for (const c of pending) {
          if (seen.has(c.toolCallId)) return false;
          seen.add(c.toolCallId);
        }
        expected = pending.length ? "tool" : "user";
        break;
      case "tool":
        if (
          item.results.length !== pending.length ||
          item.results.some(
            (r, i) =>
              pending[i]?.toolCallId !== r.toolCallId || pending[i]?.toolName !== r.toolName,
          )
        )
          return false;
        expected = "assistant";
    }
  }
  return expected === "user";
}, "Incomplete turn or mismatched tool results");
