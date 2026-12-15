import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeProvider } from "~/lib/theme";
import { ConsolePage } from "./console";

describe("ConsolePage", () => {
  it("renders observability console shell and honest upcoming module placeholders", () => {
    const queryClient = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ConsolePage />
        </ThemeProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain("节点概览");
    expect(html).toContain("接口探测");
    expect(html).toContain("指标观测");
    expect(html).toContain("刷新数据");
    expect(html).toContain("Agents");
    expect(html).toContain("Sessions");
    expect(html).toContain("Memory");
    expect(html).toContain("Tools");
    expect(html).toContain("Audit");
    expect(html).toContain("敬请期待");
  });

  it("uses semantic theme tokens without hardcoded single-theme utility classes", () => {
    const queryClient = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ConsolePage />
        </ThemeProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain("bg-bg-primary");
    expect(html).toContain("bg-bg-panel");
    expect(html).toContain("text-text-primary");
    expect(html).not.toContain("bg-neutral-950");
    expect(html).not.toContain("text-white");
  });
});
