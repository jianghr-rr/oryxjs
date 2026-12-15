# oryxjs 设计文档与探索地图模板

本文件提供两套标准模板：
1. **《oryxjs 需求与技术设计文档》模板**（覆盖 10 项核心要素 + 模式 B 必填第 11 节翻译对照表，直接供 `/oryxjs-feature-dev` 与 `/speckit-specify` 引用承接）
2. **Wayfinder 探索地图模板**（`docs/wayfinder/<topic>/map.md`，用于跨会话大工程或迷雾探索）

---

## 模板一：《oryxjs 需求与技术设计文档》

```markdown
# <需求 / 专题名称> — 需求与技术设计文档

- **文档状态**：草案 / 需求已确认（等待 `/oryxjs-feature-dev` 承接）
- **生成模式**：模式 A（原生需求）/ 模式 B（Java → JS/TS 翻译适配）/ 模式 C（Wayfinder 收敛）
- **来源输入**：<需求描述 / 接口文档 / 原 Java 文档或课件路径（如 `../OryxOS/docs/TechnicalSolution.md`）>
- **日期**：YYYY-MM-DD
- **已生效宪章与规格（仅引用，不复制正文）**：`.specify/memory/constitution.md`（v1.0.0）、`specs/<NNN>-<slug>/`、`docs/adr/<NNNN>-*.md`

---

## 1. 目标与非目标

### 1.1 本期目标（In Scope）
- G1：<可核对的业务或架构目标>

### 1.2 明确非目标与局部边界（Out of Scope / YAGNI）
- 宪章阶段边界排除项（如分布式协调、多租户、SSO/RBAC、容器/microVM、重型 Agent 框架等）
- 邻近包、路由、UI 页面不“顺便重构”的局部边界声明
- 来源参考资料提及但本期未纳入的能力

---

## 2. Monorepo 包边界与受影响模块

- **依赖方向核查**：`packages/*` 间无循环依赖，严禁反向依赖 `react` 或 `@tanstack/*`；`apps/web` 与 `apps/cli` 仅作为接入层复用内核。

| Workspace 包 / 应用 | 职责定位 | 影响级别 | 改动摘要 |
| --- | --- | --- | --- |
| `packages/core` (`@oryxjs/core`) | <内核抽象 / 上下文 / 编排> | 新增 / 修改 / 复用 | <...> |
| `packages/provider` (`@oryxjs/provider`) | <LLM Provider 显式映射与适配> | <...> | <...> |
| `packages/memory` (`@oryxjs/memory`) | <MemoryService / 长期记忆> | <...> | <...> |
| `packages/tool` (`@oryxjs/tool`) | <OryxTool / Sandbox / MCP / Notify> | <...> | <...> |
| `packages/storage` (`@oryxjs/storage`) | <SQLite 迁移与仓储实现> | <...> | <...> |
| `apps/web` (`@oryxjs/web`) | <TanStack Start HTTP `/api/v1/*` 与管理台> | <...> | <...> |
| `apps/cli` (`@oryxjs/cli`) | <`commander` 命令与 `CliChannel`> | <...> | <...> |

---

## 3. 现状证据与已生效基线

- `<实际文件路径>`：<经实读代码确认的现仓已有能力或占位结构，如 `@oryxjs/core` `api-response.ts` / `request-context.ts`>
- **已识别冲突（如有）**：<显式写出“现仓事实 vs Java 原文档 vs 历史差异收敛 vs 宪章约束”的冲突与裁决>

---

## 4. 核心概念、数据模型与 Zod 契约

- **TypeScript 领域契约与 Zod Schema**：<核心接口、`z.object(...)` 运行时校验边界（HTTP 请求 / Tool 入参 / 配置 / `AGENT.md` frontmatter）>
- **SQLite 持久化表结构（如涉及）**：<表名、字段、索引与显式 `.sql` 迁移策略；不依赖运行时隐式同步>
- **工作区文件系统约定（如涉及）**：<`.oryxjs/` 目录结构、`AGENT.md`、`MEMORY.md`（`CORE` / `ARCHIVAL`）、`oryxjs.db`>

---

## 5. 关键流程、状态流转与异步并发设计

- **主流程与状态流转**：<步骤或 Mermaid `flowchart` / `stateDiagram-v2`>
- **异步控制与上下文透传**：
  - `AsyncLocalStorage` 透传范围（`traceId`、`profile` 等）与清理边界
  - 超时与取消策略（`AbortSignal` / `AbortController`，如 invoke 60s 超时返回 504）
  - 并发互斥（如单进程调度防重叠锁 `Set<string>`）与失败降级（不吞异常、不伪造状态）

---

## 6. 外部接口、CLI 与前端交互契约

- **REST API（`/api/v1/*`）**：`<METHOD> <path>`、Zod 请求校验、响应遵循 `ApiResponse<T>` 与 `OryxError` 映射
- **CLI 命令（`@oryxjs/cli`）**：<子命令名称、参数、轻命令 vs 运行时命令边界、退出码与 JSON 输出>
- **Web 管理台交互（`@oryxjs/web`，如涉及）**：<页面路由、正常 / 空态 / 加载 / 禁用 / 失败态与只读/运行控制边界>

---

## 7. 安全、Sandbox 与审计设计

- **Sandbox 前置拦截**：文件读写（工作区路径归一化与穿越检查）、Shell（参数数组 `shell: false` + 白名单 + 超时）、HTTP / Notify（域名白名单）
- **密钥与脱敏**：环境变量注入占位；`pino` `REDACT_PATHS` 与审计入库前脱敏；严禁密钥进入 Prompt、日志、审计表或前端响应
- **审计落库**：`llm_calls` / `tool_invocations` 成功、失败与拒绝均真实落盘

---

## 8. 已确认决策（Decision Log）

| 编号 | 关键决策 | 已确认结论 | 依据、影响与需同步文档 |
| --- | --- | --- | --- |
| Q1 | <决策问题> | **A（已确认）**：<结论> | <理由、影响范围；若涉及新增原生构建依赖需注明 `pnpm-workspace.yaml` `allowBuilds`> |

---

## 9. 待决问题（未决项显式登记）

| 编号 | 待决问题 / 尚未证实的推测 | 是否阻塞开发 | 后续确认人 / 处理方式 |
| --- | --- | --- | --- |
| TBD-1 | <问题描述> | 是 / 否 | <确认前不静默写成实现假设> |

---

## 10. 验收场景、测试分层与竖切分期

- **测试与门禁分层**：
  - **自动化单测 / 集成测试（Vitest）**：<基于 Mock Provider / 本地临时 `.oryxjs` 工作区验证核心不变量；`pnpm verify` + `pnpm build`>
  - **真实联调与人工验收**：<需真实 LLM API Key / 真实 MCP Server / 真 Webhook 的验证项，显式与 Mock 验证区分>
- **面向 QA / 验收的白话场景**：
  - **场景 1（<场景名>）**：<操作步骤> → <用户可见或可检查的预期结果>
- **竖切分期（喂给 `/oryxjs-feature-dev`）**：

| 分期 / 切片 | 可独立交付结果 | 依赖 | 涉及包 | 下游承接指令 |
| --- | --- | --- | --- | --- |
| Phase 1（MVP） | <...> | 无 | `@oryxjs/core` 等 | `请用 /oryxjs-feature-dev 承接本文档 Phase 1 开发` |

---

## 11. Java → JS/TS 翻译对照与差异裁决表（模式 B 必填，模式 A 可删）

| Java (`OryxOS`) 原设计项 | 映射类型 | `oryxjs` 目标设计与包落位 | 差异理由 / 关联决策 |
| --- | --- | --- | --- |
| <原 Java 类/模块/机制> | 语义保真 / 惯用法重构 / 选型差异重构 / Java 专属剔除 (`N/A`) | <`oryxjs` 目标包、文件或技术实现> | <理由或 `Q#`> |
```

---

## 模板二：Wayfinder 探索地图（`docs/wayfinder/<topic>/map.md`）

适用于跨多包、整阶段翻译（如整份 `TechnicalSolution.md` 分期设计）或迷雾尚重、单会话无法直接合成总设计文档的场景：

```markdown
<!-- label: wayfinder:map -->
# 地图：<大工程 / 专题名>

## Destination

<产出一份什么样的可交接 `oryxjs` 设计文档；本图默认只做调研、翻译映射与裁决，不改生产代码>

## Notes（已核实的现仓事实、Java 源对照与生效基线）

- `oryxjs` 现仓基线：<已有包、导出契约、路由与约束>
- 来源设计 / Java 原文档：<路径与历史差异剔除说明（如有）>
- 已生效宪章与 ADR：`.specify/memory/constitution.md` 等

## Decisions so far（已关闭 ticket 的拍板结论）

- `<ticket 编号>`：<一句话结论> → [ticket 链接](tickets/001-xxx.md)

## Open tickets（前沿可认领列表）

- [001 <待消解问题 / 选型切片>](tickets/001-xxx.md) — frontier，可立即认领
- [002 <后续问题>](tickets/002-xxx.md) — blocked by 001

## Not yet specified（尚未证实的推测与迷雾区）

- <在范围内、但信息不足尚无法开票的问题>

## Out of scope（明确不做 / YAGNI）

- <明确排除的远期能力与非目标范围>
```
