import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeProvider } from "~/lib/theme";
import { LoginView } from "./login";

describe("LoginView", () => {
  it("renders GitHub OAuth CTA, Magic Link form, and semantic dual-theme tokens", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <LoginView callbackURL="/console" />
      </ThemeProvider>,
    );

    expect(html).toContain("登录 oryxjs 控制台");
    expect(html).toContain("使用 GitHub 登录");
    expect(html).toContain("发送邮箱登录链接");
    expect(html).toContain("/console");
    expect(html).toContain("bg-bg-primary");
    expect(html).toContain("bg-bg-panel");
    expect(html).not.toContain("bg-neutral-950");
    expect(html).not.toContain("text-white");
  });

  it("renders sent and forbidden states explicitly", () => {
    const sentHtml = renderToStaticMarkup(
      <ThemeProvider>
        <LoginView callbackURL="/console" initialMagicStatus="sent" />
      </ThemeProvider>,
    );
    expect(sentHtml).toContain("登录链接已发送");

    const forbiddenHtml = renderToStaticMarkup(
      <ThemeProvider>
        <LoginView
          callbackURL="/console"
          initialMagicStatus="forbidden"
          initialErrorMessage="该邮箱未在允许登录的白名单中"
        />
      </ThemeProvider>,
    );
    expect(forbiddenHtml).toContain("该邮箱未在允许登录的白名单中");
    expect(forbiddenHtml).toContain('role="alert"');
  });
});
