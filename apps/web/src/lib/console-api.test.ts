import { describe, expect, it, vi } from "vitest";
import {
  fetchAppInfoSnapshot,
  fetchHealthSnapshot,
  fetchPrometheusMetrics,
  formatUptime,
  parsePrometheusMetrics,
  probeApiPing,
} from "./console-api";

describe("console-api", () => {
  it("formats uptime seconds into readable Chinese durations", () => {
    expect(formatUptime(18)).toBe("18 秒");
    expect(formatUptime(125)).toBe("2 分 5 秒");
    expect(formatUptime(3_720)).toBe("1 小时 2 分钟");
    expect(formatUptime(90_000)).toBe("1 天 1 小时");
  });

  it("fetches and Zod-validates /health and /info while forwarding AbortSignal", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === "/health") {
        return new Response(
          JSON.stringify({
            status: "ok",
            uptimeSeconds: 42,
            timestamp: "2026-12-15T00:00:00.000Z",
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ name: "oryxjs", version: "0.1.0" }), { status: 200 });
    });

    const health = await fetchHealthSnapshot({ signal: controller.signal, fetchImpl: fetchMock });
    const info = await fetchAppInfoSnapshot({ signal: controller.signal, fetchImpl: fetchMock });

    expect(health.status).toBe("ok");
    expect(health.uptimeSeconds).toBe(42);
    expect(info.name).toBe("oryxjs");
    expect(info.version).toBe("0.1.0");
    expect(fetchMock).toHaveBeenCalledWith(
      "/health",
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it("throws explicit errors when /health returns HTTP errors or invalid payloads", async () => {
    const failingFetch = vi.fn<typeof fetch>(async () => new Response("down", { status: 503 }));
    await expect(fetchHealthSnapshot({ fetchImpl: failingFetch })).rejects.toThrow("HTTP 503");

    const invalidPayloadFetch = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ status: 123 }), { status: 200 }),
    );
    await expect(fetchHealthSnapshot({ fetchImpl: invalidPayloadFetch })).rejects.toThrow(
      "校验失败",
    );
  });

  it("parses Prometheus exposition text into grouped families and handles empty text", async () => {
    const sampleMetrics = [
      "# HELP process_cpu_user_seconds_total Total user CPU time spent in seconds.",
      "# TYPE process_cpu_user_seconds_total counter",
      'process_cpu_user_seconds_total{app="oryxjs"} 0.123',
      "# HELP http_request_duration_seconds Request latency histogram",
      "# TYPE http_request_duration_seconds histogram",
      'http_request_duration_seconds_bucket{le="0.1"} 4',
      "http_request_duration_seconds_count 4",
      "",
    ].join("\n");

    const families = parsePrometheusMetrics(sampleMetrics);
    expect(families).toHaveLength(2);
    expect(families[0]?.name).toBe("process_cpu_user_seconds_total");
    expect(families[0]?.type).toBe("counter");
    expect(families[0]?.samples[0]?.value).toBe("0.123");
    expect(families[1]?.samples).toHaveLength(2);
    expect(parsePrometheusMetrics("")).toEqual([]);

    const metricsFetch = vi.fn<typeof fetch>(
      async () => new Response(sampleMetrics, { status: 200 }),
    );
    const snapshot = await fetchPrometheusMetrics({ fetchImpl: metricsFetch });
    expect(snapshot.sampleCount).toBe(3);
    expect(snapshot.families).toHaveLength(2);
  });

  it("executes real /api/v1/ping probes, captures x-trace-id, and reports errors honestly", async () => {
    const okFetch = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            code: "OK",
            message: "OK",
            data: { pong: true, echo: "phase2" },
            timestamp: "2026-12-15T00:00:00.000Z",
          }),
          {
            status: 200,
            headers: { "x-trace-id": "trace-abc-123" },
          },
        ),
    );

    const okResult = await probeApiPing({ echo: "phase2", fetchImpl: okFetch });
    expect(okFetch).toHaveBeenCalledWith(
      "/api/v1/ping?echo=phase2",
      expect.objectContaining({ method: "GET" }),
    );
    expect(okResult.ok).toBe(true);
    expect(okResult.httpStatus).toBe(200);
    expect(okResult.traceId).toBe("trace-abc-123");
    expect(okResult.payloadText).toContain('"echo": "phase2"');

    const badFetch = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            code: "VALIDATION_ERROR",
            message: "Request validation failed",
          }),
          { status: 400, headers: { "x-trace-id": "trace-err-400" } },
        ),
    );

    const badResult = await probeApiPing({ echo: "too-long", fetchImpl: badFetch });
    expect(badResult.ok).toBe(false);
    expect(badResult.httpStatus).toBe(400);
    expect(badResult.traceId).toBe("trace-err-400");
    expect(badResult.errorMessage).toContain("400");
  });
});
