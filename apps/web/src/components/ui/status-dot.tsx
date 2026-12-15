import { cn } from "~/lib/cn";

export type StatusColor = "green" | "blue" | "yellow" | "orange" | "red";

const STATUS_DOT_CLASSES: Record<StatusColor, string> = {
  green: "bg-status-green",
  blue: "bg-status-blue",
  yellow: "bg-status-yellow",
  orange: "bg-status-orange",
  red: "bg-status-red",
};

export interface StatusDotProps {
  readonly status?: StatusColor;
  readonly pulse?: boolean;
  readonly label?: string;
  readonly className?: string;
}

/** Semantic status indicator dot (green strictly reserved for healthy/running states). */
export function StatusDot({ status = "green", pulse = false, label, className }: StatusDotProps) {
  const dots = (
    <>
      {pulse ? (
        <span
          className={cn(
            "absolute inline-flex size-full animate-ping rounded-full opacity-60",
            STATUS_DOT_CLASSES[status],
          )}
        />
      ) : null}
      <span
        className={cn("relative inline-flex size-1.5 rounded-full", STATUS_DOT_CLASSES[status])}
      />
    </>
  );

  const wrapperClassName = cn(
    "relative inline-flex size-2 shrink-0 items-center justify-center",
    className,
  );

  if (label) {
    return (
      <span className={wrapperClassName} role="status" aria-label={label}>
        {dots}
      </span>
    );
  }

  return (
    <span className={wrapperClassName} aria-hidden="true">
      {dots}
    </span>
  );
}
