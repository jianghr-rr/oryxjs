const CONTROL_CHARS_RE = /[\r\n\0\\]/;

/**
 * Sanitizes a post-login redirect target to prevent Open Redirect vulnerabilities.
 */
export function sanitizeRedirectPath(raw: unknown, fallback = "/console"): string {
  if (typeof raw !== "string") {
    return fallback;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0 || !trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return fallback;
  }

  if (CONTROL_CHARS_RE.test(trimmed)) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
