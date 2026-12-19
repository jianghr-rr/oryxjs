import { type LlmCallAuditInput, type LlmCallAuditStore, redactSensitiveText } from "@oryxjs/core";
import { getDb } from "./db.js";
import type { PrismaClient } from "./generated/prisma/client.js";

export class PrismaLlmCallAuditStore implements LlmCallAuditStore {
  constructor(private readonly db: PrismaClient = getDb()) {}
  async record(entry: LlmCallAuditInput): Promise<void> {
    await this.db.llmCall.create({
      data: {
        sessionId: entry.sessionId,
        traceId: entry.traceId,
        agentName: entry.agentName,
        provider: entry.provider,
        model: entry.model,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        totalTokens: entry.totalTokens,
        success: entry.success,
        errorMessage: entry.errorMessage === null ? null : redactSensitiveText(entry.errorMessage),
        durationMs: entry.durationMs,
      },
      select: { id: true },
    });
  }
}
export function createLlmCallAuditStore(db?: PrismaClient): LlmCallAuditStore {
  return new PrismaLlmCallAuditStore(db);
}
