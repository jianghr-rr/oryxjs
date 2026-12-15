import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "~/lib/cn";

export type ButtonVariant = "invert" | "secondary" | "primary" | "ghost";
export type ButtonSize = "mini" | "small" | "default" | "large";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  invert:
    "bg-button-invert text-button-invert-text border border-button-invert shadow-[var(--shadow-low)] hover:bg-button-invert-hover",
  secondary:
    "bg-bg-translucent text-text-primary backdrop-blur-[4px] shadow-[var(--shadow-secondary-btn)] hover:bg-bg-level-3",
  primary: "bg-brand text-brand-text hover:brightness-110",
  ghost: "bg-transparent text-text-tertiary hover:bg-bg-quaternary hover:text-text-primary",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  mini: "h-6 px-2.5 text-[12px] gap-1",
  small: "h-8 px-3 text-[13px] gap-1.5",
  default: "h-10 px-4 text-[15px] gap-2",
  large: "h-11 px-5 text-[16px] gap-2",
};

export interface ButtonStyleOptions {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly className?: string;
}

/** Generate Linear-styled pill button utility classes for buttons and action links. */
export function buttonVariants({
  variant = "invert",
  size = "default",
  className,
}: ButtonStyleOptions = {}): string {
  return cn(
    "inline-flex items-center justify-center rounded-full font-[510] tracking-[-0.01em] whitespace-nowrap transition duration-[160ms] ease-[var(--ease-out-quad)] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly loading?: boolean;
  readonly children: ReactNode;
}

/** Pill action button supporting invert, secondary glass, primary Indigo, and ghost variants. */
export function Button({
  variant = "invert",
  size = "default",
  loading = false,
  disabled = false,
  type = "button",
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonVariants({ variant, size, className })}
      {...props}
    >
      {loading ? (
        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.5} aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
}
