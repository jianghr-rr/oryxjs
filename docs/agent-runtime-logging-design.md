# Agent 运行日志设计

> 2026-12-21 · L3（[`specs/015-agent-runtime-logging`](../specs/015-agent-runtime-logging/spec.md)）已完成离线实施与 Mock / 自动化验收；真实 PostgreSQL、真实模型与真实 MCP 联调待单独验收。本文定义 Agent 执行时记录哪些事件、由谁记录、如何根据日志还原一次运行。
> 公共字段、日志格式、请求 ID 校验和脱敏沿用[应用结构化日志设计](structured-logging-design.md)。采集范围见[日志平台设计](logging-platform-design.md)。本文只补充 Agent 运行语义。

## 1. 排障目标与范围

用户在 CLI 发出一条消息后没有得到预期回复。开发者应该能在日志中找到这次运行，判断它停在哪一步、哪个调用耗时最长、工具是否被拒绝、最终有没有保存会话。

一次 `AgentService.process()` 调用称为一次**运行**。同一段对话中连续提问两次，就是两次运行。每次运行包含零到多轮 ReAct 迭代，每轮最多发起一次模型调用，随后可能调度多次工具。

- **G1**：用 `traceId` 找到相关运行，用 `runId` 隔离同一链路内的多次运行。
- **G2**：区分运行、模型、工具、审计写入和会话保存的结果。能判断失败是否阻断本轮。
- **G3**：仅凭事件、耗时和受控原因排查问题，无需把对话或工具内容写入运行日志。
- **G4**：在当前 CLI 即可查询；明确哪些情况还需查已有审计记录。

本设计不改变推理、工具调度、沙箱、会话提交、审计存储或命令交互，不增加接口、数据库字段或采集服务。

## 2. 事件由谁记录

一个事实只有一个记录位置。外层负责整轮结果，内层负责具体调用结果，避免同一个异常经过三层就被记录成三次调用失败。

| 位置 | 负责的事件 | 边界 |
| --- | --- | --- |
| [CLI 装配](../apps/cli/src/runtime.ts) / [CliChannel](../apps/cli/src/cli-channel.ts) | 提供现有 CLI logger 和存储模式 | 不记录输入、回复，不重复记录运行结束。 |
| [AgentService](../packages/core/src/agent/agent-service.ts) | 运行开始、会话获取与保存、运行终态 | 只有这里能判断整轮是否提交。 |
| [ReActLoop](../packages/core/src/agent/react-loop.ts) | 迭代、上下文组装、工具调用列表校验、达到上限 | 不重复输出 Provider 或工具的结果。 |
| [ProviderService](../packages/provider/src/provider-service.ts) | 模型调用摘要、调用失败、模型审计写入失败 | 以一次适配器调用为单位，不能推断 SDK 内部的网络尝试次数。 |
| [ToolExecutor](../packages/core/src/agent/tool-executor.ts) | 授权、参数校验、工具执行、可识别的沙箱拒绝、工具审计写入失败 | 内置工具和 MCP 工具统一在此记录调度结果。 |
| [MCP 客户端](../packages/tool/src/mcp-client-service.ts) | 连接、发现和关闭阶段已有的告警 | 连接可能早于用户输入，不能归到某一轮运行。 |

## 3. 已有行为与设计依据

[宪章 v2.0.0](../.specify/memory/constitution.md)、[模型调用规格](../specs/007-workspace-and-provider/spec.md)、[会话规格](../specs/008-react-session-and-cli/spec.md)和[工具规格](../specs/009-tool-mcp-and-notify/spec.md)约束业务结果与审计行为。下面是源码现状，后续章节为拟议日志行为。

