# oryxjs Web Linear 风格设计系统 — 需求与技术设计文档

- **文档状态**：需求已确认（等待 `/oryxjs-feature-dev` 承接）
- **生成模式**：模式 A（原生需求单会话直出）
- **来源输入**：用户需求（按 `https://linear.app/` 视觉风格设计 `oryxjs` 网站并沉淀可复用样式 Skill）+ 2026-12-15 实地浏览器采集的 `https://linear.app/` 视觉与 CSS 设计令牌
- **日期**：2026-12-15
- **已生效宪章与规格（仅引用，不复制正文）**：[`.specify/memory/constitution.md`](../.specify/memory/constitution.md)（v1.0.0）、[`docs/Contributing.md`](./Contributing.md)、[`docs/Deployment.md`](./Deployment.md)
- **配套样式 Skill**：[`.agents/skills/oryxjs-ui-style/SKILL.md`](../.agents/skills/oryxjs-ui-style/SKILL.md)（同步镜像：[`.claude/skills/oryxjs-ui-style/SKILL.md`](../.claude/skills/oryxjs-ui-style/SKILL.md)）

---

## 1. 目标与非目标

### 1.1 本期目标（In Scope）

- **G1（双主题设计令牌系统）**：基于 `https://linear.app/` 实测视觉语言与 Tailwind CSS v4 `@theme inline`，构建完整支持 Dark / Light 双主题切换的语义化设计令牌（背景微步层级、Retina 亚像素发丝描边、四级中性文字、Indigo 品牌点缀、反色主按钮、语义状态色与微弱阴影）。
- **G2（双密度界面体系）**：一套底层 Token 与轻量 UI 原语同时服务**入口首页（`/`，展示宽呼吸密度）**与**基础 Web 管理台（Console，高密度工作区）**，保证从产品入口到控制台操作体验的视觉统一。
- **G3（开源自托管可变字体与离线可用）**：使用 `@fontsource-variable/inter` 与 `@fontsource-variable/jetbrains-mono` 配合中文系统字体平滑回退栈，还原 Linear 的精细字重（`510`/`590`/`680`）与 OpenType 特性，同时满足私有部署内网离线可用与开源版权合规。
- **G4（无闪烁 SSR/CSR 主题切换机制）**：在 TanStack Start 应用中提供顶栏主题切换开关（`ThemeToggle`）、`localStorage` 持久化、系统偏好（`prefers-color-scheme`）跟随及 `<head>` 内联防闪烁初始化脚本。
- **G5（沉淀可复用前端样式 Skill）**：产出 `oryxjs-ui-style` Skill（含 `SKILL.md`、`references/design-tokens.md`、`references/components-and-patterns.md`），让后续页面改造与管理台开发可直接按统一视觉规范推进。

### 1.2 明确非目标与局部边界（Out of Scope / YAGNI）

- **宪章阶段边界排除**：不引入多租户动态换肤/白标主题引擎、SSO 登录页、商业营销页面（Pricing、Testimonials 证言轮播、Talk to sales 表单）、多语言 i18n 框架或重型第三方组件库（如 Ant Design、MUI、Chakra UI）。
- **商业字体排除**：严禁引入或直连 `linear.app` 使用的付费商业字体 `Berkeley Mono`；严禁使用依赖外网的 Google Fonts / 外部字体 CDN。
- **局部边界声明**：
  - `packages/*`（`core`、`provider`、`memory`、`tool`、`storage`）与 `apps/cli` 零改动，严禁任何包反向依赖 React 或 TanStack；
  - 既有后端/探活路由 `/health`、`/info`、`/metrics`、`GET /api/v1/ping` 的接口契约与响应结构保持不变；
  - 复杂浮层原语（Dialog、Dropdown Menu、Command Menu）不在 Phase 1 预先堆砌，待 Phase 2 真实管理台交互用到时再按需引入无样式无障碍原语；
  - **本设计阶段只读边界**：本次仅产出设计文档与 `oryxjs-ui-style` Skill，不修改任何 `apps/*` 或 `packages/*` 生产代码。

---

## 2. Monorepo 包边界与受影响模块

