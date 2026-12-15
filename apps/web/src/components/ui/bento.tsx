import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "~/lib/cn";

export interface BentoGridProps {
  readonly columns?: 2 | 3;
  readonly className?: string;
  readonly children: ReactNode;
}

/** Hairline Bento grid using 1px gap over a translucent strong border canvas. */
export function BentoGrid({ columns = 3, className, children }: BentoGridProps) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-border-translucent-strong",
        className,
      )}
    >
      <div
        className={cn(
          "grid gap-px bg-border-translucent-strong",
          columns === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3",
        )}
      >
        {children}
      </div>
    </div>
  );
}

export interface BentoCardProps {
  readonly title: string;
  readonly description: string;
  readonly href?: string;
  readonly eyebrow?: string;
  readonly footer?: ReactNode;
  readonly badge?: ReactNode;
  readonly className?: string;
}

/** Single Bento surface cell with subtle elevation on hover and circular hairline arrow cue. */
export function BentoCard({
  title,
  description,
  href,
  eyebrow,
  footer,
  badge,
  className,
}: BentoCardProps) {
  const content = (
    <>
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            {eyebrow ? (
              <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-text-quaternary">
                {eyebrow}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-mono text-[14px] font-[510] tracking-[-0.01em] text-text-primary">
                {title}
              </h3>
              {badge}
            </div>
          </div>
          {href ? (
            <span
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-border-primary text-text-tertiary transition duration-[160ms] group-hover:border-border-secondary group-hover:bg-bg-quaternary group-hover:text-text-primary"
              aria-hidden="true"
            >
              <ArrowRight
                className="size-3.5 transition-transform duration-[160ms] group-hover:translate-x-0.5"
                strokeWidth={1.5}
              />
            </span>
          ) : null}
        </div>
        <p className="mt-3 text-[14px] leading-[1.55] text-text-tertiary">{description}</p>
      </div>
      {footer ? <div className="mt-6 pt-1">{footer}</div> : null}
    </>
  );

  const baseClassName = cn(
    "group flex flex-col justify-between bg-bg-primary p-6 sm:p-7 transition duration-[160ms] hover:bg-bg-level-2",
    className,
  );

  if (href) {
    return (
      <a href={href} className={baseClassName}>
        {content}
      </a>
    );
  }

  return <div className={baseClassName}>{content}</div>;
}
