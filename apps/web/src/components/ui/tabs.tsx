import { type KeyboardEvent, useRef } from "react";
import { cn } from "~/lib/cn";

export interface TabItem<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly count?: number;
}

export interface TabsProps<T extends string = string> {
  readonly items: ReadonlyArray<TabItem<T>>;
  readonly value: T;
  readonly onValueChange: (next: T) => void;
  readonly ariaLabel: string;
  readonly className?: string;
}

/** Accessible segmented tab bar supporting Left/Right/Home/End keyboard navigation. */
export function Tabs<T extends string = string>({
  items,
  value,
  onValueChange,
  ariaLabel,
  className,
}: TabsProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (items.length === 0) {
      return;
    }

    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % items.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + items.length) % items.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    }

    if (nextIndex === null) {
      return;
    }

    const nextItem = items[nextIndex];
    if (!nextItem) {
      return;
    }

    event.preventDefault();
    onValueChange(nextItem.value);
    buttonRefs.current[nextIndex]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-translucent-strong bg-bg-panel p-1",
        className,
      )}
    >
      {items.map((item, index) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(element) => {
              buttonRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(item.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-[510] transition duration-[150ms]",
              selected
                ? "bg-bg-level-3 text-text-primary shadow-[var(--shadow-low)]"
                : "text-text-tertiary hover:bg-bg-translucent-hover hover:text-text-secondary",
            )}
          >
            <span>{item.label}</span>
            {item.count !== undefined ? (
              <span className="font-mono text-[11px] text-text-quaternary tabular-nums">
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
