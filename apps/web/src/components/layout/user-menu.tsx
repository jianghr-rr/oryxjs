import { useRouter } from "@tanstack/react-router";
import { LogIn, LogOut, User as UserIcon } from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/feedback";
import { signOut, useSession } from "~/lib/auth-client";

export interface UserMenuSessionState {
  readonly data: {
    readonly user: {
      readonly id?: string;
      readonly name?: string | null;
      readonly email?: string | null;
    };
  } | null;
  readonly isPending: boolean;
}

export interface UserMenuProps {
  /** Optional session override for isolated SSR and unit tests. */
  readonly sessionOverride?: UserMenuSessionState;
  readonly onSignOut?: () => Promise<void>;
}

/**
 * Auth status control shared by Navbar and ConsoleShell with SSR-safe router fallback.
 */
export function UserMenu({ sessionOverride, onSignOut }: UserMenuProps) {
  const router = useRouter({ warn: false });
  const liveSession = useSession();
  const sessionState = sessionOverride ?? liveSession;
  const [signingOut, setSigningOut] = useState(false);

  if (sessionState.isPending) {
    return <Skeleton className="h-8 w-20 rounded-md" aria-label="加载登录状态" />;
  }

  const user = sessionState.data?.user;
  if (!user) {
    return (
      <a
        href="/login"
        className={buttonVariants({
          variant: "secondary",
          size: "small",
          className: "h-8 gap-1.5 rounded-full px-3 text-[12px]",
        })}
      >
        <LogIn className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
        <span>登录</span>
      </a>
    );
  }

  const displayName =
    (typeof user.name === "string" && user.name.trim().length > 0 ? user.name.trim() : null) ??
    (typeof user.email === "string" && user.email.trim().length > 0 ? user.email.trim() : "已登录");

  const handleSignOut = async () => {
    if (signingOut) {
      return;
    }
    setSigningOut(true);
    try {
      if (onSignOut) {
        await onSignOut();
      } else {
        await signOut();
      }
      if (router) {
        await router.invalidate();
      }
      if (typeof window !== "undefined") {
        window.location.assign("/login");
      }
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <span
        className="hidden max-w-[160px] items-center gap-1.5 truncate rounded-full border border-border-primary bg-bg-panel px-2.5 py-1 text-[12px] font-[510] text-text-secondary sm:inline-flex"
        title={typeof user.email === "string" ? user.email : displayName}
      >
        <UserIcon
          className="size-3.5 shrink-0 text-text-tertiary"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <span className="truncate">{displayName}</span>
      </span>

      <Button
        variant="ghost"
        size="small"
        loading={signingOut}
        onClick={() => void handleSignOut()}
        aria-label="退出登录"
        className="h-8 gap-1.5 px-2.5 text-[12px]"
      >
        {!signingOut ? <LogOut className="size-3.5" strokeWidth={1.5} aria-hidden="true" /> : null}
        <span>退出登录</span>
      </Button>
    </div>
  );
}
