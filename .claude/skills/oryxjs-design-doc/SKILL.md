---
name: oryxjs-design-doc
description: >-
  Upstream requirements clarification, architecture design-document synthesis, and Java-to-JS/TS
  design translation skill for oryxjs. Use when the user asks to clarify a feature idea, run
  grill-with-docs rounds, build a Wayfinder exploration map, write a design or technical solution
  document before Spec Kit implementation, or translate Java/OryxOS technical designs, specs, or
  lesson docs into idiomatic TypeScript/Node.js designs for oryxjs. Trigger phrases include
  「顺一下这个需求 / 写个设计文档 / 先聊聊方案 / 画个探索地图 / 把 Java 设计文档翻译成 JS /
  把 OryxOS 技术方案或第 N 节课件转成 oryxjs 设计文档」.
argument-hint: "需求描述、模糊想法，或待翻译的 Java/OryxOS 设计文档/课件路径"
user-invocable: true
---

# oryxjs 需求梳理与设计文档 Skill（含 Java → JS/TS 翻译能力）

## User Input

```text
$ARGUMENTS
```

本 skill 是 `oryxjs-feature-dev` 的**上游配对 Skill**（由 `oryxjs-feature-dev` 驱动 `/speckit-specify` → `clarify` → `plan` → `tasks` → `implement`），约束基线见 [oryxjs 宪章与工程底线](./references/oryxjs-guardrails.md)。核心定位：**先核事实，再讨论方案；翻译保语义不照搬 Java 形态；消除会改变实现方向的不确定性，只产出已拍板的设计文档，不改生产代码。**

## 总纪律（先核事实，再讨论方案；翻译保语义，不照搬 Java 形态）

1. **显式区分四类信息**（任何摸底摘要与设计文档均不得混为一谈）：
   - **现仓代码与运行证据**：`oryxjs` 当前实际上有什么（含真实文件路径、导出契约与端点）；
   - **来源需求与参考设计**：用户输入、接口文档，或待翻译的 Java / `OryxOS` 设计文档与源码；
   - **已生效的宪章与规格**：`.specify/memory/constitution.md`、已批准 `specs/*` 与 `docs/adr/*`；
   - **尚未证实的推测**：待继续调查或须用户拍板的选型与边界。
   - **冲突显式亮明**：遇到“Java 原文档与 `OryxOS/CLAUDE.md` 历史收敛口径冲突”“参考设计越过 `oryxjs` 宪章边界”或“文档假设的底座已存在不同实现”时，必须摊开冲突双方，不能静默吞掉。
2. **先读 SSOT、优先续接原文档**：先读 `.specify/memory/constitution.md` 与已有 `docs/` / `specs/`；属于既有设计或分期文档的延续时，优先续接原文档，不另起炉灶制造漂移副本。
3. **会话记忆仅作线索**：涉及具体包名、接口、Zod Schema、配置键、环境变量与路由，必须实读代码或文档核实，不凭记忆下结论。
4. **已确认口径与宪章红线不反复追问**：宪章 v1.0.0 已锁定的硬约束直接沿用；确需偏离或修订宪章时，必须明确列出原因、影响范围与需同步的文档后再请用户裁决。
5. **局部边界与 YAGNI**：首阶段严禁提前引入分布式协调、多租户、SSO、容器/microVM 强隔离、重型 Agent 框架（LangChain/LangGraph）或复杂工作流编排；邻近未纳入模块不“顺便重构”。
6. **严守只读与授权边界**：本 skill 只做调研、翻译映射、决策收敛与文档落盘，**严禁修改 `packages/*`、`apps/*` 生产代码，严禁自动执行 `git commit`、`git push` 或部署操作**，并完整保留工作区用户已有改动。

---

## 第 0 步：需求与翻译分流

解析输入，按下表决定执行路径：

| 模式 | 判定特征 | 执行路径 |
| --- | --- | --- |
| **模式 A：原生需求单会话直出**（默认） | 单一新功能、架构切片或 1 个会话可拍板的中等需求 | 第 1 步（核事实）→ 第 2 步（逐轮拍板）→ 第 3 步（纯合成落盘）→ 第 4 步（出口核验与交接） |
| **模式 B：Java → JS/TS 设计文档翻译与适配** | 输入指向 Java 设计文档、`OryxOS` 技术方案/课件/Spec/Java 源码，或明确要求“把 Java 转成 JS 设计文档” | **必读** [java-to-js-translation.md](./references/java-to-js-translation.md) → 第 1 步（双边摸底 + 四栏拆解）→ 第 2 步（逐轮拍板 JS 选型与差异）→ 第 3 步（落盘含 §11 对照表）→ 第 4 步（反 Java 泄漏核验与交接） |
| **模式 C：Wayfinder 跨会话探索** | 跨多包、整阶段建设（如从零翻译整份 `TechnicalSolution.md` 到多期设计）或迷雾重、单会话装不下 | 第 1 步（核事实）→ 落盘探索地图 `docs/wayfinder/<topic>/map.md` + frontier tickets → 跨会话逐票走第 2 步消解迷雾并记入 `Decisions so far` → 迷雾清零后走第 3 步合成总设计文档 |

---

## 第 1 步：事实摸底（核清四类信息再开口）

在向用户提任何决策问题前，静默完成以下核实：

1. **读 `oryxjs` SSOT 与现仓底座**：
   - 必读 `.specify/memory/constitution.md`、`package.json`、`pnpm-workspace.yaml`、`docs/Contributing.md`、`docs/Deployment.md` 及相关 `specs/`；
   - 核查现仓已有实现（如 `@oryxjs/core` 的 `ApiResponse`、`OryxError`、`RequestContext`/`ProfileContext` on `AsyncLocalStorage`、`pino` logger，`packages/{provider,memory,tool,storage}` 当前占位，`apps/web` 与 `apps/cli` 现有骨架与端点），避免重复发明已有底座。