- **依赖方向核查**：`packages/*` 间保持零循环依赖且零 UI 框架依赖；所有 CSS Token、字体资源、主题状态与 UI 原语严格收口于 `apps/web`（`@oryxjs/web`）内部。
- **原生构建依赖声明**：后续 Phase 1 计划在 `apps/web` 新增的依赖（`@fontsource-variable/inter`、`@fontsource-variable/jetbrains-mono`、`lucide-react`、`clsx`、`tailwind-merge`）均为纯 JS/CSS 资源包，不含原生构建脚本，**无需**修改 `pnpm-workspace.yaml` 的 `allowBuilds`。

| Workspace 包 / 应用 | 职责定位 | 影响级别 | 改动摘要（供后续 `/oryxjs-feature-dev` 实施） |
| --- | --- | --- | --- |
| `packages/core` (`@oryxjs/core`) | 内核契约与基础设施 | 无改动 | 复用，零修改 |
| `packages/provider` (`@oryxjs/provider`) | Provider 占位包 | 无改动 | 零修改 |
| `packages/memory` (`@oryxjs/memory`) | Memory 占位包 | 无改动 | 零修改 |
| `packages/tool` (`@oryxjs/tool`) | Tool 占位包 | 无改动 | 零修改 |
| `packages/storage` (`@oryxjs/storage`) | Storage 占位包 | 无改动 | 零修改 |
| `apps/cli` (`@oryxjs/cli`) | CLI 接入层 | 无改动 | 零修改 |
| `apps/web` (`@oryxjs/web`) | TanStack Start Web 应用与管理台 | 修改（Phase 1 / 2） | 接入自托管字体与 `lucide-react`；定义 `src/styles/app.css` 双主题 Token；新增 `src/lib/cn.ts`、`src/lib/theme.ts`、`src/components/ui/*`、`src/components/layout/*`；更新 `src/routes/__root.tsx` 与 `src/routes/index.tsx` |

---

## 3. 现状证据与已生效基线

### 3.1 现仓代码实证

- [`apps/web/package.json`](../apps/web/package.json)：已安装 `react@^19.3.1`、`react-dom@^19.3.1`、`@tanstack/react-start@^1.169.7`、`@tanstack/react-router@^1.170.46`、`@tanstack/react-query@^5.108.4`、`tailwindcss@^4.3.5`、`@tailwindcss/vite@^4.3.5`、`vite@^8.3.8`、`zod@^4.6.7`、`srvx@^1.0.8`、`prom-client@^15.1.3`；尚未引入图标库、classnames 工具或 UI 原语库。
- [`apps/web/src/styles/app.css`](../apps/web/src/styles/app.css)：当前仅包含 1 行 `@import "tailwindcss";`，尚未定义任何 `@theme` 映射或主题变量。
- [`apps/web/src/routes/__root.tsx`](../apps/web/src/routes/__root.tsx)：使用 `createRootRouteWithContext<RouterContext>()` 加载 `appCss`，`<body>` 硬编码 `bg-neutral-950 text-neutral-100 antialiased`，无 `data-theme`、无防闪烁初始化脚本、无导航栏。
- [`apps/web/src/routes/index.tsx`](../apps/web/src/routes/index.tsx)：当前为最小工程占位首页，包含 `oryxjs foundation ready`（`emerald-400`）徽章、标题与 `/health`、`/info`、`/metrics` 三个纯文本链接卡。
- [`biome.json`](../biome.json)：统一格式化与 Lint 规则，开启 `noConsole: "error"` 与 `noExplicitAny: "error"`，且已排除 `!.agents`、`!.claude`、`!docs`。
- [`.agents/skills/`](../.agents/skills) 与 [`.claude/skills/`](../.claude/skills)：仓库同时维护两套 Skill 目录，`oryxjs-design-doc` 与 `oryxjs-feature-dev` 在两处同步存在。

### 3.2 参考来源实证（`https://linear.app/` 2026-12-15 实地采集）

