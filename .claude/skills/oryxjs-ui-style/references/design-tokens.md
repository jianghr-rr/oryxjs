# oryxjs Linear Design Tokens（CSS + Tailwind CSS v4）

本文件给出 `oryxjs` Web 层（`apps/web/src/styles/app.css`）可直接落地的完整设计令牌，基于 `https://linear.app/` 实测采集，并与 Tailwind CSS v4 `@theme inline` 完整映射，原生支持 `[data-theme="dark"]` 与 `[data-theme="light"]` 双主题切换。

---

## 1. 字体自托管导入（零外网依赖）

在 `apps/web/src/styles/app.css` 顶部（`@import "tailwindcss";` 之后）导入开源可变字体包，确保 Docker / 内网私有部署离线加载：

```css
@import "tailwindcss";
@import "@fontsource-variable/inter";
@import "@fontsource-variable/jetbrains-mono";
```

> **合规提醒**：严禁使用或下载商业字体 `Berkeley Mono`；`@fontsource-variable/jetbrains-mono` 配合 `tabular-nums` 与 `slashed-zero` 为本仓唯一合法等宽字体方案。

---

## 2. 完整 `app.css` 语义令牌模板

```css
/* ==========================================================================
   1. 公共基础变量（字体、布局、圆角、发丝线、字阶、动效、层级）
   ========================================================================== */
:root {
  /* Font stacks with CJK graceful fallback */
  --font-sans:
    "Inter Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei",
    -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --font-mono:
    "JetBrains Mono Variable", ui-monospace, "SF Mono", "Menlo", monospace;

  /* OpenType & Font weights */
  --font-settings: "cv01", "ss03";
  --font-mono-settings: "zero";
  --font-weight-light: 300;
  --font-weight-normal: 400;
  --font-weight-medium: 510;
  --font-weight-semibold: 590;
  --font-weight-bold: 680;

  /* Layout & Density */
  --header-height: 72px;
  --header-blur: 20px;
  --console-topbar-height: 56px;
  --console-sidebar-width: 240px;
  --landing-max-width: 1280px;
  --page-padding-inline: 24px;

  /* Sub-pixel Hairline */
  --border-hairline: 1px;

  /* Radii */
  --radius-4: 4px;
  --radius-6: 6px;
  --radius-8: 8px;
  --radius-12: 12px;
  --radius-16: 16px;
  --radius-24: 24px;
  --radius-rounded: 9999px;

  /* Type scale */
  --title-1-size: 1.0625rem; /* 17px */
  --title-2-size: 1.25rem;   /* 20px */
  --title-3-size: 1.5rem;    /* 24px */
  --title-4-size: 2rem;      /* 32px */
  --title-5-size: 2.5rem;    /* 40px */
  --title-6-size: 3rem;      /* 48px */
  --title-7-size: 3.5rem;    /* 56px */
  --title-8-size: 4rem;      /* 64px */
  --title-9-size: 4.5rem;    /* 72px */

  --text-large-size: 1.0625rem;   /* 17px */
  --text-regular-size: 0.9375rem; /* 15px */
  --text-small-size: 0.875rem;    /* 14px */
  --text-mini-size: 0.8125rem;    /* 13px */
  --text-micro-size: 0.75rem;     /* 12px */
  --text-tiny-size: 0.625rem;     /* 10px */

  /* Easing & Speed */
  --speed-quick: 100ms;
  --speed-interactive: 160ms;
  --speed-regular: 250ms;
  --ease-out-quad: cubic-bezier(0.25, 0.46, 0.45, 0.94);
  --ease-out-quint: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out-quad: cubic-bezier(0.455, 0.03, 0.515, 0.955);

  /* Z-index layers */
  --layer-footer: 50;
  --layer-header: 100;
  --layer-overlay: 500;
  --layer-popover: 600;
  --layer-command-menu: 650;
  --layer-dialog: 700;
  --layer-toasts: 800;
  --layer-tooltip: 1100;
}

@media (max-width: 640px) {
  :root {
    --header-height: 64px;
    --page-padding-inline: 16px;
  }
}

@media (min-resolution: 2dppx) {
  :root {
    --border-hairline: 0.5px;
  }
}

/* ==========================================================================
   2. Dark Theme（默认基准：[data-theme="dark"]）
   ========================================================================== */
:root,
[data-theme="dark"] {
  color-scheme: dark;

  /* Surfaces & Elevation Steps */
  --color-bg-marketing: #010102;
  --color-bg-primary: #08090a;
  --color-bg-panel: #0f1011;
  --color-bg-level-2: #141516;
  --color-bg-level-3: #191a1b;
  --color-bg-secondary: #1c1c1f;
  --color-bg-tertiary: #232326;
  --color-bg-quaternary: #28282c;
  --color-bg-translucent: rgba(255, 255, 255, 0.05);
  --color-bg-translucent-hover: rgba(255, 255, 255, 0.08);
  --header-bg: rgba(11, 11, 11, 0.8);

  /* Borders & Hairlines */
  --color-border-translucent: rgba(255, 255, 255, 0.05);
  --color-border-translucent-strong: rgba(255, 255, 255, 0.08);
  --color-border-primary: #23252a;
  --color-border-secondary: #34343a;
  --color-border-tertiary: #3e3e44;

  /* Text Hierarchy */
  --color-text-primary: #f7f8f8;
  --color-text-secondary: #d0d6e0;
  --color-text-tertiary: #8a8f98;
  --color-text-quaternary: #62666d;

  /* Brand & Accent */
  --color-brand-bg: #5e6ad2;
  --color-brand-text: #ffffff;
  --color-accent: #7170ff;
  --color-accent-hover: #828fff;
  --color-accent-tint: rgba(94, 106, 210, 0.18);

  /* Inverted Primary CTA */
  --color-button-invert-bg: #e5e5e6;
  --color-button-invert-bg-hover: #ffffff;
  --color-button-invert-text: #08090a;

  /* Glass Secondary Button Highlight */
  --shadow-secondary-btn:
    inset 0 0 0 1px rgba(255, 255, 255, 0.03),
    inset 0 1px 0 rgba(255, 255, 255, 0.05),
    0 0 0 1px rgba(0, 0, 0, 0.6),
    0 4px 4px rgba(0, 0, 0, 0.1);

  /* Status Semantics */
  --color-green: #27a644;
  --color-green-tint: rgba(39, 166, 68, 0.16);
  --color-blue: #4ea7fc;
  --color-blue-tint: rgba(78, 167, 252, 0.16);
  --color-yellow: #f0bf00;
  --color-yellow-tint: rgba(240, 191, 0, 0.16);
  --color-orange: #fc7840;
  --color-orange-tint: rgba(252, 120, 64, 0.16);
  --color-red: #eb5757;
  --color-red-tint: rgba(235, 87, 87, 0.16);

  /* Shadows */
  --shadow-low: 0px 2px 4px rgba(0, 0, 0, 0.1);
  --shadow-medium: 0px 4px 24px rgba(0, 0, 0, 0.2);
  --shadow-high: 0px 7px 32px rgba(0, 0, 0, 0.35);
}

/* ==========================================================================
   3. Light Theme（[data-theme="light"]）
   ========================================================================== */
[data-theme="light"] {
  color-scheme: light;

  /* Surfaces & Elevation Steps */
  --color-bg-marketing: #f9f8f9;
  --color-bg-primary: #ffffff;
  --color-bg-panel: #f9f8f9;
  --color-bg-level-2: #f4f2f4;
  --color-bg-level-3: #eceaef;
  --color-bg-secondary: #f4f2f4;
  --color-bg-tertiary: #eae8ec;
  --color-bg-quaternary: #e2e0e5;
  --color-bg-translucent: rgba(0, 0, 0, 0.04);
  --color-bg-translucent-hover: rgba(0, 0, 0, 0.07);
  --header-bg: rgba(255, 255, 255, 0.82);

  /* Borders & Hairlines */
  --color-border-translucent: rgba(0, 0, 0, 0.05);
  --color-border-translucent-strong: rgba(0, 0, 0, 0.08);
  --color-border-primary: #e9e8ea;
  --color-border-secondary: #d8d7dc;
  --color-border-tertiary: #c9c7ce;

  /* Text Hierarchy */
  --color-text-primary: #282a30;
  --color-text-secondary: #3c4149;
  --color-text-tertiary: #6f6e77;
  --color-text-quaternary: #86848d;

  /* Brand & Accent */
  --color-brand-bg: #5e6ad2;
  --color-brand-text: #ffffff;
  --color-accent: #7070ff;
  --color-accent-hover: #5e6ad2;
  --color-accent-tint: rgba(112, 112, 255, 0.12);

  /* Inverted Primary CTA */
  --color-button-invert-bg: #282a30;
  --color-button-invert-bg-hover: #141518;
  --color-button-invert-text: #ffffff;

  /* Secondary Button Highlight */
  --shadow-secondary-btn:
    inset 0 0 0 1px rgba(0, 0, 0, 0.05),
    0 1px 2px rgba(0, 0, 0, 0.04);

  /* Status Semantics (WCAG AA tuned for light surface) */
  --color-green: #1f8e38;
  --color-green-tint: rgba(31, 142, 56, 0.12);
  --color-blue: #2b7de9;
  --color-blue-tint: rgba(43, 125, 233, 0.12);
  --color-yellow: #b38600;
  --color-yellow-tint: rgba(179, 134, 0, 0.13);
  --color-orange: #d9531e;
  --color-orange-tint: rgba(217, 83, 30, 0.12);
  --color-red: #d93f3f;
  --color-red-tint: rgba(217, 63, 63, 0.12);

  /* Shadows */
  --shadow-low: 0px 1px 3px rgba(0, 0, 0, 0.05);
  --shadow-medium: 0px 4px 20px rgba(0, 0, 0, 0.08);
  --shadow-high: 0px 8px 28px rgba(0, 0, 0, 0.12);
}

/* ==========================================================================
   4. Tailwind CSS v4 语义映射（@theme inline）
   ========================================================================== */
@theme inline {
  --font-sans: var(--font-sans);
  --font-mono: var(--font-mono);

  /* Colors -> bg-*, text-*, border-* */
  --color-bg-marketing: var(--color-bg-marketing);
  --color-bg-primary: var(--color-bg-primary);
  --color-bg-panel: var(--color-bg-panel);
  --color-bg-level-2: var(--color-bg-level-2);
  --color-bg-level-3: var(--color-bg-level-3);
  --color-bg-secondary: var(--color-bg-secondary);
  --color-bg-tertiary: var(--color-bg-tertiary);
  --color-bg-quaternary: var(--color-bg-quaternary);
  --color-bg-translucent: var(--color-bg-translucent);
  --color-bg-translucent-hover: var(--color-bg-translucent-hover);
  --color-header-bg: var(--header-bg);

  --color-border-translucent: var(--color-border-translucent);
  --color-border-translucent-strong: var(--color-border-translucent-strong);
  --color-border-primary: var(--color-border-primary);
  --color-border-secondary: var(--color-border-secondary);
  --color-border-tertiary: var(--color-border-tertiary);

  --color-text-primary: var(--color-text-primary);
  --color-text-secondary: var(--color-text-secondary);
  --color-text-tertiary: var(--color-text-tertiary);
  --color-text-quaternary: var(--color-text-quaternary);

  --color-brand: var(--color-brand-bg);
  --color-brand-text: var(--color-brand-text);
  --color-accent: var(--color-accent);
  --color-accent-hover: var(--color-accent-hover);
  --color-accent-tint: var(--color-accent-tint);

  --color-button-invert: var(--color-button-invert-bg);
  --color-button-invert-hover: var(--color-button-invert-bg-hover);
  --color-button-invert-text: var(--color-button-invert-text);

  --color-status-green: var(--color-green);
  --color-status-green-tint: var(--color-green-tint);
  --color-status-blue: var(--color-blue);
  --color-status-blue-tint: var(--color-blue-tint);
  --color-status-yellow: var(--color-yellow);
  --color-status-yellow-tint: var(--color-yellow-tint);
  --color-status-orange: var(--color-orange);
  --color-status-orange-tint: var(--color-orange-tint);
  --color-status-red: var(--color-red);
  --color-status-red-tint: var(--color-red-tint);
}

/* ==========================================================================
   5. 基础排版、OpenType 与 Reduced Motion 兜底
   ========================================================================== */
@layer base {
  html,
  body {
    background-color: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-family: var(--font-sans);
    font-feature-settings: var(--font-settings);
    font-variation-settings: "opsz" auto;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: optimizeLegibility;
  }

  code,
  pre,
  kbd {
    font-family: var(--font-mono);
    font-feature-settings: var(--font-mono-settings);
    font-variation-settings: normal;
  }

  *:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }
}

@media (prefers-reduced-motion: reduce) {
  html *,
  html *::before,
  html *::after {
    animation-duration: 0.01ms;
    animation-iteration-count: 1;
    transition-duration: 0.01ms;
    scroll-behavior: auto;
  }
}
```

---

## 3. 快速选用对照表

| 场景 | 推荐语义类 |
| --- | --- |
| 页面主画布 | `bg-bg-primary text-text-primary` |
| 侧边栏 / 悬浮面板 | `bg-bg-panel border-border-translucent-strong` |
| 次级输入 / 内联代码底 | `bg-bg-secondary border-border-secondary` |
| 卡片 / 列表行悬停 | `hover:bg-bg-level-3` |
| 标题主句 vs 副句 | 主句 `text-text-primary`；副句 `text-text-tertiary` |
| 辅助时间戳 / 占位符 | `text-text-quaternary` |
| 等宽数字指标 | `font-mono tabular-nums` |
| 发丝边框（1px / 0.5px） | `border border-border-translucent-strong` 或 `border-[length:var(--border-hairline)]` |
