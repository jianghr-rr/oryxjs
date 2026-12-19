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

const requestContextStorage = new AsyncLocalStorage<RequestContext>();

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
