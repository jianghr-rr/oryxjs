import { AlertCircle, Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "~/lib/cn";
import { Button } from "./button";

export interface EmptyStateProps {
  readonly title: string;
  readonly description: string;
  readonly icon?: ReactNode;
  readonly action?: ReactNode;
  readonly className?: string;
}

/** Hairline-framed empty state container with optional icon and primary CTA. */
export function EmptyState({ title, description, icon, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-border-translucent-strong bg-bg-panel/60 px-6 py-10 text-center",
        className,
      )}
    >
      <div className="inline-flex size-9 items-center justify-center rounded-full border border-border-primary bg-bg-primary text-text-tertiary">
        {icon ?? <Inbox className="size-4" strokeWidth={1.5} aria-hidden="true" />}
      </div>
      <h3 className="mt-4 text-[14px] font-[510] text-text-primary">{title}</h3>
      <p className="mt-1.5 max-w-md text-[13px] leading-[1.55] text-text-tertiary">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export interface ErrorStateProps {
  readonly title?: string;
  readonly message: string;
  readonly onRetry?: () => void;
  readonly retryLabel?: string;
  readonly className?: string;
}

/** Safe semantic error banner without exposing raw stack traces or sensitive fields. */
export function ErrorState({
  title = "页面加载失败",
  message,
  onRetry,
  retryLabel = "重试",
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-status-red/30 bg-status-red-tint/40 p-4 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <AlertCircle
          className="mt-0.5 size-4 shrink-0 text-status-red"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <div className="space-y-1">
          <p className="text-[13px] font-[510] text-text-primary">{title}</p>
          <p className="text-[13px] text-text-secondary">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <Button variant="secondary" size="small" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

export interface SkeletonProps {
  readonly className?: string;
}

/** Muted elevation placeholder block for loading states. */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-bg-level-3", className)} />
  );
}
