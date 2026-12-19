import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GLOBAL_PRISMA_KEY = Symbol.for("oryxjs.storage.prisma");

interface GlobalWithPrisma {
  [GLOBAL_PRISMA_KEY]?: unknown;
}

const mockDisconnect = vi.fn(async () => {});
const mockPrismaPgInstances: Array<{ connectionString?: string }> = [];
const mockPrismaClientInstances: Array<{
  adapter: unknown;
  log?: readonly string[];
  $disconnect: typeof mockDisconnect;
}> = [];

vi.mock("@prisma/adapter-pg", () => {
  class MockPrismaPg {
    readonly config: { connectionString?: string };

    constructor(config: { connectionString?: string }) {
      this.config = config;
      mockPrismaPgInstances.push(config);
    }
  }

  return { PrismaPg: MockPrismaPg };
});

vi.mock("./generated/prisma/client.js", () => {
  class MockPrismaClient {
    readonly adapter: unknown;
    readonly log?: readonly string[];
    readonly $disconnect = mockDisconnect;

    constructor(options: { adapter: unknown; log?: readonly string[] }) {
      this.adapter = options.adapter;
      this.log = options.log;
      mockPrismaClientInstances.push(this);
    }
  }

  return { PrismaClient: MockPrismaClient };
});

describe("storage db lifecycle", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockPrismaPgInstances.length = 0;
    mockPrismaClientInstances.length = 0;
    delete (globalThis as GlobalWithPrisma)[GLOBAL_PRISMA_KEY];
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    delete (globalThis as GlobalWithPrisma)[GLOBAL_PRISMA_KEY];
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it("throws immediately when imported in a browser-like environment", async () => {
    vi.stubGlobal("window", {});
    await expect(import("./db.js")).rejects.toThrow(/server-only/i);
  });

  it("rejects missing or invalid DATABASE_URL with OryxError", async () => {
    const { isOryxError } = await import("@oryxjs/core");
    const { createPrismaClient, getDb } = await import("./db.js");

    let missingErr: unknown;
    try {
      createPrismaClient();
    } catch (error) {
      missingErr = error;
    }
    expect(isOryxError(missingErr)).toBe(true);

    expect(() => getDb({ connectionString: "sqlite://local.db" })).toThrow(/postgresql/i);
    expect(mockPrismaClientInstances).toHaveLength(0);
  });

  it("caches singleton on globalThis in non-production and disconnects cleanly", async () => {
    process.env.DATABASE_URL = "postgresql://oryxjs:secret@127.0.0.1:5432/oryxjs";
    process.env.NODE_ENV = "development";

    const { disconnectDb, getDb } = await import("./db.js");

    const first = getDb();
    const second = getDb();
    expect(first).toBe(second);
    expect((globalThis as GlobalWithPrisma)[GLOBAL_PRISMA_KEY]).toBe(first);
    expect(mockPrismaPgInstances[0]?.connectionString).toBe(
      "postgresql://oryxjs:secret@127.0.0.1:5432/oryxjs",
    );
    expect(mockPrismaClientInstances[0]?.log).toEqual(["error", "warn"]);

    await disconnectDb();
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect((globalThis as GlobalWithPrisma)[GLOBAL_PRISMA_KEY]).toBeUndefined();

    // Calling disconnectDb again when uninitialized is a safe no-op
    await disconnectDb();
    expect(mockDisconnect).toHaveBeenCalledTimes(1);

    const third = getDb();
    expect(third).not.toBe(first);
    await disconnectDb();
  });

  it("caches in module scope without polluting globalThis in production", async () => {
    process.env.DATABASE_URL = "postgresql://oryxjs:secret@127.0.0.1:5432/oryxjs";
    process.env.NODE_ENV = "production";

    const { disconnectDb, getDb } = await import("./db.js");

    const first = getDb();
    const second = getDb();
    expect(first).toBe(second);
    expect((globalThis as GlobalWithPrisma)[GLOBAL_PRISMA_KEY]).toBeUndefined();
    expect(mockPrismaClientInstances[0]?.log).toEqual(["error"]);

    await disconnectDb();
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it("keeps Prisma from writing directly to CLI stdout in quiet mode without polluting default singleton", async () => {
    process.env.DATABASE_URL = "postgresql://localhost/test";
    process.env.NODE_ENV = "development";
    const { createPrismaClient, disconnectDb, getDb } = await import("./db.js");
    const normal = getDb();
    const quiet = getDb({ quiet: true });
    expect(normal).not.toBe(quiet);
    expect(mockPrismaClientInstances[0]?.log).toEqual(["error", "warn"]);
    expect(mockPrismaClientInstances[1]?.log).toEqual([]);
    await disconnectDb();

    const db = createPrismaClient({ connectionString: "postgresql://localhost/test", quiet: true });
    expect(mockPrismaClientInstances.at(-1)?.log).toEqual([]);
    await db.$disconnect();
  });
});