- **暗色基准（`[data-theme=dark]`）**：主画布 `--color-bg-primary: #08090a`（极黑营销底 `#010102`），面板层级 `#0f1011` → `#141516` → `#191a1b` → `#1c1c1f` → `#232326` → `#28282c`；透明描边 `#ffffff0d`（5%）/`#ffffff14`（8%），实体边框 `#23252a` / `#34343a`；四级文字 `#f7f8f8` / `#d0d6e0` / `#8a8f98` / `#62666d`；品牌 Indigo `#5e6ad2` / `#7170ff` / `#828fff`；反色主按钮 `#e5e5e6`（悬停 `#fff`，文字 `#08090a`）。
- **亮色基准（`[data-theme=light]`）**：主画布 `#fff`，辅助层 `#f9f8f9` / `#f4f2f4`；边框 `#e9e8ea`；四级文字 `#282a30` / `#3c4149` / `#6f6e77` / `#86848d`；品牌色 `#7070ff`；反色主按钮 `#282a30`。
- **关键几何与排版**：顶栏 `--header-height: 72px`（移动端 `64px`）配 `backdrop-filter: blur(20px)`；Retina 屏幕下 `--border-hairline: 0.5px`（标准屏 `1px`）；Bento 网格通过 `gap: 1px` 配合容器背景描边色实现发丝内分割线；按钮与导航胶囊为 `9999px` 全圆角，按压缩放 `scale(.97)`；`Inter Variable` 启用 `"cv01", "ss03"` 与 `"opsz" auto`，字重阶梯 `400 / 510 / 590 / 680`，标题字距 `-0.012em` ~ `-0.022em`。

### 3.3 已识别冲突与裁决

| 冲突点 | 来源现状 vs 约束 | 已裁决方案 |
| --- | --- | --- |
| **等宽字体版权冲突** | `linear.app` 使用付费商业字体 `Berkeley Mono` vs `oryxjs` 为开源可自托管项目 | 禁用 `Berkeley Mono`，采用开源 **`@fontsource-variable/jetbrains-mono`** 替代，保留 `tabular-nums` 与 `slashed-zero` 视觉特征（Q4） |
| **字体加载网络冲突** | 在线 CDN 加载方便 vs 私有部署服务器可能处于受限或离线内网 | 采用 **`@fontsource-variable/*` 随构建产物自托管打包**，零外部网络请求（Q4） |
| **官网纯白反差块取舍** | `linear.app` 在暗色官网中穿插纯白 `#fff` 公告条与客户证言卡 vs 应用内从首页到管理台需要流畅一致 | **首期即完整实现 Dark / Light 双主题切换**；Dark 模式下不再穿插割裂的纯白大区块，改用反色主按钮（`#e5e5e6`）与发丝网格提供视觉焦点（Q2） |

---

## 4. 核心概念、数据模型与 Zod 契约

### 4.1 主题状态与 Zod 校验契约

主题持久化仅保存在浏览器端 `localStorage`（键名：`oryxjs-theme`），**不涉及 SQLite 数据库表结构或 `.oryxjs/` 服务端工作区目录变更**。所有外部读取（`localStorage` 字符串）必须经 Zod 校验（遵循宪章严格校验要求）：

```typescript
import { z } from "zod";

export const THEME_STORAGE_KEY = "oryxjs-theme" as const;

export const ThemePreferenceSchema = z.enum(["dark", "light", "system"]);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

export const ResolvedThemeSchema = z.enum(["dark", "light"]);
export type ResolvedTheme = z.infer<typeof ResolvedThemeSchema>;
```

- **默认与容错**：未命中 `localStorage` 时默认偏好为 `"system"`（当运行环境不支持 `matchMedia` 时回退 `"dark"`）；若读取到非法字符串（`safeParse` 失败），安全丢弃并回退解析为 `"dark"`，严禁抛出未捕获异常阻塞渲染。

### 4.2 双主题 Design Tokens 摘要表

> 完整可直接粘贴至 `apps/web/src/styles/app.css` 的 CSS 变量与 Tailwind CSS v4 `@theme inline` 映射见 [`.agents/skills/oryxjs-ui-style/references/design-tokens.md`](../.agents/skills/oryxjs-ui-style/references/design-tokens.md)。

