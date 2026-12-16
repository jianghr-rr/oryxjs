import { createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, Mail, ShieldAlert } from "lucide-react";
import { type FormEvent, useState } from "react";
import { z } from "zod";
import { Badge, Button, ErrorState, ThemeToggle } from "~/components/ui";
import { signIn } from "~/lib/auth-client";
import { sanitizeRedirectPath } from "~/lib/redirect";
import { getSession } from "~/server/session";

const magicLinkFormSchema = z.object({
  email: z.string().trim().email("请输入有效的邮箱地址"),
});

export type MagicLinkStatus = "idle" | "sending" | "sent" | "forbidden" | "error";

export interface LoginViewProps {
  readonly callbackURL: string;
  readonly initialMagicStatus?: MagicLinkStatus;
  readonly initialErrorMessage?: string | null;
}

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: sanitizeRedirectPath(search.redirect, "/console"),
  }),
  beforeLoad: async ({ search }) => {
    const session = await getSession();
    if (session) {
      throw redirect({
        href: search.redirect,
      });
    }
  },
  component: LoginPage,
});

function GitHubIcon() {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="currentColor"
      className="size-4 shrink-0"
      aria-hidden="true"
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

/** Linear-styled dual-theme authentication page supporting GitHub OAuth and Magic Link. */
export function LoginView({
  callbackURL,
  initialMagicStatus = "idle",
  initialErrorMessage = null,
}: LoginViewProps) {
  const [githubLoading, setGithubLoading] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [magicStatus, setMagicStatus] = useState<MagicLinkStatus>(initialMagicStatus);
  const [magicError, setMagicError] = useState<string | null>(initialErrorMessage);
  const [sentEmail, setSentEmail] = useState("");

  const handleGithubSignIn = async () => {
    if (githubLoading) {
      return;
    }
    setGithubError(null);
    setGithubLoading(true);
    try {
      const result = await signIn.social({
        provider: "github",
        callbackURL,
      });
      if (result.error) {
        setGithubError(
          result.error.status === 403
            ? "该账号邮箱未在允许登录的白名单中，请联系管理员。"
            : (result.error.message ?? "GitHub 登录发起失败，请稍后重试。"),
        );
      }
    } catch {
      setGithubError("GitHub 登录请求异常，请检查网络后重试。");
    } finally {
      setGithubLoading(false);
    }
  };

  const handleMagicLinkSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (magicStatus === "sending") {
      return;
    }

    const parsed = magicLinkFormSchema.safeParse({ email });
    if (!parsed.success) {
      setMagicStatus("error");
      setMagicError(parsed.error.issues[0]?.message ?? "请输入有效的邮箱地址");
      return;
    }

    setMagicError(null);
    setMagicStatus("sending");

    try {
      const result = await signIn.magicLink({
        email: parsed.data.email,
        callbackURL,
      });

      if (result.error) {
        if (result.error.status === 403) {
          setMagicStatus("forbidden");
          setMagicError("该邮箱未在允许登录的白名单中，无法发送登录链接。");
        } else {
          setMagicStatus("error");
          setMagicError(result.error.message ?? "发送登录链接失败，请稍后重试。");
        }
        return;
      }

      setSentEmail(parsed.data.email);
      setMagicStatus("sent");
    } catch {
      setMagicStatus("error");
      setMagicError("发送登录链接时发生网络错误，请稍后重试。");
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-bg-primary text-text-primary">
      <header className="border-b border-border-translucent bg-header-bg px-4 backdrop-blur-[20px] sm:px-6">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-4">
          <a
            href="/"
            className="inline-flex items-center gap-2 text-[13px] font-[510] text-text-tertiary transition hover:text-text-primary"
          >
            <ArrowLeft className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>返回入口首页</span>
          </a>

          <ThemeToggle />
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <section
          aria-labelledby="login-heading"
          className="w-full max-w-md rounded-xl border border-border-translucent-strong bg-bg-panel p-6 shadow-[var(--shadow-medium)] sm:p-7"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-[11px] tracking-[0.06em] text-text-quaternary">
              oryxjs · 认证入口
            </span>
            <Badge variant="accent">受保护控制台</Badge>
          </div>

          <h1
            id="login-heading"
            className="mt-3 text-[22px] leading-[1.25] font-[590] tracking-[-0.02em] text-text-primary"
          >
            登录 oryxjs 控制台
          </h1>
          <p className="mt-1.5 text-[13px] leading-[1.6] text-text-tertiary">
            使用 GitHub 账号或无密码邮箱魔法链接登录，完成后将自动跳转至{" "}
            <span className="font-mono text-text-secondary">{callbackURL}</span>。
          </p>

          <div className="mt-6 space-y-5">
            <div className="space-y-2.5">
              <Button
                variant="invert"
                size="large"
                loading={githubLoading}
                onClick={() => void handleGithubSignIn()}
                className="w-full justify-center"
              >
                {!githubLoading ? <GitHubIcon /> : null}
                <span>使用 GitHub 登录</span>
              </Button>

              {githubError ? <ErrorState title="GitHub 登录失败" message={githubError} /> : null}
            </div>

            <div className="relative flex items-center py-1">
              <div className="h-px flex-1 bg-border-translucent-strong" />
              <span className="px-3 text-[11px] font-[510] text-text-quaternary">
                或使用邮箱魔法链接
              </span>
              <div className="h-px flex-1 bg-border-translucent-strong" />
            </div>

            {magicStatus === "sent" ? (
              <div
                role="status"
                className="rounded-lg border border-border-primary bg-bg-level-2 p-4 text-[13px]"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 size-4 shrink-0 text-status-green"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="font-[590] text-text-primary">登录链接已发送</p>
                    <p className="leading-[1.55] text-text-tertiary">
                      请查收发送至{" "}
                      <span className="font-mono text-text-secondary">{sentEmail}</span>{" "}
                      的邮件并点击其中链接完成登录。
                    </p>
                    <Button
                      variant="ghost"
                      size="mini"
                      onClick={() => {
                        setMagicStatus("idle");
                        setMagicError(null);
                      }}
                      className="mt-1 px-0 text-text-secondary hover:bg-transparent hover:text-text-primary"
                    >
                      更换邮箱重新发送
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={(event) => void handleMagicLinkSubmit(event)} className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-email-input"
                    className="block text-[12px] font-[510] text-text-secondary"
                  >
                    邮箱地址
                  </label>
                  <input
                    id="login-email-input"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@example.com"
                    className="h-10 w-full rounded-lg border border-border-primary bg-bg-level-2 px-3 text-[13px] text-text-primary placeholder:text-text-quaternary focus:border-accent focus:outline-none"
                  />
                </div>

                {magicStatus === "forbidden" && magicError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-status-red/30 bg-status-red/10 px-3.5 py-2.5 text-[12px] text-status-red"
                  >
                    <ShieldAlert
                      className="mt-0.5 size-4 shrink-0"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span>{magicError}</span>
                  </div>
                ) : null}

                {magicStatus === "error" && magicError ? (
                  <ErrorState title="无法发送登录链接" message={magicError} />
                ) : null}

                <Button
                  type="submit"
                  variant="secondary"
                  size="large"
                  loading={magicStatus === "sending"}
                  className="w-full justify-center"
                >
                  {magicStatus !== "sending" ? (
                    <Mail className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  ) : null}
                  <span>发送邮箱登录链接</span>
                </Button>
              </form>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

function LoginPage() {
  const { redirect: callbackURL } = Route.useSearch();
  return <LoginView callbackURL={callbackURL} />;
}
