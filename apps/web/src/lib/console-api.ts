import { z } from "zod";

export const HealthSnapshotSchema = z.object({
  status: z.string().min(1),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: z.string().min(1),
});
export type HealthSnapshot = z.infer<typeof HealthSnapshotSchema>;

export const AppInfoSnapshotSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
});
export type AppInfoSnapshot = z.infer<typeof AppInfoSnapshotSchema>;

export const PingDataSchema = z.object({
  pong: z.boolean(),
  echo: z.string().optional(),
});
export type PingData = z.infer<typeof PingDataSchema>;

export const PingApiResponseSchema = z.object({
  code: z.string(),
  message: z.string(),
  data: PingDataSchema,
  timestamp: z.string(),
});
export type PingApiResponse = z.infer<typeof PingApiResponseSchema>;

export interface PrometheusSample {
  readonly rawName: string;
  readonly labels: string;
  readonly value: string;
  readonly rawLine: string;
}

export interface PrometheusMetricFamily {
  readonly name: string;
  readonly type: string;
  readonly help: string;
  readonly samples: ReadonlyArray<PrometheusSample>;
}

export interface PrometheusMetricsSnapshot {
  readonly rawText: string;
  readonly families: ReadonlyArray<PrometheusMetricFamily>;
  readonly sampleCount: number;
  readonly fetchedAt: string;
}

export interface PingProbeRecord {
  readonly id: string;
  readonly echo: string;
  readonly ok: boolean;
  readonly httpStatus: number | null;
  readonly latencyMs: number;
  readonly traceId: string | null;
  readonly timestamp: string;
  readonly payloadText: string;
  readonly errorMessage?: string;
}

export interface FetchOptions {
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}

export interface ProbePingOptions extends FetchOptions {
  readonly echo?: string;
}

/** Format process uptime seconds into a concise Chinese duration string. */
export function formatUptime(uptimeSeconds: number): string {
  const safe = Math.max(0, Math.floor(uptimeSeconds));
  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3_600);
  const minutes = Math.floor((safe % 3_600) / 60);
  const seconds = safe % 60;

  if (days > 0) {
    return `${days} 天 ${hours} 小时`;
  }
  if (hours > 0) {
    return `${hours} 小时 ${minutes} 分钟`;
  }
  if (minutes > 0) {
    return `${minutes} 分 ${seconds} 秒`;
  }
  return `${seconds} 秒`;
}

/** Parse Prometheus exposition text into grouped metric families and samples. */
export function parsePrometheusMetrics(rawText: string): PrometheusMetricFamily[] {
  const helpMap = new Map<string, string>();
  const typeMap = new Map<string, string>();
  const familyOrder: string[] = [];
  const sampleMap = new Map<string, PrometheusSample[]>();

  const ensureFamily = (name: string): PrometheusSample[] => {
    const existing = sampleMap.get(name);
    if (existing) {
      return existing;
    }
    familyOrder.push(name);
    const created: PrometheusSample[] = [];
    sampleMap.set(name, created);
    return created;
  };

  const resolveFamilyName = (metricName: string): string => {
    if (helpMap.has(metricName) || typeMap.has(metricName)) {
      return metricName;
    }
    for (const suffix of ["_bucket", "_sum", "_count"]) {
      if (metricName.endsWith(suffix)) {
        const candidate = metricName.slice(0, -suffix.length);
        if (helpMap.has(candidate) || typeMap.has(candidate)) {
          return candidate;
        }
      }
    }
    return metricName;
  };

  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    if (line.startsWith("# HELP ")) {
      const rest = line.slice("# HELP ".length).trim();
      const firstSpace = rest.search(/\s/);
      if (firstSpace > 0) {
        const name = rest.slice(0, firstSpace);
        const helpText = rest.slice(firstSpace + 1).trim();
        helpMap.set(name, helpText);
        ensureFamily(name);
      }
      continue;
    }

    if (line.startsWith("# TYPE ")) {
      const rest = line.slice("# TYPE ".length).trim();
      const parts = rest.split(/\s+/);
      const name = parts[0];
      const metricType = parts[1];
      if (name && metricType) {
        typeMap.set(name, metricType);
        ensureFamily(name);
      }
      continue;
    }

    if (line.startsWith("#")) {
      continue;
    }

    const match = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^}]*\})?\s+([^\s]+)(?:\s+[^\s]+)?$/.exec(line);
    if (!match) {
      continue;
    }

    const rawName = match[1];
    const labels = match[2] ?? "";
    const value = match[3];
    if (!rawName || !value) {
      continue;
    }

    const familyName = resolveFamilyName(rawName);
    const samples = ensureFamily(familyName);
    samples.push({
      rawName,
      labels,
      value,
      rawLine: line,
    });
  }

  return familyOrder.map((name) => ({
    name,
    type: typeMap.get(name) ?? "untyped",
    help: helpMap.get(name) ?? "暂无指标说明",
    samples: sampleMap.get(name) ?? [],
  }));
}

