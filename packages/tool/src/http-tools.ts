import { SandboxViolationError } from "@oryxjs/core";
import { z } from "zod";
import { defineTool, failure, success } from "./define-tool.js";
import type { WhitelistSandbox } from "./whitelist-sandbox.js";

const url = z.url({ protocol: /^https?$/ });
const headers = z
  .record(
    z
      .string()
      .regex(/^[\w-]+$/)
      .refine(
        (name) =>
          !["host", "content-length", "transfer-encoding", "connection"].includes(
            name.toLowerCase(),
          ),
      ),
    z.string().regex(/^[^\r\n\0]*$/),
  )
  .optional();
interface Request {
  url: string;
  headers?: Record<string, string>;
  body?: string | Record<string, unknown>;
}
async function readBounded(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) return success("");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return success(Buffer.concat(chunks, bytes).toString("utf8"));
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return failure("HTTP response limit exceeded");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function request(sandbox: WhitelistSandbox, input: Request, caller?: AbortSignal) {
  const config = sandbox.config.http;
  const timeout = AbortSignal.timeout(config.timeoutMs);
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
  let target = input.url;
  let fields = new Headers(input.headers);
  const isObject = typeof input.body === "object";
  if (isObject && !fields.has("content-type")) fields.set("content-type", "application/json");
  const body = typeof input.body === "string" ? input.body : JSON.stringify(input.body);
  try {
    for (let hop = 0; ; hop++) {
      signal.throwIfAborted();
      sandbox.enforce({ type: "HTTP_REQUEST", target });
      const response = await fetch(target, {
        method: body === undefined ? "GET" : "POST",
        headers: fields,
        body,
        signal,
        redirect: "manual",
      });
      if (response.ok) return await readBounded(response, config.maxResponseBytes);
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location || ![301, 302, 303, 307, 308].includes(response.status))
        return failure(`HTTP status ${response.status}`);
      const next = new URL(location, target);
      if (body !== undefined || hop >= 5) {
        sandbox.enforce({ type: "HTTP_REQUEST", target: next.href });
        return failure("HTTP redirect refused");
      }
      if (next.origin !== new URL(target).origin) fields = new Headers();
      target = next.href;
    }
  } catch (error) {
    caller?.throwIfAborted();
    if (error instanceof SandboxViolationError) throw error;
    return failure(timeout.aborted ? "HTTP request timed out" : "HTTP request failed");
  }
}
export function createHttpTools(sandbox: WhitelistSandbox) {
  const get = defineTool({
    name: "http_get",
    description: "Fetch text from an approved HTTP or HTTPS URL.",
    parameters: z.strictObject({ url, headers }),
    execute: (input, options) => request(sandbox, input, options?.signal),
  });
  const post = defineTool({
    name: "http_post",
    description: "POST text or a JSON object to an approved URL.",
    parameters: z.strictObject({
      url,
      headers,
      body: z.union([z.string(), z.record(z.string(), z.json())]),
    }),
    execute: (input, options) => request(sandbox, input, options?.signal),
  });
  return [get, post] as const;
}
