import { sanitizeErrorSummary } from "@oryxjs/core";
import { Counter, collectDefaultMetrics, Gauge, Histogram, Registry } from "prom-client";

export const HTTP_METRICS_ALLOWED_ROUTES = Object.freeze([
  "/api/v1/ping",
  "/api/v1/me",
  "/api/auth/*",
]);

export const HTTP_METRICS_ALLOWED_METHODS = Object.freeze([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

export const HTTP_DURATION_BUCKETS = Object.freeze([
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
]);

export const HTTP_REQUESTS_TOTAL_NAME = "oryxjs_http_requests_total";
export const HTTP_REQUEST_DURATION_SECONDS_NAME = "oryxjs_http_request_duration_seconds";
export const HTTP_REQUESTS_IN_FLIGHT_NAME = "oryxjs_http_requests_in_flight";

const ALLOWED_METHOD_SET = new Set(HTTP_METRICS_ALLOWED_METHODS);
const DEFAULT_ERROR_LOG_INTERVAL_MS = 60_000;

export function getOrCreateMetricsRegistry() {
  if (!globalThis.__oryxjsMetricsRegistry) {
    const registry = new Registry();
    registry.setDefaultLabels({ app: "oryxjs" });
    collectDefaultMetrics({ register: registry });
    globalThis.__oryxjsMetricsRegistry = registry;
  }
  return globalThis.__oryxjsMetricsRegistry;
}

export function normalizeMetricsMethod(rawMethod) {
  if (typeof rawMethod !== "string") {
    return "OTHER";
  }
  const normalized = rawMethod.trim().toUpperCase();
  return ALLOWED_METHOD_SET.has(normalized) ? normalized : "OTHER";
}

export function statusToOutcome(status) {
  if (typeof status === "number" && Number.isFinite(status)) {
    if (status >= 100 && status < 200) {
      return "1xx";
    }
    if (status >= 200 && status < 300) {
      return "2xx";
    }
    if (status >= 300 && status < 400) {
      return "3xx";
    }
    if (status >= 400 && status < 500) {
      return "4xx";
    }
    if (status >= 500 && status < 600) {
      return "5xx";
    }
  }
  return "5xx";
}

export function getOrCreateHttpMetrics(registry = getOrCreateMetricsRegistry()) {
  const existingTotal = registry.getSingleMetric(HTTP_REQUESTS_TOTAL_NAME);
  const requestsTotal =
    existingTotal ??
    new Counter({
      name: HTTP_REQUESTS_TOTAL_NAME,
      help: "Total HTTP requests handled for allowlisted API routes.",
      labelNames: ["route", "method", "outcome"],
      registers: [registry],
    });

  const existingDuration = registry.getSingleMetric(HTTP_REQUEST_DURATION_SECONDS_NAME);
  const durationSeconds =
    existingDuration ??
    new Histogram({
      name: HTTP_REQUEST_DURATION_SECONDS_NAME,
      help: "HTTP response duration in seconds for completed allowlisted API requests.",
      labelNames: ["route", "method"],
      buckets: [...HTTP_DURATION_BUCKETS],
      registers: [registry],
    });

  const existingInFlight = registry.getSingleMetric(HTTP_REQUESTS_IN_FLIGHT_NAME);
  const inFlight =
    existingInFlight ??
    new Gauge({
      name: HTTP_REQUESTS_IN_FLIGHT_NAME,
      help: "Current number of in-flight HTTP requests for allowlisted API routes.",
      labelNames: ["route"],
      registers: [registry],
    });

  return {
    registry,
    requestsTotal,
    durationSeconds,
    inFlight,
  };
}

export function createHttpMetricsObserver({
  registry = getOrCreateMetricsRegistry(),
  logger,
  allowedRoutes = HTTP_METRICS_ALLOWED_ROUTES,
  errorLogIntervalMs = DEFAULT_ERROR_LOG_INTERVAL_MS,
  now = () => Date.now(),
} = {}) {
  const allowedRouteSet = new Set(allowedRoutes);
  const metrics = getOrCreateHttpMetrics(registry);
  let lastErrorLoggedAt = -Infinity;

  const reportObserverError = (stage, error) => {
    try {
      const currentTime = now();
      if (currentTime - lastErrorLoggedAt < errorLogIntervalMs) {
        return;
      }
      lastErrorLoggedAt = currentTime;
      if (logger && typeof logger.warn === "function") {
        logger.warn(
          {
            module: "metrics",
            event: "http_metrics_observer_failed",
            stage,
            err: sanitizeErrorSummary(error),
          },
          "http_metrics_observer_failed",
        );
      }
    } catch {
      // Never allow diagnostic logging failures to affect HTTP request handling.
    }
  };

  return {
    metrics,
    onRequestStart({ method, path }) {
      if (typeof path !== "string" || !allowedRouteSet.has(path)) {
        return undefined;
      }

      const route = path;
      const normalizedMethod = normalizeMetricsMethod(method);
      let inFlightIncremented = false;
      let settled = false;

      try {
        metrics.inFlight.inc({ route });
        inFlightIncremented = true;
      } catch (error) {
        reportObserverError("in_flight_inc", error);
      }

      const decrementInFlight = () => {
        if (!inFlightIncremented) {
          return;
        }
        inFlightIncremented = false;
        try {
          metrics.inFlight.dec({ route });
        } catch (error) {
          reportObserverError("in_flight_dec", error);
        }
      };

      return {
        finish(status, durationMs) {
          if (settled) {
            return;
          }
          settled = true;
          decrementInFlight();
          try {
            metrics.requestsTotal.inc({
              route,
              method: normalizedMethod,
              outcome: statusToOutcome(status),
            });
          } catch (error) {
            reportObserverError("finish_counter", error);
          }
          const durationSeconds =
            typeof durationMs === "number" && Number.isFinite(durationMs)
              ? Math.max(0, durationMs / 1000)
              : 0;
          try {
            metrics.durationSeconds.observe(
              {
                route,
                method: normalizedMethod,
              },
              durationSeconds,
            );
          } catch (error) {
            reportObserverError("finish_histogram", error);
          }
        },
        abort() {
          if (settled) {
            return;
          }
          settled = true;
          decrementInFlight();
          try {
            metrics.requestsTotal.inc({
              route,
              method: normalizedMethod,
              outcome: "aborted",
            });
          } catch (error) {
            reportObserverError("abort_counter", error);
          }
        },
        fail() {
          if (settled) {
            return;
          }
          settled = true;
          decrementInFlight();
          try {
            metrics.requestsTotal.inc({
              route,
              method: normalizedMethod,
              outcome: "exception",
            });
          } catch (error) {
            reportObserverError("fail_counter", error);
          }
        },
      };
    },
  };
}