async function fetchValidatedJson<T>(
  url: string,
  schema: z.ZodType<T>,
  options: FetchOptions = {},
): Promise<T> {
  const fetcher = options.fetchImpl ?? fetch;
  const response = await fetcher(url, {
    method: "GET",
    signal: options.signal,
    headers: { accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error(`${url} 请求失败（HTTP ${response.status}）`);
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new Error(`${url} 返回了无效的 JSON 响应`);
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`${url} 响应结构校验失败`);
  }
  return parsed.data;
}

/** Fetch and validate node liveness snapshot from GET /health. */
export async function fetchHealthSnapshot(options: FetchOptions = {}): Promise<HealthSnapshot> {
  return fetchValidatedJson("/health", HealthSnapshotSchema, options);
}

/** Fetch and validate application metadata from GET /info. */
export async function fetchAppInfoSnapshot(options: FetchOptions = {}): Promise<AppInfoSnapshot> {
  return fetchValidatedJson("/info", AppInfoSnapshotSchema, options);
}

/** Fetch and parse Prometheus metrics exposition from GET /metrics. */
export async function fetchPrometheusMetrics(
  options: FetchOptions = {},
): Promise<PrometheusMetricsSnapshot> {
  const fetcher = options.fetchImpl ?? fetch;
  const response = await fetcher("/metrics", {
    method: "GET",
    signal: options.signal,
    headers: { accept: "text/plain" },
  });

  if (!response.ok) {
    throw new Error(`/metrics 请求失败（HTTP ${response.status}）`);
  }

  const rawText = await response.text();
  const families = parsePrometheusMetrics(rawText);
  const sampleCount = families.reduce((acc, family) => acc + family.samples.length, 0);

  return {
    rawText,
    families,
    sampleCount,
    fetchedAt: new Date().toISOString(),
  };
}

/** Execute a real GET /api/v1/ping probe and capture actual latency, traceId, and payload. */
export async function probeApiPing(options: ProbePingOptions = {}): Promise<PingProbeRecord> {
  const fetcher = options.fetchImpl ?? fetch;
  const trimmedEcho = options.echo?.trim() ?? "";
  const url =
    trimmedEcho.length > 0
      ? `/api/v1/ping?echo=${encodeURIComponent(trimmedEcho)}`
      : "/api/v1/ping";

  const startedAt = performance.now();
  const timestamp = new Date().toISOString();
  const id = `probe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  try {
    const response = await fetcher(url, {
      method: "GET",
      signal: options.signal,
      headers: { accept: "application/json" },
    });

    const latencyMs = Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100);
    const traceId = response.headers.get("x-trace-id");
    const rawBody = await response.text();

    let formattedBody = rawBody;
    let parsedJson: unknown = null;
    try {
      parsedJson = JSON.parse(rawBody) as unknown;
      formattedBody = JSON.stringify(parsedJson, null, 2);
    } catch {
      // Keep raw text when response is not valid JSON.
    }

    if (!response.ok) {
      return {
        id,
        echo: trimmedEcho,
        ok: false,
        httpStatus: response.status,
        latencyMs,
        traceId,
        timestamp,
        payloadText: formattedBody || `HTTP ${response.status}`,
        errorMessage: `接口返回非预期状态码 HTTP ${response.status}`,
      };
    }

    const validated = PingApiResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        id,
        echo: trimmedEcho,
        ok: false,
        httpStatus: response.status,
        latencyMs,
        traceId,
        timestamp,
        payloadText: formattedBody,
        errorMessage: "响应体未通过 PingApiResponse Zod 契约校验",
      };
    }

    return {
      id,
      echo: trimmedEcho,
      ok: true,
      httpStatus: response.status,
      latencyMs,
      traceId,
      timestamp,
      payloadText: formattedBody,
    };
  } catch (error) {
    const latencyMs = Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100);
    const message = error instanceof Error ? error.message : "网络请求失败";
    return {
      id,
      echo: trimmedEcho,
      ok: false,
      httpStatus: null,
      latencyMs,
      traceId: null,
      timestamp,
      payloadText: message,
      errorMessage: message,
    };
  }
}
