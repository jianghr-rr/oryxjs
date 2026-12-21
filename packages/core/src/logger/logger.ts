import { createRequire } from "node:module";
import pino, { type DestinationStream, type Logger, type LoggerOptions } from "pino";
import { getAgentRunContext, getTraceId } from "../context/request-context.js";
import {
  REDACTION_FAILED_PLACEHOLDER,
  redactLogText,
  sanitizeLogValue,
  validateReleaseTag,
} from "./sanitize-log.js";

const require = createRequire(import.meta.url);

function resolvePinoPrettyTarget(): string | undefined {
  try {
    return require.resolve("pino-pretty");
  } catch {
    return undefined;
  }
}

export interface CreateLoggerOptions {
  readonly name?: string;
  readonly level?: string;
  readonly pretty?: boolean;
  readonly destination?: DestinationStream;
  /** Reserved for L4 deployment injection; validated before emission, omitted if missing/invalid. */
  readonly release?: string;
}

const REDACT_PATHS = [
  "password",
  "token",
  "apiKey",
  "secret",
  "authorization",
  "*.password",
  "*.token",
  "*.apiKey",
  "*.secret",
  "*.authorization",
];

const LOG_METHODS = ["fatal", "error", "warn", "info", "debug", "trace"] as const;
const PROTECTED_CONTEXT_KEYS = new Set([
  "traceId",
  "release",
  "runId",
  "agentName",
  "channel",
  "storeMode",
  "iteration",
  "llmCallId",
  "toolIndex",
]);

function getProtectedContextFields(release: string | undefined): Record<string, unknown> {
  const traceId = getTraceId();
  const agentRun = getAgentRunContext();
  return {
    ...(traceId ? { traceId } : {}),
    ...(release ? { release } : {}),
    ...(agentRun
      ? {
          runId: agentRun.runId,
          agentName: agentRun.agentName,
          channel: agentRun.channel,
          ...(agentRun.storeMode !== undefined ? { storeMode: agentRun.storeMode } : {}),
          ...(agentRun.iteration !== undefined ? { iteration: agentRun.iteration } : {}),
          ...(agentRun.llmCallId !== undefined ? { llmCallId: agentRun.llmCallId } : {}),
          ...(agentRun.toolIndex !== undefined ? { toolIndex: agentRun.toolIndex } : {}),
        }
      : {}),
  };
}
const STATIC_META_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function attachSafeErrorListener(destination: DestinationStream | undefined): void {
  if (!destination || typeof destination !== "object") {
    return;
  }
  const emitter = destination as {
    on?: (event: string, listener: () => void) => unknown;
    listenerCount?: (event: string) => number;
  };
  if (
    typeof emitter.on === "function" &&
    typeof emitter.listenerCount === "function" &&
    emitter.listenerCount("error") === 0
  ) {
    emitter.on("error", () => {
      // Absorb destination write errors so logging never crashes business flows or leaks to stdout.
    });
  }
}

function sanitizeBindings(
  bindings: Record<string, unknown>,
  lockedMeta: Readonly<{ module?: string; event?: string }>,
): Record<string, unknown> {
  const cleaned = sanitizeLogValue(bindings);
  if (!isPlainRecord(cleaned)) {
    return { error: REDACTION_FAILED_PLACEHOLDER };
  }
  for (const key of PROTECTED_CONTEXT_KEYS) {
    delete cleaned[key];
  }
  if (lockedMeta.module !== undefined) {
    cleaned.module = lockedMeta.module;
  }
  if (lockedMeta.event !== undefined) {
    cleaned.event = lockedMeta.event;
  }
  return cleaned;
}