| Token 分类 | 语义变量 | `[data-theme="dark"]` 值 | `[data-theme="light"]` 值 | 用途说明 |
| --- | --- | --- | --- | --- |
| **背景层级 0** | `--color-bg-primary` | `#08090a` | `#ffffff` | 页面主画布、Bento 单卡底色 |
| **背景层级 1** | `--color-bg-panel` | `#0f1011` | `#f9f8f9` | 侧边栏、悬浮面板底色 |
| **背景层级 2** | `--color-bg-level-2` | `#141516` | `#f4f2f4` | 抬升区块、表单输入底色 |
| **背景层级 3** | `--color-bg-level-3` | `#191a1b` | `#eceaef` | 卡片悬停、次按钮悬停底色 |
| **次级表面** | `--color-bg-secondary` | `#1c1c1f` | `#f4f2f4` | 内联代码底色、表头 |
| **透明填充** | `--color-bg-translucent` | `#ffffff0d` | `#0000000a` | 玻璃次按钮、胶囊背景 |
| **顶栏玻璃** | `--header-bg` | `#0b0b0bcc` | `#ffffffcc` | 固定顶栏 + `blur(20px)` |
| **透明细描边** | `--color-border-translucent` | `#ffffff0d` | `#0000000d` | 顶栏/页脚分割线、微弱分区 |
| **透明强描边** | `--color-border-translucent-strong` | `#ffffff14` | `#00000014` | Bento 外框及 `gap-px` 网格线 |
| **实体描边** | `--color-border-primary` | `#23252a` | `#e9e8ea` | 输入框、按钮、卡片描边 |
| **交互描边** | `--color-border-secondary` | `#34343a` | `#d8d7dc` | 悬停态描边、内联代码块边框 |
| **一级文字** | `--color-text-primary` | `#f7f8f8` | `#282a30` | 主标题、核心指标、首句强调 |
| **二级文字** | `--color-text-secondary` | `#d0d6e0` | `#3c4149` | 常规正文、导航激活文字 |
| **三级文字** | `--color-text-tertiary` | `#8a8f98` | `#6f6e77` | 双色标题副句、卡片说明、导航默认 |
| **四级文字** | `--color-text-quaternary` | `#62666d` | `#86848d` | 时间戳、占位符、页脚次要版权 |
| **品牌 Indigo** | `--color-brand-bg` / `--color-accent` | `#5e6ad2` / `#7170ff` | `#5e6ad2` / `#7070ff` | `primary` 按钮、焦点环、Beta 徽章 |
| **反色主 CTA** | `--color-button-invert-bg` / `text` | `#e5e5e6` / `#08090a` | `#282a30` / `#ffffff` | 页面首要行动按钮（高反差焦点） |
| **状态语义色** | `--color-green` / `blue` / `yellow` / `orange` / `red` | `#27a644` / `#4ea7fc` / `#f0bf00` / `#fc7840` / `#eb5757` | `#1f8e38` / `#2b7de9` / `#c99600` / `#e35d25` / `#d93f3f` | 绿专属健康/运行中；红专属错误/拒绝 |

### 4.3 排版与几何约束

- **字体栈**：
  - `--font-sans`: `"Inter Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif`（启用 `font-feature-settings: "cv01", "ss03"; font-variation-settings: "opsz" auto;`）
  - `--font-mono`: `"JetBrains Mono Variable", ui-monospace, "SF Mono", "Menlo", monospace`（数字指标启用 `tabular-nums slashed-zero`）
- **核心字阶与字重**：正文基准 `15px`（`--text-regular`，行高 `1.6`）、管理台紧凑正文 `14px`（`--text-small`）与 `13px`（`--text-mini`）；中文字重回落标准 `400 / 500 / 600`，`Inter Variable` 使用 `400 / 510 / 590 / 680`；展示大标题字距 `-0.022em`。
- **亚像素发丝线**：全局定义 `--border-hairline: 1px`，在 `@media (min-resolution: 192dpi)` 下切换为 `0.5px`，配合 `rounded-sm (4px)`、`rounded-md (6px)`、`rounded-lg (8px)`、`rounded-xl (12px)`、`rounded-full (9999px)` 形成锐利几何感。

---

## 5. 关键流程、状态流转与异步并发设计

### 5.1 SSR / CSR 无闪烁主题初始化与切换流程

TanStack Start 在服务端输出 HTML 时无法读取浏览器 `localStorage`，因此必须通过 `<head>` 同步内联早期脚本在首次绘制（First Paint）前同步写入 `<html data-theme>` 与 `style.colorScheme`，避免 Dark/Light 闪烁（FOUC）。