- 当前 CLI 在启动对话前加载配置、连接数据库或选择内存存储、注册工具并连接 MCP。无效配置或启动失败可能发生在任何运行开始之前。Web 的 ping 和 me 请求没有调用 Agent。
- 当前 AgentService 在获取会话之后建立请求上下文；循环返回后检查取消信号，再保存会话。达到迭代上限也会返回可保存的结果。工具返回失败时，循环可把结果交给模型继续处理。
- [Provider 的审计处理](../packages/provider/src/provider-service.ts)区分调用失败、写入失败和两者同时失败。工具审计写入失败则从执行器抛出。运行日志须保留这些区别。
- [当前上下文](../packages/core/src/context/request-context.ts)没有 runId 或轮次；[审计表](../packages/storage/prisma/schema.prisma)有 trace_id，工具表另有 tool_call_id，模型表没有与日志预先约定的调用 ID。不能把新日志字段当作已存在的数据库关联键。

## 4. 关联标识与字段契约

### 4.1 每个标识的生命周期

| 字段 | 生成和使用规则 |
| --- | --- |
| `traceId` | 沿用合法父上下文 → 经校验的显式输入 → 新 UUID。独立 CLI 每条消息建立新链路。作为查找现有审计记录的入口，不能假设全局唯一。 |
| `runId` | 进入 process 时由服务端创建 UUID，包括预先取消、输入不合法和会话加载失败的情况；不接受用户指定。 |
| `agentName`、`channel`、`storeMode` | 取已校验的配置名和实际入口。当前为 cli，存储模式为 postgres 或 memory，由装配层提供；未知则省略。 |
| `iteration` | 从 1 开始的当前轮次，仅出现在该轮事件。终态用 `iterations` 表示已进入的轮数，未进入循环为 0。 |
| `llmCallId` | 每次准备调用模型适配器时生成 UUID；同一调用的开始、结果、写审计失败共用。仅在日志内关联，不用作 llm_calls.id。 |
| `toolCallId`、`toolIndex` | 原调用 ID 来自模型，须通过 §7 的安全校验。每轮按调度顺序从 1 编号，即便 ID 不可记录，也能用 runId、iteration、toolIndex 定位。 |
| `durationMs` | 单调时钟计算，单位毫秒。模型、工具耗时沿用已有审计的调用计时，不含审计写入；运行耗时包含会话获取、循环、审计和保存。子步骤耗时不能与整轮耗时相加。 |
| `stage`、`reason` | 失败时使用固定阶段和原因。阶段取 input、session_load、prompt、model、model_audit、tool_validation、tool、tool_audit、session_save。未知原因用 unknown，禁止从原始错误文本猜测。 |

运行内事件携带 traceId、runId、agentName、channel；只有相应作用域补充轮次或调用 ID。独立调用 Provider、工具或启动 MCP 时，保留确实存在的字段，不虚构 Agent 运行。

### 4.2 事件字典

表中级别为建议值，受现有 `LOG_LEVEL` 过滤。info 用于还原主要结果，debug 才展开逐步过程。生命周期事件的 `module` 为 agent，模型为 provider，工具为 tool。

| event | 级别 | 触发条件与附加字段 |
| --- | --- | --- |
| `agent_run_started` | info | 每次进入 process 一次，记录 maxIterations。 |
| `agent_session_loaded`、`agent_session_saved` | debug | getOrCreate 返回、save 返回，分别记录 durationMs。取到新建的内存对象不代表已经落库。 |
| `agent_session_load_failed`、`agent_session_save_failed` | error | 对应步骤抛错，记录 durationMs、reason，随后结束运行。 |
| `agent_iteration_started`、`agent_context_loaded` | debug | 进入轮次、组装 Prompt 成功。后者仅记录耗时和可用工具数。 |
| `agent_tool_calls_rejected` | error | 调用列表校验失败，reason 为 missing_id、missing_name 或 duplicate_id。校验整批通过前不调度。 |
| `llm_call_started` | debug | 实际进入适配器前，记录 provider、model、timeoutMs。找不到适配器时不发。 |
| `llm_call_completed` | info | 取得有效模型结果，记录 provider、model、durationMs、finishReason、toolCallCount 和三项 Token 用量。 |
| `llm_call_failed` | error；主动取消为 warn | 记录 provider、model、durationMs 和可证实的 reason，如 timeout、rate_limited、cancelled、upstream。 |
| `llm_audit_write_failed` | error | 复用已有审计异常记录，带 llmCallId（如有）、callOutcome 和受控原因。 |
| `tool_call_started` | debug | 调度器收到工具请求，尚未通过授权；不代表已发生副作用。 |
| `tool_call_completed` | info | 工具成功返回，带安全工具名、durationMs。 |
| `tool_call_failed` | warn / error | 拒绝、无效请求、可恢复的失败或取消记 warn；执行异常记 error。带 reason、durationMs，已知时加 retryable。 |
| `tool_audit_write_failed` | error | 带本次工具关联字段、callOutcome。保留原有抛错语义，不重跑工具。 |
| `agent_run_completed` | info；达到上限为 warn | 只有保存成功后记录。stopReason 沿用 completed 或 max_iterations_reached。 |
| `agent_run_failed`、`agent_run_cancelled` | error / warn | 分别代表阻断性故障、上游主动取消。记录 stage、reason。 |

