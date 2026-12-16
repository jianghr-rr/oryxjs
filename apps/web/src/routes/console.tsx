import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RefreshCw, Search, Send, Trash2 } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { type ConsoleSectionId, ConsoleShell } from "~/components/layout/console-shell";
import {
  AuditLogBlock,
  Badge,
  BentoCard,
  BentoGrid,
  Button,
  DataList,
  DataListRow,
  Dialog,
  EmptyState,
  ErrorState,
  KeyValueList,
  Skeleton,
  StatusDot,
  Tabs,
} from "~/components/ui";
import {
  fetchAppInfoSnapshot,
  fetchHealthSnapshot,
  fetchPrometheusMetrics,
  formatUptime,
  type PingProbeRecord,
  type PrometheusMetricFamily,
  probeApiPing,
} from "~/lib/console-api";
import { requireSession } from "~/lib/require-session";
import { getSession } from "~/server/session";

export const Route = createFileRoute("/console")({
  beforeLoad: async () => {
    const session = await getSession();
    return {
      session: requireSession({ session, redirectTo: "/console" }),
    };
  },
  component: ConsolePage,
});

const SECTION_META: Record<
  ConsoleSectionId,
  { readonly title: string; readonly subtitle: string }
> = {
  overview: {
    title: "节点概览",
    subtitle: "实时观测单机节点存活状态、构建元数据与指标汇总",
  },
  probe: {
    title: "接口探测",
    subtitle: "向 GET /api/v1/ping 发送真实请求并观测延迟与 x-trace-id",
  },
  metrics: {
    title: "指标观测",
    subtitle: "实时解析 GET /metrics 暴露的 Prometheus 指标与原始采样",
  },
};

