import { describe, expect, it } from "vitest";
import { isEmailAllowed, parseAllowedEmails } from "./allowlist.js";

describe("parseAllowedEmails & isEmailAllowed", () => {
  it("returns null (allow-all) when unset, blank, or commas-only", () => {
    expect(parseAllowedEmails(undefined)).toBeNull();
    expect(parseAllowedEmails("")).toBeNull();
    expect(parseAllowedEmails("   ")).toBeNull();
    expect(parseAllowedEmails(" , ,  , ")).toBeNull();

    expect(isEmailAllowed("anyone@example.com", null)).toBe(true);
  });

  it("normalizes trimming and case across allowlist and candidate emails", () => {
    const allowed = parseAllowedEmails(" Alice@Example.com , bob@oryx.dev , ");
    expect(allowed).not.toBeNull();
    expect(allowed?.size).toBe(2);

    expect(isEmailAllowed("alice@example.com", allowed)).toBe(true);
    expect(isEmailAllowed("  ALICE@EXAMPLE.COM ", allowed)).toBe(true);
    expect(isEmailAllowed("bob@oryx.dev", allowed)).toBe(true);
    expect(isEmailAllowed("eve@example.com", allowed)).toBe(false);
    expect(isEmailAllowed("   ", allowed)).toBe(false);
  });
});
