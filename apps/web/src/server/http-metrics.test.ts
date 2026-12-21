import { EventEmitter } from "node:events";
import { Writable } from "node:stream";
import { createLogger, OryxError } from "@oryxjs/core";
import { Registry } from "prom-client";
import { describe, expect, it } from "vitest";
import { createNodeRequestLogger, createSrvxRequestLogger } from "../../server/http-logging.mjs";
import {
  createHttpMetricsObserver,
  getOrCreateHttpMetrics,
  getOrCreateMetricsRegistry,
  HTTP_DURATION_BUCKETS,
  HTTP_METRICS_ALLOWED_METHODS,
  HTTP_METRICS_ALLOWED_ROUTES,
  HTTP_REQUEST_DURATION_SECONDS_NAME,
  HTTP_REQUESTS_IN_FLIGHT_NAME,
  HTTP_REQUESTS_TOTAL_NAME,
  normalizeMetricsMethod,
  statusToOutcome,
} from "../../server/http-metrics.mjs";
import { withApiHandler } from "./http";
import { renderMetrics } from "./metrics";

function createMemoryLogger(level: "info" | "warn" | "error" | "silent" = "info") {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  });
  const logger = createLogger({
    name: "oryxjs-web",
    level,
    pretty: false,
    destination,
  });
  return {
    logger,
    lines: () =>
      chunks
        .join("")
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

class MockNodeRes extends EventEmitter {
  statusCode = 200;
  headersSent = false;
  writableEnded = false;
  readonly headers = new Map<string, string | string[]>();

  setHeader(name: string, value: string | string[]) {
    if (this.headersSent) {
      throw new Error("Cannot set headers after they are sent");
    }
    this.headers.set(name.toLowerCase(), value);
  }

  getHeader(name: string) {
    return this.headers.get(name.toLowerCase());
  }
}

function createIsolatedRegistry() {
  const registry = new Registry();
  registry.setDefaultLabels({ app: "oryxjs" });
  return registry;
}

function createSrvxRequest(url: string, method = "GET", headers?: Record<string, string>) {
  const nodeReq = {
    method,
    url: new URL(url).pathname + new URL(url).search,
    headers: { ...(headers ?? {}) },
  };
  const nodeRes = new MockNodeRes();
  const req = new Request(url, { method, headers });
  Object.assign(req, { runtime: { node: { req: nodeReq, res: nodeRes } } });
  return { req, nodeReq, nodeRes };
}

async function getMetricValues(registry: Registry, name: string) {
  const json = await registry.getMetricsAsJSON();
  const metric = json.find((item) => item.name === name);
  return metric?.values ?? [];
}

describe("P1 HTTP metrics observer & single-settlement contracts", () => {
  it("normalizes HTTP methods to the fixed 8-value enum and maps status codes to 1xx-5xx", () => {
    for (const method of HTTP_METRICS_ALLOWED_METHODS) {
      expect(normalizeMetricsMethod(method)).toBe(method);
      expect(normalizeMetricsMethod(` ${method.toLowerCase()} `)).toBe(method);
    }
    expect(normalizeMetricsMethod("PROPFIND")).toBe("OTHER");
    expect(normalizeMetricsMethod("CUSTOM_SECRET_METHOD")).toBe("OTHER");
    expect(normalizeMetricsMethod("")).toBe("OTHER");
    expect(normalizeMetricsMethod(undefined)).toBe("OTHER");

    expect(statusToOutcome(101)).toBe("1xx");
    expect(statusToOutcome(200)).toBe("2xx");
    expect(statusToOutcome(302)).toBe("3xx");
    expect(statusToOutcome(401)).toBe("4xx");
    expect(statusToOutcome(500)).toBe("5xx");
    expect(statusToOutcome(999)).toBe("5xx");
    expect(statusToOutcome(undefined)).toBe("5xx");
  });

  it("registers metrics idempotently on repeated calls and exports fixed histogram buckets", async () => {
    const registry = createIsolatedRegistry();
    const first = getOrCreateHttpMetrics(registry);
    const second = getOrCreateHttpMetrics(registry);
    const observerA = createHttpMetricsObserver({ registry });
    const observerB = createHttpMetricsObserver({ registry });

    expect(second.requestsTotal).toBe(first.requestsTotal);
    expect(second.durationSeconds).toBe(first.durationSeconds);
    expect(observerA.metrics?.inFlight).toBe(first.inFlight);
    expect(observerB.metrics?.durationSeconds).toBe(first.durationSeconds);

    const handle = observerA.onRequestStart({ method: "GET", path: "/api/v1/ping" });
    handle?.finish(200, 12.5);

    const text = await registry.metrics();
    for (const bucket of HTTP_DURATION_BUCKETS) {
      expect(text).toContain(`le="${bucket}"`);
    }
    expect(text).toContain('le="+Inf"');
    expect(text).toContain('app="oryxjs"');
  });

  it("counts 200, 401, and withApiHandler-mapped 500 exactly once as completed responses with histogram and zero in-flight", async () => {
    const registry = createIsolatedRegistry();
    const { logger } = createMemoryLogger();
    const metricsObserver = createHttpMetricsObserver({ registry, logger });
    const middleware = createSrvxRequestLogger({ logger, metricsObserver });

    // 1. 200 ping (finish -> close deduplication)
    const ping = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping?echo=ok", "GET", {
      "x-trace-id": "m-ping-01",
    });
    ping.nodeRes.statusCode = 200;
    const pingRes = await middleware(ping.req, async () =>
      withApiHandler(ping.req, () => ({ ok: true })),
    );
    expect(pingRes.status).toBe(200);
    ping.nodeRes.writableEnded = true;
    ping.nodeRes.emit("finish");
    ping.nodeRes.emit("close");

    // 2. 401 me (withApiHandler mapped UNAUTHORIZED)
    const me = createSrvxRequest("http://127.0.0.1:3000/api/v1/me", "GET", {
      "x-trace-id": "m-me-01",
    });
    me.nodeRes.statusCode = 401;
    const meRes = await middleware(me.req, async () =>
      withApiHandler(me.req, () => {
        throw new OryxError("Authentication required", { code: "UNAUTHORIZED" });
      }),
    );
    expect(meRes.status).toBe(401);
    me.nodeRes.writableEnded = true;
    me.nodeRes.emit("finish");
    me.nodeRes.emit("close");

    // 3. 500 mapped by withApiHandler must count as 5xx (NOT exception) and record histogram
    const mapped500 = createSrvxRequest("http://127.0.0.1:3000/api/v1/me", "GET", {
      "x-trace-id": "m-500-01",
    });
    mapped500.nodeRes.statusCode = 500;
    const errRes = await middleware(mapped500.req, async () =>
      withApiHandler(mapped500.req, () => {
        throw new Error("internal database failure");
      }),
    );
    expect(errRes.status).toBe(500);
    mapped500.nodeRes.writableEnded = true;
    mapped500.nodeRes.emit("finish");
    mapped500.nodeRes.emit("close");

    const counterValues = await getMetricValues(registry, HTTP_REQUESTS_TOTAL_NAME);
    expect(counterValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          labels: { app: "oryxjs", route: "/api/v1/ping", method: "GET", outcome: "2xx" },
          value: 1,
        }),
        expect.objectContaining({
          labels: { app: "oryxjs", route: "/api/v1/me", method: "GET", outcome: "4xx" },
          value: 1,
        }),
        expect.objectContaining({
          labels: { app: "oryxjs", route: "/api/v1/me", method: "GET", outcome: "5xx" },
          value: 1,
        }),
      ]),
    );
    expect(counterValues.some((v) => v.labels.outcome === "exception")).toBe(false);

    const histCountValues = (
      await getMetricValues(registry, HTTP_REQUEST_DURATION_SECONDS_NAME)
    ).filter(
      (v) => "metricName" in v && v.metricName === `${HTTP_REQUEST_DURATION_SECONDS_NAME}_count`,
    );
    expect(histCountValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          labels: { app: "oryxjs", route: "/api/v1/ping", method: "GET" },
          value: 1,
        }),
        expect.objectContaining({
          labels: { app: "oryxjs", route: "/api/v1/me", method: "GET" },
          value: 2,
        }),
      ]),
    );

    const inFlightValues = await getMetricValues(registry, HTTP_REQUESTS_IN_FLIGHT_NAME);
    for (const entry of inFlightValues) {
      expect(entry.value).toBe(0);
    }
  });

  it("counts unhandled exceptions and early aborts exactly once without recording duration histogram", async () => {
    const registry = createIsolatedRegistry();
    const { logger } = createMemoryLogger();
    const metricsObserver = createHttpMetricsObserver({ registry, logger });
    const middleware = createSrvxRequestLogger({ logger, metricsObserver });

    // Unhandled exception followed by finish + close
    const boomReq = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET", {
      "x-trace-id": "m-exc-01",
    });
    const boom = new Error("unhandled crash");
    await expect(
      middleware(boomReq.req, async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
    boomReq.nodeRes.emit("finish");
    boomReq.nodeRes.emit("close");

    // Aborted before finish followed by finish
    const abortReq = createSrvxRequest("http://127.0.0.1:3000/api/auth/get-session", "POST", {
      "x-trace-id": "m-abort-01",
    });
    await middleware(abortReq.req, async () => new Response("partial", { status: 200 }));
    abortReq.nodeRes.emit("close");
    abortReq.nodeRes.emit("finish");

    const counterValues = await getMetricValues(registry, HTTP_REQUESTS_TOTAL_NAME);
    expect(counterValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          labels: { app: "oryxjs", route: "/api/v1/ping", method: "GET", outcome: "exception" },
          value: 1,
        }),
        expect.objectContaining({
          labels: { app: "oryxjs", route: "/api/auth/*", method: "POST", outcome: "aborted" },
          value: 1,
        }),
      ]),
    );
    expect(counterValues).toHaveLength(2);

    // Neither exception nor aborted should record duration histogram
    const histValues = await getMetricValues(registry, HTTP_REQUEST_DURATION_SECONDS_NAME);
    expect(histValues).toHaveLength(0);

    // In-flight gauge strictly returns to zero
    const inFlightValues = await getMetricValues(registry, HTTP_REQUESTS_IN_FLIGHT_NAME);
    for (const entry of inFlightValues) {
      expect(entry.value).toBe(0);
    }
  });

  it("tracks concurrent in-flight requests accurately and always returns gauge to zero across mixed outcomes", async () => {
    const registry = createIsolatedRegistry();
    const { logger } = createMemoryLogger();
    const metricsObserver = createHttpMetricsObserver({ registry, logger });
    const middleware = createSrvxRequestLogger({ logger, metricsObserver });

    const resolvers: Array<() => void> = [];
    const req0 = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET");
    const req1 = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET");
    const req2 = createSrvxRequest("http://127.0.0.1:3000/api/v1/me", "GET");
    const req3 = createSrvxRequest(
      "http://127.0.0.1:3000/api/auth/callback/github?code=abc",
      "GET",
    );
    const requests = [req0, req1, req2, req3];

    const pending = requests.map((item, idx) =>
      middleware(
        item.req,
        () =>
          new Promise<Response>((resolve, reject) => {
            resolvers.push(() => {
              if (idx === 1) {
                reject(new Error("boom-concurrent"));
              } else {
                resolve(new Response("ok", { status: idx === 2 ? 401 : 200 }));
              }
            });
          }),
      ).catch(() => undefined),
    );

    // All 4 requests are currently in flight
    const activeValues = await getMetricValues(registry, HTTP_REQUESTS_IN_FLIGHT_NAME);
    expect(activeValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ labels: { app: "oryxjs", route: "/api/v1/ping" }, value: 2 }),
        expect.objectContaining({ labels: { app: "oryxjs", route: "/api/v1/me" }, value: 1 }),
        expect.objectContaining({ labels: { app: "oryxjs", route: "/api/auth/*" }, value: 1 }),
      ]),
    );

    // Settle all requests with mixed outcomes: finish, exception, finish, abort
    for (const release of resolvers) {
      release();
    }
    await Promise.all(pending);

    req0.nodeRes.statusCode = 200;
    req0.nodeRes.emit("finish");
    req1.nodeRes.emit("close"); // already settled as exception
    req2.nodeRes.statusCode = 401;
    req2.nodeRes.emit("finish");
    req3.nodeRes.emit("close"); // aborted

    const settledInFlight = await getMetricValues(registry, HTTP_REQUESTS_IN_FLIGHT_NAME);
    for (const entry of settledInFlight) {
      expect(entry.value).toBe(0);
    }
  });

  it("enforces route allowlist, bounds label cardinality, and prevents sensitive data from entering metrics", async () => {
    const registry = createIsolatedRegistry();
    const { logger } = createMemoryLogger();
    const metricsObserver = createHttpMetricsObserver({ registry, logger });
    const middleware = createSrvxRequestLogger({ logger, metricsObserver });

    const skippedUrls = [
      "http://127.0.0.1:3000/",
      "http://127.0.0.1:3000/console",
      "http://127.0.0.1:3000/login?redirect=/console",
      "http://127.0.0.1:3000/health",
      "http://127.0.0.1:3000/info",
      "http://127.0.0.1:3000/metrics",
      "http://127.0.0.1:3000/assets/main-abc123.js",
      "http://127.0.0.1:3000/unknown/user@example.com/secret-token-xyz",
    ];

    for (const url of skippedUrls) {
      const item = createSrvxRequest(url, "GET");
      await middleware(item.req, async () => new Response("ok", { status: 200 }));
      item.nodeRes.emit("finish");
    }

    // Zero samples should exist after only non-allowlisted traffic
    expect(await getMetricValues(registry, HTTP_REQUESTS_TOTAL_NAME)).toHaveLength(0);
    expect(await getMetricValues(registry, HTTP_REQUESTS_IN_FLIGHT_NAME)).toHaveLength(0);

    // Now send allowlisted routes with sensitive queries, subpaths, and unusual HTTP methods
    const syntheticApiKey = ["sample", "key", "value"].join("-");
    const sensitiveCases = [
      {
        url: "http://127.0.0.1:3000/api/auth/callback/github?code=demo-oauth-code&state=state-999",
        method: "GET",
      },
      {
        url: "http://127.0.0.1:3000/api/auth/magic-link/verify?token=demo-verify-val",
        method: "POST",
      },
      {
        url: `http://127.0.0.1:3000/api/v1/ping?apiKey=${syntheticApiKey}`,
        method: "PROPFIND",
      },
      {
        url: "http://127.0.0.1:3000/api/v1/me?email=alice@example.com",
        method: "GET",
      },
    ];

    for (const testCase of sensitiveCases) {
      const item = createSrvxRequest(testCase.url, testCase.method, {
        "x-trace-id": "trace-must-not-enter-label",
      });
      await middleware(item.req, async () => new Response("ok", { status: 200 }));
      item.nodeRes.emit("finish");
    }

    const counterValues = await getMetricValues(registry, HTTP_REQUESTS_TOTAL_NAME);
    const uniqueRoutes = new Set(counterValues.map((v) => String(v.labels.route)));
    const uniqueMethods = new Set(counterValues.map((v) => String(v.labels.method)));

    expect(uniqueRoutes.size).toBeLessThanOrEqual(HTTP_METRICS_ALLOWED_ROUTES.length);
    for (const route of uniqueRoutes) {
      expect(HTTP_METRICS_ALLOWED_ROUTES).toContain(route);
    }
    const allowedWithOther = new Set([...HTTP_METRICS_ALLOWED_METHODS, "OTHER"]);
    for (const method of uniqueMethods) {
      expect(allowedWithOther.has(method)).toBe(true);
    }
    expect(uniqueMethods.has("OTHER")).toBe(true);

    const rendered = await registry.metrics();
    for (const forbidden of [
      "demo-oauth-code",
      "state-999",
      "demo-verify-val",
      syntheticApiKey,
      "alice@example.com",
      "trace-must-not-enter-label",
      "callback/github",
      "magic-link/verify",
      "PROPFIND",
    ]) {
      expect(rendered).not.toContain(forbidden);
    }
  });

  it("remains unaffected by LOG_LEVEL=silent and isolates observer failures with rate-limited sanitized diagnostics", async () => {
    const registry = createIsolatedRegistry();
    const silent = createMemoryLogger("silent");
    const silentObserver = createHttpMetricsObserver({ registry, logger: silent.logger });
    const silentMiddleware = createSrvxRequestLogger({
      logger: silent.logger,
      metricsObserver: silentObserver,
    });

    const req1 = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET");
    await silentMiddleware(req1.req, async () => new Response("ok", { status: 200 }));
    req1.nodeRes.emit("finish");

    expect(silent.lines()).toHaveLength(0);
    expect(await getMetricValues(registry, HTTP_REQUESTS_TOTAL_NAME)).toEqual([
      expect.objectContaining({
        labels: { app: "oryxjs", route: "/api/v1/ping", method: "GET", outcome: "2xx" },
        value: 1,
      }),
    ]);

    // Now test observer internal error isolation & rate limiting
    let currentTime = 1_000;
    const faultRegistry = createIsolatedRegistry();
    const { logger: faultLogger, lines: faultLines } = createMemoryLogger("info");
    const faultObserver = createHttpMetricsObserver({
      registry: faultRegistry,
      logger: faultLogger,
      errorLogIntervalMs: 60_000,
      now: () => currentTime,
    });

    // Inject failure into counter.inc with secret in error message
    expect(faultObserver.metrics).toBeDefined();
    if (faultObserver.metrics) {
      faultObserver.metrics.requestsTotal.inc = () => {
        throw new Error("metric write failed password=super-secret-value");
      };
    }

    const faultMiddleware = createSrvxRequestLogger({
      logger: faultLogger,
      metricsObserver: faultObserver,
    });

    const r1 = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET", {
      "x-trace-id": "fault-trace-01",
    });
    const res1 = await faultMiddleware(r1.req, async () => new Response("ok", { status: 200 }));
    expect(res1.status).toBe(200);
    expect(res1.headers.get("x-trace-id")).toBe("fault-trace-01");
    r1.nodeRes.emit("finish");

    // Second failure within 60s window must be rate-limited
    currentTime += 5_000;
    const r2 = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET", {
      "x-trace-id": "fault-trace-02",
    });
    await faultMiddleware(r2.req, async () => new Response("ok", { status: 200 }));
    r2.nodeRes.emit("finish");

    // Third failure after 60s window logs again
    currentTime += 65_000;
    const r3 = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET", {
      "x-trace-id": "fault-trace-03",
    });
    await faultMiddleware(r3.req, async () => new Response("ok", { status: 200 }));
    r3.nodeRes.emit("finish");

    const diagLines = faultLines().filter((row) => row.event === "http_metrics_observer_failed");
    expect(diagLines).toHaveLength(2);
    expect(JSON.stringify(diagLines)).not.toContain("super-secret-value");

    // in_flight still returned to 0 despite counter.inc failure
    const inFlightValues = await getMetricValues(faultRegistry, HTTP_REQUESTS_IN_FLIGHT_NAME);
    for (const entry of inFlightValues) {
      expect(entry.value).toBe(0);
    }

    // Broken custom observer throwing from onRequestStart must never break HTTP handling
    const brokenMiddleware = createSrvxRequestLogger({
      logger: faultLogger,
      metricsObserver: {
        onRequestStart() {
          throw new Error("observer crashed");
        },
      },
    });
    const r4 = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET", {
      "x-trace-id": "broken-obs-01",
    });
    const res4 = await brokenMiddleware(r4.req, async () => new Response("ok", { status: 200 }));
    expect(res4.status).toBe(200);
    expect(res4.headers.get("x-trace-id")).toBe("broken-obs-01");
    r4.nodeRes.emit("finish");
  });

  it("shares globalThis.__oryxjsMetricsRegistry between startup observer and renderMetrics() including pre-scrape traffic", async () => {
    const sharedRegistry = getOrCreateMetricsRegistry();
    const { logger } = createMemoryLogger();
    const observer = createHttpMetricsObserver({ logger });
    const middleware = createSrvxRequestLogger({ logger, metricsObserver: observer });

    expect(observer.metrics?.registry).toBe(sharedRegistry);

    const before = await renderMetrics();
    const beforeMatch = before.body.match(
      /oryxjs_http_requests_total\{[^}]*route="\/api\/v1\/ping"[^}]*method="GET"[^}]*outcome="2xx"[^}]*\}\s+(\d+(?:\.\d+)?)/,
    );
    const beforeCount = beforeMatch ? Number(beforeMatch[1]) : 0;

    // Record one request via middleware (simulating traffic before first scrape)
    const item = createSrvxRequest("http://127.0.0.1:3000/api/v1/ping", "GET");
    await middleware(item.req, async () => new Response("pong", { status: 200 }));
    item.nodeRes.emit("finish");

    const after = await renderMetrics();
    expect(after.contentType).toContain("text/plain");
    expect(after.body).toContain('app="oryxjs"');
    const afterMatch = after.body.match(
      /oryxjs_http_requests_total\{[^}]*route="\/api\/v1\/ping"[^}]*method="GET"[^}]*outcome="2xx"[^}]*\}\s+(\d+(?:\.\d+)?)/,
    );
    expect(afterMatch).not.toBeNull();
    expect(Number(afterMatch?.[1])).toBe(beforeCount + 1);
  });

  it("also settles metrics cleanly in Vite Node/Connect middleware", async () => {
    const registry = createIsolatedRegistry();
    const { logger } = createMemoryLogger();
    const metricsObserver = createHttpMetricsObserver({ registry, logger });
    const connectMiddleware = createNodeRequestLogger({ logger, metricsObserver });

    const req = {
      method: "GET",
      url: "/api/v1/me?foo=bar",
      headers: { "x-trace-id": "vite-metric-01" },
    };
    const res = new MockNodeRes();
    res.statusCode = 401;

    connectMiddleware(req, res, () => {
      res.writableEnded = true;
      res.emit("finish");
      res.emit("close");
    });

    const counterValues = await getMetricValues(registry, HTTP_REQUESTS_TOTAL_NAME);
    expect(counterValues).toEqual([
      expect.objectContaining({
        labels: { app: "oryxjs", route: "/api/v1/me", method: "GET", outcome: "4xx" },
        value: 1,
      }),
    ]);

    const inFlightValues = await getMetricValues(registry, HTTP_REQUESTS_IN_FLIGHT_NAME);
    expect(inFlightValues).toEqual([
      expect.objectContaining({ labels: { app: "oryxjs", route: "/api/v1/me" }, value: 0 }),
    ]);
  });
});
