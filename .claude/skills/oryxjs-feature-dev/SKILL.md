---
name: oryxjs-feature-dev
description: >-
  End-to-end Spec-Driven feature development and bugfix skill for oryxjs: intakes upstream
  oryxjs-design-doc documents or feature/bug requests, executes H0 readiness checks, drives
  speckit-specify (link-by-reference), clarify, plan, tasks (fixed soft stop), analyze, and
  implement with oryxjs global invariants and Vitest coverage, and outputs a 6-evidence DoD
  report (requirements closure, pnpm verify & build, Mock vs real-env verification split,
  10-invariant audit, code review, and reviewer summary). Trigger phrases include
  「开发这个需求 / 承接设计文档开发 / 做这个功能 / 修复这个缺陷 / 按规范实现 Phase N」.
argument-hint: "上游设计文档路径（可含 Phase 切片）、需求描述或缺陷说明"
user-invocable: true
---

# oryxjs 需求开发 Skill（下游）

## User Input

```text
$ARGUMENTS
```

本 skill 是 `oryxjs-design-doc` 的**下游配对 Skill**，继承 [oryxjs 宪章与工程底线](../oryxjs-design-doc/references/oryxjs-guardrails.md)。核心定位：**承接已拍板设计，不重新发明需求；按包边界与门禁交付，并以自动化测试与可复现证据验收。**

## 总纪律（贯穿全程）

> **能机器判的绝不留给人，机器判不了的绝不自行发挥；只做已确认范围，不凭参考资料加戏。**

- **硬门禁**（不过不放行，不许绕）：
  1. **`pnpm verify` + `pnpm build` 全绿**：按序通过 `biome check`、`typecheck`、`test`、`audit` 与全仓构建（或按边界补跑单包验证后全仓收口）。
  2. **核心路径必有 Vitest 自动化测试**：遵循宪章，Provider 显式路由、ReAct 循环终止与防重复工具调用、`Sandbox` 拒绝无副作用、记忆写后可读、进程重启状态恢复等核心逻辑必须有自动化单测/集成测试覆盖。
  3. **包依赖方向与 10 条全局不变量 0 违规**：详见 [invariants-and-gates.md](./references/invariants-and-gates.md)。
  4. **状态四分法不造假**：严格区分「需求已确认 / 方案已完成 / 代码已实现 / 功能已验证」，**Mock Provider 自动化测试与真实 LLM / MCP / Webhook 联调必须分开登记**，未实测项绝不写成通过。
  5. **授权与工作区边界守恒**：不自动执行 `git commit`、`git push`、建 PR 或生产部署；完整保留用户工作区已有改动。
- **软门禁**（遇到下列任一情况，**立即停下、列出推荐项、依据与影响，等用户确认后继续**）：
  1. 需要新增第三方依赖，或需修改 `pnpm-workspace.yaml` 的 `allowBuilds` 放行原生构建；
  2. 需要变更或新增未拍板的跨包公共契约（`@oryxjs/core` 导出、`/api/v1/*` 端点、SQLite 表结构、`AGENT.md` frontmatter 字段、CLI 子命令）；
  3. 上游设计文档或参考资料与宪章 v1.0.0 或现仓代码冲突；
  4. 第三方 SDK API 在本地 `node_modules` 的 `.d.ts` 类型声明中核实不到；
  5. 实施过程中任务范围发生实质扩张或需要推翻已确认决策。
- **反作弊**：严禁删断言、加 `.skip` / `.only`、用 `@ts-ignore` / `@ts-expect-error` / `as any` / `biome-ignore` 掩盖本次新增问题。

---

## 第 0 步：输入校验与需求分流

解析输入，按下表分流；若需求尚模糊、关键技术选型未拍板或待从 Java/`OryxOS` 文档翻译，先用上游 `/oryxjs-design-doc` 收敛，再进入本 skill。

