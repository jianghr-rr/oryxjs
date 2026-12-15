import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("cn", () => {
  it("merges conditional classes and drops falsy values", () => {
    expect(cn("inline-flex", false && "hidden", undefined, null, "items-center")).toBe(
      "inline-flex items-center",
    );
  });

  it("resolves conflicting Tailwind utility classes in favor of the latest class", () => {
    expect(cn("px-2 py-1 text-text-primary", "px-4 text-text-tertiary")).toBe(
      "py-1 px-4 text-text-tertiary",
    );
    expect(cn("bg-bg-primary", "bg-bg-panel")).toBe("bg-bg-panel");
  });
});
