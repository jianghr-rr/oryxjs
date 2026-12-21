import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { InboundChannelType } from "../contracts/agent-runtime.js";
import { isValidTraceId } from "../logger/http-trace.js";
import type { AgentProfile } from "../workspace/agent-loader.js";

export interface ProfileContext {
  readonly agentProfile?: AgentProfile;
  readonly profileId?: string;
  readonly workspaceDir?: string;
}

export type AgentRunStoreMode = "postgres" | "memory";

export type AgentRunStage =
  | "input"
  | "session_load"
  | "prompt"
  | "model"
  | "model_audit"
  | "tool_validation"
  | "tool"
  | "tool_audit"
  | "session_save";

export interface AgentRunCounters {
  iterations: number;
  modelCalls: number;
  toolCalls: number;
  toolFailures: number;
}

export interface AgentRunContext {
  readonly runId: string;
  readonly agentName: string;
  readonly channel: InboundChannelType;
  readonly storeMode?: AgentRunStoreMode;
  readonly iteration?: number;
  readonly llmCallId?: string;
  readonly toolIndex?: number;
  readonly counters: AgentRunCounters;
}

export interface AgentRunScopePatch {
  readonly iteration?: number;
  readonly llmCallId?: string;
  readonly toolIndex?: number;
}

export interface AgentRunFailureMeta {
  readonly stage: AgentRunStage;
  readonly reason: string;
}

export interface RequestContext {
  readonly traceId: string;
  readonly profile?: ProfileContext;
  readonly userId?: string;
  readonly agentRun?: AgentRunContext;
}

const REQUEST_CONTEXT_KEY = Symbol.for("oryxjs.core.requestContextStorage");
const failureMetaMap = new WeakMap<object, AgentRunFailureMeta>();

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
    readonly agentRun?: AgentRunContext;
  },
  fn: () => T,
): T {
  const parent = requestContextStorage.getStore();
  const agentRun = input.agentRun ?? parent?.agentRun;
  const context: RequestContext = {
    traceId: input.traceId ?? createTraceId(),
    ...(input.profile !== undefined ? { profile: input.profile } : {}),
    ...(input.userId !== undefined ? { userId: input.userId } : {}),
    ...(agentRun !== undefined ? { agentRun } : {}),
  };
  return requestContextStorage.run(context, fn);
}

export function runWithAgentContext<T>(
  input: {
    readonly traceId?: string;
    readonly agentName: string;
    readonly channel: InboundChannelType;
    readonly storeMode?: AgentRunStoreMode;
  },
  fn: () => T,
): T {
  const parent = requestContextStorage.getStore();
  const parentTrace =
    parent?.traceId && isValidTraceId(parent.traceId) ? parent.traceId.trim() : undefined;
  const explicitTrace = isValidTraceId(input.traceId) ? input.traceId.trim() : undefined;
  const traceId = parentTrace ?? explicitTrace ?? createTraceId();
  const counters: AgentRunCounters = {
    iterations: 0,
    modelCalls: 0,
    toolCalls: 0,
    toolFailures: 0,
  };
  const agentRun: AgentRunContext = {
    runId: randomUUID(),
    agentName: input.agentName,
    channel: input.channel,
    ...(input.storeMode !== undefined ? { storeMode: input.storeMode } : {}),
    counters,
  };
  const context: RequestContext = {
    traceId,
    ...(parent?.profile !== undefined ? { profile: parent.profile } : {}),
    ...(parent?.userId !== undefined ? { userId: parent.userId } : {}),
    agentRun,
  };
  return requestContextStorage.run(context, fn);
}

export function withAgentScope<T>(patch: AgentRunScopePatch, fn: () => T): T {
  const current = requestContextStorage.getStore();
  if (!current?.agentRun) {
    return fn();
  }
  const nextRun: AgentRunContext = {
    ...current.agentRun,
    ...(patch.iteration !== undefined ? { iteration: patch.iteration } : {}),
    ...(patch.llmCallId !== undefined ? { llmCallId: patch.llmCallId } : {}),
    ...(patch.toolIndex !== undefined ? { toolIndex: patch.toolIndex } : {}),
  };
  return requestContextStorage.run({ ...current, agentRun: nextRun }, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return requestContextStorage.getStore();
}

export function getTraceId(): string | undefined {
  return requestContextStorage.getStore()?.traceId;
}

export function getAgentRunContext(): AgentRunContext | undefined {
  return requestContextStorage.getStore()?.agentRun;
}

export function recordAgentCounter(key: keyof AgentRunCounters): void {
  const run = requestContextStorage.getStore()?.agentRun;
  if (run) {
    run.counters[key] += 1;
  }
}

export function tagAgentRunFailure(error: unknown, meta: AgentRunFailureMeta): void {
  if (typeof error === "object" && error !== null) {
    failureMetaMap.set(error, meta);
  }
}

export function readAgentRunFailure(error: unknown): AgentRunFailureMeta | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  return failureMetaMap.get(error);
}

export function getCurrentAgentProfile(): AgentProfile | undefined {
  return getRequestContext()?.profile?.agentProfile;
}
