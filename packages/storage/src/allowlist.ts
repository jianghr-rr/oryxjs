/**
 * Parses a comma-separated email allowlist into a lowercase set, or `null` when disabled.
 */
export function parseAllowedEmails(raw: string | undefined): ReadonlySet<string> | null {
  if (typeof raw !== "string") {
    return null;
  }

  const normalized = raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  if (normalized.length === 0) {
    return null;
  }

  return new Set(normalized);
}

/**
 * Checks whether an email address is admitted under the parsed allowlist.
 */
export function isEmailAllowed(email: string, allowed: ReadonlySet<string> | null): boolean {
  if (allowed === null) {
    return true;
  }

  const normalized = email.trim().toLowerCase();
  if (normalized.length === 0) {
    return false;
  }

  return allowed.has(normalized);
}
