---
name: oryxjs-ui-style
description: >-
  Linear-inspired UI design system and styling skill for oryxjs (apps/web). Use whenever styling,
  redesigning, or building pages, layouts, themes (dark/light), or UI components in apps/web
  (TanStack Start + React 19 + Tailwind CSS v4). Trigger phrases include「改样式 / 用 Linear 风格 /
  按设计规范写页面 / 调整深浅色主题 / 审查 UI 样式 / style this page」.
argument-hint: "目标页面、组件路径或样式改造需求（如 apps/web/src/routes/index.tsx）"
user-invocable: true
---

# oryxjs UI Style Skill（Linear 设计语言）

## User Input

```text
$ARGUMENTS
```

本 Skill 指导 `oryxjs` Web 层（`apps/web`）的视觉设计与样式开发，权威架构与决策基线见 [`docs/web-linear-design-system.md`](../../../docs/web-linear-design-system.md)。

---

## 1. 适用范围与硬性边界

1. **适用技术栈**：仅用于 `apps/web`（`@oryxjs/web`：TanStack Start + React 19 + Tailwind CSS v4 + `lucide-react` + `clsx` / `tailwind-merge`）。
2. **禁止越界**：
   - **严禁**修改 `packages/*` 或 `apps/cli`，**严禁**让任何 `packages/*` 反向依赖 React 或 TanStack；
   - **严禁**改动既有后端 API / 探活端点契约（`/health`、`/info`、`/metrics`、`/api/v1/*`）；
   - **严禁**引入重型 UI 框架（AntD、MUI、Chakra）或依赖外网的字体/图标 CDN；
   - **严禁**引入商业付费字体 `Berkeley Mono`。
3. **代码门禁**：所有 `.ts`/`.tsx`/`.css` 修改必须遵守 `biome.json`（禁止裸 `console.log`、禁止显式 `any`）并通过 `pnpm verify` 与 `pnpm build`。

---

## 2. 五大 Linear 视觉铁律

1. **微步灰度层级优于厚重阴影**：
   - Dark 模式以 `#08090a` 为主画布，通过 `#0f1011` → `#141516` → `#191a1b` → `#1c1c1f` 的细微亮度递进区分层级；
   - Light 模式以 `#ffffff` 为主画布，通过 `#f9f8f9` → `#f4f2f4` → `#eceaef` 递进，避免高饱和渐变或重度浮雕投影。
2. **亚像素发丝描边与 Bento `gap-px` 网格**：
   - 使用 `--border-hairline`（标准屏 `1px`，Retina `0.5px`）配合低透明描边（Dark `5%–8%` 白，Light `5%–8%` 黑）；
   - 多格展示区优先使用 `gap-px` 配合描边底色切出无缝内分割线，而非每张卡片外再套厚边框和巨大外边距。
3. **95% 冷灰中性骨架 + 反色主 CTA + 克制 Indigo 点缀**：
   - 界面主体保持极度克制的冷灰中性色；
   - 首要操作采用高反差反色按钮（Dark `#e5e5e6` 底 + `#08090a` 字；Light `#282a30` 底 + `#ffffff` 字）；
   - Linear Indigo（`#5e6ad2` / `#7170ff`）仅用于品牌强调、`primary` 按钮、键盘焦点环、活动标签与 `Beta` 徽章；**绿色（`#27a644`）严格保留给服务健康 / Agent 运行中语义状态**。
4. **自托管可变字体与双色层次排版**：
   - 正文使用 `@fontsource-variable/inter`（启用 `cv01`、`ss03`、`opsz`）+ 中文系统字体回退；数字与代码使用 `@fontsource-variable/jetbrains-mono`（启用 `tabular-nums` 与 `slashed-zero`）；
   - 展示级标题采用「一级亮字主句 + 三级灰字副句」两段式双色结构，字距收紧至 `-0.022em`。
5. **Dark / Light 双主题与双密度一等公民**：
   - 任何组件与页面类名必须同时兼容 `[data-theme="dark"]` 与 `[data-theme="light"]`，**禁止硬编码单主题十六进制色值或 `bg-neutral-950` / `text-white`**；
   - 根据页面定位显式选用 **展示密度（Landing：宽呼吸、`max-w-[1280px]`）** 或 **控制台密度（Console：Sidebar + Topbar、紧凑 `h-9/h-10` 列表行）**。

---

## 3. 样式改造与新页面开发 SOP（4 步）

### 第 1 步：核对现状与确定密度

1. 先读取 [`apps/web/src/styles/app.css`](../../../apps/web/src/styles/app.css) 与 `apps/web/src/components/ui/`，确认当前已落地的 Token 与可复用组件（**优先复用，不重复造轮子**）。
2. 按需加载本 Skill 的两份参考文档：
   - 查色板、字阶、圆角、阴影与 `@theme` 类名 → 读 [design-tokens.md](./references/design-tokens.md)；
   - 查骨架、Bento 网格、按钮、徽章、列表与日志块配方 → 读 [components-and-patterns.md](./references/components-and-patterns.md)。
3. 明确目标属于 **展示密度（Landing）** 还是 **控制台密度（Console）**，避免把营销大留白混入高密度运维表格，或把拥挤表格塞入首页。

### 第 2 步：基于语义 Token 与 `ui/` 原语构建

