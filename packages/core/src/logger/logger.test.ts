import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  createLogger,
  OryxError,
  runWithRequestContext,
  sanitizeErrorSummary,
  sanitizeLogValue,
  validateReleaseTag,
} from "../index.js";
import samples from "./__fixtures__/redaction-samples.json" with { type: "json" };

function createMemoryDestination() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  });
  return {
    stream,
    raw: () => chunks.join(""),
    lines: () =>
      chunks
        .join("")
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

function assertNoForbiddenLeaks(output: string) {
  for (const token of samples.forbiddenLeaks) {
    expect(output).not.toContain(token);
  }
}

describe("L1 structured logger & redaction", () => {
  it("keeps Pino metadata, omits traceId without context, and locks protected fields", () => {
    const dest = createMemoryDestination();
    const logger = createLogger({
      name: "oryxjs-web",
      level: "info",
      pretty: false,
      release: "sha-a1b2c3d",
      destination: dest.stream,
    });

    logger.info(
      {
        module: "server",
        event: "server_started",
        release: "spoofed-release",
        traceId: "spoofed-trace",
        port: 3000,
      },
      "server_started",
    );

    runWithRequestContext({ traceId: "real-trace-01", userId: "user-hidden-99" }, () => {
      logger.info(
        {
          module: "http",
          event: "http_request",
          traceId: "spoofed-trace-02",
          release: "spoofed-release-02",
        },
        "http_request",
      );
    });

    const records = dest.lines();
    expect(records).toHaveLength(2);

    const boot = records[0];
    expect(boot).toBeDefined();
    expect(typeof boot?.time).toBe("number");
    expect(boot?.level).toBe(30);
    expect(typeof boot?.pid).toBe("number");
    expect(typeof boot?.hostname).toBe("string");
    expect(boot?.name).toBe("oryxjs-web");
    expect(boot?.module).toBe("server");
    expect(boot?.event).toBe("server_started");
    expect(boot?.msg).toBe("server_started");
    expect(boot?.release).toBe("sha-a1b2c3d");
    expect(boot).not.toHaveProperty("traceId");

    const req = records[1];
    expect(req?.traceId).toBe("real-trace-01");
    expect(req?.release).toBe("sha-a1b2c3d");
    expect(req).not.toHaveProperty("userId");
  });

  it("omits invalid release tags", () => {
    expect(validateReleaseTag(undefined)).toBeUndefined();
    expect(validateReleaseTag("")).toBeUndefined();
    expect(validateReleaseTag("bad release with space")).toBeUndefined();
    expect(validateReleaseTag("../traversal")).toBeUndefined();
    expect(validateReleaseTag("a".repeat(65))).toBeUndefined();
    expect(validateReleaseTag("sha-a1b2c3d")).toBe("sha-a1b2c3d");
    expect(validateReleaseTag("v1.2.3-rc.1")).toBe("v1.2.3-rc.1");

    const dest = createMemoryDestination();
    const logger = createLogger({
      level: "info",
      pretty: false,
      release: "invalid tag!",
      destination: dest.stream,
    });
    logger.info({ module: "server", event: "server_started" }, "server_started");
    expect(dest.lines()[0]).not.toHaveProperty("release");
  });

  it("recursively redacts nested objects, arrays, mixed-case keys, bindings, interpolation, and preserves numeric token counts without mutating input", () => {
    const dest = createMemoryDestination();
    const logger = createLogger({
      level: "info",
      pretty: false,
      destination: dest.stream,
    });

    const inputCopy = structuredClone(samples.sensitiveKeys);
    const child = logger.child({
      Authorization: samples.sensitiveKeys.Authorization,
      nestedBinding: { api_key: samples.sensitiveKeys.api_key },
      module: "auth",
    });

    child.info(
      {
        event: "magic_link_dev_preview",
        url: samples.sensitiveTexts.magicLink,
        payload: samples.sensitiveKeys,
        counts: samples.safeCounts,
        nonNumeric: samples.nonNumericTokenCount,
        textSamples: samples.sensitiveTexts,
      },
      samples.interpolationSamples.template,
      ...samples.interpolationSamples.args,
    );

    const output = dest.raw();
    assertNoForbiddenLeaks(output);

    const record = dest.lines()[0];
    expect(record?.counts).toEqual(samples.safeCounts);
    for (const [key, value] of Object.entries(samples.safeCounts)) {
      const counts = record?.counts as Record<string, unknown>;
      expect(typeof counts[key]).toBe("number");
      expect(counts[key]).toBe(value);
    }
    expect((record?.nonNumeric as Record<string, unknown>)?.tokenCount).toBe("[REDACTED]");
    expect(record?.Authorization).toBe("[REDACTED]");
    expect(record?.url).toContain("[REDACTED]");
    expect(samples.sensitiveKeys).toEqual(inputCopy);
  });

  it("redacts through pretty mode path without exposing raw secrets", () => {
    const dest = createMemoryDestination();
    const logger = createLogger({
      level: "info",
      pretty: true,
      destination: dest.stream,
    });

    logger.info(
      {
        module: "test",
        event: "pretty_check",
        secret: samples.sensitiveKeys.clientSecret,
        url: samples.sensitiveTexts.magicLink,
      },
      samples.sensitiveTexts.bearer,
    );

    assertNoForbiddenLeaks(dest.raw());
  });

  it("handles circular references, max depth, array cap, and UTF-8 safe truncation", () => {
    const circular: Record<string, unknown> = { ok: "yes" };
    circular.self = circular;

    const sanitizedCircular = sanitizeLogValue(circular) as Record<string, unknown>;
    expect(sanitizedCircular.self).toBe("[CIRCULAR]");

    let deep: Record<string, unknown> = { leaf: "value" };
    for (let i = 0; i < 10; i += 1) {
      deep = { child: deep };
    }
    const sanitizedDeep = sanitizeLogValue(deep);
    expect(JSON.stringify(sanitizedDeep)).toContain("[MAX_DEPTH]");

    const longArray = Array.from({ length: 65 }, (_, index) => index);
    const sanitizedArray = sanitizeLogValue(longArray) as unknown[];
    expect(sanitizedArray.length).toBe(51);
    expect(sanitizedArray[50]).toBe("[TRUNCATED]");

    const longText = `${"中".repeat(900)} ${samples.sensitiveTexts.openaiKey}`;
    const sanitizedLong = sanitizeLogValue(longText) as string;
    expect(sanitizedLong).toContain("[TRUNCATED]");
    expect(sanitizedLong).not.toContain("sk-synth0123456789abcdef");
    expect(Buffer.byteLength(sanitizedLong, "utf8")).toBeLessThanOrEqual(2048);
    expect(sanitizedLong).not.toContain("\uFFFD");
  });

  it("summarizes errors safely without stack, cause, or SQL leakage", () => {
    const inner = new Error(samples.errorSamples.sql);
    const err = new OryxError(samples.errorSamples.message, {
      code: "INTERNAL_ERROR",
      cause: inner,
    });
    const summary = sanitizeErrorSummary(err);
    expect(summary.type).toBe("OryxError");
    expect(summary.code).toBe("INTERNAL_ERROR");

    const dest = createMemoryDestination();
    const logger = createLogger({ level: "error", pretty: false, destination: dest.stream });
    logger.error({ module: "provider", event: "llm_audit_write_failed", err }, "error");
    const output = dest.raw();
    assertNoForbiddenLeaks(output);
    expect(output).not.toContain('"stack"');
    expect(output).not.toContain('"cause"');
  });

  it("never throws or writes to stdout when redaction or destination fails", () => {
    const badInput: Record<string, unknown> = {};
    Object.defineProperty(badInput, "boom", {
      enumerable: true,
      get() {
        throw new Error("getter exploded");
      },
    });

    const dest = createMemoryDestination();
    const logger = createLogger({ level: "info", pretty: false, destination: dest.stream });
    expect(() => logger.info({ badInput }, "safe")).not.toThrow();
    expect(dest.raw()).toContain("[REDACTION_FAILED]");

    const failingStream = new Writable({
      write(_chunk, _encoding, callback) {
        callback(new Error("write failed"));
      },
    });
    const throwingLogger = createLogger({
      level: "info",
      pretty: false,
      destination: failingStream,
    });
    expect(() => throwingLogger.info({ ok: true }, "ignored")).not.toThrow();
  });

  it("sanitizes child module/event before locking and refuses to lock sensitive dynamic values", () => {
    const dest = createMemoryDestination();
    const logger = createLogger({ level: "info", pretty: false, destination: dest.stream });

    const badChild = logger.child({
      module: "Bearer synth-child-mod-secret",
      event: "sk-synthchildsecret12345",
    });
    badChild.info({ module: "http", event: "http_request" }, "http_request");

    const output = dest.raw();
    expect(output).not.toContain("synth-child-mod-secret");
    expect(output).not.toContain("sk-synthchildsecret12345");
    expect(dest.lines()[0]?.module).toBe("http");
    expect(dest.lines()[0]?.event).toBe("http_request");

    const goodChild = logger.child({ module: "auth", event: "magic_link_check" });
    goodChild.info({ module: "spoofed", event: "spoofed" }, "checked");
    expect(dest.lines()[1]?.module).toBe("auth");
    expect(dest.lines()[1]?.event).toBe("magic_link_check");
  });
});
