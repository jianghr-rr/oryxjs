import type { ReactNode } from "react";
import { cn } from "~/lib/cn";
import { Badge, type BadgeVariant } from "./badge";

export interface CodeInlineProps {
  readonly className?: string;
  readonly children: ReactNode;
}

/** Inline monospace token styled after Linear's technical documentation snippets. */
export function CodeInline({ className, children }: CodeInlineProps) {
  return (
    <code
      className={cn(
        "rounded-[0.3em] border border-border-secondary bg-bg-secondary px-[0.35em] py-[0.1em] font-mono text-[0.875em] text-text-primary",
        className,
      )}
    >
      {children}
    </code>
  );
}

export interface CodeBlockProps {
  readonly code: string;
  readonly title?: string;
  readonly status?: string;
  readonly statusVariant?: BadgeVariant;
  readonly className?: string;
}

/** Monospace command/payload panel with optional hairline metadata header. */
export function CodeBlock({
  code,
  title,
  status,
  statusVariant = "neutral",
  className,
}: CodeBlockProps) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-border-primary bg-bg-panel",
        className,
      )}
    >
      {title || status ? (
        <div className="flex h-9 items-center justify-between gap-3 border-b border-border-translucent px-3.5 text-[12px] text-text-tertiary">
          <span className="truncate font-mono">{title ?? ""}</span>
          {status ? <Badge variant={statusVariant}>{status}</Badge> : null}
        </div>
      ) : null}
      <pre className="overflow-x-auto p-3.5 font-mono text-[12px] leading-[1.6] text-text-secondary">
        <code>{code}</code>
      </pre>
    </div>
  );
}