1. 所有颜色、边框、背景、文字一律使用语义 Tailwind 类（如 `bg-bg-primary`、`bg-bg-panel`、`text-text-primary`、`text-text-tertiary`、`border-border-translucent-strong`、`bg-brand`）。
2. 若当前文件尚未导入完整 Token，先按 [design-tokens.md](./references/design-tokens.md) 补全语义变量，再写页面样式。
3. 图标统一使用 `lucide-react`，默认 `strokeWidth={1.5}`，尺寸控制在 `14px`–`18px`（`size-3.5` / `size-4`）。

### 第 3 步：补齐六态、键盘可访问性与细节

1. **六态完整**：交互组件必须定义 **正常、悬停（`hover:`）、键盘焦点（`focus-visible:` 2px Indigo 环）、禁用（`disabled:`）、加载（`loading`）、错误** 状态。
2. **微交互节制**：按钮按压使用 `active:scale-[0.97]`，过渡时长 `150ms–200ms`，并全局尊重 `prefers-reduced-motion: reduce`。
3. **中英文混排**：英文/数字标签与状态指标加 `tabular-nums`，中文段落适当控制行高 `1.6` 且不强行套用过紧的英文 `-0.022em` 字距（仅大标题使用 `-0.02em`）。
4. **无闪烁主题支持**：涉及 `<head>` 或主题切换时，确保仅通过 `html[data-theme="dark" | "light"]` 驱动样式，并保持 `<head>` 内联防闪烁初始化逻辑只读白名单校验。

### 第 4 步：双主题视觉验收与工程门禁

在交付前完成以下核验：
1. 在代码层面核查无裸色值硬编码；
2. 若启动本地开发/预览服务，在 **Dark 与 Light 两种主题** 及 **桌面（1440px）与移动端（390px）** 下检查对比度、对齐与溢出；
3. 运行 `pnpm verify` 与 `pnpm build`，确认全仓门禁通过。

---

## 4. Anti-Patterns 严格禁令

| 禁止做法（Anti-Pattern） | 为什么禁止 | 正确替代方案 |
| --- | --- | --- |
| 硬编码 `bg-neutral-950`、`text-white`、`bg-black`、`#111` | 切到 Light 模式直接失效或对比度崩溃 | 使用 `bg-bg-primary`、`text-text-primary`、`bg-button-invert` 等语义类 |
| 大面积霓虹紫/青荧光渐变背景、大面积 Blur Glow 光斑 | 属于廉价 AI 模版味，违背 Linear 克制工业质感 | 用 `#08090a`/`#0f1011` 微步灰度 + `inset 0 1px` 顶边微光 + `1px` 发丝线 |
| 给每张卡片加厚边框 + `shadow-xl` + 大圆角 `rounded-3xl` | 显得臃肿沉重，失去锐利感 | 使用 `rounded-lg`（8px）或 `rounded-xl`（12px）+ `gap-px` 发丝网格 |
| 引入外部 Google Fonts CDN 或付费 `Berkeley Mono` | 违反离线私有部署与版权合规红线 | 使用自托管 `@fontsource-variable/inter` 与 `@fontsource-variable/jetbrains-mono` |
| 用绿点/绿色按钮做主品牌 CTA | 混淆品牌操作与系统健康/运行语义态 | 主 CTA 用 `invert`（反色）或 `primary`（Indigo），绿点仅用于健康/运行状态 |
| 在非控制台列表硬塞营销大号留白，或在首页堆砌密密麻麻表单 | 密度失衡，影响可扫视性 | 严格区分 `LandingShell` 与 `ConsoleShell` |
| 在组件内写 `console.log` 或 `any` 类型 | 触发 `biome.json` 门禁直接失败 | 使用结构化错误处理与精确 TypeScript / Zod 类型 |

---

## 5. 视觉与工程验收自检清单

- [ ] **双主题完整**：Dark（`#08090a`）与 Light（`#ffffff`）下文字与背景均满足 WCAG AA 对比度，无白底白字或黑底黑字。
- [ ] **零裸色硬编码**：页面/组件中不直接出现脱离 Token 的 `neutral-*`、`zinc-*`、`gray-*` 或裸 Hex。
- [ ] **发丝与微步层级**：容器边界清晰锐利（`border-border-translucent-strong` / `border-border-primary`），无多余重阴影。
- [ ] **字体与数字对齐**：等宽代码/耗时/版本号/指标使用 `font-mono tabular-nums`。
- [ ] **六态与键盘可达**：所有按钮与链接具备清晰 `focus-visible` Indigo 焦点环及按压/禁用态。
- [ ] **响应式无溢出**：`390px` 与 `1440px` 视口下无横向滚动条、无截断遮挡。
- [ ] **动效降级**：在 `prefers-reduced-motion: reduce` 下动画停止或瞬时完成。
- [ ] **门禁全绿**：`pnpm verify`（`check` + `typecheck` + `test` + `audit`）与 `pnpm build` 全部通过。

---

## 6. References

- [design-tokens.md](./references/design-tokens.md) — Dark / Light 完整 CSS 变量、Retina 发丝线、字阶/OpenType、动效与 Tailwind CSS v4 `@theme inline` 映射。
- [components-and-patterns.md](./references/components-and-patterns.md) — 双密度页面骨架、Navbar、双色标题、Button、Bento `gap-px` 网格、Badge/StatusDot、高密度列表与代码/日志块标准配方。
