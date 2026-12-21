# Feature Specification: Agent 运行日志与 CLI 排查（L3）

**Feature Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支）\
**Feature Dir**: `specs/015-agent-runtime-logging`\
**Created**: 2026-12-19\
**Status**: Draft · 已完成 Clarify，可进入 Plan\
**Input**: [`docs/agent-runtime-logging-design.md`](../../docs/agent-runtime-logging-design.md) 全文，以及 [`docs/structured-logging-design.md`](../../docs/structured-logging-design.md) §4、§5、§7、§11（L3）；参考既有规格 [`007`](../007-workspace-and-provider/spec.md)、[`008`](../008-react-session-and-cli/spec.md)、[`009`](../009-tool-mcp-and-notify/spec.md) 及前置公共日志规格 [`014`](../014-structured-logging/spec.md)。

**上游约束与链接引用（单一事实来源，不在此复制整份设计）**：

- 项目宪章：[`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)（v2.0.0 — 原则 II、III、IV、V、VI、VII 及技术栈约束）
- 主设计稿：[`docs/agent-runtime-logging-design.md`](../../docs/agent-runtime-logging-design.md)
  - 排障目标与范围：§1（G1–G4）
  - 事件归属与边界：§2
  - 现有行为与依据：§3
  - 关联标识、生命周期与事件字典：§4（§4.1、§4.2）
  - 执行顺序、关键失败分支与上下文传递：§5（§5.1、§5.2）
  - CLI 查询示例与既有审计核对入口：§6（§6.1、§6.2）
  - 信息边界与错误分类：§7
  - 决策记录、待核对项与验收场景：§8、§9、§10
- 共享日志契约：[`docs/structured-logging-design.md`](../../docs/structured-logging-design.md) §4（公共字段与级别）、§5（`traceId` 校验与继承）、§7（脱敏、异常摘要与审计边界）、§11（L3 位置及与 L2/L5 的独立边界）
- 关联既有规格：
  - [`specs/007-workspace-and-provider/spec.md`](../007-workspace-and-provider/spec.md)（模型路由与模型审计双失败语义）
  - [`specs/008-react-session-and-cli/spec.md`](../008-react-session-and-cli/spec.md)（ReAct 循环、上限、会话保存、CLI 双流分离与退出码）
  - [`specs/009-tool-mcp-and-notify/spec.md`](../009-tool-mcp-and-notify/spec.md)（内置工具、MCP 接入与沙箱授权边界）
  - [`specs/014-structured-logging/spec.md`](../014-structured-logging/spec.md)（前置 L1 公共字段、强脱敏与 CLI 流分离；已在当前分支 `7ba1b9d` 提交）

> **状态区分说明**：本规格严格区分**已确认需求**（需求主体与验收底线，含 2026-12-21 澄清固化的 `PC-2` Option A）与**待选/待核对方案**（见 [待确认项](#pending-confirmations-待确认项) `PC-1`、`PC-4`，以及设计稿中标注为“建议值”的细粒度字段/级别策略，须在 Plan 阶段核定并固化）。

## Clarifications

### Session 2026-12-21

- Q: 当外部 MCP 工具仅返回通用失败而无稳定结构化原因时，本批验收是否要求在工具失败日志中必须标注 `source="mcp"`？ (FR-010 / PC-2) → A: Option A — 在不改变 `McpToolAdapter` / `ToolResult` 返回语义的前提下，仅在 `ToolLookup` 上增加可选来源查询能力（由 `ToolRegistry` 透出已有 `"builtin" | "mcp"`），使经注册表的 MCP 工具稳定输出 `source="mcp"`、`reason="tool_failed"`；既有精简实现缺少该可选方法时省略 `source` 且仍记 `reason="tool_failed"`，严禁解析错误文案。

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - 按运行标识隔离同一会话的两次提问并还原运行终态 (Priority: P1)

作为使用或维护 CLI 的开发者，当我在同一段对话中连续发出两次提问、或在上游链路下并发触发多次 Agent 处理时，我希望每次处理都拥有独立的运行标识（`runId`），并与父级链路标识（`traceId`）正确关联，使我能从诊断日志中准确区分每次提问的起点、总耗时、推理轮次、模型与工具调用计数，以及会话是否已保存成功。

**Why this priority**: 无法区分同会话多次运行与真实终态，是当前 Agent 排障的根本阻塞。该故事交付最小可用闭环（G1 + G2 主干）：先确保“一次处理一个 `runId`、终态互斥且仅在保存成功后报告完成”。

**Independent Test**: 无需真实模型、外部网络或日志平台，使用可控模拟模型与临时工作区，在同一父链路下并发触发两次运行、再独立触发一次新提问；同时模拟会话加载失败、预先取消、正常完成、达到迭代上限与保存失败等路径，校验 `traceId`、`runId`、互斥终态与计数字段的隔离性和准确性。

**Acceptance Scenarios**:

1. **Given** 已存在一个合法父 `traceId`，**When** 在该链路下并发发起两次 Agent 处理（跨多次异步等待），**Then** 两次运行共享同一个父 `traceId`、拥有互不相同的 `runId`，各自的轮次与调用计数互不污染，结束后恢复外层上下文且不残留本次运行标识。
2. **Given** 没有外层父 `traceId`（例如独立 CLI 对话），**When** 用户在同一会话内连续提问两次，**Then** 每次处理各自生成独立的 `runId` 与链路 `traceId`（若调用方传入合法显式 `traceId` 则沿用之，非法值跳过并新建），可从日志明确拆分为两次独立运行。
3. **Given** 一次运行进入处理入口但随后在预先取消、输入校验失败或会话获取失败处中止，**When** 查看该次运行日志，**Then** 仍记录运行起点（含 `runId`）与唯一终态（取消或失败），`iterations` 为 `0`，无虚构的模型或工具调用计数。
4. **Given** 一次运行完成推理（含正常结束与达到最大迭代上限），**When** 会话保存成功，**Then** 仅输出一条 `agent_run_completed` 终态（正常结束为 `info`，达到上限为 `warn`）；**When** 会话保存失败（即使已经达到迭代上限），**Then** 输出 `agent_session_save_failed` 与唯一终态 `agent_run_failed`（阶段为 `session_save`），**严禁**先输出 `agent_run_completed`。

---

### User Story 2 - 追踪多轮推理、模型、内置工具与 MCP 调用及失败归因 (Priority: P1)

作为排障人员，当某次回答异常、耗时过长或未执行预期操作时，我希望在同一个 `runId` 下按时间与轮次（`iteration`）看到每次模型调用（`llmCallId`）和工具调用（安全的 `toolCallId` 与按序编号 `toolIndex`）的结果、耗时与受控失败原因，并能清晰区分“工具被拒绝/失败但运行继续回答”“模型调用失败”“审计写入失败”“工具列表校验失败”与“双失败”，避免同一故障被多层重复记成多次调用失败。

**Why this priority**: 单有运行终态无法定位慢点或故障根因。一个事实只有一个记录位置（设计 §2），是准确还原多轮执行链路并避免重复计数的前提。

**Independent Test**: 使用模拟模型、内置测试工具与模拟 MCP 适配器，分别构造多轮多工具调用、工具被沙箱拒绝后继续回答、MCP 通用失败、非法或重复工具调用批次、找不到模型适配器、模型失败、模型成功后审计失败、模型与审计双失败、工具成功后审计失败及非法/疑似凭据工具调用 ID 等场景，核对事件顺序、唯一归属、计数、失败主因及脱敏结果。

**Acceptance Scenarios**:

1. **Given** 一次运行包含两轮推理，第一轮请求调用工具且被沙箱拒绝，第二轮模型基于失败结果给出最终回答并成功保存会话，**When** 按 `runId` 检查日志，**Then** 可看到按轮次递增的 `llm_call_completed`（含 `llmCallId`、耗时、结束原因、工具请求数与 Token 用量）与 `tool_call_failed`（含 `toolIndex`、合法 `toolCallId`、原因 `sandbox_denied`），且最终终态为 `agent_run_completed`、`toolFailures=1`，说明工具失败未必然中止本轮运行。
2. **Given** 模型返回的某批工具调用存在缺失 ID、缺失名称或重复 ID，**When** 执行器在调度前整批校验失败，**Then** 记录 `agent_tool_calls_rejected`（含受控原因）且无任何工具被实际调度执行，最终记录 `agent_run_failed`。
3. **Given** 运行配置的模型来源未注册/找不到适配器，**When** 进入模型调用阶段，**Then** 不输出 `llm_call_started` 或 `llm_call_failed`，运行终态记录 `agent_run_failed` 且阶段为 `model`、原因为 `provider_not_found`，`modelCalls` 为 `0`。
4. **Given** 模型返回有效结果后其审计记录写入失败，**When** 运行中止，**Then** 依次看到 `llm_call_completed`、`llm_audit_write_failed`（复用同一 `llmCallId`）与 `agent_run_failed`（阶段为 `model_audit`），**不得**将该场景重报为 `llm_call_failed`。
5. **Given** 模型调用失败且其审计记录写入也失败，**When** 运行中止，**Then** `llm_call_failed` 与 `llm_audit_write_failed` 各记录一次，运行终态主因仍归于 `model`，保留原始异常传播顺序。
6. **Given** 工具执行成功后其审计记录写入失败，**When** 运行中止，**Then** 依次看到 `tool_call_completed`、`tool_audit_write_failed`（关联本次 `toolIndex`/安全 `toolCallId`）与 `agent_run_failed`（阶段为 `tool_audit`），不自动重跑工具。
7. **Given** 工具调用为外部 MCP 工具且返回通用失败（无可靠结构化原因分类），**When** 工具经注册表（实现可选来源查询）解析执行，**Then** 失败日志必须标注 `source="mcp"`、`reason="tool_failed"`；**When** 使用未提供该可选查询方法的既有精简 `ToolLookup` 实现，**Then** 省略 `source` 且仍记 `reason="tool_failed"`；两种情况下均**不得**通过解析任意错误文案猜测超时、限流或权限拒绝。
8. **Given** 模型返回的原始工具调用 ID 不符合安全格式或疑似凭据，**When** 输出该次工具事件，**Then** 日志省略原始 `toolCallId`（业务侧原始 ID 保持不变），但仍保留 `runId`、`iteration` 与 `toolIndex` 以供定位。

---

### User Story 3 - 守住脱敏边界并兼容既有日志策略与日志故障降级 (Priority: P2)

作为安全负责人与运维人员，我希望即使在 `debug` 排查级别或异常失败分支下，Agent 运行日志也只记录受控摘要与合法数值计数，不写入对话原文、工具载荷、原始会话标识或异常堆栈；且当日志写入本身失败或上游仅提供精简日志接口时，Agent 推理、工具执行、审计与会话保存行为均不受影响。

**Why this priority**: 运行日志细化了每轮与每次调用的观测面，若脱敏或降级防线出现缺口，会直接违反宪章原则 IV（密钥零容忍）并可能干扰业务主流程。

**Independent Test**: 构造包含疑似密钥的对话消息、工具参数与输出、路径、MCP 环境变量、原始异常对象、含用户标识的原始会话 ID 以及缺失/异常 Token 用量；在 `debug` 与 `error` 场景下检查最终输出文本，并注入会抛错的日志目标验证业务结果不变。

**Acceptance Scenarios**:

1. **Given** 用户输入、模型回复、推理文本、工具参数/输出、命令、路径、URL、MCP 环境变量或异常文本中嵌入预设敏感样本，**When** 以 `debug` 级别运行成功与失败两条路径，**Then** 最终运行日志输出中敏感样本出现次数为 `0`，原始 `sessionId` 不出现，`inputTokens`/`outputTokens`/`totalTokens` 在有效时保持原数值类型、缺失或异常时为 `null`。
2. **Given** 下层日志输出抛出异常或磁盘/管道不可写，**When** 执行完整的会话获取、推理、工具调用与保存流程，**Then** 业务返回结果、工具执行次数、审计写入结果、取消语义与会话提交均不改变，也不触发额外重试。
3. **Given** 既有调用方仅向模型服务提供最小日志能力（仅包含 `error` 方法），**When** 触发模型调用与审计失败，**Then** 保持向后兼容，不因缺少新日志方法导致运行时崩溃。

---

### User Story 4 - 在独立 CLI 的 stderr 完成筛选还原并衔接审计查询 (Priority: P3)

作为使用 CLI 排查问题的开发者，我希望在保持 `stdout` 仅输出对话/命令结果的前提下，通过调整 `LOG_LEVEL` 在 `stderr` 获得所需的运行事件（`warn` 保持默认精简，`info` 还原主要结果，`debug` 展开迭代与起点细节），并能依据文档示例用 `jq` 区分同会话两次运行、容忍混杂的非 JSON 提示行，以及明确知道何时转查既有审计表、为何临时模式无持久记录。

**Why this priority**: 交付可操作、可复核的 CLI 排查闭环（G4），将 L3 运行日志与既有 L1 流分离及审计查询规则无缝衔接。

**Independent Test**: 分别在 `warn`、`info`、`debug` 级别下捕获独立 CLI 的 `stdout` 与 `stderr`（包含临时模式 `--ephemeral` 与混有友好提示文本的 `stderr` 样本），验证输出分流、运行筛选、单次运行事件还原与文档排查指引的准确性。

**Acceptance Scenarios**:

1. **Given** 开发者运行 `LOG_LEVEL=debug oryxjs chat --agent default --ephemeral 2>agent.log` 并完成同一会话的两次提问后退出，**When** 执行文档提供的 `jq` 筛选命令（先列出 `agent_run_*` 终态，再按指定 `runId` 投影时间线），**Then** `stdout` 中混入的日志行数为 `0`，`jq` 忽略 `stderr` 中的非 JSON 友好提示行不中断，且能清晰区分两次提问各自的 `runId`、轮次、调用结果与是否保存。
2. **Given** 开发者在默认级别（`warn`）或 `info` 级别下排查运行问题，**When** 查阅排查文档，**Then** 文档清晰说明不同级别的可见事件范围、`--ephemeral` 模式不写数据库无持久化审计记录、以及独立 CLI 进程日志不会进入集中日志平台（Loki/Grafana）。
3. **Given** 持久模式下需要核对模型/工具历史调用，**When** 按文档指引使用日志中的 `traceId` 转向 [`structured-logging-design.md` §6.3](../../docs/structured-logging-design.md#63-仅当请求确实触发了-agent-调用) 查询既有审计表，**Then** 文档明确指出无持久 `llmCallId` 关联键时模型日志仅能做候选匹配，审计写入失败时对应记录可能不存在。

---

### Edge Cases

- **预先取消 vs 运行中取消 vs 模型内部超时**：进入处理前已取消仍须生成 `runId`、记录运行起点与 `agent_run_cancelled`（`iterations=0`）；上游主动取消终态为 `agent_run_cancelled`（`warn`），模型适配器内部超时为 `agent_run_failed`（`error`，原因 `timeout`）。若取消信号在会话保存期间到达，终态以实际返回或抛错为准。
- **空输入或非法输入**：输入校验失败仍须在运行上下文内归因于 `stage=input`，输出唯一终态 `agent_run_failed`，`iterations=0`。
- **缺失终态日志**：进程被强制终止、日志被 `LOG_LEVEL` 过滤或输出丢失时可能找不到终态事件；排查文档须明确缺少终态代表“证据不足”，**不能**直接推断运行失败。
- **耗时口径不可直接相加**：模型与工具耗时仅涵盖各自实际调用（不含审计写入），运行总耗时涵盖会话获取、循环、审计和保存；子步骤耗时之和可能大于或小于总耗时，文档与验收须避免误判。
- **独立调用无运行上下文**：单独调用 Provider、工具或 CLI 启动阶段连接/发现/关闭 MCP 时，保留确实存在的字段（如 `traceId`、原有告警字段），**不得**虚构 `runId` 或把启动期 MCP 告警归入某一轮运行。
- **MCP 关闭与启动故障隔离**：遵循规格 [`009`](../009-tool-mcp-and-notify/spec.md)，连接/发现/关闭阶段故障继续按原有独立告警事件记录，不影响无运行上下文语义。
- **计数不依赖日志级别**：`modelCalls`、`toolCalls`、`toolFailures` 与 `iterations` 必须从实际执行点累积，即便当前 `LOG_LEVEL=warn` 过滤掉了 `info`/`debug` 事件，终态中的统计数字仍须准确无误。
- **非法显式 `traceId`**：遵循 [`structured-logging-design.md` §5](../../docs/structured-logging-design.md#5-请求链路并发与失败处理) 校验规则，跳过非法值且不回显，新建 UUID 替代。
- **与 L2 Web 入口解耦**：当前 Web 探活/认证请求未调用 Agent，不能把缺少 Web/Grafana 数据作为 L3 缺陷。

---

## Requirements _(mandatory)_

### Functional Requirements

> 标注说明：`已确认` = 本批必须满足的需求；`待确认 / 建议值` = 上游设计中标注为建议值或需在 Plan 阶段核定的细节（汇总于 [待确认项](#pending-confirmations-待确认项)）。

- **FR-001**（已确认 · 上游 §1 / §4.1）：系统**必须**在每次进入 Agent 处理入口（`process`）之初即建立独立运行标识 `runId`（服务端生成的唯一 UUID，不接受外部指定），并建立覆盖取消检查、输入校验、会话获取、ReAct 循环、审计写入与会话保存的完整运行作用域；获取会话后补充既有 `profile` 与 `userId` 上下文时**必须**保持原有 `traceId` 与 `runId` 不变，退出后恢复父作用域。
- **FR-002**（已确认 · 上游 §4.1 / [`structured-logging-design.md` §5](../../docs/structured-logging-design.md#5-请求链路并发与失败处理)）：运行内 `traceId` **必须**按“合法父上下文 → 经校验的显式输入 → 新生成 UUID”优先级确定，非法候选跳过且不回显；运行内事件携带 `traceId`、`runId` 及已知的 `agentName`、`channel`、`storeMode`（未知则省略），仅把允许字段投影到日志。
- **FR-003**（已确认 · 上游 §2 / §4.1）：独立调用 Provider、工具或在对话开始前执行 MCP 连接/发现/关闭时，系统**必须**仅保留实际存在的上下文与告警字段，**严禁**虚构 `runId`、`iteration` 或归入某次用户提问。
- **FR-004**（已确认 · 上游 §4.2 / §5.1）：系统**必须**按事件单一归属原则记录运行生命周期、会话、ReAct、模型、工具与审计写入事件（完整字典、建议级别与字段见 [设计 §4.2](../../docs/agent-runtime-logging-design.md#42-事件字典)），确保同一异常不会在多层重复记为多次调用失败：
  - 外层（`AgentService`）负责运行起点、会话获取/保存结果与唯一终态；
  - 推理循环（`ReActLoop`）负责迭代、上下文组装与工具调用批次校验失败；
  - 模型服务（`ProviderService`）负责模型调用开始/完成/失败与模型审计写入失败；
  - 工具执行器（`ToolExecutor`）统一负责内置与 MCP 工具的调度开始/完成/失败（含可识别的沙箱拒绝）与工具审计写入失败。
- **FR-005**（已确认 · 上游 §4.2 / §5.1）：每次运行**必须**最多输出一条终态事件，且 `agent_run_completed`、`agent_run_failed`、`agent_run_cancelled` 三者严格互斥：
  - 仅在会话保存成功后才允许输出 `agent_run_completed`（`stopReason` 区分 `completed` 与 `max_iterations_reached`）；
  - 阻断性故障输出 `agent_run_failed`，携带受控 `stage`（取自固定枚举：`input`、`session_load`、`prompt`、`model`、`model_audit`、`tool_validation`、`tool`、`tool_audit`、`session_save`）与 `reason`（未知为 `unknown`，严禁从原始错误文案猜测）；
  - 上游主动取消输出 `agent_run_cancelled`；
  - 终态统计（`durationMs`、`iterations`、`modelCalls`、`toolCalls`、`toolFailures`）**必须**从实际执行点累积，不依赖日志级别是否输出。
- **FR-006**（已确认 · 上游 §4.1）：每次准备实际调用模型适配器时**必须**生成独立 `llmCallId`（UUID），供该次调用的开始、结果与 `llm_audit_write_failed` 共用；每轮工具调用**必须**按调度顺序从 `1` 编号 `toolIndex`，即使模型返回的原始 `toolCallId` 被省略仍可唯一定位。找不到模型适配器时不发 `llm_call_started` / `llm_call_failed`，仅在运行终态记录 `stage=model`、`reason=provider_not_found`。
- **FR-007**（已确认 · 上游 §5.1）：系统**必须**严格区分调用结果与审计写入结果：
  - 调用结果事件先于对应的审计写入执行；审计成功不额外输出 `info` 事件；
  - 模型成功后审计写入失败记 `llm_call_completed` → `llm_audit_write_failed` → `agent_run_failed(stage=model_audit)`，不得重报 `llm_call_failed`；
  - 模型与审计双失败时各记一次，运行终态主因仍为 `model`，保留原始异常传播顺序；
  - 工具成功后审计写入失败记 `tool_call_completed` → `tool_audit_write_failed` → `agent_run_failed(stage=tool_audit)`，不自动重跑工具。
- **FR-008**（已确认 · 上游 §4.2 / §5.1）：工具调用列表整批校验失败（缺失 ID、缺失名称或重复 ID）时，系统**必须**记录 `agent_tool_calls_rejected`（含对应受控原因）且**零**工具调度执行；单个工具被拒绝或执行失败时若循环可继续，**不得**直接中止整轮运行，后续保存成功仍可记录 `agent_run_completed` 并如实保留 `toolFailures`。
- **FR-009**（已确认 · 上游 §4.1 / §7）：耗时 `durationMs` **必须**使用单调时钟计算、非负（毫秒）：模型与工具调用沿用现有审计计时（不含审计写入），运行总耗时覆盖会话获取、循环、审计和保存；Token 用量沿用 `inputTokens`、`outputTokens`、`totalTokens`，缺失或异常保持 `null`，禁止为补齐数据额外调用模型、重试工具或重复写审计。
- **FR-010**（已确认 · 上游 §7 / [`structured-logging-design.md` §7](../../docs/structured-logging-design.md#7-脱敏异常和审计边界)）：所有运行日志（含 `debug` 级别与失败分支）**必须**复用 L1 公共字段保护与强脱敏策略，并额外遵守 Agent 信息边界：
  - **严禁**记录用户输入、回复、Prompt、推理文本、消息历史、工具参数/输出、命令、路径、URL、MCP 环境变量、原始异常/堆栈、SDK 请求对象以及含 `userId` 的原始 `sessionId`；
  - 工具名仅输出已注册且允许记录的名称（未知记为 `unknown`）；模型、Provider、MCP 名称仅取已校验配置别名；
  - `toolCallId` 须通过安全格式与非凭据校验（建议 1–128 位 `[A-Za-z0-9_-]`），不合格时省略且不改写业务侧原始 ID；
  - 工具失败仅按受控错误类型/明确信号归因（`unauthorized`、`invalid_args`、`unavailable`、`sandbox_denied`），无法可靠分类时记 `tool_failed`；须在不改变 `McpToolAdapter` / `ToolResult` 返回语义的前提下，在 `ToolLookup` 增加可选来源查询能力（由 `ToolRegistry` 透出已有 `"builtin" | "mcp"`），使经注册表的 MCP 工具失败稳定标注 `source="mcp"`，旧精简实现缺少该可选方法时省略 `source`；**严禁**解析任意错误文案猜测原因。
- **FR-011**（已确认 · 上游 §5.2）：日志输出失败**不得**改变业务返回值、工具执行、审计结果、取消语义或会话提交，也不得触发重试；扩展模型服务日志注入能力时**必须**兼容既有仅实现 `error` 方法的调用方。
- **FR-012**（已确认 · 上游 §6 / [`structured-logging-design.md` §4](../../docs/structured-logging-design.md#4-日志字段与事件约定)）：CLI **必须**将装配好的同一 logger 注入 Agent 运行组件并继续仅写入 `stderr`，确保 `stdout` 不受任何诊断日志污染；遵循既有 `LOG_LEVEL` 过滤（CLI 默认 `warn`），并在事件级别上满足默认精简（`warn`）、主要结果可见（`info`）、逐步细节展开（`debug`）的分层（具体各事件级别以 [设计 §4.2](../../docs/agent-runtime-logging-design.md#42-事件字典) 建议值为基线，在 Plan 核定）。
- **FR-013**（已确认 · 上游 §6）：交付**必须**配套更新 CLI 排查查询说明（含 `LOG_LEVEL=debug` 运行示例、兼容非 JSON 提示行的 `jq` 筛选与单次 `runId` 时间线还原示例、缺少终态/被过滤/`--ephemeral` 无持久记录说明、以及持久模式下按 `traceId` 核对既有审计表的入口链接与候选匹配局限说明）。
- **FR-014**（已确认 · 上游 §1 / 宪章原则 II、III、V）：本批改造**严禁**重写 ReAct 推理循环控制流、**严禁**改变既有业务返回值/重试策略/沙箱拦截顺序/审计存储契约与数据库 Schema、**严禁**新增运行时依赖或将独立 CLI 日志上送至 Loki/Grafana。

### Key Entities

- **AgentRun（一次运行）**：一次 `AgentService.process()` 调用的生命周期边界，由 `runId` 唯一标识，关联父 `traceId`、`agentName`、`channel`、`storeMode`、总耗时与统计计数。
- **IterationScope（推理轮次）**：单次运行内从 `1` 开始递增的 ReAct 循环轮次作用域（`iteration`），退出后恢复外层运行作用域；未进入循环时终态 `iterations` 为 `0`。
- **LlmCallObservation（模型调用观测）**：以单次模型适配器调用为单位的观测记录，由 `llmCallId` 关联开始、完成/失败与对应审计写入失败事件；仅用于日志内关联，不作为数据库主键。
- **ToolCallObservation（工具调用观测）**：单轮内按调度顺序从 `1` 编号（`toolIndex`）的工具调用观测记录，附带通过安全校验的可选 `toolCallId`、安全工具名、来源标识与受控失败原因。
- **RunTerminalEvent（运行终态事件）**：单次运行互斥的唯一结束事实（`agent_run_completed`、`agent_run_failed` 或 `agent_run_cancelled`），承载总耗时、轮次、调用/失败计数以及 `stopReason` 或 `stage`/`reason`。

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**（运行隔离与关联准确性）：在同一父链路下并发运行多次、以及同一会话连续提问多次的验证中，**100%** 的运行拥有唯一 `runId`，**0** 起出现跨运行轮次或计数串号，**100%** 的运行结束后外层上下文恢复干净。
- **SC-002**（终态互斥与保存门禁）：覆盖正常完成、达到上限、会话加载失败、预先取消、输入校验失败、模型故障、审计故障、工具批次校验失败与保存失败等全部预设分支中，每运行终态事件数严格等于 **1**（异常强制终止场景除外），且保存失败场景下 `agent_run_completed` 出现次数严格为 **0**。
- **SC-003**（归因与计数保真度）：覆盖模型/工具单失败、审计单失败、双失败、无适配器与工具沙箱拒绝后继续回答的测试中，重复上报为不同调用失败的次数为 **0**，主因阶段分类准确率达 **100%**，日志过滤（`warn` 级别）下终态计数与实际执行次数差异为 **0**。
- **SC-004**（信息安全与无副作用）：在 `debug` 与失败分支注入预设敏感样本（对话、工具载荷、路径、凭据、原始会话 ID、疑似凭据调用 ID）时，最终运行日志中的敏感泄漏率为 **0%**；有效 Token 数值保持原数值类型的比例为 **100%**；因日志抛错或缺少新日志方法导致的业务失败数为 **0**。
- **SC-005**（CLI 分流与排查可用性）：分别在 `warn`、`info`、`debug` 级别下捕获独立 CLI 输出，混入 `stdout` 的诊断日志行数为 **0**；使用混有友好提示行的 `stderr` 样本运行排查命令，零解析崩溃且排查人员可在 **1 分钟内**凭 `runId` 区分同会话两次运行并还原轮次、调用结果及是否保存。
- **SC-006**（工程门禁与范围边界）：全仓离线验证门禁与构建 100% 通过，且 Mock 自动化验证与真实 PostgreSQL / 模型 / MCP 联调结果分开记录；数据库迁移变更、业务返回语义变更与 Loki/Grafana 采集变更数均为 **0**。

---

## Non-Goals (Out of Scope)

以下内容明确不属于本批（L3）范围：

- **重写推理循环或改变业务语义**：不重构 ReAct 控制流，不改变工具调度顺序、重试策略、取消判断、沙箱拦截规则、会话提交规则、CLI 交互与退出码、或模型/工具审计入库契约。
- **修改数据库或持久化关联键**：不新增表、字段或迁移（例如不在 `llm_calls` 中增加 `llm_call_id` 或 `run_id`）。
- **上送独立 CLI 日志到 Loki / Grafana**：首期日志平台仅采集生产 Web 容器（见 [`docs/logging-platform-design.md`](../../docs/logging-platform-design.md)）；不能以 Grafana 查不到 CLI 日志判定 L3 失败。
- **Web 请求接入与发布流程**：不修改 L2 的 HTTP 入口逻辑、不推进 L4 部署/轮转与 L5/L6 日志平台部署。

---

## Assumptions & Prerequisites (前置依赖与假设)

### 前置依赖

- **前置 L1 公共日志基础**（[`specs/014-structured-logging/spec.md`](../014-structured-logging/spec.md)）：`createLogger`、强脱敏、异常摘要、`traceId` / `release` 保护字段与 CLI 双流分离已在本分支 `7ba1b9d` 落地（注意：设计稿顶部仍标“未实施”，Plan 阶段须基于当前代码核对实际导出）。
- **既有业务底座规格**：[`007`](../007-workspace-and-provider/spec.md)（模型路由与审计）、[`008`](../008-react-session-and-cli/spec.md)（ReAct、会话与 CLI）、[`009`](../009-tool-mcp-and-notify/spec.md)（内置工具、MCP 与沙箱）。
- **无需新增依赖或数据库迁移**：沿用现有 Node.js >= 22.13、`AsyncLocalStorage`、`pino`、`zod` 与既有审计表。

### 默认假设

- 当前 [`packages/core/src/context/request-context.ts`](../../packages/core/src/context/request-context.ts) 仅承载 `traceId`、`profile`、`userId`，需在 Plan/Implement 最小化扩展运行上下文；当前 [`AgentService`](../../packages/core/src/agent/agent-service.ts) 在获取会话之后才建立上下文，需前移至入口。
- CLI 排查命令假设本地终端已安装 `jq`（见设计 §6.1）。
- 在 `--ephemeral` 模式下仅使用内存存储，运行结束后无数据库审计记录可查。

---

## Pending Confirmations (待确认项)

以下事项来自 [`docs/agent-runtime-logging-design.md` §9](../../docs/agent-runtime-logging-design.md#9-待核对项) 及 §4.2，均**不阻塞**本需求规格定稿，属于待选/待核对方案，须在进入 Clarify / Plan 时明确：

| 编号 | 事项                                                                                                                                                     | 分类                               | 当前状态与影响                                                                                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PC-1 | **上下文与 logger 的最小类型扩展方式**（`core` 导出、`AgentRunContext` 形态、Provider 日志注入兼容接口）                                                 | 待选方案（Plan 核定）              | 不阻塞需求规格。需在 Plan 列明涉及的导出与类型变更，并验证仅实现 `error` 的既有 Provider 调用方保持零破坏兼容。                                                             |
| PC-2 | **MCP 失败来源标识与错误分类**（`ToolLookup` 可选来源查询 vs 改动 `McpToolAdapter` / `ToolResult`）                                                      | **已确认（2026-12-21，Option A）** | 不改变 `McpToolAdapter` / `ToolResult` 返回语义；仅在 `ToolLookup` 增加可选来源查询能力（`ToolRegistry` 透出 `"builtin"                                                     | "mcp"`），使经注册表的 MCP 工具失败稳定标注 `source="mcp"`、`reason="tool_failed"`；旧精简实现缺该可选方法时省略 `source`，严禁解析错误文案。 |
| PC-3 | **模型日志与 `llm_calls` 审计记录的逐次精确关联**                                                                                                        | 已按本期非目标收敛                 | 本期明确**仅支持基于 `traceId` + 时间/模型/工具名的候选匹配**（不修改数据库）；如后续需要逐次精确关联，需另立规格评估持久化契约变更。                                       |
| PC-4 | **各事件默认级别与字段命名细则**（[`设计 §4.2`](../../docs/agent-runtime-logging-design.md#42-事件字典) 中标为“建议值”的项目，及 `toolCallId` 校验正则） | 待选方案（Plan 固化）              | 建议沿用设计 §4.2 默认级别（`info` 看结果、`debug` 看起点与过程、`warn`/`error` 看拒绝与异常）与 `^[A-Za-z0-9_-]{1,128}$` 校验规则；若需调整应在 Plan/Contract 中显式登记。 |