| 需求形态 | 判定特征 | 执行路径 |
| --- | --- | --- |
| **承接已有设计文档**（推荐） | 已存在 `oryxjs-design-doc` 产出的设计文档（`docs/*-design.md` / `*-technical-solution.md`） | 走第 1~7 步，**直接链接引用**设计文档与已确认决策，不重复发明需求 |
| **标准需求 / 复杂缺陷** | 边界清晰的新功能、跨包能力、缺陷修复或明确 Phase 切片 | 走完整流程（第 1~7 步） |
| **极简定向修复** | 单文件局部小修，0 公共契约 / SQLite 表结构 / 包边界变化 | 用户明确要求直改时：H0 核对 → 修复 + 回归单测 → `pnpm verify` + `pnpm build` + 评审 |
| **仅出方案 / 仅拆任务** | 用户明确只要 `plan.md` 或 `tasks.md`、暂不写实现代码 | 跑到第 4 步或第 5 步停下，据实标注「方案已完成」或待确认状态 |

---

## 第 1 步：H0 开工纪律——必读、前置核对与分支检查

1. **读四样**（实读核实，不凭记忆）：
   - `.specify/memory/constitution.md`（v1.0.0）与 [oryxjs-guardrails.md](../oryxjs-design-doc/references/oryxjs-guardrails.md)；
   - 上游设计文档（如有）与既有相关 `specs/*`；
   - [validation-and-packages.md](./references/validation-and-packages.md) 与 [invariants-and-gates.md](./references/invariants-and-gates.md)；
   - 涉及包的 `package.json` 与 `src/index.ts`。
2. **依赖存在性核对**：对前序切片或跨包依赖的核心类型、接口、迁移与导出在代码库实读确认，绝不把规划文档当已实现代码。
3. **分支与工作区核查**：
   - 运行 `git status --short` 记录用户已有未提交改动（全程保留，严禁擅自清理或回退）；
   - 确认当前分支非 `main`（遵循 `docs/Contributing.md` 的 `main` PR-only 规范；Spec Kit 默认不自动切分支）。

---

## 第 2 步：`/speckit-specify`（链接引用上游设计，不维护漂移副本）

- 若已有上游设计文档：`spec.md` **通过链接引用上游设计文档与已确认决策**，仅补充 Spec Kit 所需的本期切片边界、编号化 `FR-001`~`FR-nnn`、边界排除与验收索引，**绝不复制第二份可能漂移的需求正文**。
- 若无上游设计文档：提炼 WHAT/WHY（背景与来源、P1~P3 用户故事、`FR-*`、明确不做、验收场景、待确认事项）。

---

## 第 3 步：`/speckit-clarify`（仅处理新增缺口与代码冲突）

- 已在宪章或上游设计文档拍板的决策直接带入，绝不反复追问；
- 仅针对本期新增缺口或现仓代码冲突发起定向澄清（每次聚焦一个关键决策并给推荐项）；无新增缺口则直接跳过。

---

## 第 4 步：`/speckit-plan`

调用 `speckit-plan`，完成 Constitution Check 并补齐五段信息：

1. **技术栈与约束**：Node.js `>= 22.13` + 全仓 ESM（相对导入带 `.js`）+ `tsconfig.base.json`（`strict` + `noUncheckedIndexedAccess` + `verbatimModuleSyntax`）+ Zod v4 外部输入校验 + Biome + Vitest + SQLite 显式 `.sql` 迁移。
2. **包落位与文件清单**：明确受影响的 `@oryxjs/*` 包与 `apps/{web,cli}`、`[NEW]` / `[MODIFY]` 文件路径，核查无循环依赖且不反向依赖 React / TanStack。
3. **10 条全局不变量防线**：对照 [invariants-and-gates.md](./references/invariants-and-gates.md) 标明本期守卫点。
4. **测试与验收分层**：列出 Vitest 自动化单测/集成测试（Mock Provider / 临时 `.oryxjs` 工作区）与真实模型 / MCP / Webhook 人工联调项。
5. **原生依赖与锁文件说明**：若新增依赖涉及原生构建，写明 `pnpm-workspace.yaml` `allowBuilds` 变更依据（未获用户确认前不改）。

