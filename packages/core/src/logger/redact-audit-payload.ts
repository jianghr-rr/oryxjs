import { z } from "zod";
import { redactSensitiveText } from "./redact-sensitive-text.js";

const sensitive = /password|token|api[_-]?key|secret|authorization|cookie|webhook/i;
const marker = "[TRUNCATED]";
const maxBytes = 16 * 1024;
const payloadSchema = z.record(z.string(), z.json());

export function redactAuditText(text: string) {
  return redactSensitiveText(text).replace(
    /(\b(?:set-cookie|cookie|webhook(?:[_-]?url)?)["']?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&}]+)/gi,
    (_, prefix: string, value: string) => {
      const quote = value.startsWith('"') || value.startsWith("'") ? value.charAt(0) : "";
      return `${prefix}${quote}[REDACTED]${quote}`;
    },
  );
}
function redact(value: unknown): unknown {
  if (typeof value === "string") return redactAuditText(value);
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [
        key,
        sensitive.test(key) ? "[REDACTED]" : redact(v),
      ]),
    );
  return value;
}
export function redactAuditPayload(input: Readonly<Record<string, unknown>>) {
  // Keep malformed model arguments out of history. The executor still receives
  // the original input and must reject and audit it with its call ID.
  const parsed = payloadSchema.safeParse(redact(input));
  return parsed.success ? parsed.data : {};
}
export function boundedAuditText(value: string | null) {
  if (value === null) return null;
  const safe = redactAuditText(value);
  if (Buffer.byteLength(safe) <= maxBytes) return safe;
  const bytes = Buffer.alloc(maxBytes - marker.length);
  const end = bytes.write(safe);
  return bytes.toString("utf8", 0, end) + marker;
}
