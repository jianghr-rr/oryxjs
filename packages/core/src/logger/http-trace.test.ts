import { describe, expect, it } from "vitest";
import {
  cloneResponseWithTraceId,
  formatDurationMs,
  getHttpAccessLevel,
  isValidTraceId,
  normalizeHttpPath,
  resolveTraceId,
} from "../index.js";

describe("L2a http-trace pure helpers", () => {
  it("validates trace IDs and rejects multi-value, control chars, and credential-like strings", () => {
    expect(isValidTraceId("demo-me-01")).toBe(true);
    expect(isValidTraceId("A_1-b2")).toBe(true);
    expect(isValidTraceId("  demo-trim-01  ")).toBe(true);

    expect(isValidTraceId("")).toBe(false);
    expect(isValidTraceId("a".repeat(65))).toBe(false);
    expect(isValidTraceId("one, two")).toBe(false);
    expect(isValidTraceId("bad\nheader")).toBe(false);
    expect(isValidTraceId("bad value")).toBe(false);
    expect(isValidTraceId("sk-1234567890abcdef")).toBe(false);
    expect(isValidTraceId("ghp_1234567890abcdef")).toBe(false);
    expect(isValidTraceId("gho_1234567890abcdef")).toBe(false);
    expect(isValidTraceId("Bearer-abc")).toBe(false);
    expect(isValidTraceId("Basic-abc")).toBe(false);
    expect(isValidTraceId("-starts-with-dash")).toBe(false);
  });

  it("selects x-trace-id first, falls back to x-request-id, then generates UUID without echoing invalid values", () => {
    const bothValid = new Headers({
      "x-trace-id": "trace-first-01",
      "x-request-id": "req-second-02",
    });
    expect(resolveTraceId(bothValid)).toBe("trace-first-01");

    const invalidFirst = new Headers({
      "x-trace-id": "bad,value sk-secret",
      "x-request-id": "req-valid-02",
    });
    expect(resolveTraceId(invalidFirst)).toBe("req-valid-02");

    const allInvalid = {
      "x-trace-id": ["dup-1", "dup-2"],
      "x-request-id": "sk-secretvalue123",
    };
    const generated = resolveTraceId(allInvalid);
    expect(generated).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(generated).not.toContain("sk-secretvalue123");
    expect(generated).not.toContain("dup-1");
  });

  it("normalizes known paths, wildcards, static files, and masks unknown/query/fs paths", () => {
    expect(normalizeHttpPath("/")).toBe("/");
    expect(normalizeHttpPath("/login?redirect=/console")).toBe("/login");
    expect(normalizeHttpPath("/console#probe")).toBe("/console");
    expect(normalizeHttpPath("/health")).toBe("/health");
    expect(normalizeHttpPath("/info")).toBe("/info");
    expect(normalizeHttpPath("/metrics")).toBe("/metrics");
    expect(normalizeHttpPath("/api/v1/ping?echo=hello")).toBe("/api/v1/ping");
    expect(normalizeHttpPath("/api/v1/me?token=secret")).toBe("/api/v1/me");
    expect(normalizeHttpPath("/api/auth")).toBe("/api/auth/*");
    expect(normalizeHttpPath("/api/auth/callback/github?code=secret")).toBe("/api/auth/*");
    expect(normalizeHttpPath("/assets/app-12345.js?v=1")).toBe("/assets/*");
    expect(normalizeHttpPath("/favicon.ico")).toBe("/favicon.ico");
    expect(normalizeHttpPath("/robots.txt")).toBe("/robots.txt");
    expect(normalizeHttpPath("/@fs/Users/secret/project/src/index.ts")).toBe("<unmatched>");
    expect(normalizeHttpPath("/users/secret-id/profile?token=abc")).toBe("<unmatched>");
  });

  it("maps HTTP status codes to access levels and formats monotonic duration", () => {
    expect(getHttpAccessLevel(200)).toBe("info");
    expect(getHttpAccessLevel(302)).toBe("info");
    expect(getHttpAccessLevel(400)).toBe("warn");
    expect(getHttpAccessLevel(401)).toBe("warn");
    expect(getHttpAccessLevel(404)).toBe("warn");
    expect(getHttpAccessLevel(500)).toBe("error");
    expect(getHttpAccessLevel(503)).toBe("error");

    expect(formatDurationMs(100, 104.274)).toBe(4.27);
    expect(formatDurationMs(100, 99)).toBe(0);
  });

  it("clones read-only redirect responses preserving Location, all Set-Cookie headers, and body stream", async () => {
    const headers = new Headers({ Location: "https://example.com/after" });
    headers.append("set-cookie", "a=1; Path=/; HttpOnly");
    headers.append("set-cookie", "b=2; Path=/; SameSite=Lax");
    const redirect = Response.redirect("https://example.com/after", 302);
    // Attach multi Set-Cookie via cloned Response with immutable Headers.
    const immutable = new Response(redirect.body, { status: 302, headers });
    Object.defineProperty(immutable, "headers", { value: headers, writable: false });
    const origSet = headers.set.bind(headers);
    Object.defineProperty(headers, "set", {
      value: () => {
        throw new TypeError("Headers are immutable");
      },
      configurable: true,
    });

    const updated = cloneResponseWithTraceId(immutable, "trace-redir-01");
    expect(updated.status).toBe(302);
    expect(updated.headers.get("location")).toBe("https://example.com/after");
    expect(updated.headers.get("x-trace-id")).toBe("trace-redir-01");
    expect(updated.headers.getSetCookie()).toEqual([
      "a=1; Path=/; HttpOnly",
      "b=2; Path=/; SameSite=Lax",
    ]);

    Object.defineProperty(headers, "set", { value: origSet, configurable: true });
  });

  it("preserves null-body status codes 204 and 304 without throwing", () => {
    const noContent = new Response(null, { status: 204 });
    const cloned204 = cloneResponseWithTraceId(noContent, "trace-204");
    expect(cloned204.status).toBe(204);
    expect(cloned204.body).toBeNull();
    expect(cloned204.headers.get("x-trace-id")).toBe("trace-204");

    const notModified = new Response(null, { status: 304, headers: { etag: '"v1"' } });
    const cloned304 = cloneResponseWithTraceId(notModified, "trace-304");
    expect(cloned304.status).toBe(304);
    expect(cloned304.body).toBeNull();
    expect(cloned304.headers.get("etag")).toBe('"v1"');
    expect(cloned304.headers.get("x-trace-id")).toBe("trace-304");
  });
});
