import {
  type ApiResponse,
  createSuccessResponse,
  getTraceId,
  mapErrorToApiResponse,
  resolveTraceId,
  runWithRequestContext,
} from "@oryxjs/core";
import { webLogger } from "./logger";

export function jsonResponse(body: unknown, status = 200, headers?: HeadersInit): Response {
  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("content-type")) {
    mergedHeaders.set("content-type", "application/json; charset=utf-8");
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: mergedHeaders,
  });
}

export async function withApiHandler<T>(
  request: Request,
  handler: () => Promise<T> | T,
): Promise<Response> {
  const outerTraceId = getTraceId();
  const traceId = outerTraceId ?? resolveTraceId(request.headers);

  const execute = async () => {
    try {
      const data = await handler();
      const payload: ApiResponse<T> = createSuccessResponse(data);
      return jsonResponse(payload, 200, { "x-trace-id": traceId });
    } catch (error) {
      const mapped = mapErrorToApiResponse(error);
      const logPayload = {
        module: "api",
        event: "api_error",
        status: mapped.status,
        code: mapped.body.code,
      };
      if (mapped.status >= 500) {
        webLogger.error(logPayload, mapped.body.message);
      } else {
        webLogger.warn(logPayload, mapped.body.message);
      }
      return jsonResponse(mapped.body, mapped.status, { "x-trace-id": traceId });
    }
  };

  return outerTraceId ? execute() : runWithRequestContext({ traceId }, execute);
}
