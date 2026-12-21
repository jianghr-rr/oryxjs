import type { IncomingMessage, ServerResponse } from "node:http";
import type { Logger } from "@oryxjs/core";
import type { HttpMetricsObserver } from "./http-metrics.mjs";

export interface HttpLoggerOptions {
  readonly logger: Pick<Logger, "info" | "warn" | "error">;
  readonly metricsObserver?: HttpMetricsObserver;
}

export interface NodeRequestLike {
  readonly method?: string;
  readonly url?: string;
  readonly originalUrl?: string;
  readonly headers?: Record<string, string | string[] | undefined>;
}

export interface NodeResponseLike {
  readonly statusCode?: number;
  readonly headersSent?: boolean;
  readonly writableEnded?: boolean;
  setHeader?(name: string, value: string | string[]): unknown;
  once?(event: string, listener: () => void): unknown;
}

export type SrvxRequestLoggerMiddleware = (
  request: Request & {
    runtime?: {
      node?: {
        req?: IncomingMessage | NodeRequestLike;
        res?: ServerResponse | NodeResponseLike;
      };
    };
  },
  next: () => Promise<Response> | Response,
) => Promise<Response>;

export type NodeRequestLoggerMiddleware = (
  req: (IncomingMessage & { originalUrl?: string }) | NodeRequestLike,
  res: ServerResponse | NodeResponseLike,
  next: (err?: unknown) => void,
) => unknown;

export function createSrvxRequestLogger(options: HttpLoggerOptions): SrvxRequestLoggerMiddleware;
export function createNodeRequestLogger(options: HttpLoggerOptions): NodeRequestLoggerMiddleware;
