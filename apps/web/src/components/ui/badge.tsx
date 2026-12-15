import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "~/lib/cn";

export type BadgeVariant = "neutral" | "accent" | "success" | "warning" | "danger";

const BADGE_VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: "bg-bg-translucent text-text-tertiary border border-border-translucent-strong",
  accent: "bg-accent-tint text-accent-hover backdrop-blur-sm border border-accent/20",
  success: "bg-status-green-tint text-status-green border border-status-green/25",
  warning: "bg-status-yellow-tint text-status-yellow border border-status-yellow/25",
  danger: "bg-status-red-tint text-status-red border border-status-red/25",
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  readonly variant?: BadgeVariant;
  readonly children: ReactNode;
}

/** Compact micro-badge with tabular numeric alignment and semantic theme variants. */
export function Badge({ variant = "neutral", className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-sm px-2 text-[11px] font-[510] tabular-nums",
        BADGE_VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
