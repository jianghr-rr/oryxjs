import { PrismaPg } from "@prisma/adapter-pg";
import { parseDatabaseUrl } from "./env.js";
import { PrismaClient } from "./generated/prisma/client.js";

// Enforce server-only boundary before touching database drivers or credentials.
if (Reflect.get(globalThis, "window") !== undefined) {
  throw new Error("@oryxjs/storage/db is server-only and must not be imported in client code");
}

export interface CreatePrismaClientOptions {
  readonly connectionString?: string;
  readonly nodeEnv?: string;
}

const GLOBAL_PRISMA_KEY = Symbol.for("oryxjs.storage.prisma");

interface GlobalWithPrisma {
  [GLOBAL_PRISMA_KEY]?: PrismaClient;
}

const globalForPrisma = globalThis as typeof globalThis & GlobalWithPrisma;
let productionClient: PrismaClient | undefined;

/**
 * Instantiates a Prisma 7 client backed by the `@prisma/adapter-pg` driver adapter.
 */
export function createPrismaClient(options?: CreatePrismaClientOptions): PrismaClient {
  const connectionString = parseDatabaseUrl(options?.connectionString ?? process.env.DATABASE_URL);
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  const isProduction = nodeEnv === "production";

  const adapter = new PrismaPg({ connectionString });

  return new PrismaClient({
    adapter,
    log: isProduction ? ["error"] : ["error", "warn"],
  });
}

/**
 * Lazily returns a singleton `PrismaClient`, caching on `globalThis` outside production.
 */
export function getDb(options?: CreatePrismaClientOptions): PrismaClient {
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  const isProduction = nodeEnv === "production";

  if (isProduction) {
    if (!productionClient) {
      productionClient = createPrismaClient({
        connectionString: options?.connectionString,
        nodeEnv,
      });
    }
    return productionClient;
  }

  const existing = globalForPrisma[GLOBAL_PRISMA_KEY];
  if (existing) {
    return existing;
  }

  const client = createPrismaClient({
    connectionString: options?.connectionString,
    nodeEnv,
  });
  globalForPrisma[GLOBAL_PRISMA_KEY] = client;
  return client;
}

/**
 * Gracefully disconnects the active singleton `PrismaClient` and clears cached references.
 */
export async function disconnectDb(): Promise<void> {
  const activeClients = new Set<PrismaClient>();
  if (productionClient) {
    activeClients.add(productionClient);
  }
  const globalClient = globalForPrisma[GLOBAL_PRISMA_KEY];
  if (globalClient) {
    activeClients.add(globalClient);
  }

  productionClient = undefined;
  delete globalForPrisma[GLOBAL_PRISMA_KEY];

  for (const client of activeClients) {
    await client.$disconnect();
  }
}