```mermaid
flowchart TD
    A["服务端 SSR 输出 HTML"] --> B["head 内联同步脚本立即执行（阻塞首次绘制前）"]
    B --> C{"读取 localStorage['oryxjs-theme']"}
    C -- "'dark' 或 'light'" --> D["resolved = 读取值"]
    C -- "'system' / 空 / 非法值" --> E{"window.matchMedia('(prefers-color-scheme: light)').matches?"}
    E -- "true" --> F["resolved = 'light'"]
    E -- "false / 不支持" --> G["resolved = 'dark'"]
    D --> H["设置 html[data-theme=resolved] 与 colorScheme"]
    F --> H
    G --> H
    H --> I["React 水合挂载 ThemeProvider，读取 DOM 与存储状态对齐"]
    I --> J["用户点击 ThemeToggle 切换主题"]
    J --> K["Zod 校验并写入 localStorage['oryxjs-theme']，同步更新 html 属性"]
    I --> L["监听 matchMedia change（仅 preference === 'system' 时联动）与 storage 事件（跨标签同步）"]
```

### 5.2 双密度布局模式规范

| 密度模式 | 适用路由 | 外框与留白节奏 | 典型组件组合 |
| --- | --- | --- | --- |
| **展示密度（Landing Density）** | `/` 入口首页、架构/引导展示页 | 居中容器 `max-w-[1280px]`，顶栏 `h-[72px]`（移动端 `h-16`），Hero 上下留白 `pt-20 pb-16`，区块间距 `py-20` ~ `py-32` | `Navbar` + 胶囊状态徽章 + 双色大标题 + `invert`/`secondary` 双按钮 + Bento `gap-px` 网格 + 极简 Footer |
| **控制台密度（Console Density）** | 后续 `/console/*`（Agent、Session、Memory、Tool、Audit 管理台） | 全屏视口框架，固定左侧 `240px` `Sidebar` + `56px` 发丝 `Topbar` + 内边距 `p-4`/`p-6` | 紧凑侧边栏分组、`h-9`/`h-10` 列表行、`tabular-nums` 等宽指标、分段控制、日志/代码查看块 |

### 5.3 异步与并发边界

- 本方案为纯前端样式与客户端偏好状态设计，**不新增后端异步任务、不触碰 `AsyncLocalStorage`、`AbortSignal` 与单进程互斥锁**。
- 前端数据请求页面在加载态与错误态时统一复用 `Skeleton` 与 `ErrorState` 原语，确保接口慢响应或超时（如 504）时界面不发生布局抖动或空白崩溃。

---

## 6. 外部接口、CLI 与前端交互契约

- **REST API 与 CLI 契约**：本设计**零修改** `apps/web` 既有服务端路由（`/health`、`/info`、`/metrics`、`GET /api/v1/ping`）及 `apps/cli` 命令；首页端点卡片继续通过直链或只读探活展示这些端点。
- **Phase 1 前端页面与组件交互契约**：
  1. **顶栏（`Navbar`）**：固定顶部毛玻璃条，左侧为 `oryxjs` 几何标志与字标 + 版本/状态徽章，右侧为主要导航入口（首页、`/health`、`/info` 等探活链接及预留控制台入口）与 `ThemeToggle` 开关（支持 `Dark` / `Light` / `System` 循环或显式切换，配 `aria-label` 与键盘可达性）。
  2. **入口首页（`/`）**：
     - 顶部紧凑 Pill 徽章：展示 `StatusDot`（绿点）+ `oryxjs foundation ready`；
     - 左对齐两段式双色 Hero `h1`：主句 `--color-text-primary` + 副句 `--color-text-tertiary`，下方简明副标题；
     - Action Row：`invert` 高反差主按钮 + `secondary` 玻璃次按钮（后续可指向控制台/文档/健康检查）；
     - 3 列 Bento `gap-px` 端点与能力网格：`GET /health`、`GET /info`、`GET /metrics`（及系统能力概览），卡片右上/右下附圆形发丝箭头按钮，悬停高亮至 `--color-bg-level-3`；
     - 极简页脚：顶部发丝分割线，仅保留项目标识、版本与合规/源码导航。
  3. **核心 UI 原语清单（`apps/web/src/components/ui/`）**：
     - `Button`：4 变体（`invert`、`secondary`、`primary`、`ghost`）× 4 尺寸（`mini` `24px`、`small` `32px`、`default` `40px`、`large` `44px`），`active:scale-[0.97]`，支持 `loading` 与 `disabled`；
     - `Badge`：`neutral`、`accent`（Indigo 玻璃）、`success`、`warning`、`danger`；
     - `BentoGrid` / `BentoCard`：基于 `gap-px bg-border-translucent-strong` 的发丝无缝网格；
     - `StatusDot`：运行/健康/警告/失败圆点；
     - `CodeInline` / `CodeBlock`：基于 `JetBrains Mono` 的等宽代码与审计日志容器；
     - `ThemeToggle`、`EmptyState`、`ErrorState`、`Skeleton`。
  4. **组件状态与可访问性要求**：所有交互元素必须显式实现 **正常、悬停、键盘 `focus-visible`（2px Indigo 焦点环）、禁用、加载、错误** 六态，并满足 Dark 与 Light 双主题下正文 ≥ 4.5:1、大字与图标 ≥ 3:1 的 WCAG AA 对比度；动画尊重 `prefers-reduced-motion: reduce`。

