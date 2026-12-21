import {
  cloneResponseWithTraceId,
  formatDurationMs,
  getHttpAccessLevel,
  normalizeHttpPath,
  resolveTraceId,
  runWithRequestContext,
  sanitizeErrorSummary,
} from "@oryxjs/core";

function extractPathname(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length === 0) {
    return "/";
  }
  if (rawUrl.startsWith("/")) {
    return rawUrl;
  }
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return "/";
  }
}

function safeSetResponseHeader(res, name, value) {
  if (!res || typeof res.setHeader !== "function") {
    return;
  }
  if (res.headersSent || res.writableEnded) {
    return;
  }
  try {
    res.setHeader(name, value);
  } catch {
    // Response may already be committed or closed.
  }
}

function safeStartMetric(metricsObserver, input) {
  if (!metricsObserver || typeof metricsObserver.onRequestStart !== "function") {
    return undefined;
  }
  try {
    return metricsObserver.onRequestStart(input);
  } catch {
    return undefined;
  }
}

function safeInvokeMetric(fn) {
  try {
    fn();
  } catch {
    // Never let metrics failures alter HTTP responses, logs, or mask original exceptions.
  }
}

function createFinishGuard({ logger, traceId, method, path, startedAt, metricHandle }) {
  let completed = false;

  const emit = (level, payload, msg) => {
    try {
      runWithRequestContext({ traceId }, () => {
        const logFn = logger[level];
        if (typeof logFn === "function") {
          logFn.call(logger, payload, msg);
        }
      });
    } catch {
      // Never let logging failures alter HTTP responses or mask original exceptions.
    }
  };

  return {
    isCompleted: () => completed,
    finish(status) {
      if (completed) {
        return;
      }
      completed = true;
      const endedAt = performance.now();
      const elapsedMs = Math.max(0, endedAt - startedAt);
      safeInvokeMetric(() => metricHandle?.finish(status, elapsedMs));
      const durationMs = formatDurationMs(startedAt, endedAt);
      const level = getHttpAccessLevel(status);
      emit(
        level,
        {
          module: "http",
          event: "http_request",
          method,
          path,
          status,
          durationMs,
        },
        "http_request",
      );
    },
    abort(status) {
      if (completed) {
        return;
      }
      completed = true;
      const endedAt = performance.now();
      safeInvokeMetric(() => metricHandle?.abort());
      const durationMs = formatDurationMs(startedAt, endedAt);
      emit(
        "warn",
        {
          module: "http",
          event: "http_request_failed",
          method,
          path,
          reason: "aborted",
          ...(typeof status === "number" ? { status } : {}),
          durationMs,
        },
        "http_request_failed",
      );
    },
    fail(error, status) {
      if (completed) {
        return;
      }
      completed = true;
      const endedAt = performance.now();
      safeInvokeMetric(() => metricHandle?.fail());
      const durationMs = formatDurationMs(startedAt, endedAt);
      emit(
        "error",
        {
          module: "http",
          event: "http_request_failed",
          method,
          path,
          reason: "exception",
          ...(typeof status === "number" ? { status } : {}),
          durationMs,
          err: sanitizeErrorSummary(error),
        },
        "http_request_failed",
      );
    },
  };
}

/**
 * srvx/node middleware sharing traceId resolution, path normalization,
 * single-shot finish/close deduplication, HTTP metrics observation, and immutable redirect header cloning.
 */
export function createSrvxRequestLogger({ logger, metricsObserver }) {
  return async (request, next) => {
    const startedAt = performance.now();
    const nodeRuntime = request?.runtime?.node;
    const nodeReq = nodeRuntime?.req;
    const nodeRes = nodeRuntime?.res;

    const traceId = resolveTraceId(request.headers);
    const method = typeof request.method === "string" ? request.method : "GET";
    const path = normalizeHttpPath(extractPathname(request.url));

    if (nodeReq?.headers && typeof nodeReq.headers === "object") {
      try {
        nodeReq.headers["x-trace-id"] = traceId;
      } catch {
        // Ignore read-only header bags.
      }
    }
    try {
      request.headers.set("x-trace-id", traceId);
    } catch {
      // Request headers may be immutable in synthetic tests.
    }

    safeSetResponseHeader(nodeRes, "x-trace-id", traceId);

    const metricHandle = safeStartMetric(metricsObserver, { method, path });
    const guard = createFinishGuard({ logger, traceId, method, path, startedAt, metricHandle });
    const hasNodeResEvents = Boolean(nodeRes && typeof nodeRes.once === "function");

    if (hasNodeResEvents) {
      nodeRes.once("finish", () => {
        guard.finish(typeof nodeRes.statusCode === "number" ? nodeRes.statusCode : 200);
      });
      nodeRes.once("close", () => {
        if (!guard.isCompleted()) {
          guard.abort(nodeRes.headersSent ? nodeRes.statusCode : undefined);
        }
      });
    }

    try {
      const response = await runWithRequestContext({ traceId }, () => next());
      const tracedResponse = cloneResponseWithTraceId(response, traceId);
      if (!hasNodeResEvents) {
        guard.finish(tracedResponse.status);
      }
      return tracedResponse;
    } catch (error) {
      guard.fail(error, nodeRes?.headersSent ? nodeRes.statusCode : undefined);
      throw error;
    }
  };
}

/**
 * Node/Connect middleware for Vite dev server (`configureServer`), sharing the exact
 * same traceId selection, normalization, and finish/close deduplication rules.
 */
export function createNodeRequestLogger({ logger, metricsObserver }) {
  return (req, res, next) => {
    const startedAt = performance.now();
    const headers = req?.headers && typeof req.headers === "object" ? req.headers : {};
    const traceId = resolveTraceId(headers);
    const method = typeof req?.method === "string" ? req.method : "GET";
    const path = normalizeHttpPath(extractPathname(req?.originalUrl ?? req?.url ?? "/"));

    if (req?.headers && typeof req.headers === "object") {
      try {
        req.headers["x-trace-id"] = traceId;
      } catch {
        // Ignore read-only header bags.
      }
    }

    safeSetResponseHeader(res, "x-trace-id", traceId);

    const metricHandle = safeStartMetric(metricsObserver, { method, path });
    const guard = createFinishGuard({ logger, traceId, method, path, startedAt, metricHandle });

    if (res && typeof res.once === "function") {
      res.once("finish", () => {
        guard.finish(typeof res.statusCode === "number" ? res.statusCode : 200);
      });
      res.once("close", () => {
        if (!guard.isCompleted()) {
          guard.abort(res.headersSent ? res.statusCode : undefined);
        }
      });
    }

    try {
      return runWithRequestContext({ traceId }, () => next());
    } catch (error) {
      guard.fail(error, res?.headersSent ? res.statusCode : undefined);
      throw error;
    }
  };
}