三个运行终态互斥，都带 durationMs、iterations、modelCalls、toolCalls、toolFailures。modelCalls 数实际发起的适配器调用；toolCalls 数进入调度器的请求（含被拒绝的请求）；toolFailures 数失败的工具请求。审计写入失败不改变调用计数。计数从实际执行点累积，不依赖日志是否输出。

## 5. 执行顺序和失败处理

```mermaid
flowchart TD
    A[开始运行并建立上下文] --> B[检查取消和输入，获取会话]
    B --> C[进入迭代，组装上下文]
    C --> D[调用模型，记录调用结果，再写审计]
    D --> E{工具调用列表}
    E -->|无调用| H[检查取消并保存会话]
    E -->|合法| F[逐个执行工具，分别记录结果和审计]
    F --> G{达到迭代上限}
    G -->|否| C
    G -->|是| H
    H -->|成功| I[agent_run_completed]
    E -->|缺失或重复标识| J[agent_run_failed]
    H -->|保存失败| J
```

### 5.1 记录事实的时间点

调用结果描述模型或工具本身，先于对应的审计写入。审计成功不额外写一条 info。只有运行终态描述这次提问是否完成。以下场景是排障时容易混淆的分支：

| 场景 | 应看到的事件与结论 |
| --- | --- |
| 会话获取失败 | started → session_load_failed → run_failed；iterations=0，无模型调用。 |
| 配置中找不到适配器 | run_failed，stage=model、reason=provider_not_found；没有实际模型调用。 |
| 模型返回后审计写入失败 | llm_call_completed → llm_audit_write_failed → run_failed，stage=model_audit。不能重报为 llm_call_failed。 |
| 模型失败且审计也失败 | llm_call_failed 和 llm_audit_write_failed 各一次；run_failed 主因仍为 model，保留原始异常传播顺序。 |
| 工具被沙箱拒绝，下一轮正常回答 | tool_call_failed，reason=sandbox_denied；若保存成功则 run_completed，toolFailures=1。 |
| 工具执行成功，审计写入失败 | tool_call_completed → tool_audit_write_failed → run_failed，stage=tool_audit。工具可能已产生副作用，不能据此重放。 |
| 达到上限后保存失败 | session_save_failed → run_failed，stage=session_save。不能先输出 run_completed。 |
| 上游取消与超时 | 识别终止来源，主动取消用 run_cancelled，模型内部超时用 run_failed。已开始调用的结果和审计按原流程记录。若信号在保存期间到达，以实际返回或抛错为准。 |

表中省略部分事件前缀。输入校验、上下文组装等没有专用失败事件的阶段，直接在运行终态记录失败阶段与原因。外层不能只根据通用 INTERNAL_ERROR 或错误文案猜测失败位置；在故障发生处标记本次调用的失败阶段，运行终态只采用实际向上抛出的主因。

### 5.2 日志如何随异步调用传递

