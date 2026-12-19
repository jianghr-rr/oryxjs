import {
  boundedAuditText,
  redactAuditPayload,
  type ToolInvocationAuditInput,
  type ToolInvocationAuditStore,
} from "@oryxjs/core";
import { getDb } from "./db.js";
import type { PrismaClient } from "./generated/prisma/client.js";

export class PrismaToolInvocationAuditStore implements ToolInvocationAuditStore {
  constructor(private readonly db: PrismaClient = getDb()) {}
  async record(entry: ToolInvocationAuditInput) {
    const { sessionId, agentName, traceId, toolName, toolCallId, success, durationMs } = entry;
    await this.db.toolInvocation.create({
      data: {
        sessionId,
        agentName,
        traceId,
        toolName,
        toolCallId,
        success,
        durationMs,
        argsRedacted: redactAuditPayload(entry.argsRedacted),
        resultRedacted: boundedAuditText(entry.resultRedacted),
        errorMessage: boundedAuditText(entry.errorMessage),
      },
      select: { id: true },
    });
  }
}
