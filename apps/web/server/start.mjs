import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createLogger } from "@oryxjs/core";
import { disconnectDb } from "@oryxjs/storage";
import { serve } from "srvx/node";
import { staticMiddleware } from "srvx/static";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");

const logger = createLogger({ name: "oryxjs-web" });

function parsePort(rawPort) {
  const port = Number(rawPort ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: ${String(rawPort)}`);
  }
  return port;
}

const hostname = process.env.HOST || process.env.HOSTNAME || "0.0.0.0";
const port = parsePort(process.env.PORT);

const serverEntryPath = resolve(appRoot, "dist/server/server.js");
const serverEntry = await import(pathToFileURL(serverEntryPath).href);
const fetchHandler = serverEntry.default?.fetch ?? serverEntry.fetch;

if (typeof fetchHandler !== "function") {
  throw new Error(
    "Expected dist/server/server.js to export `{ fetch }` (TanStack Start server entry)",
  );
}

const requestLoggerMiddleware = async (request, next) => {
  const startedAt = performance.now();
  const url = new URL(request.url);
  try {
    const response = await next();
    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    const traceId = response.headers.get("x-trace-id") ?? undefined;
    logger.info(
      {
        method: request.method,
        path: url.pathname,
        status: response.status,
        durationMs,
        ...(traceId ? { traceId } : {}),
      },
      "http_request",
    );
    return response;
  } catch (error) {
    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    logger.error(
      {
        err: error,
        method: request.method,
        path: url.pathname,
        durationMs,
      },
      "http_request_failed",
    );
    throw error;
  }
};

const clientDir = resolve(appRoot, "dist/client");
const immutableAssetsMiddleware = staticMiddleware({
  dir: clientDir,
  maxAge: 31_536_000,
  immutable: true,
});
const staticFallbackMiddleware = staticMiddleware({ dir: clientDir });

const staticAssetsMiddleware = async (request, next) => {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/assets/")) {
    return immutableAssetsMiddleware(request, next);
  }
  return staticFallbackMiddleware(request, next);
};

const server = serve({
  port,
  hostname,
  silent: true,
  gracefulShutdown: false,
  fetch: fetchHandler,
  middleware: [requestLoggerMiddleware, staticAssetsMiddleware],
});

await server.ready();

logger.info(
  {
    host: hostname,
    port,
    url: server.url ?? `http://${hostname}:${port}`,
    nodeEnv: process.env.NODE_ENV ?? "development",
  },
  "server_started",
);

const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, "server_stopping");

  const forceTimer = setTimeout(() => {
    logger.error({ signal, timeoutMs: SHUTDOWN_TIMEOUT_MS }, "server_shutdown_timeout");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();

  try {
    await server.close();
    await disconnectDb();
    clearTimeout(forceTimer);
    logger.info({ signal }, "server_stopped");
    process.exit(0);
  } catch (error) {
    clearTimeout(forceTimer);
    logger.error({ err: error, signal }, "server_shutdown_failed");
    process.exit(1);
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});
