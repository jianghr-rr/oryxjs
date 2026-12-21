import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { CreateLoggerOptions } from "@oryxjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../..");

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
    records(): Array<Record<string, unknown>> {
      return chunks
        .join("")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    },
  };
}

async function loadWebLoggerWithRelease(releaseEnv: string | undefined) {
  vi.resetModules();
  const previous = process.env.ORYX_RELEASE;
  if (releaseEnv === undefined) {
    delete process.env.ORYX_RELEASE;
  } else {
    process.env.ORYX_RELEASE = releaseEnv;
  }

  const dest = createMemoryDestination();
  vi.doMock("@oryxjs/core", async () => {
    const actual = await vi.importActual<typeof import("@oryxjs/core")>("@oryxjs/core");
    return {
      ...actual,
      createLogger: (options: CreateLoggerOptions = {}) =>
        actual.createLogger({
          ...options,
          pretty: false,
          destination: dest.stream,
        }),
    };
  });

  try {
    const mod = await import("./logger.js");
    return { webLogger: mod.webLogger, dest };
  } finally {
    if (previous === undefined) {
      delete process.env.ORYX_RELEASE;
    } else {
      process.env.ORYX_RELEASE = previous;
    }
  }
}

describe("Web runtime release logger wiring (L4)", () => {
  afterEach(() => {
    vi.doUnmock("@oryxjs/core");
    vi.resetModules();
  });

  it("emits protected release on webLogger when ORYX_RELEASE is valid and prevents spoofing", async () => {
    const { webLogger, dest } = await loadWebLoggerWithRelease("sha-a1b2c3d");
    webLogger.warn(
      { module: "api", event: "api_error", release: "spoofed-release", status: 401 },
      "Authentication required",
    );

    const records = dest.records();
    expect(records).toHaveLength(1);
    expect(records[0]?.name).toBe("oryxjs-web");
    expect(records[0]?.release).toBe("sha-a1b2c3d");
  });

  it.each([undefined, "", "   ", "bad tag!", "a".repeat(65)])(
    "omits release field safely when ORYX_RELEASE is %j",
    async (rawRelease) => {
      const { webLogger, dest } = await loadWebLoggerWithRelease(rawRelease);
      webLogger.info({ module: "api", event: "api_error", status: 400 }, "Bad request");

      const records = dest.records();
      expect(records).toHaveLength(1);
      expect(records[0]).not.toHaveProperty("release");
    },
  );

  it("apps/web/server/start.mjs validates process.env.ORYX_RELEASE before passing to createLogger", () => {
    const startSource = readFileSync(resolve(REPO_ROOT, "apps/web/server/start.mjs"), "utf8");
    expect(startSource).toContain("validateReleaseTag");
    expect(startSource).toContain("process.env.ORYX_RELEASE");
    expect(startSource).toMatch(/createLogger\(\{\s*name:\s*"oryxjs-web",[\s\S]*release/);
    expect(startSource).toContain("const SHUTDOWN_TIMEOUT_MS = 10_000;");
  });
});
