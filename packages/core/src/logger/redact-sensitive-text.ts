const CREDENTIAL_FIELD =
  "(?:x-api-key|api[_-]?key|(?:access|refresh|auth|id|bearer|api|bot|webhook|csrf|session)[_-]?token|token|password|passwd|secret|authorization)";
const VALUE_TOKEN = "\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|[^\\s,;&}]+";

/** Free text is not covered by pino's structured field redaction. */
export function redactSensitiveText(text: string): string {
  return text
    .replace(/(\b(?:postgres(?:ql)?|https?):\/\/)[^\s/@]+@/gi, "$1[REDACTED]@")
    .replace(/\b(?:Bearer|Basic)\s+[^\s,"';]+/gi, "[REDACTED]")
    .replace(/\bsk-[a-z0-9_-]+/gi, "[REDACTED]")
    .replace(
      /([?&](?:api[_-]?key|key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|token|password|secret)=)([^&#\s"']+)/gi,
      "$1[REDACTED]",
    )
    .replace(
      new RegExp(`(\\b${CREDENTIAL_FIELD}["']?\\s*[:=]\\s*)(${VALUE_TOKEN})`, "gi"),
      (_, prefix: string, value: string) => {
        const quote = value.startsWith('"') || value.startsWith("'") ? value.charAt(0) : "";
        return `${prefix}${quote}[REDACTED]${quote}`;
      },
    );
}