function sanitizeLogArgs(
  args: readonly unknown[],
  release: string | undefined,
  lockedMeta: Readonly<{ module?: string; event?: string }>,
): unknown[] {
  const protectedFields = getProtectedContextFields(release);

  if (args.length === 0) {
    return [protectedFields];
  }

  const [first, ...rest] = args;
  if (typeof first === "string") {
    const safeMsg = redactLogText(first);
    const safeRest = rest.map((item) => sanitizeLogValue(item));
    const baseObj = {
      ...(lockedMeta.module !== undefined ? { module: lockedMeta.module } : {}),
      ...(lockedMeta.event !== undefined ? { event: lockedMeta.event } : {}),
      ...protectedFields,
    };
    return Object.keys(baseObj).length > 0
      ? [baseObj, safeMsg, ...safeRest]
      : [safeMsg, ...safeRest];
  }

  const cleaned = sanitizeLogValue(first);
  const obj: Record<string, unknown> = isPlainRecord(cleaned) ? { ...cleaned } : { value: cleaned };

  for (const key of PROTECTED_CONTEXT_KEYS) {
    delete obj[key];
  }
  if (lockedMeta.module !== undefined) {
    obj.module = lockedMeta.module;
  }
  if (lockedMeta.event !== undefined) {
    obj.event = lockedMeta.event;
  }
  Object.assign(obj, protectedFields);

  const [maybeMsg, ...interpolation] = rest;
  if (typeof maybeMsg === "string") {
    return [obj, redactLogText(maybeMsg), ...interpolation.map((item) => sanitizeLogValue(item))];
  }
  return [obj, ...rest.map((item) => sanitizeLogValue(item))];
}

function wrapLogger(
  rawLogger: Logger,
  release: string | undefined,
  lockedMeta: Readonly<{ module?: string; event?: string }>,
): Logger {
  const methodSet = new Set<string>(LOG_METHODS);

  return new Proxy(rawLogger, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && methodSet.has(prop)) {
        const fn = Reflect.get(target, prop, target) as (...logArgs: unknown[]) => void;
        return (...args: unknown[]) => {
          try {
            const safeArgs = sanitizeLogArgs(args, release, lockedMeta);
            Reflect.apply(fn, target, safeArgs);
          } catch {
            try {
              const fallbackObj: Record<string, unknown> = {
                ...getProtectedContextFields(release),
                error: REDACTION_FAILED_PLACEHOLDER,
              };
              Reflect.apply(fn, target, [fallbackObj, REDACTION_FAILED_PLACEHOLDER]);
            } catch {
              // Never throw or fall back to stdout/console.*
            }
          }
        };
      }

      if (prop === "child") {
        return (bindings: Record<string, unknown>, options?: pino.ChildLoggerOptions) => {
          const nextLocked: { module?: string; event?: string } = { ...lockedMeta };
          let safeBindings: Record<string, unknown>;
          try {
            safeBindings = sanitizeBindings(bindings, nextLocked);
            if (nextLocked.module === undefined) {
              if (
                typeof safeBindings.module === "string" &&
                STATIC_META_NAME_RE.test(safeBindings.module)
              ) {
                nextLocked.module = safeBindings.module;
              } else {
                delete safeBindings.module;
              }
            }
            if (nextLocked.event === undefined) {
              if (
                typeof safeBindings.event === "string" &&
                STATIC_META_NAME_RE.test(safeBindings.event)
              ) {
                nextLocked.event = safeBindings.event;
              } else {
                delete safeBindings.event;
              }
            }
          } catch {
            safeBindings = { error: REDACTION_FAILED_PLACEHOLDER };
          }
          const childRaw = target.child(safeBindings, options);
          return wrapLogger(childRaw, release, nextLocked);
        };
      }

      return Reflect.get(target, prop, receiver);
    },
  });
}

export function createLogger(options: CreateLoggerOptions = {}): Logger {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const level = options.level ?? process.env.LOG_LEVEL ?? "info";
  const usePretty = options.pretty ?? (nodeEnv === "development" && !options.destination);
  const safeRelease = validateReleaseTag(options.release);

  attachSafeErrorListener(options.destination);

  const prettyTarget = usePretty ? resolvePinoPrettyTarget() : undefined;

  const pinoOptions: LoggerOptions = {
    name: options.name ?? "oryxjs",
    level,
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    mixin() {
      return getProtectedContextFields(safeRelease);
    },
    ...(prettyTarget
      ? {
          transport: {
            target: prettyTarget,
            options: {
              colorize: true,
              translateTime: "SYS:standard",
              ignore: "pid,hostname",
            },
          },
        }
      : {}),
  };

  const baseLogger = options.destination
    ? pino(pinoOptions, options.destination)
    : pino(pinoOptions);
  return wrapLogger(baseLogger, safeRelease, {});
}

export type AgentRuntimeLogger = Pick<Logger, "error"> &
  Partial<Pick<Logger, "debug" | "info" | "warn">>;

export type { Logger };
