import { describe, expect, it } from "vitest";
import { sanitizeRedirectPath } from "./redirect";

describe("sanitizeRedirectPath", () => {
  it("allows safe same-origin relative paths and preserves query/hash", () => {
    expect(sanitizeRedirectPath("/console")).toBe("/console");
    expect(sanitizeRedirectPath("  /console?tab=metrics#top  ")).toBe("/console?tab=metrics#top");
    expect(sanitizeRedirectPath("/")).toBe("/");
  });

  it("falls back when input is empty, non-string, protocol-relative, or external", () => {
    expect(sanitizeRedirectPath(undefined)).toBe("/console");
    expect(sanitizeRedirectPath(null)).toBe("/console");
    expect(sanitizeRedirectPath(123)).toBe("/console");
    expect(sanitizeRedirectPath("")).toBe("/console");
    expect(sanitizeRedirectPath("   ")).toBe("/console");
    expect(sanitizeRedirectPath("//evil.com/phish")).toBe("/console");
    expect(sanitizeRedirectPath("///evil.com")).toBe("/console");
    expect(sanitizeRedirectPath("https://evil.com/console")).toBe("/console");
    expect(sanitizeRedirectPath("http://127.0.0.1:3000/console")).toBe("/console");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/console");
    expect(sanitizeRedirectPath("console")).toBe("/console");
    expect(sanitizeRedirectPath("/console\r\nSet-Cookie: evil=1")).toBe("/console");
    expect(sanitizeRedirectPath("/\\evil.com")).toBe("/console");
  });

  it("supports custom fallback paths", () => {
    expect(sanitizeRedirectPath("https://evil.com", "/")).toBe("/");
  });
});
