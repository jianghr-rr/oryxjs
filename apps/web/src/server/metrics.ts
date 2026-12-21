import { getOrCreateMetricsRegistry } from "../../server/http-metrics.mjs";

export const metricsRegistry = getOrCreateMetricsRegistry();

export async function renderMetrics(): Promise<{
  readonly contentType: string;
  readonly body: string;
}> {
  const registry = getOrCreateMetricsRegistry();
  return {
    contentType: registry.contentType,
    body: await registry.metrics(),
  };
}
