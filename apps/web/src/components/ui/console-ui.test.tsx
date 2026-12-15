import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsoleShell } from "~/components/layout/console-shell";
import { ThemeProvider } from "~/lib/theme";
import { AuditLogBlock, DataList, DataListRow, Dialog, Drawer, KeyValueList, Tabs } from "./index";

describe("Phase 2 Console UI primitives and ConsoleShell", () => {
  it("renders DataList, DataListRow, KeyValueList, and Tabs with semantic classes", () => {
    const html = renderToStaticMarkup(
      <div>
        <DataList title="端点快照">
          <DataListRow title="GET /health" subtitle="存活探针" trailing="200 OK" href="/health" />
          <DataListRow title="GET /info" subtitle="应用版本" trailing="0.1.0" onClick={() => {}} />
        </DataList>
        <KeyValueList
          title="节点属性"
          items={[
            { label: "应用名称", value: "oryxjs", mono: true },
            { label: "运行模式", value: "单机模式" },
          ]}
        />
        <Tabs
          ariaLabel="指标视图"
          value="structured"
          onValueChange={() => {}}
          items={[
            { value: "structured", label: "结构化指标", count: 12 },
            { value: "raw", label: "原始文本" },
          ]}
        />
      </div>,
    );

    expect(html).toContain("端点快照");
    expect(html).toContain('href="/health"');
    expect(html).toContain("应用名称");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("结构化指标");
    expect(html).not.toContain("bg-neutral-950");
    expect(html).not.toContain("text-white");
  });

  it("renders AuditLogBlock, Dialog, and Drawer safely on SSR", () => {
    const html = renderToStaticMarkup(
      <div>
        <AuditLogBlock
          title="GET /api/v1/ping"
          status="200 OK"
          statusVariant="success"
          filterable
          content={'{\n  "code": "OK",\n  "pong": true\n}'}
        />
        <Dialog open={false} onOpenChange={() => {}} title="指标详情" description="HELP info">
          <div>Dialog body</div>
        </Dialog>
        <Drawer open={false} onOpenChange={() => {}} title="控制台导航">
          <div>Drawer body</div>
        </Drawer>
      </div>,
    );

    expect(html).toContain("4/4 行");
    expect(html).toContain('aria-label="过滤日志内容"');
    expect(html).toContain("<dialog");
    expect(html).toContain('aria-label="关闭弹窗"');
    expect(html).toContain('aria-label="关闭导航抽屉"');
  });

  it("renders ConsoleShell with observability nav and honest upcoming placeholders", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <ConsoleShell activeSection="overview" onSelectSection={() => {}} title="节点概览">
          <div>Console content</div>
        </ConsoleShell>
      </ThemeProvider>,
    );

    expect(html).toContain("节点概览");
    expect(html).toContain("接口探测");
    expect(html).toContain("指标观测");
    expect(html).toContain("Agents");
    expect(html).toContain("Sessions");
    expect(html).toContain("Memory");
    expect(html).toContain("Tools");
    expect(html).toContain("Audit");
    expect(html).toContain("敬请期待");
    expect(html).toContain('aria-label="打开控制台菜单"');
    expect(html).toContain("切换为浅色主题");
    expect(html).not.toContain("bg-neutral-950");
  });
});
