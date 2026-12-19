import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { redactAuditText } from "./redact-audit-payload.js";
import { redactSensitiveText } from "./redact-sensitive-text.js";

it("redacts quoted values and connection credentials from error strings", () => {
  const secret = randomUUID();
  const text = `{"token":"with spaces ${secret}"} postgresql://postgres:${secret}@localhost/db`;
  expect(redactSensitiveText(text)).not.toContain(secret);
});

it("removes credentials from mixed headers, URLs, JSON and errors before logging", () => {
  const value = randomUUID();
  const input = `401 Bearer ${value} sk-${value} ?key=${value}&page=2 x-api-key: ${value} {"apiKey":"${value}"}`;
  const result = redactSensitiveText(input);
  expect(result).not.toContain(value);
  expect(result).toContain("401");
  expect(result).toContain("&page=2");
  expect(result.match(/\[REDACTED\]/g)).toHaveLength(5);
  expect(redactSensitiveText(result)).toBe(result);
});

it("preserves ordinary code identifiers and JSON structure while redacting webhook/cookie secrets", () => {
  const code = 'const key = "city";\nconst next_token = arr[0]; // parse';
  expect(redactAuditText(code)).toBe(code);
  const secret = randomUUID();
  const json = JSON.stringify({
    key: "shanghai",
    cookie: `sid=${secret}`,
    webhook_url: `https://hooks.example.org/${secret}`,
    ok: true,
  });
  const redacted = JSON.parse(redactAuditText(json)) as Record<string, unknown>;
  expect(redacted).toEqual({
    key: "shanghai",
    cookie: "[REDACTED]",
    webhook_url: "[REDACTED]",
    ok: true,
  });
});
