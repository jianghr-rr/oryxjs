import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRouteWithContext, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { getThemeInitScript, ThemeProvider } from "~/lib/theme";
import appCss from "~/styles/app.css?url";

const CRITICAL_THEME_CSS =
  'html[data-theme="dark"]{background-color:#08090a;color:#f7f8f8}html[data-theme="light"]{background-color:#ffffff;color:#282a30}';

export interface RouterContext {
  readonly queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "oryxjs — AI Agent 运行时底座" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
    styles: [{ children: CRITICAL_THEME_CSS }],
    scripts: [{ children: getThemeInitScript() }],
  }),
  component: RootComponent,
});

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RootDocument>
          <Outlet />
        </RootDocument>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

function RootDocument({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen bg-bg-primary text-text-primary antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