---

## 7. 安全、Sandbox 与审计设计

- **防闪烁脚本安全边界**：注入 `<head>` 的主题初始化脚本仅允许执行只读 `localStorage.getItem("oryxjs-theme")` 与固定字面量判断（`"dark"` / `"light"`），严禁读取 URL 参数、严禁动态 `eval`、严禁拼接用户输入到 `innerHTML`。
- **离线与零外部泄露**：所有字体通过 `@fontsource-variable/*` 随 Vite 构建产出自托管输出，不向第三方字体 CDN 发送用户 IP 或 Referer；不在前端代码、示例卡片或默认状态中硬编码或暴露任何密钥、Token 或真实内网敏感配置（遵守宪章原则 IV）。
- **依赖审计**：新增纯前端包在实施阶段必须通过 `pnpm audit --audit-level=high` 与 `biome check` 门禁。

---

## 8. 已确认决策（Decision Log）

| 编号 | 关键决策 | 已确认结论 | 依据、影响与需同步文档 |
| --- | --- | --- | --- |
| **Q1** | 目标界面范围 | **入口首页（展示密度）+ 基础 Web 管理台（高密度）**，共用一套设计系统 | 一次统一双密度规范，避免首页精美但管理台样式割裂；影响 `oryxjs-ui-style` Skill 骨架配方 |
| **Q2** | 主题模式策略 | **首期即支持 Dark / Light 双主题切换**（顶栏开关 + 完整两套令牌 + 双模式验收） | 基于 `linear.app` 实测 `[data-theme=dark]` 与 `[data-theme=light]` 令牌实现，暗色下不做纯白大区块穿插 |
| **Q3** | 品牌强调色 | **原味 Linear Indigo（`#5e6ad2` / `#7170ff`）克制点缀** + 反色主按钮 | 保持 95% 冷灰中性骨架与极高还原度，绿色（`#27a644`）严格保留给健康/运行语义态 |
| **Q4** | 字体与加载策略 | **自托管开源可变字体 `@fontsource-variable/inter` + `@fontsource-variable/jetbrains-mono`** + CJK 系统回退 | 合规替代商业字体 `Berkeley Mono`，支持内网离线部署；无需改动 `pnpm-workspace.yaml` `allowBuilds` |
| **Q5** | 组件层与依赖架构 | **Tailwind CSS v4 `@theme` 语义令牌 + 自维护轻量 `apps/web/src/components/ui/` + `lucide-react` + `clsx`/`tailwind-merge`** | 零冗余样式包袱、1.5px 细线图标贴合 Linear；复杂浮层（Dialog/Dropdown/Command Menu）未来按需引入无样式无障碍原语 |
| **Q6** | 落盘与 Skill 同步 | 同步产出权威设计文档 + **`oryxjs-ui-style` Skill（双目录同步至 `.agents/skills/` 与 `.claude/skills/`）**，设计阶段不改生产代码 | 兼顾 Antigravity 与 Claude Code 调用入口，严格遵守只读边界 |

---

## 9. 待决问题（未决项显式登记）

| 编号 | 待决问题 / 尚未证实的推测 | 是否阻塞开发 | 后续确认人 / 处理方式 |
| --- | --- | --- | --- |
| **TBD-1** | Phase 2 Console 管理台具体的业务菜单分组与页面清单（如 Agents、Sessions、Memory、Tools、Audit） | **否**（不阻塞 Phase 1） | 随首个管理台业务切片的 `/oryxjs-design-doc` 或 `/speckit-specify` 确认 |
| **TBD-2** | Phase 2 需要复杂键盘交互浮层（Dialog / Dropdown / Command Menu）时，在 Base UI 与 Radix UI 单包间的具体选型 | **否**（不阻塞 Phase 1） | Phase 1 仅包含基础轻量组件，待 Phase 2 引入交互浮层时再做轻量技术选型 |