2. **模式 B 专属摸底（读全源文档并四栏拆解）**：
   - 完整读取 Java 源设计文档/源码；若源文档来自 `OryxOS`，同步核对 `../OryxOS/CLAUDE.md` 的「来源文档的历史差异与当前依据」以剔除已废止旧设计；
   - 按 [java-to-js-translation.md](./references/java-to-js-translation.md) 把源内容拆为四栏：**① 跨语言必保不变量**、**② Java → TS 必译惯用法**、**③ Java 专属废弃/N/A 项**、**④ 需用户拍板的 JS 侧选型差异**。
3. **输出简明「四类信息摸底摘要」**：列出已核实事实、生效基线、冲突项及待裁决列表（模式 B 附初版《Java → JS 映射与待裁决差异》；模式 C 同步落盘 `map.md` 框架，先请用户确认 `Destination` 与 `Out of scope`）。

---

## 第 2 步：`grill-with-docs` 逐轮推进关键决策

- **单点聚焦节奏**：**每轮只推进一个关键决策**（禁止把一串开放问题一次抛给用户）；必须给出推荐项、依据与影响，优先使用 `ask_question` 或编号选项降低拍板成本。
- **决策推进顺序**（跳过宪章或已有设计已定项，不重复追问）：
  1. **目标、核心/扩展分期与 YAGNI 边界**（明确本期切到哪、排除哪些远期能力）；
  2. **模式 B 专属：JS/TS 技术选型与差异裁决**（如 SQLite 驱动与迁移工具、LLM SDK 选型及禁用自动执行方式、YAML/frontmatter 解析、调度器与文件监听方案、是否需要 `allowBuilds` 原生构建）；
  3. **Monorepo 包落位与依赖方向**（映射至 `packages/{core,provider,memory,tool,storage}` 与 `apps/{web,cli}`，严守零循环依赖、禁反向依赖 React/TanStack）；
  4. **数据模型、Zod 契约、REST/CLI/管理台交互与异步边界**（`ApiResponse`、SQLite 迁移、`AsyncLocalStorage`、`AbortSignal`、并发互斥）；
  5. **Sandbox 安全、审计脱敏、验收分层与竖切分期**（Mock 自动化测试 vs 真实模型/MCP 联调、后续 `/speckit-specify` 切片粒度）。
- **不可逆决策沉淀**：遇到影响跨包契约或长期演进的不可逆取舍，提示在 `docs/adr/NNNN-*.md` 沉淀 ADR。
- **收束确认**：所有关键决策拍板后，复述精简《已确认决策汇总》，获用户确认后再进入合成落盘。

---

## 第 3 步：纯合成——落盘设计文档

> **合成铁律**：只汇总已核实事实与已确认决策，0 条未决问题被静默写成实现假设。同一需求只维护一份权威设计正文，供下游 Spec Kit 直接引用。

按 [design-doc-template.md](./references/design-doc-template.md) 落盘：
- 总技术方案或阶段性总设计：`docs/<topic>-technical-solution.md`（若为用户明确指定的全局架构文档，可落 `docs/TechnicalSolution.md`）；
- 单模块/单需求设计：`docs/<topic>-design.md`；
- 必须完整覆盖模板中的 **10 项核心要素**；**模式 B（Java → JS/TS 翻译）还必须包含第 11 节《Java → JS/TS 翻译对照与差异裁决表》**。

---

## 第 4 步：出口条件核验与 Spec Kit 下游交接

- **出口条件（缺一不可）**：
  1. 关键业务与技术选型决策已全部由用户确认；
  2. 剩余不确定项已显式登记在《待决问题》并标明「是否阻塞开发」；
  3. 四类信息界限清晰，无越界生产代码改动（`git status` 仅新增设计文档或探索地图）；
  4. **模式 B 额外核验（反 Java 泄漏检查）**：全篇 0 处未转译的 Java 专属实现词汇（如 `@Bean`/`ThreadLocal`/JPA Entity/`hibernate.ddl-auto`/`SecurityManager`/Picocli/Maven/`pom.xml`/`.oryxos/` 等），所有模块均落位到真实 `@oryxjs/*` 包，且 §11 对照表完整无漏。
- **交接给 `/oryxjs-feature-dev`（驱动 Spec Kit 下游）**：输出文档路径、已确认决策摘要与阻塞状态，并给出可直接执行的下游指令（`/oryxjs-feature-dev` 将以链接方式喂给 `/speckit-specify`，不复制第二份漂移正文）：
  - 单切片：`请用 /oryxjs-feature-dev 承接 <文档路径> 开发`
  - 多切片：`请用 /oryxjs-feature-dev 承接 <文档路径> 的 Phase 1（<切片名>）开发`

---

## References

- [oryxjs-guardrails.md](./references/oryxjs-guardrails.md) — `oryxjs` 宪章 v1.0.0 红线、现仓真实骨架快照与工程门禁速查。
- [java-to-js-translation.md](./references/java-to-js-translation.md) — Java (`OryxOS`) → TypeScript/Node.js (`oryxjs`) 翻译法则、包/技术栈映射、反照搬红灯清单与差异裁决库。
- [design-doc-template.md](./references/design-doc-template.md) — 《oryxjs 需求与技术设计文档》10+1 要素模板与 Wayfinder 探索地图模板。
