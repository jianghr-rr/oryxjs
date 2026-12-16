import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeProvider } from "~/lib/theme";
import { UserMenu } from "./user-menu";

describe("UserMenu", () => {
  it("renders a skeleton placeholder while session state is pending", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <UserMenu sessionOverride={{ data: null, isPending: true }} />
      </ThemeProvider>,
    );

    expect(html).toContain("animate-pulse");
    expect(html).not.toContain("/login");
    expect(html).not.toContain("退出登录");
  });

  it("renders a sign-in link to /login when signed out", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <UserMenu sessionOverride={{ data: null, isPending: false }} />
      </ThemeProvider>,
    );

    expect(html).toContain('href="/login"');
    expect(html).toContain("登录");
    expect(html).not.toContain("bg-neutral-950");
    expect(html).not.toContain("text-white");
  });

  it("renders user identity and sign-out button when signed in", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <UserMenu
          sessionOverride={{
            isPending: false,
            data: {
              user: {
                id: "u_1",
                name: "Ada Lovelace",
                email: "ada@example.com",
              },
            },
          }}
        />
      </ThemeProvider>,
    );

    expect(html).toContain("Ada Lovelace");
    expect(html).toContain("退出登录");
    expect(html).toContain("bg-bg-panel");
    expect(html).not.toContain("bg-neutral-950");
    expect(html).not.toContain("text-white");
  });
});
