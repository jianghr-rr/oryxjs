import type { Logger } from "@oryxjs/core";
import type { Counter, Gauge, Histogram, Registry } from "prom-client";

export type HttpMetricsMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS"
  | "OTHER";

export type HttpMetricsOutcome = "1xx" | "2xx" | "3xx" | "4xx" | "5xx" | "exception" | "aborted";

export interface HttpMetricsBundle {
  readonly registry: Registry;
  readonly requestsTotal: Counter<"route" | "method" | "outcome">;
  readonly durationSeconds: Histogram<"route" | "method">;
  readonly inFlight: Gauge<"route">;
}

export interface HttpMetricsRequestHandle {
  finish(status: number, durationMs: number): void;
  abort(): void;
  fail(): void;
}

export interface HttpMetricsObserver {
  readonly metrics?: HttpMetricsBundle;
  onRequestStart(input: {
    readonly method: string;
    readonly path: string;
  }): HttpMetricsRequestHandle | undefined;
}

export interface CreateHttpMetricsObserverOptions {
  readonly registry?: Registry;
  readonly logger?: Pick<Logger, "warn">;
  readonly allowedRoutes?: readonly string[];
  readonly errorLogIntervalMs?: number;
  readonly now?: () => number;
}

export const HTTP_METRICS_ALLOWED_ROUTES: readonly string[];
export const HTTP_METRICS_ALLOWED_METHODS: readonly string[];
export const HTTP_DURATION_BUCKETS: readonly number[];
export const HTTP_REQUESTS_TOTAL_NAME: "oryxjs_http_requests_total";
export const HTTP_REQUEST_DURATION_SECONDS_NAME: "oryxjs_http_request_duration_seconds";
export const HTTP_REQUESTS_IN_FLIGHT_NAME: "oryxjs_http_requests_in_flight";

export function getOrCreateMetricsRegistry(): Registry;
export function normalizeMetricsMethod(rawMethod: string | undefined | null): HttpMetricsMethod;
export function statusToOutcome(status: number | undefined | null): HttpMetricsOutcome;
export function getOrCreateHttpMetrics(registry?: Registry): HttpMetricsBundle;
export function createHttpMetricsObserver(
  options?: CreateHttpMetricsObserverOptions,
): HttpMetricsObserver;
