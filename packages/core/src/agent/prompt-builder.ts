import type { LongTermMemoryReader, ToolLookup } from "../contracts/agent-runtime.js";
import type { LlmPrompt, ModelMessage } from "../contracts/llm.js";
import { redactAuditText } from "../logger/redact-audit-payload.js";
import type { AgentProfile } from "../workspace/agent-loader.js";
import type { ContextLoader } from "./context-loader.js";

export function truncateMessagesByTurns(messages: readonly ModelMessage[], limit: number) {
  let start = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role !== "user") continue;
    start = i;
    if (--limit === 0) break;
  }
  return messages.slice(start);
}
interface PromptOptions {
  context: Pick<ContextLoader, "workspaceRoot" | "load">;
  tools: ToolLookup;
  memory?: LongTermMemoryReader;
  now?: () => Date;
}
export class PromptBuilder {
  constructor(private readonly options: PromptOptions) {}
  async build(profile: AgentProfile, messages: readonly ModelMessage[]): Promise<LlmPrompt> {
    const { context, tools, memory, now } = this.options;
    const base = await context.load(profile);
    const date = now?.() ?? new Date();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const offset = -date.getTimezoneOffset();
    const local = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 19);
    const hhmm = new Date(Math.abs(offset) * 60_000).toISOString().slice(11, 16);
    const clock = `Current Date & Time: ${local}${offset < 0 ? "-" : "+"}${hhmm} (${zone})`;
    const extra = await memory?.loadForPrompt({
      workspaceRoot: context.workspaceRoot,
      agentName: profile.name,
    });
    const systemPrompt = [base, clock, extra?.trim() ? `## Long-Term Memory\n${extra}` : ""]
      .filter(Boolean)
      .join("\n\n");
    return {
      systemPrompt: redactAuditText(systemPrompt),
      messages: truncateMessagesByTurns(messages, profile.settings.maxHistoryTurns),
      tools: tools.getForProfile(profile).filter((tool) => profile.tools.includes(tool.name)),
    };
  }
}
