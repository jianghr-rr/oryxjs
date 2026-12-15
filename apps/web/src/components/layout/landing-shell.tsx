import type { ReactNode } from "react";
import { Navbar } from "./navbar";

export interface LandingShellProps {
  readonly children: ReactNode;
}

/** Linear-inspired landing density shell with fixed glassmorphic header and hairline footer. */
export function LandingShell({ children }: LandingShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-bg-primary text-text-primary">
      <Navbar />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pt-28 pb-24 sm:px-6 sm:pt-32 lg:px-11">
        {children}
      </main>
      <footer className="border-t border-border-translucent px-4 py-10 sm:px-6 lg:px-11">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 text-[13px] text-text-quaternary">
          <div className="flex items-center gap-2.5">
            <span className="font-[510] text-text-secondary">oryxjs</span>
            <span>·</span>
            <span>单机可私有部署的 TypeScript AI Agent 运行时底座</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="/console" className="transition hover:text-text-secondary">
              控制台
            </a>
            <a href="/health" className="transition hover:text-text-secondary">
              健康检查
            </a>
            <a href="/info" className="transition hover:text-text-secondary">
              运行信息
            </a>
            <a href="/metrics" className="transition hover:text-text-secondary">
              监控指标
            </a>
            <a href="/api/v1/ping?echo=ok" className="transition hover:text-text-secondary">
              API 探活
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
