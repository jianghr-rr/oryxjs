# oryxjs Linear 组件与布局标准配方

所有组件配方均基于 Tailwind CSS v4 语义令牌编写，**天然支持 `[data-theme="dark"]` 与 `[data-theme="light"]` 双主题切换**。使用前请先确认 `apps/web/src/styles/app.css` 已按 [design-tokens.md](./design-tokens.md) 定义语义变量。

---

## 1. 双密度页面骨架（Landing vs Console）

### 1.1 展示密度骨架（`LandingShell` — 适用于 `/` 等入口页）

特点：固定顶栏（`72px`）、大呼吸感垂直留白（`py-20` ~ `py-32`）、居中最大宽度 `1280px`、极简发丝页脚。

```tsx
<div className="min-h-screen flex flex-col bg-bg-primary text-text-primary">
  {/* Navbar 见第 2 节 */}
  <main className="flex-1 mx-auto w-full max-w-[1280px] px-4 sm:px-6 lg:px-11 pt-28 pb-24">
    {children}
  </main>
  <footer className="border-t border-border-translucent py-12 px-4 sm:px-6 lg:px-11">
    <div className="mx-auto max-w-[1280px] flex flex-wrap items-center justify-between gap-4 text-[13px] text-text-quaternary">
      <span>oryxjs — AI Agent Harness OS</span>
      <div className="flex items-center gap-6">
        <a href="/health" className="transition hover:text-text-secondary">Health</a>
        <a href="/info" className="transition hover:text-text-secondary">Info</a>
        <a href="/metrics" className="transition hover:text-text-secondary">Metrics</a>
      </div>
    </div>
  </footer>
</div>
```

### 1.2 控制台高密度骨架（`ConsoleShell` — 适用于管理台视图）

特点：左侧 `240px` 固定面板（`bg-bg-panel`）、右侧 `56px` 顶栏 + 高密度内容区（`p-4 sm:p-6`）。

```tsx
<div className="min-h-screen flex bg-bg-primary text-text-primary">
  <aside className="hidden md:flex w-[240px] shrink-0 flex-col border-r border-border-translucent-strong bg-bg-panel">
    <div className="h-14 flex items-center px-4 border-b border-border-translucent">
      <span className="text-[14px] font-[590] tracking-[-0.01em]">oryxjs</span>
    </div>
    <nav className="flex-1 p-2 space-y-0.5 text-[13px]">
      {/* 紧凑导航项：h-8 px-2.5 rounded-md */}
    </nav>
  </aside>
  <div className="flex-1 min-w-0 flex flex-col">
    <header className="h-14 shrink-0 flex items-center justify-between px-4 sm:px-6 border-b border-border-translucent bg-header-bg backdrop-blur-[20px]">
      <div className="text-[13px] font-[510] text-text-secondary">Console</div>
      {/* ThemeToggle + 操作按钮 */}
    </header>
    <main className="flex-1 p-4 sm:p-6">{children}</main>
  </div>
</div>
```

---

## 2. 玻璃态顶栏（Navbar）与胶囊导航链接

```tsx
<header className="fixed inset-x-0 top-0 z-[100] h-16 sm:h-[72px] border-b border-border-translucent-strong bg-header-bg backdrop-blur-[20px]">
  <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between px-4 sm:px-6 lg:px-11">
    <a href="/" className="flex items-center gap-2.5 text-[15px] font-[590] tracking-[-0.012em] text-text-primary">
      <span>oryxjs</span>
    </a>

    <nav className="flex items-center gap-1">
      <a
        href="/health"
        className="inline-flex h-8 items-center rounded-full px-3 text-[13px] font-[510] text-text-tertiary transition hover:bg-bg-translucent-hover hover:text-text-primary"
      >
        Health
      </a>
      <span className="mx-1.5 h-4 w-px bg-border-primary" aria-hidden="true" />
      {/* ThemeToggle + small invert CTA */}
    </nav>
  </div>
</header>
```

---

## 3. 两段式双色标题（Two-Tone Heading）与等宽 Eyebrow

`linear.app` 的标志性层级手法：同一段标题用「一级亮字主句 + 三级灰字副句」拉开视觉主次，无需多余装饰。

```tsx
{/* 上方等宽微标 */}
<p className="font-mono text-[11px] uppercase tracking-[0.08em] text-text-quaternary">
  SINGLE-NODE HARNESS OS
</p>

{/* Hero 展示主标题 */}
<h1 className="mt-4 max-w-3xl text-[36px] sm:text-[44px] lg:text-[56px] font-[590] leading-[1.08] tracking-[-0.022em] text-text-primary">
  Built for deterministic AI agents.{" "}
  <span className="text-text-tertiary">
    Self-hostable, auditable, TypeScript-native.
  </span>
</h1>

{/* 区块二级标题 */}
<h2 className="text-[28px] sm:text-[36px] font-[590] leading-[1.12] tracking-[-0.022em] text-text-primary">
  Observability by default.{" "}
  <span className="text-text-tertiary">Inspect liveness, build info, and metrics.</span>
</h2>
```

---

## 4. 按钮体系（`Button` 变体与尺寸）

统一采用全圆角胶囊（`rounded-full`）、字重 `510`、微缩放按压反馈 `active:scale-[0.97]`。

| 变体 | 类名配方 | 适用场景 |
| --- | --- | --- |
| `invert` | `bg-button-invert text-button-invert-text border border-button-invert hover:bg-button-invert-hover shadow-[var(--shadow-low)]` | 页面首要 CTA（如 `Get started`、`Run Agent`） |
| `secondary` | `bg-bg-translucent text-text-primary backdrop-blur-[4px] shadow-[var(--shadow-secondary-btn)] hover:bg-bg-level-3` | 次要 CTA（如 `Inspect /health`、`Cancel`） |
| `primary` | `bg-brand text-brand-text hover:brightness-110` | 品牌强调或确认提交（如 `Save`、`Deploy`） |
| `ghost` | `bg-transparent text-text-tertiary hover:bg-bg-quaternary hover:text-text-primary` | 工具栏图标按钮、顶栏 `ThemeToggle` |

