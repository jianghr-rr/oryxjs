import { Moon, Sun } from "lucide-react";
import { cn } from "~/lib/cn";
import { useTheme } from "~/lib/theme";
import { Button } from "./button";

export interface ThemeToggleProps {
  readonly className?: string;
}

/** Accessible topbar control switching between Dark and Light themes. */
export function ThemeToggle({ className }: ThemeToggleProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const label = isDark ? "切换为浅色主题" : "切换为深色主题";

  return (
    <Button
      variant="ghost"
      size="small"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={!isDark}
      title={label}
      className={cn("size-8 px-0 text-text-tertiary hover:text-text-primary", className)}
    >
      {isDark ? (
        <Sun className="size-4" strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <Moon className="size-4" strokeWidth={1.5} aria-hidden="true" />
      )}
    </Button>
  );
}
