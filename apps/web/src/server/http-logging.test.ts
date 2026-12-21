import { EventEmitter } from "node:events";
import { Writable } from "node:stream";
import { createLogger, getTraceId } from "@oryxjs/core";
import { describe, expect, it } from "vitest";
import { createNodeRequestLogger, createSrvxRequestLogger } from "../../server/http-logging.mjs";

function createMemoryLogger() {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  });
  const logger = createLogger({
    name: "oryxjs-web",
    level: "info",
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

describe("L2a dual-entry HTTP logging middleware", () => {
  it("srvx middleware selects trace ID priority, forwards header, sets response header, and emits one http_request on finish with traceId preserved after ALS exits", async () => {
    const { logger, lines } = createMemoryLogger();
    const middleware = createSrvxRequestLogger({ logger });

    const nodeReq = {
      method: "GET",
      url: "/api/v1/me?token=secret-query",
      headers: {
        "x-trace-id": "bad,value sk-secret",
        "x-request-id": "srvx-req-01",
      },
    };
    const nodeRes = new MockNodeRes();
    nodeRes.statusCode = 401;

    const req = new Request("http://127.0.0.1:3000/api/v1/me?token=secret-query", {
      headers: {
        "x-trace-id": "bad,value sk-secret",
        "x-request-id": "srvx-req-01",
      },
    });
    Object.assign(req, { runtime: { node: { req: nodeReq, res: nodeRes } } });

    let insideTraceId: string | undefined;
    const response = await middleware(req, async () => {
      insideTraceId = getTraceId();
      return new Response(JSON.stringify({ code: "UNAUTHORIZED" }), { status: 401 });
    });

    expect(insideTraceId).toBe("srvx-req-01");
    expect(nodeReq.headers["x-trace-id"]).toBe("srvx-req-01");
    expect(nodeRes.getHeader("x-trace-id")).toBe("srvx-req-01");
    expect(response.headers.get("x-trace-id")).toBe("srvx-req-01");

    // Simulate finish firing AFTER AsyncLocalStorage.run() has exited.
    nodeRes.writableEnded = true;
    nodeRes.emit("finish");
    nodeRes.emit("close"); // Must deduplicate.

    const records = lines();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      module: "http",
      event: "http_request",
      msg: "http_request",
      traceId: "srvx-req-01",
      method: "GET",
      path: "/api/v1/me",
      status: 401,
      level: 40,
    });
    expect(typeof records[0]?.durationMs).toBe("number");
    expect(JSON.stringify(records)).not.toContain("secret-query");
    expect(JSON.stringify(records)).not.toContain("sk-secret");
  });

  it("srvx middleware preserves read-only redirect Location and multiple Set-Cookie headers", async () => {
    const { logger, lines } = createMemoryLogger();
    const middleware = createSrvxRequestLogger({ logger });

    const req = new Request("http://127.0.0.1:3000/api/auth/callback/github?code=secret", {
      headers: { "x-trace-id": "redir-cookie-01" },
    });

    const immutableHeaders = new Headers({ Location: "/console" });
    immutableHeaders.append("set-cookie", "session=abc; Path=/; HttpOnly");
    immutableHeaders.append("set-cookie", "csrf=xyz; Path=/; SameSite=Lax");
    const immutableResponse = new Response(null, { status: 302, headers: immutableHeaders });
    Object.defineProperty(immutableResponse, "headers", {
      value: immutableHeaders,
      writable: false,
    });
    immutableHeaders.set = () => {
      throw new TypeError("Headers are immutable");
    };

    const out = await middleware(req, async () => immutableResponse);
    expect(out.status).toBe(302);
    expect(out.headers.get("location")).toBe("/console");
    expect(out.headers.get("x-trace-id")).toBe("redir-cookie-01");
    expect(out.headers.getSetCookie()).toEqual([
      "session=abc; Path=/; HttpOnly",
      "csrf=xyz; Path=/; SameSite=Lax",
    ]);

    const records = lines();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      event: "http_request",
      path: "/api/auth/*",
      status: 302,
      level: 30,
      traceId: "redir-cookie-01",
    });
  });

  it("emits exactly one http_request_failed with reason=aborted when closed before finish", async () => {
    const { logger, lines } = createMemoryLogger();
    const middleware = createSrvxRequestLogger({ logger });

    const nodeReq = {
      method: "GET",
      url: "/api/v1/ping",
      headers: { "x-trace-id": "abort-01" },
    };
    const nodeRes = new MockNodeRes();
    const req = new Request("http://127.0.0.1:3000/api/v1/ping", {
      headers: { "x-trace-id": "abort-01" },
    });
    Object.assign(req, { runtime: { node: { req: nodeReq, res: nodeRes } } });

    await middleware(req, async () => new Response("streaming", { status: 200 }));
    nodeRes.emit("close");
    nodeRes.emit("finish"); // Must not double log.

    const records = lines();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      module: "http",
      event: "http_request_failed",
      msg: "http_request_failed",
      reason: "aborted",
      level: 40,
      traceId: "abort-01",
    });
  });

  it("emits exactly one http_request_failed with reason=exception and rethrows without double logging on subsequent finish", async () => {
    const { logger, lines } = createMemoryLogger();
    const middleware = createSrvxRequestLogger({ logger });

    const nodeReq = {
      method: "GET",
      url: "/api/v1/ping",
      headers: { "x-trace-id": "err-01" },
    };
    const nodeRes = new MockNodeRes();
    nodeRes.headersSent = true; // Must not crash trying to setHeader.
    const req = new Request("http://127.0.0.1:3000/api/v1/ping", {
      headers: { "x-trace-id": "err-01" },
    });
    Object.assign(req, { runtime: { node: { req: nodeReq, res: nodeRes } } });

    const boom = new Error("secret db password=12345");
    await expect(
      middleware(req, async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);

    nodeRes.emit("finish");
    nodeRes.emit("close");

    const records = lines();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      module: "http",
      event: "http_request_failed",
      reason: "exception",
      level: 50,
      traceId: "err-01",
    });
    expect(JSON.stringify(records)).not.toContain("12345");
  });

  it("isolates >=5 concurrent requests with distinct trace IDs in Vite Connect middleware", async () => {
    const { logger, lines } = createMemoryLogger();
    const connectMiddleware = createNodeRequestLogger({ logger });

    await Promise.all(
      [1, 2, 3, 4, 5].map(
        (id) =>
          new Promise<void>((resolve) => {
            const req = {
              method: "GET",
              url: `/api/v1/ping?i=${id}`,
              headers: { "x-trace-id": `conc-vite-${id}` },
            };
            const res = new MockNodeRes();
            res.statusCode = id === 5 ? 500 : 200;

            connectMiddleware(req, res, () => {
              const observedBefore = getTraceId();
              setTimeout(
                () => {
                  expect(observedBefore).toBe(`conc-vite-${id}`);
                  expect(getTraceId()).toBe(`conc-vite-${id}`);
                  expect(res.getHeader("x-trace-id")).toBe(`conc-vite-${id}`);
                  res.writableEnded = true;
                  res.emit("finish");
                  resolve();
                },
                (6 - id) * 5,
              );
            });
          }),
      ),
    );

    const records = lines();
    expect(records).toHaveLength(5);
    for (const id of [1, 2, 3, 4, 5]) {
      const match = records.find((row) => row.traceId === `conc-vite-${id}`);
      expect(match).toBeDefined();
      expect(match?.path).toBe("/api/v1/ping");
      expect(match?.level).toBe(id === 5 ? 50 : 30);
    }
  });

  it("invokes optional metricsObserver once per request without altering traceId or access logs", async () => {
    const { logger, lines } = createMemoryLogger();
    const events: string[] = [];
    const middleware = createSrvxRequestLogger({
      logger,
      metricsObserver: {
        onRequestStart({ method, path }) {
          events.push(`start:${method}:${path}`);
          return {
            finish(status) {
              events.push(`finish:${status}`);
            },
            abort() {
              events.push("abort");
            },
            fail() {
              events.push("fail");
            },
          };
        },
      },
    });

    const nodeRes = new MockNodeRes();
    nodeRes.statusCode = 200;
    const req = new Request("http://127.0.0.1:3000/api/v1/ping", {
      headers: { "x-trace-id": "log-metric-sync-01" },
    });
    Object.assign(req, {
      runtime: { node: { req: { method: "GET", url: "/api/v1/ping", headers: {} }, res: nodeRes } },
    });

    const res = await middleware(req, async () => new Response("ok", { status: 200 }));
    expect(res.headers.get("x-trace-id")).toBe("log-metric-sync-01");
    nodeRes.emit("finish");
    nodeRes.emit("close");

    expect(events).toEqual(["start:GET:/api/v1/ping", "finish:200"]);
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatchObject({
      event: "http_request",
      traceId: "log-metric-sync-01",
      path: "/api/v1/ping",
      status: 200,
    });
  });
});
