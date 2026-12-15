import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingShell } from "~/components/layout/landing-shell";
import { Navbar } from "~/components/layout/navbar";
import { ThemeProvider } from "~/lib/theme";
import {
  Badge,
  BentoCard,
  BentoGrid,
  Button,
  CodeBlock,
  CodeInline,
  EmptyState,
  ErrorState,
  Skeleton,
  StatusDot,
  ThemeToggle,
} from "./index";

describe("Linear UI primitives and layout components", () => {
  it("renders Button variants, sizes, disabled, and loading states cleanly", () => {
    const html = renderToStaticMarkup(
      <div>
        <Button variant="invert" size="large">
          Primary CTA
        </Button>
        <Button variant="secondary" size="default">
          Secondary CTA
        </Button>
        <Button variant="primary" size="small" loading>
          Saving
        </Button>
        <Button variant="ghost" size="mini" disabled>
          Disabled
        </Button>
      </div>,
    );

    expect(html).toContain("Primary CTA");
    expect(html).toContain("bg-button-invert");
    expect(html).toContain("bg-bg-translucent");
    expect(html).toContain("bg-brand");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("disabled");
    expect(html).not.toContain("bg-neutral-950");
    expect(html).not.toContain("text-white");
  });

  it("renders Badge, StatusDot, BentoGrid, CodeInline, CodeBlock, and feedback states", () => {
    const html = renderToStaticMarkup(
      <div>
        <Badge variant="accent">Beta</Badge>
        <Badge variant="success">Healthy</Badge>
        <StatusDot status="green" pulse label="Service healthy" />
        <BentoGrid columns={3}>
          <BentoCard
            eyebrow="TELEMETRY"
            title="GET /health"
            description="Liveness check"
            href="/health"
          />
          <BentoCard title="Static card" description="Non-link card" />
        </BentoGrid>
        <CodeInline>pnpm verify</CodeInline>
        <CodeBlock title="GET /api/v1/ping" status="200 OK" statusVariant="success" code="{}" />
        <EmptyState title="No runs yet" description="Trigger an agent run to begin." />
        <ErrorState message="Request timed out" onRetry={() => {}} />
        <Skeleton className="h-4 w-24" />
      </div>,
    );

    expect(html).toContain("bg-accent-tint");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Service healthy"');
    expect(html).toContain("gap-px bg-border-translucent-strong");
    expect(html).toContain('href="/health"');
    expect(html).toContain("pnpm verify");
    expect(html).toContain("GET /api/v1/ping");
    expect(html).toContain("No runs yet");
    expect(html).toContain('role="alert"');
    expect(html).toContain("animate-pulse");
  });

  it("renders ThemeToggle, Navbar, and LandingShell inside ThemeProvider", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <LandingShell>
          <div>Landing content</div>
        </LandingShell>
      </ThemeProvider>,
    );

    expect(html).toContain("切换为浅色主题");
    expect(html).toContain('aria-label="主导航"');
    expect(html).toContain('href="/console"');
    expect(html).toContain('href="/health"');
    expect(html).toContain('href="/info"');
    expect(html).toContain('href="/metrics"');
    expect(html).toContain("Landing content");

    const navHtml = renderToStaticMarkup(
      <ThemeProvider>
        <Navbar />
        <ThemeToggle />
      </ThemeProvider>,
    );
    expect(navHtml).toContain("oryxjs");
    expect(navHtml).toContain('width="20"');
    expect(navHtml).toContain('height="20"');
    expect(navHtml).not.toContain("bg-neutral-950");
  });
});
