import type { ReactNode } from "react";
import { cn } from "~/lib/cn";

export interface DataListProps {
  readonly title?: string;
  readonly meta?: ReactNode;
  readonly actions?: ReactNode;
  readonly empty?: ReactNode;
  readonly isEmpty?: boolean;
  readonly className?: string;
  readonly children?: ReactNode;
}

/** High-density hairline container for operational rows and telemetry lists. */
export function DataList({
  title,
  meta,
  actions,
  empty,
  isEmpty = false,
  className,
  children,
}: DataListProps) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-lg border border-border-translucent-strong bg-bg-primary",
        className,
      )}
    >
      {title || meta || actions ? (
        <header className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-border-translucent bg-bg-panel/70 px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {title ? (
              <h3 className="truncate text-[13px] font-[510] text-text-primary">{title}</h3>
            ) : null}
            {meta ? <div className="text-[12px] text-text-tertiary">{meta}</div> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}

      {isEmpty && empty ? (
        <div className="p-4">{empty}</div>
      ) : (
        <div className="divide-y divide-border-translucent">{children}</div>
      )}
    </section>
  );
}

export interface DataListRowProps {
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  readonly href?: string;
  readonly onClick?: () => void;
  readonly className?: string;
}

/** Compact 40px-baseline row supporting static display, anchor navigation, or action click. */
export function DataListRow({
  title,
  subtitle,
  leading,
  trailing,
  href,
  onClick,
  className,
}: DataListRowProps) {
  const interactive = Boolean(href || onClick);
  const rowClasses = cn(
    "flex min-h-10 w-full items-center justify-between gap-4 px-3.5 py-2 text-left text-[13px]",
    interactive
      ? "transition duration-[150ms] hover:bg-bg-level-2 focus-visible:outline-none focus-visible:bg-bg-level-3"
      : "",
    className,
  );

  const inner = (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {leading ? <span className="shrink-0">{leading}</span> : null}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
          <span className="truncate font-[510] text-text-primary">{title}</span>
          {subtitle ? (
            <span className="truncate text-[12px] text-text-tertiary">{subtitle}</span>
          ) : null}
        </div>
      </div>
      {trailing ? (
        <div className="flex shrink-0 items-center gap-3 font-mono text-[12px] text-text-tertiary tabular-nums">
          {trailing}
        </div>
      ) : null}
    </>
  );

  if (href) {
    return (
      <a href={href} className={rowClasses}>
        {inner}
      </a>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={rowClasses}>
        {inner}
      </button>
    );
  }

  return <div className={rowClasses}>{inner}</div>;
}

export interface KeyValueItem {
  readonly label: string;
  readonly value: ReactNode;
  readonly mono?: boolean;
}

export interface KeyValueListProps {
  readonly items: ReadonlyArray<KeyValueItem>;
  readonly title?: string;
  readonly className?: string;
}

/** Hairline key-value metadata table designed for node & request inspection. */
export function KeyValueList({ items, title, className }: KeyValueListProps) {
  return (
    <DataList title={title} className={className}>
      {items.map((item) => (
        <div
          key={item.label}
          className="flex min-h-10 flex-col justify-between gap-1 px-3.5 py-2 sm:flex-row sm:items-center sm:gap-4"
        >
          <span className="shrink-0 text-[12px] text-text-tertiary">{item.label}</span>
          <span
            className={cn(
              "min-w-0 break-all text-[13px] text-text-primary sm:text-right",
              item.mono ? "font-mono tabular-nums" : "",
            )}
          >
            {item.value}
          </span>
        </div>
      ))}
    </DataList>
  );
}
