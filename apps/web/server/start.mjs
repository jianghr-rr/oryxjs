import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createLogger, validateReleaseTag } from "@oryxjs/core";
import { disconnectDb } from "@oryxjs/storage";
import { serve } from "srvx/node";
import { staticMiddleware } from "srvx/static";
import { createSrvxRequestLogger } from "./http-logging.mjs";
import { createHttpMetricsObserver } from "./http-metrics.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");

const release = validateReleaseTag(process.env.ORYX_RELEASE);
const logger = createLogger({
  name: "oryxjs-web",
  ...(release ? { release } : {}),
});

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

const metricsObserver = createHttpMetricsObserver({ logger });
const requestLoggerMiddleware = createSrvxRequestLogger({ logger, metricsObserver });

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
    module: "server",
    event: "server_started",
    host: hostname,
    port,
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
  logger.info({ module: "server", event: "server_stopping", signal }, "server_stopping");

  const forceTimer = setTimeout(() => {
    logger.error(
      {
        module: "server",
        event: "server_shutdown_timeout",
        signal,
        timeoutMs: SHUTDOWN_TIMEOUT_MS,
      },
      "server_shutdown_timeout",
    );
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();

  try {
    await server.close();
    await disconnectDb();
    clearTimeout(forceTimer);
    logger.info({ module: "server", event: "server_stopped", signal }, "server_stopped");
    process.exit(0);
  } catch (error) {
    clearTimeout(forceTimer);
    logger.error(
      { module: "server", event: "server_shutdown_failed", err: error, signal },
      "server_shutdown_failed",
    );
    process.exit(1);
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});
