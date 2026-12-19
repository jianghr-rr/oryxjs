import type { AppInfo } from "@oryxjs/core";

export const STORAGE_PACKAGE_INFO: AppInfo = {
  name: "@oryxjs/storage",
  version: "0.1.0",
};

export { PrismaAgentSessionStore } from "./agent-session-store.js";
export { isEmailAllowed, parseAllowedEmails } from "./allowlist.js";
export {
  type CreatePrismaClientOptions,
  createPrismaClient,
  disconnectDb,
  getDb,
} from "./db.js";
export { databaseUrlSchema, parseDatabaseUrl } from "./env.js";
export type {
  Account,
  LlmCall,
  PrismaClient,
  Session,
  User,
  Verification,
} from "./generated/prisma/client.js";
export { Prisma } from "./generated/prisma/client.js";
export { createLlmCallAuditStore, PrismaLlmCallAuditStore } from "./llm-call-audit-store.js";
export { PrismaToolInvocationAuditStore } from "./tool-invocation-audit-store.js";
