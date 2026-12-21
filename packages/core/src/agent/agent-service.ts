import { z } from "zod";
import {
  type AgentRunStoreMode,
  getAgentRunContext,
  getTraceId,
  readAgentRunFailure,
  runWithAgentContext,
  runWithRequestContext,
  tagAgentRunFailure,
} from "../context/request-context.js";
import type { AgentProcessResult, InboundChannelType } from "../contracts/agent-runtime.js";
import { formatDurationMs } from "../logger/http-trace.js";
import type { AgentRuntimeLogger } from "../logger/logger.js";
import { sanitizeErrorSummary } from "../logger/sanitize-log.js";
import type { AgentProfile } from "../workspace/agent-loader.js";
import type { ReActLoop } from "./react-loop.js";
import type { SessionManager } from "./session-manager.js";

interface ProcessInput {
  workspaceRoot: string;
  profile: AgentProfile;
  channel: InboundChannelType;
  userId: string;
  message: string;
  signal?: AbortSignal;
  traceId?: string;
}

export interface AgentServiceOptions {
  readonly logger?: AgentRuntimeLogger;
  readonly storeMode?: AgentRunStoreMode;
}

function safeEmit(fn: () => void): void {
  try {
    fn();
  } catch {
    // Logging failures must never affect business flows or mask original errors.
  }
}

export class AgentService {
  private readonly logger?: AgentRuntimeLogger;
  private readonly storeMode?: AgentRunStoreMode;

  constructor(
    private readonly sessions: SessionManager,
    private readonly loop: ReActLoop,
    options?: AgentServiceOptions,
  ) {
    this.logger = options?.logger;
    this.storeMode = options?.storeMode;
  }

  async process({
    workspaceRoot,
    profile,
    channel,
    userId,
    message,
    signal,
    traceId,
  }: ProcessInput): Promise<AgentProcessResult> {
    const runStart = performance.now();
    return runWithAgentContext(
      {
        traceId,
        agentName: profile.name,
        channel,
        ...(this.storeMode !== undefined ? { storeMode: this.storeMode } : {}),
      },
      async () => {
        const agentRun = getAgentRunContext();
        const logger = this.logger;
        const snapshotCounters = () => ({
          iterations: agentRun?.counters.iterations ?? 0,
          modelCalls: agentRun?.counters.modelCalls ?? 0,
          toolCalls: agentRun?.counters.toolCalls ?? 0,
          toolFailures: agentRun?.counters.toolFailures ?? 0,
        });

        safeEmit(() =>
          logger?.info?.(
            {
              module: "agent",
              event: "agent_run_started",
              maxIterations: profile.settings.maxIterations,
            },
            "agent_run_started",
          ),
        );

        try {
          signal?.throwIfAborted();
          try {
            z.string().trim().min(1).parse(message);
          } catch (error) {
            tagAgentRunFailure(error, { stage: "input", reason: "invalid_input" });
            throw error;
          }

          const loadStart = performance.now();
          let session: Awaited<ReturnType<SessionManager["getOrCreate"]>>;
          try {
            session = await this.sessions.getOrCreate({
              workspaceRoot,
              channel,
              userId,
              agentName: profile.name,
            });
            safeEmit(() =>
              logger?.debug?.(
                {
                  module: "agent",
                  event: "agent_session_loaded",
                  durationMs: formatDurationMs(loadStart),
                },
                "agent_session_loaded",
              ),
            );
          } catch (error) {
            safeEmit(() =>
              logger?.error(
                {
                  module: "agent",
                  event: "agent_session_load_failed",
                  durationMs: formatDurationMs(loadStart),
                  reason: "session_load_failed",
                  err: sanitizeErrorSummary(error),
                },
                "agent_session_load_failed",
              ),
            );
            tagAgentRunFailure(error, { stage: "session_load", reason: "session_load_failed" });
            throw error;
          }

          const result = await runWithRequestContext(
            {
              traceId: getTraceId(),
              userId: session.userId,
              profile: {
                profileId: profile.name,
                workspaceDir: workspaceRoot,
                agentProfile: profile,
              },
              agentRun,
            },
            async () => {
              const { messages, ...loopResult } = await this.loop.run({
                profile,
                message,
                sessionId: session.id,
                messages: session.messages,
                signal,
              });
              signal?.throwIfAborted();

              const saveStart = performance.now();
              try {
                await this.sessions.save(session, messages);
                safeEmit(() =>
                  logger?.debug?.(
                    {
                      module: "agent",
                      event: "agent_session_saved",
                      durationMs: formatDurationMs(saveStart),
                    },
                    "agent_session_saved",
                  ),
                );
              } catch (error) {
                safeEmit(() =>
                  logger?.error(
                    {
                      module: "agent",
                      event: "agent_session_save_failed",
                      durationMs: formatDurationMs(saveStart),
                      reason: "session_save_failed",
                      err: sanitizeErrorSummary(error),
                    },
                    "agent_session_save_failed",
                  ),
                );
                tagAgentRunFailure(error, {
                  stage: "session_save",
                  reason: "session_save_failed",
                });
                throw error;
              }
              return loopResult;
            },
          );

          safeEmit(() => {
            const payload = {
              module: "agent",
              event: "agent_run_completed",
              stopReason: result.stopReason,
              durationMs: formatDurationMs(runStart),
              ...snapshotCounters(),
            };
            if (result.stopReason === "max_iterations_reached") {
              logger?.warn?.(payload, "agent_run_completed");
            } else {
              logger?.info?.(payload, "agent_run_completed");
            }
          });

          return result;
        } catch (error) {
          const failure = readAgentRunFailure(error);
          const isAbortError = error instanceof Error && error.name === "AbortError";
          const isCancelled =
            Boolean(signal?.aborted) &&
            failure?.stage !== "session_save" &&
            (failure === undefined || failure.reason === "cancelled" || isAbortError);

          safeEmit(() => {
            if (isCancelled) {
              logger?.warn?.(
                {
                  module: "agent",
                  event: "agent_run_cancelled",
                  durationMs: formatDurationMs(runStart),
                  ...snapshotCounters(),
                },
                "agent_run_cancelled",
              );
            } else {
              logger?.error(
                {
                  module: "agent",
                  event: "agent_run_failed",
                  stage: failure?.stage ?? "unknown",
                  reason: failure?.reason ?? "unknown",
                  durationMs: formatDurationMs(runStart),
                  ...snapshotCounters(),
                },
                "agent_run_failed",
              );
            }
          });

          throw error;
        }
      },
    );
  }
}