---

## 第 5 步：`/speckit-tasks` + 固定软停点

1. 调用 `speckit-tasks`，**以可独立验证的业务切片组织任务**，每个任务标注真实文件路径，且**核心路径的 Vitest 测试任务伴随或先于对应实现任务**。
2. **自动比对**：核对任务清单 ↔ 上游设计交付物、受影响包与验收切片是否对齐，确认 `Final Phase` 包含 `pnpm verify`、`pnpm build`、评审与交付收尾。
3. **固定软停点**：输出比对结果，**停下来等用户确认任务清单、改动范围、依赖变化与验证计划后再开始实施**。实施中若范围发生实质变化，必须再次停下确认。

---

## 第 6 步：`/speckit-analyze`（建议）+ `/speckit-implement`

逐任务落地实现，执行三段门禁：

- **写前**：涉及第三方 SDK 的任务，先在本地 `node_modules/<pkg>` 的 `.d.ts` 核实真实 API 与类型签名；核实不到 → 软门禁停下报告。
- **写中**：严格守住 [invariants-and-gates.md](./references/invariants-and-gates.md) 的 10 条全局不变量；文件采用 `kebab-case`，ESM 相对导入带 `.js` 后缀；异常不静默吞掉。
- **写后（任务级 DoD）**：实现与对应 Vitest 测试一起落地，当场运行该包 `test`、`typecheck` 与 `biome check`，红了当场修，不攒到最后。

---

## 第 7 步：需求收尾——六项证据 DoD 与 Reviewer 导读

全部满足才可宣布实现完成，工程证据写回 `specs/<dir>/tasks.md`（如使用）：

| 验收项 | 必须提供的实测证据 |
| --- | --- |
| **1. 需求闭环** | `FR-*` / `Q*` 与任务逐项对应；未完成项明确列出，不以文档代替实现 |
| **2. 全量门禁** | `pnpm verify`（`biome check` → `typecheck` → `test` → `audit`）与 `pnpm build` 实测命令与全绿结果 |
| **3. 测试与行为验收分层** | 明确列出 **Mock 自动化测试通过项** vs **剩余人工/真实联调项**（真 LLM Key / 真 MCP / 真 Webhook / 容器冒烟） |
| **4. 10 条不变量自查** | 逐条对照并运行自查 grep（无 `shell: true`、无裸 `console`、无 `any`/`@ts-ignore`、无反向依赖、无明文密钥） |
| **5. 代码评审** | 优先运行 `open-code-review-delegate`（或 `open-code-review`，无 CLI 时逐文件审阅 `git diff`）；评审意见先核对宪章与既定设计契约，修复有效 Critical/High/Medium 缺陷后复跑全量门禁 |
| **6. Reviewer 导读变更总结** | 直接在对话输出三段式总结（以 `git status --short` / `git diff --stat` 为准）：① **改动点**（按包分组列新增/修改文件与动机，跨包契约改动单独标出）；② **重点 Review 清单**（按风险排序 3~6 条，附文件行级定位）；③ **如何验证**（可复制执行的验证命令与预期结果，末尾重复剩余人工项） |

报告完毕即停止——`git commit`、`git push`、建 PR 与生产部署由用户决定。

---

## References

- [oryxjs-guardrails.md](../oryxjs-design-doc/references/oryxjs-guardrails.md) — `oryxjs` 宪章 v1.0.0、现仓骨架与代码门禁 SSOT。
- [invariants-and-gates.md](./references/invariants-and-gates.md) — `oryxjs` 10 条全局不变量与一键自查命令。
- [validation-and-packages.md](./references/validation-and-packages.md) — Monorepo 包级/全仓验证命令、本地冒烟与验收记录模板。
