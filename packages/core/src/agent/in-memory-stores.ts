import { isDeepStrictEqual } from "node:util";
import type {
  AgentSession,
  AgentSessionStore,
  ToolInvocationAuditInput,
  ToolInvocationAuditStore,
} from "../contracts/agent-runtime.js";
import type { LlmCallAuditInput, LlmCallAuditStore } from "../contracts/llm.js";
import { modelMessageArraySchema } from "../contracts/model-message.js";
import { OryxError } from "../errors/oryx-error.js";
import { boundedAuditText, redactAuditPayload } from "../logger/redact-audit-payload.js";
export class InMemoryAgentSessionStore implements AgentSessionStore {
  private readonly data = new Map<string, AgentSession>();
  async findById(id: string) {
    return structuredClone(this.data.get(id) ?? null);
  }
  async upsert(session: AgentSession) {
    const copy = structuredClone({
      ...session,
      messages: modelMessageArraySchema.parse(session.messages),
    });
    const current = this.data.get(copy.id);
    if (
      current &&
      (current.status === "archived" ||
        !isDeepStrictEqual(current.messages, copy.messages.slice(0, current.messages.length)))
    ) {
      throw new OryxError("Session changed; reopen it and retry", { code: "CONFLICT" });
    }
    this.data.set(copy.id, copy);
    return structuredClone(copy);
  }
  async list(filter: Parameters<AgentSessionStore["list"]>[0] = {}) {
    const rows = [...this.data.values()].filter(
      (s) =>
        (filter.workspaceId === undefined || filter.workspaceId === s.workspaceId) &&
        (filter.agentName === undefined || filter.agentName === s.agentName) &&
        (filter.status === undefined || filter.status === s.status),
    );
    return structuredClone(
      rows
        .sort((a, b) => b.lastActiveAt.getTime() - a.lastActiveAt.getTime())
        .slice(0, filter.limit),
    );
  }
}
export class InMemoryToolInvocationAuditStore implements ToolInvocationAuditStore {
  readonly entries: ToolInvocationAuditInput[] = [];
  async record(entry: ToolInvocationAuditInput) {
    this.entries.push({
      ...entry,
      argsRedacted: redactAuditPayload(entry.argsRedacted),
      resultRedacted: boundedAuditText(entry.resultRedacted),
      errorMessage: boundedAuditText(entry.errorMessage),
    });
  }
}
export class InMemoryLlmCallAuditStore implements LlmCallAuditStore {
  readonly entries: LlmCallAuditInput[] = [];
  async record(entry: LlmCallAuditInput) {
    this.entries.push({ ...entry, errorMessage: boundedAuditText(entry.errorMessage) });
  }
}
