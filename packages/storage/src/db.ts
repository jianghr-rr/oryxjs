import { PrismaPg } from "@prisma/adapter-pg";
import { parseDatabaseUrl } from "./env.js";
import { PrismaClient } from "./generated/prisma/client.js";

// Enforce server-only boundary before touching database drivers or credentials.
if (Reflect.get(globalThis, "window") !== undefined) {
  throw new Error("@oryxjs/storage/db is server-only and must not be imported in client code");
}

export interface CreatePrismaClientOptions {
  /** Keep Prisma diagnostics out of machine-readable CLI output. */
  readonly quiet?: boolean;
  readonly connectionString?: string;
  readonly nodeEnv?: string;
}

const GLOBAL_PRISMA_KEY = Symbol.for("oryxjs.storage.prisma");
const GLOBAL_QUIET_PRISMA_KEY = Symbol.for("oryxjs.storage.prisma.quiet");

interface GlobalWithPrisma {
  [GLOBAL_PRISMA_KEY]?: PrismaClient;
  [GLOBAL_QUIET_PRISMA_KEY]?: PrismaClient;
}

const globalForPrisma = globalThis as typeof globalThis & GlobalWithPrisma;
let productionClient: PrismaClient | undefined;
let productionQuietClient: PrismaClient | undefined;
const ephemeralClients = new Set<PrismaClient>();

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
    log: options?.quiet ? [] : isProduction ? ["error"] : ["error", "warn"],
  });
}

/**
 * Lazily returns a singleton `PrismaClient`, caching on `globalThis` outside production.
 * Isolates quiet CLI clients and explicit custom connection strings from the default singleton.
 */
export function getDb(options?: CreatePrismaClientOptions): PrismaClient {
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  const isProduction = nodeEnv === "production";
  const isQuiet = Boolean(options?.quiet);
  const hasCustomUrl =
    options?.connectionString !== undefined &&
    options.connectionString !== process.env.DATABASE_URL;

  if (hasCustomUrl) {
    const customClient = createPrismaClient({
      quiet: options?.quiet,
      connectionString: options?.connectionString,
      nodeEnv,
    });
    ephemeralClients.add(customClient);
    return customClient;
  }

  if (isProduction) {
    if (isQuiet) {
      if (!productionQuietClient) {
        productionQuietClient = createPrismaClient({
          quiet: true,
          connectionString: options?.connectionString,
          nodeEnv,
        });
      }
      return productionQuietClient;
    }
    if (!productionClient) {
      productionClient = createPrismaClient({
        quiet: false,
        connectionString: options?.connectionString,
        nodeEnv,
      });
    }
    return productionClient;
  }

  const cacheKey = isQuiet ? GLOBAL_QUIET_PRISMA_KEY : GLOBAL_PRISMA_KEY;
  const existing = globalForPrisma[cacheKey];
  if (existing) {
    return existing;
  }

  const client = createPrismaClient({
    quiet: isQuiet,
    connectionString: options?.connectionString,
    nodeEnv,
  });
  globalForPrisma[cacheKey] = client;
  return client;
}

/**
 * Gracefully disconnects the active singleton `PrismaClient` and clears cached references.
 */
export async function disconnectDb(): Promise<void> {
  const activeClients = new Set<PrismaClient>(ephemeralClients);
  ephemeralClients.clear();
  if (productionClient) {
    activeClients.add(productionClient);
  }
  if (productionQuietClient) {
    activeClients.add(productionQuietClient);
  }
  const globalClient = globalForPrisma[GLOBAL_PRISMA_KEY];
  if (globalClient) {
    activeClients.add(globalClient);
  }
  const globalQuietClient = globalForPrisma[GLOBAL_QUIET_PRISMA_KEY];
  if (globalQuietClient) {
    activeClients.add(globalQuietClient);
  }

  productionClient = undefined;
  productionQuietClient = undefined;
  delete globalForPrisma[GLOBAL_PRISMA_KEY];
  delete globalForPrisma[GLOBAL_QUIET_PRISMA_KEY];

  for (const client of activeClients) {
    await client.$disconnect();
  }
}
