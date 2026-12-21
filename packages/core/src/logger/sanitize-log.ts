import { redactAuditText } from "./redact-audit-payload.js";

export interface SafeErrorSummary {
  readonly type: string;
  readonly code?: string;
  readonly summary?: string;
}

export const REDACTED_PLACEHOLDER = "[REDACTED]";
export const TRUNCATED_PLACEHOLDER = "[TRUNCATED]";
export const CIRCULAR_PLACEHOLDER = "[CIRCULAR]";
export const MAX_DEPTH_PLACEHOLDER = "[MAX_DEPTH]";
export const UNSERIALIZABLE_PLACEHOLDER = "[UNSERIALIZABLE]";
export const REDACTION_FAILED_PLACEHOLDER = "[REDACTION_FAILED]";

const RELEASE_TAG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SAFE_ERROR_CODE_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const GITHUB_TOKEN_RE = /\bgh[pousr]_[A-Za-z0-9_]{12,}/gi;

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING_BYTES = 2048;

const SENSITIVE_NORMALIZED_SUBSTRINGS = [
  "password",
  "passwd",
  "apikey",
  "secret",
  "authorization",
  "cookie",
  "setcookie",
  "webhook",
  "connectionstring",
  "databaseurl",
  "directurl",
  "privatekey",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "bearertoken",
  "sessiontoken",
  "csrftoken",
  "bottoken",
  "webtoken",
  "xapikey",
  "token",
] as const;

const SAFE_NUMERIC_TOKEN_KEYS = new Set([
  "totaltokens",
  "inputtokens",
  "outputtokens",
  "prompttokens",
  "completiontokens",
  "cachedtokens",
  "tokencount",
  "maxtokens",
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_\s]+/g, "");
}

function isSensitiveKey(key: string, value: unknown): boolean {
  const normalized = normalizeKey(key);
  if (
    SAFE_NUMERIC_TOKEN_KEYS.has(normalized) &&
    (value === null || (typeof value === "number" && Number.isFinite(value)))
  ) {
    return false;
  }
  return SENSITIVE_NORMALIZED_SUBSTRINGS.some((needle) => normalized.includes(needle));
}

function truncateUtf8Safe(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, "utf8") <= maxBytes) {
    return value;
  }
  const markerBytes = Buffer.byteLength(TRUNCATED_PLACEHOLDER, "utf8");
  const budget = Math.max(0, maxBytes - markerBytes);
  let bytesUsed = 0;
  let endIndex = 0;
  for (const char of value) {
    const charBytes = Buffer.byteLength(char, "utf8");
    if (bytesUsed + charBytes > budget) {
      break;
    }
    bytesUsed += charBytes;
    endIndex += char.length;
  }
  return value.slice(0, endIndex) + TRUNCATED_PLACEHOLDER;
}

export function redactLogText(value: string): string {
  try {
    const redacted = redactAuditText(value).replace(GITHUB_TOKEN_RE, REDACTED_PLACEHOLDER);
    return truncateUtf8Safe(redacted, MAX_STRING_BYTES);
  } catch {
    return REDACTION_FAILED_PLACEHOLDER;
  }
}

export function validateReleaseTag(raw: string | undefined): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return RELEASE_TAG_RE.test(trimmed) ? trimmed : undefined;
}

export function sanitizeErrorSummary(error: unknown): SafeErrorSummary {
  if (error instanceof Error) {
    const type =
      typeof error.name === "string" && error.name.length > 0 && error.name.length <= 64
        ? error.name
        : "Error";
    const maybeCode = Reflect.get(error, "code");
    const code =
      typeof maybeCode === "string" && SAFE_ERROR_CODE_RE.test(maybeCode) ? maybeCode : undefined;
    return code ? { type, code } : { type };
  }
  if (typeof error === "object" && error !== null) {
    const maybeName = Reflect.get(error, "name");
    const type =
      typeof maybeName === "string" && maybeName.length > 0 && maybeName.length <= 64
        ? maybeName
        : "Error";
    const maybeCode = Reflect.get(error, "code");
    const code =
      typeof maybeCode === "string" && SAFE_ERROR_CODE_RE.test(maybeCode) ? maybeCode : undefined;
    return code ? { type, code } : { type };
  }
  return { type: "UnknownError" };
}

function sanitizeRecursive(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  const valueType = typeof value;
  if (valueType === "string") {
    return redactLogText(value as string);
  }
  if (valueType === "number") {
    return Number.isFinite(value) ? value : UNSERIALIZABLE_PLACEHOLDER;
  }
  if (valueType === "boolean") {
    return value;
  }
  if (valueType === "bigint") {
    return String(value);
  }
  if (valueType === "function" || valueType === "symbol") {
    return UNSERIALIZABLE_PLACEHOLDER;
  }
  if (value instanceof Error) {
    return sanitizeErrorSummary(value);
  }
  if (typeof value !== "object") {
    return UNSERIALIZABLE_PLACEHOLDER;
  }
  if (seen.has(value)) {
    return CIRCULAR_PLACEHOLDER;
  }
  if (depth >= MAX_DEPTH) {
    return MAX_DEPTH_PLACEHOLDER;
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const slice = value.slice(0, MAX_ARRAY_ITEMS);
      const out = slice.map((item) => sanitizeRecursive(item, depth + 1, seen));
      if (value.length > MAX_ARRAY_ITEMS) {
        out.push(TRUNCATED_PLACEHOLDER);
      }
      return out;
    }

    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? UNSERIALIZABLE_PLACEHOLDER : value.toISOString();
    }

    const output: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      if (key === "err") {
        output[key] =
          entryValue instanceof Error || (typeof entryValue === "object" && entryValue !== null)
            ? sanitizeErrorSummary(entryValue)
            : typeof entryValue === "string"
              ? { type: "Error", summary: redactLogText(entryValue) }
              : UNSERIALIZABLE_PLACEHOLDER;
        continue;
      }
      if (isSensitiveKey(key, entryValue)) {
        output[key] = REDACTED_PLACEHOLDER;
        continue;
      }
      output[key] = sanitizeRecursive(entryValue, depth + 1, seen);
    }
    return output;
  } finally {
    seen.delete(value);
  }
}

export function sanitizeLogValue(value: unknown): unknown {
  try {
    return sanitizeRecursive(value, 0, new WeakSet<object>());
  } catch {
    return REDACTION_FAILED_PLACEHOLDER;
  }
}