/** Real node observability console page with zero fabricated kernel data. */
export function ConsolePage() {
  const [activeSection, setActiveSection] = useState<ConsoleSectionId>("overview");
  const [metricsViewMode, setMetricsViewMode] = useState<"structured" | "raw">("structured");
  const [metricQuery, setMetricQuery] = useState("");
  const [selectedMetric, setSelectedMetric] = useState<PrometheusMetricFamily | null>(null);

  const [echoInput, setEchoInput] = useState("ok");
  const [isProbing, setIsProbing] = useState(false);
  const [probeHistory, setProbeHistory] = useState<ReadonlyArray<PingProbeRecord>>([]);

  const healthQuery = useQuery({
    queryKey: ["console", "health"],
    queryFn: ({ signal }) => fetchHealthSnapshot({ signal }),
  });

  const infoQuery = useQuery({
    queryKey: ["console", "info"],
    queryFn: ({ signal }) => fetchAppInfoSnapshot({ signal }),
  });

  const metricsQuery = useQuery({
    queryKey: ["console", "metrics"],
    queryFn: ({ signal }) => fetchPrometheusMetrics({ signal }),
  });

  const isRefreshing = healthQuery.isFetching || infoQuery.isFetching || metricsQuery.isFetching;

  const handleRefreshAll = () => {
    void healthQuery.refetch();
    void infoQuery.refetch();
    void metricsQuery.refetch();
  };

  const handleProbeSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isProbing) {
      return;
    }
    setIsProbing(true);
    try {
      const record = await probeApiPing({ echo: echoInput });
      setProbeHistory((prev) => [record, ...prev].slice(0, 20));
    } finally {
      setIsProbing(false);
    }
  };

  const filteredFamilies = useMemo(() => {
    const families = metricsQuery.data?.families ?? [];
    const normalized = metricQuery.trim().toLowerCase();
    if (!normalized) {
      return families;
    }
    return families.filter(
      (family) =>
        family.name.toLowerCase().includes(normalized) ||
        family.help.toLowerCase().includes(normalized) ||
        family.type.toLowerCase().includes(normalized),
    );
  }, [metricsQuery.data?.families, metricQuery]);

  const latestProbe = probeHistory[0] ?? null;
  const meta = SECTION_META[activeSection];

  let healthCardTitle = "正在检测...";
  if (healthQuery.data) {
    healthCardTitle = healthQuery.data.status.toUpperCase();
  } else if (healthQuery.isError) {
    healthCardTitle = "探测异常";
  }

  let healthCardBadge = <Badge variant="neutral">加载中</Badge>;
  if (healthQuery.data) {
    healthCardBadge = (
      <Badge variant="success">
        <StatusDot status="green" pulse />
        <span>在线</span>
      </Badge>
    );
  } else if (healthQuery.isError) {
    healthCardBadge = <Badge variant="danger">不可达</Badge>;
  }

  let infoCardTitle = "读取中...";
  if (infoQuery.data) {
    infoCardTitle = `${infoQuery.data.name}@${infoQuery.data.version}`;
  } else if (infoQuery.isError) {
    infoCardTitle = "读取异常";
  }

  let metricsCardTitle = "读取中...";
  if (metricsQuery.data) {
    metricsCardTitle = `${metricsQuery.data.families.length} 组指标`;
  } else if (metricsQuery.isError) {
    metricsCardTitle = "采集失败";
  }

  const renderMetricsContent = () => {
    if (metricsQuery.isPending) {
      return (
        <div className="space-y-2 rounded-lg border border-border-translucent-strong bg-bg-primary p-4">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-4/5" />
        </div>
      );
    }
    if (metricsQuery.isError) {
      return null;
    }
    if (metricsViewMode === "raw") {
      return (
        <AuditLogBlock
          title="GET /metrics（Prometheus 原始输出）"
          status={`${metricsQuery.data.sampleCount} 采样`}
          statusVariant="accent"
          filterable
          content={metricsQuery.data.rawText}
        />
      );
    }
    return (
      <DataList
        title="Prometheus 指标家族"
        meta={<span className="font-mono tabular-nums">显示 {filteredFamilies.length} 组</span>}
        isEmpty={filteredFamilies.length === 0}
        empty={
          <EmptyState
            title="没有匹配的指标"
            description="尝试清空搜索关键词，或点击右上角「刷新数据」重新拉取 /metrics。"
          />
        }
      >
        {filteredFamilies.map((family) => {
          const firstSample = family.samples[0];
          return (
            <DataListRow
              key={family.name}
              title={family.name}
              subtitle={family.help}
              trailing={
                <>
                  <Badge variant="neutral">{family.type}</Badge>
                  <span>{firstSample ? firstSample.value : "—"}</span>
                </>
              }
              onClick={() => setSelectedMetric(family)}
            />
          );
        })}
      </DataList>
    );
  };

  const refreshAction = (
    <Button
      variant="secondary"
      size="small"
      loading={isRefreshing}
      onClick={handleRefreshAll}
      aria-label="刷新节点观测数据"
    >
      {!isRefreshing ? (
        <RefreshCw className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
      ) : null}
      <span>刷新数据</span>
    </Button>
  );

  return (
    <ConsoleShell
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      title={meta.title}
      subtitle={meta.subtitle}
      actions={refreshAction}
    >
      {activeSection === "overview" ? (
        <div className="space-y-6">
          {healthQuery.isError ? (
            <ErrorState
              title="健康状态拉取失败"
              message={healthQuery.error.message}
              onRetry={() => void healthQuery.refetch()}
            />
          ) : null}

          {infoQuery.isError ? (
            <ErrorState
              title="版本元数据拉取失败"
              message={infoQuery.error.message}
              onRetry={() => void infoQuery.refetch()}
            />
          ) : null}

          <BentoGrid columns={3}>
            <BentoCard
              eyebrow="存活状态 · GET /health"
              title={healthCardTitle}
              description={
                healthQuery.data
                  ? `进程已持续运行 ${formatUptime(healthQuery.data.uptimeSeconds)}。`
                  : "等待 /health 端点返回真实存活信号。"
              }
              badge={healthCardBadge}
              footer={
                healthQuery.isPending ? (
                  <Skeleton className="h-4 w-36" />
                ) : (
                  <div className="font-mono text-[11px] text-text-quaternary tabular-nums">
                    {healthQuery.data?.timestamp ?? "暂无时间戳"}
                  </div>
                )
              }
            />

            <BentoCard
              eyebrow="版本信息 · GET /info"
              title={infoCardTitle}
              description="当前正在服务的单机应用名称与构建版本标识。"
              badge={<Badge variant="accent">单机内核</Badge>}
              footer={
                infoQuery.isPending ? (
                  <Skeleton className="h-4 w-28" />
                ) : (
                  <div className="font-mono text-[11px] text-text-quaternary">
                    @oryxjs/web · TanStack Start
                  </div>
                )
              }
            />

            <BentoCard
              eyebrow="指标采样本 · GET /metrics"
              title={metricsCardTitle}
              description={
                metricsQuery.data
                  ? `共采集到 ${metricsQuery.data.sampleCount} 条 Prometheus 采样行。`
                  : "从 /metrics 实时解析当前进程暴露指标。"
              }
              footer={
                <Button
                  variant="ghost"
                  size="mini"
                  onClick={() => setActiveSection("metrics")}
                  className="px-0 text-text-secondary hover:bg-transparent hover:text-text-primary"
                >
                  查看全部指标 →
                </Button>
              }
            />
          </BentoGrid>

          <div className="grid gap-6 lg:grid-cols-2">
            <KeyValueList
              title="实时节点字段明细"
              items={[
                {
                  label: "健康状态",
                  value:
                    healthQuery.data?.status ?? (healthQuery.isError ? "获取失败" : "加载中..."),
                  mono: true,
                },
                {
                  label: "进程运行时长",
                  value: healthQuery.data ? formatUptime(healthQuery.data.uptimeSeconds) : "—",
                  mono: true,
                },
                {
                  label: "最近采样时间 (UTC)",
                  value: healthQuery.data?.timestamp ?? "—",
                  mono: true,
                },
                {
                  label: "应用名称 / 版本",
                  value: infoQuery.data
                    ? `${infoQuery.data.name} (${infoQuery.data.version})`
                    : "—",
                  mono: true,
                },
                {
                  label: "未接入模块说明",
                  value:
                    "Agents / Sessions / Memory / Tools / Audit 随内核实现后接入，本页不展示伪造数据",
                },
              ]}
            />

            <DataList title="控制台快捷入口">
              <DataListRow
                title="交互式接口探测（GET /api/v1/ping）"
                subtitle="自定义 echo 参数，实时观测往返延迟、响应信封与 x-trace-id"
                trailing="打开 →"
                onClick={() => setActiveSection("probe")}
              />
              <DataListRow
                title="Prometheus 指标检视（GET /metrics）"
                subtitle="支持按指标名/说明过滤，点击行可通过弹窗查看完整样本"
                trailing="打开 →"
                onClick={() => setActiveSection("metrics")}
              />
              <DataListRow
                title="直连 /health 原始 JSON"
                subtitle="在新标签页或当前窗口查看原始健康探针输出"
                trailing="/health"
                href="/health"
              />
            </DataList>
          </div>
        </div>
      ) : null}

      {activeSection === "probe" ? (
        <div className="space-y-6">
          <section className="rounded-lg border border-border-translucent-strong bg-bg-panel p-4 sm:p-5">
            <form
              onSubmit={(event) => void handleProbeSubmit(event)}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1 space-y-1.5">
                <label
                  htmlFor="ping-echo-input"
                  className="block text-[12px] font-[510] text-text-secondary"
                >
                  echo 查询参数（可选，最多 64 字符）
                </label>
                <input
                  id="ping-echo-input"
                  type="text"
                  maxLength={64}
                  value={echoInput}
                  onChange={(event) => setEchoInput(event.target.value)}
                  placeholder="例如：ok 或 phase2"
                  className="h-9 w-full rounded-md border border-border-primary bg-bg-level-2 px-3 font-mono text-[13px] text-text-primary placeholder:text-text-quaternary focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2">
                <Button type="submit" variant="invert" size="small" loading={isProbing}>
                  {!isProbing ? (
                    <Send className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  ) : null}
                  <span>发送探测请求</span>
                </Button>
                {probeHistory.length > 0 ? (
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => setProbeHistory([])}
                    aria-label="清空探测历史"
                  >
                    <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>清空</span>
                  </Button>
                ) : null}
              </div>
            </form>
          </section>

          {latestProbe ? (
            <div className="space-y-4">
              {!latestProbe.ok && latestProbe.errorMessage ? (
                <ErrorState title="探测请求异常" message={latestProbe.errorMessage} />
              ) : null}

              <AuditLogBlock
                title={`最近探测：GET /api/v1/ping${latestProbe.echo ? `?echo=${latestProbe.echo}` : ""}`}
                status={
                  latestProbe.httpStatus !== null
                    ? `HTTP ${latestProbe.httpStatus} · ${latestProbe.latencyMs} ms`
                    : `网络异常 · ${latestProbe.latencyMs} ms`
                }
                statusVariant={latestProbe.ok ? "success" : "danger"}
                content={latestProbe.payloadText}
              />

              <DataList
                title="探测历史记录（真实请求）"
                meta={<span className="font-mono tabular-nums">{probeHistory.length} 条</span>}
              >
                {probeHistory.map((item) => (
                  <DataListRow
                    key={item.id}
                    leading={<StatusDot status={item.ok ? "green" : "red"} />}
                    title={`GET /api/v1/ping${item.echo ? `?echo=${item.echo}` : ""}`}
                    subtitle={`traceId: ${item.traceId ?? "未返回"}`}
                    trailing={
                      <>
                        <span>{item.latencyMs} ms</span>
                        <span>{item.httpStatus !== null ? `HTTP ${item.httpStatus}` : "ERR"}</span>
                      </>
                    }
                  />
                ))}
              </DataList>
            </div>
          ) : (
            <EmptyState
              title="尚未发起接口探测"
              description="点击上方「发送探测请求」，控制台将向 GET /api/v1/ping 发起真实请求并展示实测耗时、x-trace-id 与返回信封。"
            />
          )}
        </div>
      ) : null}

      {activeSection === "metrics" ? (
        <div className="space-y-5">
          {metricsQuery.isError ? (
            <ErrorState
              title="Prometheus 指标拉取失败"
              message={metricsQuery.error.message}
              onRetry={() => void metricsQuery.refetch()}
            />
          ) : null}

          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <Tabs
              ariaLabel="指标查看模式"
              value={metricsViewMode}
              onValueChange={setMetricsViewMode}
              items={[
                {
                  value: "structured",
                  label: "结构化指标",
                  count: metricsQuery.data?.families.length ?? 0,
                },
                { value: "raw", label: "原始文本" },
              ]}
            />

            {metricsViewMode === "structured" ? (
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 size-3.5 text-text-quaternary"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={metricQuery}
                  onChange={(event) => setMetricQuery(event.target.value)}
                  placeholder="搜索指标名称或描述..."
                  aria-label="搜索指标"
                  className="h-8 w-full rounded-md border border-border-primary bg-bg-level-2 pr-3 pl-8 text-[12px] text-text-primary placeholder:text-text-quaternary focus:border-accent focus:outline-none sm:w-64"
                />
              </div>
            ) : null}
          </div>

          {renderMetricsContent()}

          <Dialog
            open={selectedMetric !== null}
            onOpenChange={(open) => {
              if (!open) {
                setSelectedMetric(null);
              }
            }}
            title={selectedMetric?.name ?? "指标详情"}
            description={selectedMetric?.help}
            footer={
              <Button variant="secondary" size="small" onClick={() => setSelectedMetric(null)}>
                关闭
              </Button>
            }
          >
            {selectedMetric ? (
              <div className="space-y-4">
                <KeyValueList
                  items={[
                    { label: "指标名称", value: selectedMetric.name, mono: true },
                    { label: "指标类型", value: selectedMetric.type, mono: true },
                    { label: "采样行数", value: String(selectedMetric.samples.length), mono: true },
                  ]}
                />
                <AuditLogBlock
                  title="采样明细"
                  content={selectedMetric.samples.map((sample) => sample.rawLine).join("\n")}
                />
              </div>
            ) : null}
          </Dialog>
        </div>
      ) : null}
    </ConsoleShell>
  );
}