---

## 10. 验收场景、测试分层与竖切分期

### 10.1 测试与门禁分层

- **自动化单测与工程门禁（Vitest + `pnpm verify` + `pnpm build`）**：
  - 验证 `ThemePreferenceSchema` / `ResolvedThemeSchema` 对合法值、非法字符串、`null`、不支持 `matchMedia` 环境的解析与回退逻辑（纯单测，Mock `localStorage` 与 `matchMedia`）；
  - 验证核心 UI 原语（`Button`、`Badge`、`BentoCard`、`ThemeToggle`）的基本渲染属性与无障碍 `aria-*` 绑定；
  - 每次变更必须全量通过 `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build`。
- **真实浏览器视觉与交互验收（人工 / 浏览器核验，与单测严格区分）**：
  - 在 `1440×900`（桌面）与 `390×844`（移动端）下实测 `http://127.0.0.1:3000/` 的 Dark 与 Light 双主题完整渲染；
  - 检查网络面板确认字体请求全部来自本机静态资源（0 外部字体请求）；
  - 在 Light 模式下执行硬刷新（`Cmd+Shift+R`），确认无从暗色闪白或从亮色闪黑的 FOUC；
  - 验证键盘 `Tab` 焦点环、`prefers-reduced-motion: reduce` 动效降级与既有 `/health`、`/info`、`/metrics` 可访问性。

### 10.2 面向 QA / 验收的白话场景

- **场景 1（默认暗色与 Linear 视觉基准）**：首次打开 `http://127.0.0.1:3000/`（系统为暗色模式）→ 页面呈现 `#08090a` 深黑背景、毛玻璃顶栏、双色 Hero 标题、高反差亮白主按钮与 `1px` 发丝分隔的三列端点 Bento 网格，无横向溢出。
- **场景 2（顶栏一键切换亮/暗主题与持久化）**：点击顶栏主题切换按钮切为亮色 → 全站即时切换为 `#ffffff` / `#f9f8f9` 浅色画布与深碳黑（`#282a30`）反色主按钮；刷新页面后仍保持亮色，且首屏瞬间无暗色闪现。
- **场景 3（Bento 卡片交互与既有端点跳转）**：悬停并点击首页 Bento 卡片中的 `GET /health` → 卡片背景平滑微亮、箭头微移，跳转后 `/health` 正常返回 JSON 状态。
- **场景 4（离线字体加载核验）**：断开公网或查看 DevTools Network 面板刷新页面 → `Inter Variable` 与 `JetBrains Mono Variable` 均由本机 Vite 资源加载成功，无任何外部域名请求失败。
- **场景 5（样式 Skill 复用验证）**：新建或改造 `apps/web` 页面时调用 `/oryxjs-ui-style` → AI 能按 `references/design-tokens.md` 与 `references/components-and-patterns.md` 产出符合双主题与双密度规范的代码，且不出现裸色值硬编码。

### 10.3 竖切分期（喂给 `/oryxjs-feature-dev`）

| 分期 / 切片 | 可独立交付结果 | 依赖 | 涉及包 | 下游承接指令 |
| --- | --- | --- | --- | --- |
| **Phase 1（MVP：设计底座 + 双主题 + 首页 Linear 改造）** | 安装自托管字体与 `lucide-react`；落地双主题 CSS Token、`ThemeProvider`/防闪烁脚本、`ui/` 基础原语、`Navbar` 与首页 `/` Linear 风格重构；通过 `pnpm verify`、`pnpm build` 与双主题浏览器验收 | 无 | `@oryxjs/web` | `请用 /oryxjs-feature-dev 承接 docs/web-linear-design-system.md 的 Phase 1 开发` |
| **Phase 2（Console 管理台骨架与高密度组件扩展）** | 落地 `ConsoleShell`（左侧 `Sidebar` + `Topbar`）、高密度列表/表格行、审计日志块及按需浮层原语，承接后续 Agent/Session/Memory/Audit 管理台业务切片 | Phase 1 | `@oryxjs/web` | `请用 /oryxjs-feature-dev 承接 docs/web-linear-design-system.md 的 Phase 2 开发` |
