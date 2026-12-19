import { randomUUID } from "node:crypto";

export type HttpAccessLevel = "info" | "warn" | "error";

const TRACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const CREDENTIAL_PREFIX_RE = /^(?:sk-|gh[pousr]_|bearer|basic)/i;
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

const EXACT_KNOWN_PATHS = new Set([
  "/",
  "/login",
  "/console",
  "/health",
  "/info",
  "/metrics",
  "/api/v1/ping",
  "/api/v1/me",
  "/favicon.ico",
  "/robots.txt",
]);

type HeaderMap = Headers | Readonly<Record<string, string | readonly string[] | undefined>>;

function readSingleHeader(headers: HeaderMap, name: string): string | undefined {
  if (headers instanceof Headers) {
    const value = headers.get(name);
    return value === null ? undefined : value;
  }
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== lower) {
      continue;
    }
    if (Array.isArray(value)) {
      return undefined;
    }
    return typeof value === "string" ? value : undefined;
  }
  return undefined;
}

export function isValidTraceId(raw: string | undefined | null): raw is string {
  if (typeof raw !== "string") {
    return false;
  }
  const trimmed = raw.trim();
  if (!TRACE_ID_RE.test(trimmed)) {
    return false;
  }
  if (CREDENTIAL_PREFIX_RE.test(trimmed)) {
    return false;
  }
  return true;
}

export function resolveTraceId(headers: HeaderMap): string {
  const traceCandidate = readSingleHeader(headers, "x-trace-id");
  if (isValidTraceId(traceCandidate)) {
    return traceCandidate.trim();
  }
  const requestCandidate = readSingleHeader(headers, "x-request-id");
  if (isValidTraceId(requestCandidate)) {
    return requestCandidate.trim();
  }
  return randomUUID();
}

export function normalizeHttpPath(rawPath: string): string {
  const withoutQueryOrHash = rawPath.split("?")[0]?.split("#")[0] ?? "";
  const pathname = withoutQueryOrHash.startsWith("/") ? withoutQueryOrHash : "/";
  if (EXACT_KNOWN_PATHS.has(pathname)) {
    return pathname;
  }
  if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) {
    return "/api/auth/*";
  }
  if (pathname.startsWith("/assets/")) {
    return "/assets/*";
  }
  return "<unmatched>";
}

export function getHttpAccessLevel(status: number): HttpAccessLevel {
  if (status >= 500) {
    return "error";
  }
  if (status >= 400) {
    return "warn";
  }
  return "info";
}

export function formatDurationMs(startedAt: number, endedAt: number = performance.now()): number {
  return Math.max(0, Math.round((endedAt - startedAt) * 100) / 100);
}

export function cloneResponseWithTraceId(response: Response, traceId: string): Response {
  try {
    if (response.headers.get("x-trace-id") === traceId) {
      return response;
    }
  } catch {
    // Fall through to clone path.
  }

  try {
    response.headers.set("x-trace-id", traceId);
    return response;
  } catch {
    const clonedHeaders = new Headers(response.headers);
    const setCookies = response.headers.getSetCookie();
    if (setCookies.length > 0) {
      clonedHeaders.delete("set-cookie");
      for (const cookie of setCookies) {
        clonedHeaders.append("set-cookie", cookie);
      }
    }
    clonedHeaders.set("x-trace-id", traceId);
    const body = NULL_BODY_STATUSES.has(response.status) ? null : response.body;
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: clonedHeaders,
    });
  }
}