- 在第一次取消检查前建立运行作用域，包住取会话、推理与保存。获取会话后补充已有 profile 和 userId，保留 traceId 和运行字段；仅把 §4 允许的字段投影到日志。
- 建议由 core 在现有 AsyncLocalStorage 上下文中维护运行信息。每次运行独立持有计数，轮次和调用标识使用嵌套作用域，退出后恢复父作用域。禁止跨请求复用可变对象。对外只暴露必要的可选字段；现有调用方不必传入新增标识。
- CLI 装配时将同一 logger 注入运行组件，继续写 stderr。Provider 当前只要求 logger.error；扩展能力应兼容已有只实现 error 的调用方。日志输出失败不改变调用、审计、取消或会话提交，也不触发重试。
- 终态只在 AgentService 输出一次。进程被强制终止、日志被过滤或丢失时可能查不到终态；缺少终态表示证据不足，不能直接判定为运行失败。

## 6. 查询与还原

### 6.1 先按运行定位

以下为实施后用法，需安装 CLI 和 jq，工作区已有可用的 default Agent。CLI 默认 warn，排查完整过程时显式开 debug。输入一条消息后用 `/quit` 退出。示例使用内存模式，仍可能调用实际模型和工具。

```sh
LOG_LEVEL=debug oryxjs chat --agent default --ephemeral 2>agent.log

# CLI 的友好提示也可能写 stderr，忽略非 JSON 行
jq -Rc 'fromjson? | objects | select(.event? | strings | startswith("agent_run_")) |
  {time, event, traceId, runId, stage, reason, stopReason, durationMs}' agent.log

# 将示例值换成上一步实际的 runId；保留文件中的事件顺序
jq -Rc --arg run 'demo-run' 'fromjson? | objects | select(.runId == $run) |
  {time, iteration, event, llmCallId, toolIndex, toolCallId, reason, durationMs}' agent.log
```

**示例：第一次调用工具被拒绝，第二轮给出回复。** 下表是同一 runId 在 info 级别下的示意投影，非实测日志。

| 相对时间 | iteration | event | 关键字段 |
| --- | --- | --- | --- |
| +0 ms | — | agent_run_started | channel=cli |
| +820 ms | 1 | llm_call_completed | toolCallCount=1，durationMs=790 |
| +828 ms | 1 | tool_call_failed | toolIndex=1，reason=sandbox_denied |
| +1460 ms | 2 | llm_call_completed | toolCallCount=0，durationMs=610 |
| +1475 ms | — | agent_run_completed | stopReason=completed，iterations=2，modelCalls=2，toolCalls=1，toolFailures=1 |

这说明模型拿到了工具失败结果并继续执行，最终保存了会话。它不能证明被拒绝的操作已完成，也不能证明用户满意。

### 6.2 需要核对已有记录时

