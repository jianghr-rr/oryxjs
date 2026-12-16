import { UserMenu } from "~/components/layout/user-menu";
import { Badge } from "~/components/ui/badge";
import { ThemeToggle } from "~/components/ui/theme-toggle";

const NAV_LINKS = [
  { href: "/console", label: "控制台" },
  { href: "/health", label: "健康检查" },
  { href: "/info", label: "运行信息" },
  { href: "/metrics", label: "监控指标" },
] as const;

/** Fixed glassmorphic navigation bar shared across Linear-styled landing views. */
export function Navbar() {
  return (
    <header className="fixed inset-x-0 top-0 z-[100] h-16 border-b border-border-translucent-strong bg-header-bg backdrop-blur-[20px] sm:h-[72px]">
      <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-11">
        <a
          href="/"
          className="inline-flex items-center gap-2.5 text-[15px] font-[590] tracking-[-0.015em] text-text-primary transition hover:opacity-85"
        >
          <svg
            width={20}
            height={20}
            viewBox="0 0 20 20"
            fill="none"
            className="size-5 shrink-0 text-text-primary"
            aria-hidden="true"
          >
            <rect
              x="2.25"
              y="2.25"
              width="15.5"
              height="15.5"
              rx="4.25"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M6.5 13.5L13.5 6.5M8.5 6.5H13.5V11.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>oryxjs</span>
          <Badge variant="neutral" className="hidden sm:inline-flex">
            单机内核
          </Badge>
        </a>

        <nav aria-label="主导航" className="flex items-center gap-1">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={
                item.href === "/console"
                  ? "inline-flex h-8 items-center rounded-full px-3 text-[13px] font-[510] text-text-tertiary transition duration-[160ms] hover:bg-bg-translucent-hover hover:text-text-primary"
                  : "hidden h-8 items-center rounded-full px-3 text-[13px] font-[510] text-text-tertiary transition duration-[160ms] hover:bg-bg-translucent-hover hover:text-text-primary sm:inline-flex"
              }
            >
              {item.label}
            </a>
          ))}
          <span className="mx-1 h-4 w-px bg-border-primary" aria-hidden="true" />
          <UserMenu />
          <ThemeToggle />
        </nav>
      </div>
    </header>
  );
}
