import { createFileRoute } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { LandingShell } from "~/components/layout/landing-shell";
import {
  Badge,
  BentoCard,
  BentoGrid,
  buttonVariants,
  CodeBlock,
  CodeInline,
  StatusDot,
} from "~/components/ui";

const PROBE_COMMANDS = [
  "curl -fsS http://127.0.0.1:3000/health",
  'curl -fsS "http://127.0.0.1:3000/api/v1/ping?echo=ok"',
].join("\n");

const PING_RESPONSE_SAMPLE = `{
  "code": "OK",
  "message": "OK",
  "data": { "pong": true, "echo": "ok" },
  "timestamp": "2026-12-15T00:00:00.000Z"
}`;

export const Route = createFileRoute("/")({
  component: HomePage,
});

/** Linear 风格入口首页：展示 oryxjs 单机运行时状态与观测端点。 */
export function HomePage() {
  return (
    <LandingShell>
      <section aria-labelledby="hero-heading" className="max-w-4xl">
        <div className="inline-flex h-7 items-center gap-2.5 rounded-full border border-border-primary bg-bg-panel px-3 text-[12px] font-[510] text-text-secondary">
          <StatusDot status="green" pulse />
          <span className="font-mono tabular-nums">oryxjs 运行底座已就绪</span>
          <Badge variant="accent" className="h-4 rounded-sm px-1.5 text-[10px]">
            单机模式
          </Badge>
        </div>

        <h1
          id="hero-heading"
          className="mt-6 text-[34px] leading-[1.16] font-[590] tracking-[-0.02em] text-text-primary sm:text-[46px] lg:text-[54px]"
        >
          TypeScript 原生 AI Agent 运行时底座。{" "}
          <span className="text-text-tertiary">支持私有部署、全链路可审计，一切执行尽在掌控。</span>
        </h1>

        <p className="mt-5 max-w-2xl text-[15px] leading-[1.65] text-text-tertiary sm:text-[17px]">
          自研统一 ReAct 推理循环、Zod 强校验工具沙箱与本地持久化状态，基于{" "}
          <CodeInline>Node.js &gt;= 22.13</CodeInline> 构建。可直接查看当前节点的运行健康与 API
          响应契约。
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <a href="/console" className={buttonVariants({ variant: "invert", size: "default" })}>
            <span>进入控制台</span>
            <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden="true" />
          </a>
          <a href="/health" className={buttonVariants({ variant: "secondary", size: "default" })}>
            查看健康状态
          </a>
          <a
            href="/api/v1/ping?echo=ok"
            className={buttonVariants({ variant: "ghost", size: "default" })}
          >
            测试 API 探活
          </a>
        </div>
      </section>

      <section aria-labelledby="telemetry-heading" className="mt-20 sm:mt-28">
        <p className="font-mono text-[11px] tracking-[0.06em] text-text-quaternary">
          可观测性与运行状态
        </p>
        <h2
          id="telemetry-heading"
          className="mt-3 max-w-3xl text-[26px] leading-[1.18] font-[590] tracking-[-0.02em] text-text-primary sm:text-[34px]"
        >
          开箱即用的运行观测。{" "}
          <span className="text-text-tertiary">
            直接检查服务存活、版本元数据与 Prometheus 指标。
          </span>
        </h2>

        <BentoGrid columns={3} className="mt-8">
          <BentoCard
            eyebrow="存活探针"
            title="GET /health"
            description="返回进程运行时长、健康状态与 UTC 时间戳，用于容器与反向代理健康检查。"
            href="/health"
            footer={
              <div className="flex items-center gap-2 font-mono text-[11px] text-text-quaternary tabular-nums">
                <StatusDot status="green" />
                <span>200 OK · JSON</span>
              </div>
            }
          />
          <BentoCard
            eyebrow="版本元数据"
            title="GET /info"
            description="返回应用标识与当前构建版本号，便于部署后快速核验线上版本。"
            href="/info"
            footer={
              <div className="font-mono text-[11px] text-text-quaternary tabular-nums">
                AppInfo · JSON
              </div>
            }
          />
          <BentoCard
            eyebrow="监控指标"
            title="GET /metrics"
            description="暴露 Prometheus 格式指标与进程观测数据，供本机回环采集。"
            href="/metrics"
            footer={
              <div className="font-mono text-[11px] text-text-quaternary tabular-nums">
                Prometheus · text/plain
              </div>
            }
          />
        </BentoGrid>
      </section>

      <section aria-labelledby="verify-heading" className="mt-20 sm:mt-24">
        <p className="font-mono text-[11px] tracking-[0.06em] text-text-quaternary">接口契约验证</p>
        <h2
          id="verify-heading"
          className="mt-3 max-w-3xl text-[24px] leading-[1.2] font-[590] tracking-[-0.02em] text-text-primary sm:text-[30px]"
        >
          本地端点冒烟基线。{" "}
          <span className="text-text-tertiary">
            所有 API 路由默认启用 Zod 入参校验与全链路 traceId 透传。
          </span>
        </h2>

        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <CodeBlock title="本地探活命令" status="Shell" code={PROBE_COMMANDS} />
          <CodeBlock
            title="GET /api/v1/ping?echo=ok"
            status="200 OK"
            statusVariant="success"
            code={PING_RESPONSE_SAMPLE}
          />
        </div>
      </section>
    </LandingShell>
  );
}