尺寸规范：
- `mini`: `h-6 px-2.5 text-[12px]`
- `small`: `h-8 px-3 text-[13px]`
- `default`: `h-10 px-4 text-[15px]`
- `large`: `h-11 px-5 text-[16px]`

---

## 5. Bento `gap-px` 发丝网格卡片

利用容器 `bg-border-translucent-strong` 配合 `gap-px` 产生精确 `1px` 内分割线，单卡底色 `bg-bg-primary`，悬停微亮至 `bg-bg-level-2` / `bg-bg-level-3`。

```tsx
<section className="overflow-hidden rounded-lg border border-border-translucent-strong">
  <div className="grid gap-px bg-border-translucent-strong sm:grid-cols-3">
    <a
      href="/health"
      className="group flex flex-col justify-between bg-bg-primary p-6 sm:p-7 transition duration-[160ms] hover:bg-bg-level-2"
    >
      <div>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[13px] font-[510] text-text-primary">
            GET /health
          </span>
          <span className="inline-flex size-8 items-center justify-center rounded-full border border-border-primary text-text-tertiary transition group-hover:bg-bg-quaternary group-hover:text-text-primary">
            <ArrowRight className="size-3.5" strokeWidth={1.5} />
          </span>
        </div>
        <p className="mt-3 text-[14px] leading-[1.55] text-text-tertiary">
          Liveness probe and process uptime telemetry.
        </p>
      </div>
      <div className="mt-6 flex items-center gap-2 font-mono text-[11px] text-text-quaternary tabular-nums">
        <span className="size-1.5 rounded-full bg-status-green" />
        <span>200 OK</span>
      </div>
    </a>
    {/* 其余网格卡片 */}
  </div>
</section>
```

---

## 6. 徽章（`Badge`）与运行状态灯（`StatusDot`）

```tsx
{/* Beta / Feature Indigo 毛玻璃微标 */}
<span className="inline-flex h-6 items-center gap-1.5 rounded-sm bg-accent-tint px-2 text-[11px] font-[510] text-accent-hover backdrop-blur-sm tabular-nums">
  Beta
</span>

{/* 中性状态微标（Coming soon / Read-only） */}
<span className="inline-flex h-6 items-center rounded-sm bg-bg-translucent px-2 text-[11px] font-[510] text-text-tertiary tabular-nums">
  Single-node
</span>

{/* 运行 / 健康状态胶囊（绿色严格保留给健康/运行态） */}
<span className="inline-flex h-7 items-center gap-2 rounded-full border border-border-primary bg-bg-panel px-3 text-[12px] font-[510] text-text-secondary">
  <span className="size-1.5 rounded-full bg-status-green" aria-hidden="true" />
  <span className="font-mono tabular-nums">oryxjs foundation ready</span>
</span>
```

---

## 7. 管理台高密度列表行（Console Row）

适用于 Agent 列表、Session 历史、Tool 审计记录（紧凑行高 `40px`，左文字右等宽数字）：

```tsx
<div className="overflow-hidden rounded-lg border border-border-translucent-strong bg-bg-primary divide-y divide-border-translucent">
  <div className="flex h-10 items-center justify-between gap-4 px-3.5 text-[13px] transition hover:bg-bg-level-2">
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="size-1.5 shrink-0 rounded-full bg-status-green" />
      <span className="truncate font-[510] text-text-primary">session_01JFX...</span>
      <span className="truncate text-text-tertiary">Analyze repo status</span>
    </div>
    <div className="flex shrink-0 items-center gap-4 font-mono text-[12px] text-text-tertiary tabular-nums">
      <span>142ms</span>
      <span className="text-text-quaternary">2026-12-15</span>
    </div>
  </div>
</div>
```

---

## 8. 内联代码与审计日志代码块

```tsx
{/* 内联代码 */}
<code className="rounded-[0.3em] border border-border-secondary bg-bg-secondary px-[0.35em] py-[0.1em] font-mono text-[0.875em] text-text-primary">
  pnpm verify
</code>

{/* 带标题栏的日志 / 命令输出块 */}
<div className="overflow-hidden rounded-lg border border-border-primary bg-bg-panel">
  <div className="flex h-9 items-center justify-between border-b border-border-translucent px-3.5 text-[12px] text-text-tertiary">
    <span className="font-mono">GET /api/v1/ping</span>
    <span className="font-mono text-status-green tabular-nums">200</span>
  </div>
  <pre className="overflow-x-auto p-3.5 font-mono text-[12px] leading-[1.6] text-text-secondary">
    <code>{`{"code":0,"message":"ok","data":{"pong":"ok"}}`}</code>
  </pre>
</div>
```

---

## 9. 空态、加载骨架与错误态

- **骨架屏（`Skeleton`）**：使用 `animate-pulse rounded-md bg-bg-level-3`（禁止高亮白闪条）。
- **空态（`EmptyState`）**：居中虚框或发丝边框容器 `border border-border-translucent-strong rounded-lg p-10 text-center`，1 个 `18px` `strokeWidth={1.5}` 图标 + `14px` 主文案（`text-text-primary`）+ `13px` 引导文案（`text-text-tertiary`）+ 1 个 `small` 行动按钮。
- **错误态（`ErrorState`）**：使用 `border-status-red/30 bg-status-red-tint/40` 柔和提示框 + `text-status-red` 图标与可重试按钮，严禁在界面中回显原始堆栈或密钥信息。
