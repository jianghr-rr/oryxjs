export const TOOL_CALL_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const CREDENTIAL_PREFIX_RE = /^(?:sk-|gh[pousr]_|bearer|basic)/i;
const SAFE_TOOL_NAME_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

export type ToolBatchRejectReason = "missing_id" | "missing_name" | "duplicate_id";

export type ToolFailureReason =
  | "unauthorized"
  | "invalid_args"
  | "unavailable"
  | "sandbox_denied"
  | "cancelled"
  | "tool_failed";

export type LlmFailureReason =
  | "provider_not_found"
  | "cancelled"
  | "timeout"
  | "rate_limited"
  | "auth_failed"
  | "upstream"
  | "unknown";

export function isValidToolCallId(raw: unknown): raw is string {
  if (typeof raw !== "string") {
    return false;
  }
  if (!TOOL_CALL_ID_RE.test(raw)) {
    return false;
  }
  if (CREDENTIAL_PREFIX_RE.test(raw)) {
    return false;
  }
  return true;
}

export function resolveSafeToolName(
  toolName: string,
  allowedTools: readonly string[],
  isRegistered: boolean,
): string {
  if (isRegistered && allowedTools.includes(toolName) && SAFE_TOOL_NAME_RE.test(toolName)) {
    return toolName;
  }
  return "unknown";
}
