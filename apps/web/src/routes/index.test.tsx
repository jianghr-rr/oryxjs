import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeProvider } from "~/lib/theme";
import { HomePage } from "./index";

describe("HomePage", () => {
  it("renders Linear-styled landing page with all observability and API endpoints preserved", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>,
    );

    expect(html).toContain("oryxjs 运行底座已就绪");
    expect(html).toContain('href="/console"');
    expect(html).toContain("进入控制台");
    expect(html).toContain('href="/health"');
    expect(html).toContain('href="/info"');
    expect(html).toContain('href="/metrics"');
    expect(html).toContain("/api/v1/ping?echo=ok");
    expect(html).toContain("切换为浅色主题");
  });

  it("uses semantic theme tokens without hardcoded single-theme utility classes", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>,
    );

    expect(html).toContain("bg-bg-primary");
    expect(html).toContain("text-text-primary");
    expect(html).not.toContain("bg-neutral-950");
    expect(html).not.toContain("text-neutral-100");
    expect(html).not.toContain("text-white");
  });
});
