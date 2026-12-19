import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { AgentProfile } from "../workspace/agent-loader.js";

export interface ProfileContext {
  readonly agentProfile?: AgentProfile;
  readonly profileId?: string;
  readonly workspaceDir?: string;
}

export interface RequestContext {
  readonly traceId: string;
  readonly profile?: ProfileContext;
  readonly userId?: string;
}

const REQUEST_CONTEXT_KEY = Symbol.for("oryxjs.core.requestContextStorage");

interface GlobalWithRequestContext {
  [REQUEST_CONTEXT_KEY]?: AsyncLocalStorage<RequestContext>;
}

const globalForContext = globalThis as typeof globalThis & GlobalWithRequestContext;
function getOrCreateRequestContextStorage(): AsyncLocalStorage<RequestContext> {
  const existing = globalForContext[REQUEST_CONTEXT_KEY];
  if (existing) {
    return existing;
  }
  const created = new AsyncLocalStorage<RequestContext>();
  globalForContext[REQUEST_CONTEXT_KEY] = created;
  return created;
}
const requestContextStorage = getOrCreateRequestContextStorage();

export function createTraceId(): string {
  return randomUUID();
}

export function runWithRequestContext<T>(
  input: {
    readonly traceId?: string;
    readonly profile?: ProfileContext;
    readonly userId?: string;
  },
  fn: () => T,
): T {
  const context: RequestContext = {
    traceId: input.traceId ?? createTraceId(),
    ...(input.profile !== undefined ? { profile: input.profile } : {}),
    ...(input.userId !== undefined ? { userId: input.userId } : {}),
  };
  return requestContextStorage.run(context, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return requestContextStorage.getStore();
}

export function getTraceId(): string | undefined {
  return requestContextStorage.getStore()?.traceId;
}

export function getCurrentAgentProfile(): AgentProfile | undefined {
  return getRequestContext()?.profile?.agentProfile;
}
