import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../..");
const FILTER_SCRIPT = resolve(REPO_ROOT, ".github/scripts/filter-ci-logs.jq");

function ensureJqAvailable(): void {
  try {
    execFileSync("jq", ["--version"], { stdio: "pipe" });
  } catch (error) {
    throw new Error(
      `jq is required to verify .github/scripts/filter-ci-logs.jq (install via 'brew install jq' or 'apt-get install jq'): ${String(error)}`,
    );
  }
}

function runFilter(input: string): Array<Record<string, unknown>> {
  ensureJqAvailable();
  if (!existsSync(FILTER_SCRIPT)) {
    throw new Error(`Missing CI filter script: ${FILTER_SCRIPT}`);
  }
  const stdout = execFileSync("jq", ["-Rc", "-s", "-f", FILTER_SCRIPT], {
    input,
    encoding: "utf8",
  });
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe(".github/scripts/filter-ci-logs.jq (fail-closed CI diagnostics)", () => {
  it("projects only whitelisted safe fields and drops secrets, err.summary, free-text msg, and non-JSON lines", () => {
    const input = [
      JSON.stringify({
        time: 1797638400100,
        level: 50,
        name: "oryxjs-web",
        module: "server",
        event: "server_shutdown_failed",
        release: "sha-000000b",
        signal: "SIGTERM",
        timeoutMs: 10000,
        host: "0.0.0.0",
        port: 3000,
        nodeEnv: "production",
        reason: "exception",
        err: {
          type: "Error",
          code: "ECONNREFUSED",
          summary: "postgres://user:secret-summary@host/db",
          stack: "Error: secret-stack\n  at foo.js:1",
        },
        password: "should-not-appear-password",
        token: "should-not-appear-token",
        email: "alice@example.com",
        nested: { databaseUrl: "postgresql://nested-secret" },
        msg: "secret leak attempt in free text",
      }),
      "Prisma error: postgresql://admin:supersecret-prisma@db.local:5432/app",
      JSON.stringify({
        time: 1797638400200,
        level: 40,
        name: "oryxjs-web",
        module: "api",
        event: "api_error",
        release: "sha-000000b",
        traceId: "demo-trace-01",
        method: "GET",
        path: "/api/v1/me",
        status: 401,
        durationMs: 4.25,
        code: "UNAUTHORIZED",
        url: "https://x.test/login?token=url-secret",
        msg: "http_request",
      }),
      JSON.stringify({
        // invalid fields should be dropped individually, leaving no valid whitelisted fields -> omitted
        path: "/login?token=bad-query",
        traceId: "bad trace id!",
        status: 999,
        port: 70000,
        msg: "arbitrary text with secret-msg",
      }),
    ].join("\n");

    const output = runFilter(input);
    const serialized = JSON.stringify(output);

    // Zero secret leakage
    for (const secret of [
      "secret-summary",
      "secret-stack",
      "should-not-appear-password",
      "should-not-appear-token",
      "alice@example.com",
      "nested-secret",
      "secret leak attempt",
      "supersecret-prisma",
      "url-secret",
      "bad-query",
      "bad trace id!",
      "secret-msg",
      "Prisma error",
    ]) {
      expect(serialized).not.toContain(secret);
    }

    expect(output).toHaveLength(3); // 2 emitted + 1 summary

    expect(output[0]).toEqual({
      time: 1797638400100,
      level: 50,
      name: "oryxjs-web",
      module: "server",
      event: "server_shutdown_failed",
      release: "sha-000000b",
      signal: "SIGTERM",
      timeoutMs: 10000,
      host: "0.0.0.0",
      port: 3000,
      nodeEnv: "production",
      reason: "exception",
      err: { type: "Error", code: "ECONNREFUSED" },
    });

    expect(output[1]).toEqual({
      time: 1797638400200,
      level: 40,
      name: "oryxjs-web",
      module: "api",
      event: "api_error",
      release: "sha-000000b",
      traceId: "demo-trace-01",
      method: "GET",
      path: "/api/v1/me",
      status: 401,
      durationMs: 4.25,
      code: "UNAUTHORIZED",
      msg: "http_request",
    });

    expect(output[2]).toEqual({
      diagnostic: "ci_log_filter_summary",
      totalLines: 4,
      emittedLines: 2,
      omittedLines: 2,
      reason: "non_json_or_unparseable",
    });
  });

  it("emits summary with reason 'none' when all lines are valid whitelisted JSON", () => {
    const input = JSON.stringify({
      time: 1797638400300,
      level: 30,
      name: "oryxjs-web",
      module: "http",
      event: "http_request",
      release: "sha-000000a",
      method: "GET",
      path: "/health",
      status: 200,
      durationMs: 1.5,
      msg: "http_request",
    });
    const output = runFilter(input);
    expect(output).toHaveLength(2);
    expect(output[1]).toEqual({
      diagnostic: "ci_log_filter_summary",
      totalLines: 1,
      emittedLines: 1,
      omittedLines: 0,
      reason: "none",
    });
  });

  it("rejects credential-like IDs and raw paths but keeps normalized route names", () => {
    const output = runFilter(
      [
        { status: 401, traceId: "sk-placeholder", path: "/api/auth/verify/private-link" },
        { status: 403, traceId: "BearerExample", path: "/assets/*" },
        { status: 200, traceId: "demo-01", path: "/api/auth/*" },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n"),
    );
    expect(output.slice(0, 3)).toEqual([
      { status: 401 },
      { status: 403, path: "/assets/*" },
      { status: 200, traceId: "demo-01", path: "/api/auth/*" },
    ]);
  });

  it("handles empty input cleanly without crashing", () => {
    const output = runFilter("");
    expect(output).toEqual([
      {
        diagnostic: "ci_log_filter_summary",
        totalLines: 0,
        emittedLines: 0,
        omittedLines: 0,
        reason: "none",
      },
    ]);
  });

  it("allows <unmatched> normalized path and drops invalid err shapes", () => {
    const input = JSON.stringify({
      module: "http",
      event: "http_request",
      path: "<unmatched>",
      status: 404,
      err: "raw error text with password=123",
    });
    const output = runFilter(input);
    expect(output[0]).toEqual({
      module: "http",
      event: "http_request",
      path: "<unmatched>",
      status: 404,
    });
    expect(JSON.stringify(output)).not.toContain("password=123");
  });
});
