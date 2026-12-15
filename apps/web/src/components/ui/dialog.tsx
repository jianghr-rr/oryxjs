import { X } from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
} from "react";
import { cn } from "~/lib/cn";
import { Button } from "./button";

export interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly footer?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}

function useNativeDialogSync(dialogRef: RefObject<HTMLDialogElement | null>, open: boolean): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (open) {
      if (!dialog.open && typeof dialog.showModal === "function") {
        dialog.showModal();
      }
      return;
    }

    if (dialog.open && typeof dialog.close === "function") {
      dialog.close();
    }
  }, [dialogRef, open]);
}

/** Accessible modal dialog built on native HTML <dialog> with zero external dependencies. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  className,
  children,
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useNativeDialogSync(dialogRef, open);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onOpenChange(false);
  };

  const handleMouseDown = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) {
      onOpenChange(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={handleCancel}
      onMouseDown={handleMouseDown}
      className={cn(
        "m-auto w-[calc(100%-2rem)] max-w-2xl rounded-xl border border-border-translucent-strong bg-bg-panel p-0 text-text-primary shadow-[var(--shadow-high)] backdrop:bg-black/65 backdrop:backdrop-blur-[4px]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-4 border-b border-border-translucent px-5 py-4">
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="truncate text-[15px] font-[590] text-text-primary">
            {title}
          </h2>
          {description ? (
            <p id={descriptionId} className="text-[13px] text-text-tertiary">
              {description}
            </p>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="small"
          onClick={() => onOpenChange(false)}
          aria-label="关闭弹窗"
          className="size-8 shrink-0 px-0"
        >
          <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>

      <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>

      {footer ? (
        <div className="flex items-center justify-end gap-2 border-t border-border-translucent px-5 py-3">
          {footer}
        </div>
      ) : null}
    </dialog>
  );
}

export interface DrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly side?: "left" | "right";
  readonly className?: string;
  readonly children: ReactNode;
}

/** Accessible slide-over drawer built on native HTML <dialog> for mobile console navigation. */
export function Drawer({
  open,
  onOpenChange,
  title,
  side = "left",
  className,
  children,
}: DrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useNativeDialogSync(dialogRef, open);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onOpenChange(false);
  };

  const handleMouseDown = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) {
      onOpenChange(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onMouseDown={handleMouseDown}
      className={cn(
        "m-0 h-dvh max-h-dvh w-72 max-w-[85vw] border-border-translucent-strong bg-bg-panel p-0 text-text-primary shadow-[var(--shadow-high)] backdrop:bg-black/65 backdrop:backdrop-blur-[4px]",
        side === "left" ? "mr-auto border-r" : "ml-auto border-l",
        className,
      )}
    >
      <div className="flex h-14 items-center justify-between border-b border-border-translucent px-4">
        <h2 id={titleId} className="text-[14px] font-[590] text-text-primary">
          {title}
        </h2>
        <Button
          variant="ghost"
          size="small"
          onClick={() => onOpenChange(false)}
          aria-label="关闭导航抽屉"
          className="size-8 px-0"
        >
          <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>
      <div className="h-[calc(100dvh-3.5rem)] overflow-y-auto">{children}</div>
    </dialog>
  );
}
