import {
  Activity,
  ArrowLeft,
  Bot,
  Database,
  FileSearch,
  Gauge,
  Menu,
  MessageSquare,
  Terminal,
  Wrench,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { UserMenu } from "~/components/layout/user-menu";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Drawer } from "~/components/ui/dialog";
import { ThemeToggle } from "~/components/ui/theme-toggle";
import { cn } from "~/lib/cn";

export type ConsoleSectionId = "overview" | "probe" | "metrics";

interface ActiveNavItem {
  readonly id: ConsoleSectionId;
  readonly label: string;
  readonly icon: typeof Activity;
}

interface UpcomingNavItem {
  readonly id: string;
  readonly label: string;
  readonly icon: typeof Bot;
}

const OBSERVABILITY_NAV_ITEMS: ReadonlyArray<ActiveNavItem> = [
  { id: "overview", label: "节点概览", icon: Activity },
  { id: "probe", label: "接口探测", icon: Terminal },
  { id: "metrics", label: "指标观测", icon: Gauge },
];

const UPCOMING_KERNEL_ITEMS: ReadonlyArray<UpcomingNavItem> = [
  { id: "agents", label: "Agents", icon: Bot },
  { id: "sessions", label: "Sessions", icon: MessageSquare },
  { id: "memory", label: "Memory", icon: Database },
  { id: "tools", label: "Tools", icon: Wrench },
  { id: "audit", label: "Audit", icon: FileSearch },
];

export interface ConsoleShellProps {
  readonly activeSection: ConsoleSectionId;
  readonly onSelectSection: (section: ConsoleSectionId) => void;
  readonly title: string;
  readonly subtitle?: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}

function SidebarContent({
  activeSection,
  onSelectSection,
}: {
  readonly activeSection: ConsoleSectionId;
  readonly onSelectSection: (section: ConsoleSectionId) => void;
}) {
  return (
    <div className="flex h-full flex-col justify-between p-3">
      <div className="space-y-6">
        <div className="space-y-1.5">
          <div className="px-2.5 text-[11px] font-[510] tracking-[0.04em] text-text-quaternary">
            节点观测（实时）
          </div>
          <nav aria-label="控制台菜单" className="space-y-0.5">
            {OBSERVABILITY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.id === activeSection;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] font-[510] transition duration-[150ms]",
                    active
                      ? "bg-bg-level-3 text-text-primary shadow-[var(--shadow-low)]"
                      : "text-text-tertiary hover:bg-bg-translucent-hover hover:text-text-primary",
                  )}
                >
                  <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-1.5">
          <div className="px-2.5 text-[11px] font-[510] tracking-[0.04em] text-text-quaternary">
            内核模块
          </div>
          <ul className="space-y-0.5" aria-label="即将接入模块">
            {UPCOMING_KERNEL_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.id}
                  aria-disabled="true"
                  className="flex h-8 items-center justify-between gap-2 rounded-md px-2.5 text-[13px] text-text-quaternary opacity-75"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <Badge variant="neutral" className="h-5 px-1.5 text-[10px]">
                    敬请期待
                  </Badge>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="border-t border-border-translucent pt-3">
        <a
          href="/"
          className="flex h-8 items-center gap-2 rounded-md px-2.5 text-[12px] font-[510] text-text-tertiary transition hover:bg-bg-translucent-hover hover:text-text-primary"
        >
          <ArrowLeft className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span>返回入口首页</span>
        </a>
      </div>
    </div>
  );
}

/** High-density Linear Console shell with fixed desktop sidebar, hairline topbar, and mobile drawer. */
export function ConsoleShell({
  activeSection,
  onSelectSection,
  title,
  subtitle,
  actions,
  children,
}: ConsoleShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSelect = (section: ConsoleSectionId) => {
    onSelectSection(section);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-bg-primary text-text-primary">
      <aside className="hidden w-[240px] shrink-0 flex-col border-r border-border-translucent-strong bg-bg-panel md:flex">
        <div className="flex h-14 items-center justify-between border-b border-border-translucent px-4">
          <a
            href="/"
            className="inline-flex items-center gap-2 text-[14px] font-[590] tracking-[-0.015em] text-text-primary"
          >
            <span>oryxjs</span>
          </a>
          <Badge variant="accent" className="h-5 px-1.5 text-[10px]">
            控制台
          </Badge>
        </div>
        <div className="flex-1 overflow-y-auto">
          <SidebarContent activeSection={activeSection} onSelectSection={handleSelect} />
        </div>
      </aside>

      <Drawer
        open={mobileMenuOpen}
        onOpenChange={setMobileMenuOpen}
        title="oryxjs 控制台"
        side="left"
      >
        <SidebarContent activeSection={activeSection} onSelectSection={handleSelect} />
      </Drawer>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[100] flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border-translucent bg-header-bg px-4 backdrop-blur-[20px] sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="small"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开控制台菜单"
              className="size-8 px-0 md:hidden"
            >
              <Menu className="size-4" strokeWidth={1.5} aria-hidden="true" />
            </Button>
            <div className="min-w-0">
              <h1 className="truncate text-[14px] font-[590] text-text-primary">{title}</h1>
              {subtitle ? (
                <p className="hidden truncate text-[12px] text-text-tertiary sm:block">
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <span className="h-4 w-px bg-border-primary" aria-hidden="true" />
            <UserMenu />
            <ThemeToggle />
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