持久化模式下使用[按 traceId 查询调用摘要](structured-logging-design.md#63-仅当请求确实触发了-agent-调用)。结合时间范围、agent_name、provider/model 或 tool_name 缩小候选集。安全且可用的 toolCallId 可再匹配 tool_call_id。多次模型调用若条件相同，不能声称精确对应某一条数据库记录。审计写入失败时记录可能不存在。

`--ephemeral` 模式只写内存，结束后没有数据库记录。当前[平台方案](logging-platform-design.md)只采集生产 Web 容器，独立 CLI 的 stderr 不会自动进入 Grafana。

## 7. 信息边界与错误分类

- **运行日志只收摘要**：禁止记录用户输入、回复、Prompt、推理文本、消息历史、工具参数与输出、命令、路径、URL、MCP 环境变量、原始异常或 SDK 请求对象。即使在 debug 或失败分支也不放宽。原始 sessionId 包含 userId，禁止直接记录。
- **外部字段不可信**：用 Zod 校验外部名称和标识。工具名只输出已注册且允许记录的名称；未知工具记为 unknown。模型、Provider、MCP 名称仅取已校验的配置别名。toolCallId 建议仅允许 1–128 位字母、数字、下划线或短横线，疑似凭据或不符合规则则省略，保留 toolIndex。不改写业务侧原始 ID。
- **工具失败原因**：执行器明确拒绝授权记 unauthorized；执行器参数校验失败记 invalid_args；未找到允许的工具记 unavailable；捕获明确的 SandboxViolationError 记 sandbox_denied。工具内部跳过某个不可访问文件，不等于整次工具被拒绝。
- **MCP 和超时**：[MCP 适配器](../packages/tool/src/mcp-tool-adapter.ts)会将部分异常转为普通失败结果。能确认时可加 source=mcp；没有可靠分类时记 tool_failed，禁止解析任意错误文案推断超时、限流或权限拒绝。仅依据受控错误类型、状态码或实际中止信号细分。
- **用量与计数**：沿用 inputTokens、outputTokens、totalTokens，缺失或异常用量保持 null。日志不得为补齐数据额外调用模型、重试工具、重复写审计或更改沙箱判断。

## 8. 决策记录

| 状态 | 约定 | 理由 |
| --- | --- | --- |
| 已确认范围 | 只新增 Agent 运行日志设计 | 通用字段、采集与查询基础沿用已有文档。 |
| 现有契约 | 运行结果、调用结果、审计写入分别描述 | 工具失败未必终止迭代，调用成功也不保证审计或会话保存成功。 |
| 设计建议 | 新增运行内标识，优先利用现有 traceId 关联审计 | 避免为了排查运行过程变更持久化契约。 |
| 设计建议 | info 看结果，debug 看起点与细节，warn / error 保留异常 | 限制多轮、多工具执行时的日志量，维持 CLI 默认输出习惯。 |

## 9. 待核对项

| 事项 | 影响与处理 |
| --- | --- |
| 上下文及 logger 的最小类型扩展 | 不阻塞设计。实施前在规格中列明涉及的 core 导出与 Provider 注入类型，检查按需注入的兼容性。 |
| MCP 失败是否能获得稳定的结构化原因 | 不阻塞基础事件；无法区分时使用通用失败原因。 |
| 模型日志与数据库记录逐次精确关联 | 本期只支持候选匹配。若需要精确关联，需另行评估调用 ID 的持久化契约。 |

## 10. 验收场景与顺序

对应[日志落地顺序](structured-logging-design.md#11-日志落地顺序)的 L3。依赖 L1 的公共字段和脱敏，以下顺序仅针对 Agent 运行日志。以 CLI 的实际输出验收，无需等待 Web 或日志平台部署。

以下为后续实施的验收计划，本次未执行。

| 顺序 | 场景 | 可检查的结果 |
| --- | --- | --- |
| 1 · G1 | 同一父 traceId 下并发两次运行，跨多个 await；再独立提问 | 两次共享父 ID、runId 不同，轮次与计数互不污染；独立提问生成新链路，结束后恢复外层上下文。 |
| 2 · G2 | Mock 模型依次返回多工具、最终回答；另测空调用 ID、重复 ID 和迭代上限 | 正常调用与审计次数保持一致；非法批次无工具调度；达到上限保存后只有一个 warn 级完成事件。 |
| 3 · G2 | 分别模拟模型故障、审计故障、双失败、主动取消、会话加载或保存失败 | 对照 §5 逐项核对主因、调用计数和唯一运行终态；日志本身失败不改变业务结果。 |
| 4 · G2/G3 | 沙箱拒绝、MCP 通用失败、非法标识、缺失 Token 用量 | 无越权副作用，不猜测失败原因；实际输出不含敏感样本，计数未被脱敏成字符串。 |
| 5 · G4 | 捕获 CLI stdout/stderr，分别用 warn、info 和 debug 过滤；手动执行 §6 查询 | 对话输出无日志污染，能区分同一会话的两次运行，能解释日志被过滤或没有持久记录的原因。 |

自动化用 Vitest、Mock Provider、临时工作区与内存存储核对事件顺序和脱敏。真实 PostgreSQL、真实模型及 MCP 的联调分别记录，不用离线样本代替。实施时按仓库约定记录 `pnpm verify` 和 `pnpm build` 结果。
