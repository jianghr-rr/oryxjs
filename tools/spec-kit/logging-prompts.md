# oryxjs 日志落地｜Spec Kit 跨 IDE 提示词

适用于仓库内 Spec Kit 1.2.5。共四批，覆盖日志设计的 L1–L6。每个代码框是**单独发给 IDE 助手的一条消息**。先发「开场」，再按批次逐条发送。不要把整份手册一次性交给助手自动执行。

| 批次 | 规格目录 | 本批产物 | 入口 |
| --- | --- | --- | --- |
| A | `specs/014-structured-logging` | 公共日志、Web 请求、Docker 查询 | [A1](#a1) |
| B | `specs/015-agent-runtime-logging` | Agent 与 CLI 的运行时间线 | [B1](#b1) |
| C | `specs/016-logging-deployment` | 发布与回滚版本、轮转、停机 | [C1](#c1) |
| D | `specs/017-logging-platform` | 日志平台、隔离演练、生产手册 | [D1](#d1) |

**第一次试用只做开场和 A1–A6**，即可评估 IDE 的规格、方案、拆任务和分析能力。第 7 步才开始写实现和测试。推荐 A → B → C → D，每批开新对话，再发一次开场。C 依赖 A 的 Web 日志，不依赖 B。D 完成仓库交付后，真实环境另走 [L6](#l6)。

## 使用前

1. 在 IDE 打开 **oryxjs 仓库根目录**。在同一台机器可直接打开现有工作区。若使用另一份检出，把随包的三份设计放在 `docs/`，本手册放到 `tools/spec-kit/`，已有同名文件先比较。压缩包只含文档，项目源码和 Spec Kit 来自你的仓库。
2. 仓库工具说明见 [README](README.md)，新检出可照此恢复虚拟环境。仓库有 `.agents/skills/` 和 `.claude/skills/` 两套技能，选择一套即可。代码框用自然语言调用，支持原生技能的 IDE 也可在对应消息前加 Codex 的 `$speckit-specify` 或 Claude Code 的 `/speckit-specify` 等。命令前缀以 IDE 实际注册为准。宪章已存在，第 1 步只读核对，避免误触修订流程。
3. 014–017 是预留建议。先核对是否重名或占号；另一份检出即使只有 001–010，也保留 011–013 给已有工作。若发生冲突，先将本手册该批的完整目录名统一替换为可用名称。不要在同一工作区并发操作多个功能。
4. 项目要求的主流程是 Constitution → Specify → Clarify → Plan → Tasks → Analyze → Implement。第 8 步是交付评审；有遗留再使用 [补充提示](#extras)。不要求新建 GitHub Issue。手册里的验证、写代码、部署指令只在你选择发送对应消息后生效。

## 开场：每个新对话先发一次

```text
你在 oryxjs 仓库中协作，使用中文。后续我会分步发送本批任务，每次只执行我刚发的那一个阶段，报告结果后停止。不要预先执行手册中其余指令。
先只读：核对 Git 根目录、分支、git status --short、specs 目录、.specify/feature.json、.specify/memory/constitution.md、tools/spec-kit/README.md、docs/structured-logging-design.md §11、docs/agent-runtime-logging-design.md、docs/logging-platform-design.md。检查 ./specifyw version 和 ./specifyw integration status 是否可用，若缺环境，说明仓库内恢复方法。
后续 speckit-xxx 优先用当前 IDE 的本仓技能；不支持技能调用时，先读 .agents/skills/speckit-xxx/SKILL.md 或 .claude/skills/speckit-xxx/SKILL.md 中对应文件，按该阶段执行。不要同时运行两套技能，不要另起自动总流程。
每一步核对我指定的 specs 目录。调用仓库脚本时显式传 SPECIFY_FEATURE_DIRECTORY=本步指定的仓库相对路径，避免沿用旧 feature.json。注意每条 shell 调用可能是新进程。核对工具返回的 FEATURE_DIR；错指其他目录时停止，不能改其他功能。已存在同一功能时先读产物并续接，不覆盖已有成果，不重复初始化。
只讨论应用和 Agent 日志的生成、采集、留存、查询。保护现有改动；不自动 commit、push、开 PR、创建 Issue、连生产或部署。真实外部操作需要后续专门指令。当前只报告准备情况、编号冲突与缺项，不改任何文件。
```

## 每批的停点

- **第 3 步**：有阻断问题就逐个作答。无新增歧义则直接进入第 4 步。
- **第 5 步**：核对任务、依赖、范围与验收；第 6 步只读分析。若分析发现阻断问题，先用末尾修订提示，重做受影响阶段并复查。
- **第 7 步**：只有认可任务且分析通过时才发送。若有未审阅的清单，先处理，不要让助手代勾。第 8 步要求展示真实验证结果。

## A · L1 + L2：公共日志与 Web 请求排查

### A1

**Constitution · 只读核对**

```text
执行 speckit-constitution 阶段的只读基线核对，本次不创建、修订或升版宪章。批次：L1 + L2：公共日志与 Web 请求排查。预定目录 specs/014-structured-logging。
读取 .specify/memory/constitution.md、docs/Contributing.md、docs/structured-logging-design.md §1–10 和 §11 的 L1、L2；认证预览兼容性参照 specs/005-web-auth-linear-ui/spec.md FR-005。以当前生效的宪章和 ADR 为准。
检查 packages/core/src/logger/、packages/core/src/context/request-context.ts、apps/web/server/start.mjs、apps/web/vite.config.ts、apps/web/src/server/{http,email,logger}.ts、apps/cli/src/cli-io.ts 和已有日志调用点。确认当前开发、生产和 CLI 三种输出的差别。
列出现仓事实、前置依赖、已有设计建议、尚未确认项及冲突。确认目录编号可用或确为同一功能。不要写文件，只报告是否可进入 Specify。
```

### A2

**Specify · 需求规格**

```text
执行 speckit-specify，显式指定 SPECIFY_FEATURE_DIRECTORY=specs/014-structured-logging。只创建或续写本批需求规格和规格质量清单，按本仓规范定位当前功能，不自动切分支。
来源：docs/structured-logging-design.md §1–10 和 §11 的 L1、L2；认证预览兼容性参照 specs/005-web-auth-linear-ui/spec.md FR-005。链接引用设计，区分已确认需求与待选方案，不复制整份设计。
目标：开发者从响应头取得一个 ID，就能在开发终端或 Docker 中还原该请求。把公共字段与脱敏、HTTP 请求关联、兼容查询分成可独立验收的故事。
L1：应用事件有稳定的 event、module、受保护的公共字段和可选 release；保留旧 msg。普通日志覆盖嵌套对象、数组、绑定、插值与异常脱敏。CLI 日志写 stderr，结果写 stdout。
L2：覆盖 Vite 和生产入口的页面、静态资源、认证、API、健康端点和错误。合法 x-trace-id 优先，其次 x-request-id，再生成 ID。可写响应回传同一 ID。每次请求只记一条访问结果；业务诊断可另记。同步 Docker/jq 查询。
排除：新增 Agent 运行事件、发布流程改造、集中采集。
写出按优先级排列的用户故事、独立验收场景、边界与异常、编号 FR、可测量的 SC、非目标、前置依赖及待确认项。输出实际目录、spec.md 和清单路径后停止。
```

### A3

**Clarify · 澄清**

```text
执行 speckit-clarify，目标 specs/014-structured-logging。先核实 spec.md 和对应设计、现有接口、测试与部署约束，已明确的决策不重复询问。
重点核对显式 development 且完全未配置 SMTP 时的专用预览与普通日志隔离、非法或重复 ID、请求中断和异常计时。沿用已批准认证规格；如果涉及改变登录体验，先问我。
只问会改变验收、兼容性、安全或交付范围的问题，一次一个，给推荐项、依据和影响。把回答回写 spec.md 对应章节，同步内置规格质量清单。没有关键歧义就报告可进入 Plan。不要写实现。
```

### A4

**Plan · 技术方案**

```text
执行 speckit-plan，目标 specs/014-structured-logging。以本批 spec.md、docs/structured-logging-design.md §1–10 和 §11 的 L1、L2；认证预览兼容性参照 specs/005-web-auth-linear-ui/spec.md FR-005为输入，先做 Constitution Check，再核实真实源码、依赖和版本。
复用 Pino、AsyncLocalStorage 和现有日志出口。分别说明 Vite、srvx、SSR 如何共享同一 ID，如何处理只读重定向响应、多条 Set-Cookie、finish/close 去重和上下文隔离。列出脱敏顺序、异常安全摘要与日志自身失败时的降级。为 L4 预留 release，当前不改部署。
生成 plan.md、research.md、data-model.md、quickstart.md，以及适用的 contracts/。数据模型可以是日志事件或配置结构，不据此新增表。列出真实文件路径与依赖方向、备选方案、现有行为兼容、失败回退、测试分层和人工验证。给出 FR 到设计位置的映射。若出现新的公共契约或依赖决策，明确标记，先解决阻断项。只写计划产物。
```

### A5

**Tasks · 任务拆分**

```text
执行 speckit-tasks，目标 specs/014-structured-logging。读取 spec.md、plan.md 和本批设计产物，按可独立验收的用户故事生成 tasks.md。
分组为 L1a 公共字段与脱敏、L1b 既有事件迁移与 CLI、L2a HTTP 入口与上下文、L2b 兼容查询及真实入口复核。标出 L1 到 L2 的依赖。保留一组纯合成脱敏样本给后续各批使用。
每项包含稳定任务号、故事、具体路径、交付物和验收方式。按依赖排序，标出真正可并行项；测试任务先于对应实现。列明 pnpm verify、pnpm build、逐文件评审、文档和真实环境待验项。给出 FR/SC 覆盖表、改动范围、依赖变化与风险。到此停下，供我审阅，不开始实现。
```

### A6

**Analyze · 只读一致性检查**

```text
执行 speckit-analyze，目标 specs/014-structured-logging。只读比对生效宪章、spec.md、plan.md、tasks.md、对应上游设计与现有代码。
检查同一请求多次生成 ID、重复计算访问量、400/401 误记 error、500 误记 info、脱敏后开发预览失效、日志改变响应体或 Cookie、CLI stdout 污染以及旧 msg 查询失效。
输出按严重度排序的问题表、文件行号、影响及最小修复建议，列出无任务的需求、无来源的任务、验收遗漏及依赖冲突。明确是否可以实现。不要改文件，不要开始编码。
```

### A7

**Implement · 通过审阅后再发**

```text
我已审阅本批任务清单。执行 speckit-implement，严格限定 specs/014-structured-logging。先核对功能目录、清单状态、最新分析结果与当前分支。若有未关闭的阻断项、未审清单、错误目录或当前在 main，说明并停下，不自行放宽。
先 L1 后 L2。覆盖真实 Pino 输出、开发专用例外、CLI 流、合法/非法头、并发、重定向、异常与中断。同步 docs/Deployment.md 的查询入口。具备隔离环境时分别启动开发和生产入口核对；没有认证配置时不要伪造未登录 me 的真实结果。
按 tasks.md 顺序完成已确认的本地工作，先测试后实现，实际完成才勾选。公开契约、依赖或范围超出方案时先停下说明。禁止修改无关工作、绕过断言或用模拟结果替代真实联调。运行受影响包验证、pnpm verify 与 pnpm build，修复本批问题并记录真实结果。不要提交、推送或部署。
用一条未登录 me 验证响应头、api_error 与唯一 http_request 的 ID 一致；再查一条 5xx 和慢请求。保留脱敏样本及复现命令。
```

### A8

**Review · 验收与交接**

```text
对 specs/014-structured-logging 做交付评审。这是普通评审指令，不是新建功能。对照规格、设计、任务和实际工作区（含未跟踪文件）逐项检查，先报告影响正确性、保密性或兼容性的发现，附文件行号。
用一条未登录 me 验证响应头、api_error 与唯一 http_request 的 ID 一致；再查一条 5xx 和慢请求。保留脱敏样本及复现命令。
输出 FR/SC → 任务 → 改动路径 → 验收证据对应表，区分已实现、已验证、受阻和待真实环境复核。汇总 pnpm verify、pnpm build 的实测结果；没有证据时写未执行。最后给出下一批是否可开始及准确依赖。只读评审，不自动修代码或操作生产。
```

## B · L3：Agent 运行日志

### B1

**Constitution · 只读核对**

```text
执行 speckit-constitution 阶段的只读基线核对，本次不创建、修订或升版宪章。批次：L3：Agent 运行日志。预定目录 specs/015-agent-runtime-logging。
读取 .specify/memory/constitution.md、docs/Contributing.md、docs/agent-runtime-logging-design.md 全文及 docs/structured-logging-design.md §4、§5、§7、§11 L3；参考 specs/007、008、009 开头目录的现有规格。以当前生效的宪章和 ADR 为准。
确认 L1 的日志字段与脱敏已经可用。读 apps/cli/src/{runtime,cli-channel,tool-runtime}.ts、packages/core/src/agent/、上下文与契约、packages/provider/src/provider-service.ts、packages/tool/src/mcp-tool-adapter.ts 和现有 Prisma 审计字段。L3 不依赖 Web 或 Grafana。
列出现仓事实、前置依赖、已有设计建议、尚未确认项及冲突。确认目录编号可用或确为同一功能。不要写文件，只报告是否可进入 Specify。
```

### B2

**Specify · 需求规格**

```text
执行 speckit-specify，显式指定 SPECIFY_FEATURE_DIRECTORY=specs/015-agent-runtime-logging。只创建或续写本批需求规格和规格质量清单，按本仓规范定位当前功能，不自动切分支。
来源：docs/agent-runtime-logging-design.md 全文及 docs/structured-logging-design.md §4、§5、§7、§11 L3；参考 specs/007、008、009 开头目录的现有规格。链接引用设计，区分已确认需求与待选方案，不复制整份设计。
目标：从 CLI 的 stderr 区分同一会话的两次提问，还原一次运行的耗时、推理轮次、调用结果及是否保存。一次 process 对应一个 runId，关联父 traceId、iteration、llmCallId 和安全的 toolCallId/toolIndex。
覆盖会话获取与保存、ReAct、模型、内置工具、MCP、沙箱拒绝、取消、达到上限、调用失败和审计写入失败。运行终态互斥，保存成功后才允许 completed。工具失败不必然中止运行。
排除：重写推理循环、改变业务返回/重试/审计行为、修改数据库、上送独立 CLI 日志到 Loki。
写出按优先级排列的用户故事、独立验收场景、边界与异常、编号 FR、可测量的 SC、非目标、前置依赖及待确认项。输出实际目录、spec.md 和清单路径后停止。
```

### B3

**Clarify · 澄清**

```text
执行 speckit-clarify，目标 specs/015-agent-runtime-logging。先核实 spec.md 和对应设计、现有接口、测试与部署约束，已明确的决策不重复询问。
核对预先取消、并发运行、上限后保存失败、模型与审计双失败时的主因，以及 MCP 仅返回通用错误的分类。现有表没有 runId；不得假设日志 llmCallId 对应数据库主键。
只问会改变验收、兼容性、安全或交付范围的问题，一次一个，给推荐项、依据和影响。把回答回写 spec.md 对应章节，同步内置规格质量清单。没有关键歧义就报告可进入 Plan。不要写实现。
```

### B4

**Plan · 技术方案**

```text
执行 speckit-plan，目标 specs/015-agent-runtime-logging。以本批 spec.md、docs/agent-runtime-logging-design.md 全文及 docs/structured-logging-design.md §4、§5、§7、§11 L3；参考 specs/007、008、009 开头目录的现有规格为输入，先做 Constitution Check，再核实真实源码、依赖和版本。
按 AgentService、ReActLoop、ProviderService、ToolExecutor 明确唯一事件记录者。设计运行级作用域与计数隔离，提前覆盖会话获取；给出兼容现有 logger.error 注入的最小类型调整。说明拒绝、取消、超时和审计失败的顺序。列出非敏感字段、缺失 Token 保留 null、按 ID 查询与内存模式限制。
生成 plan.md、research.md、data-model.md、quickstart.md，以及适用的 contracts/。数据模型可以是日志事件或配置结构，不据此新增表。列出真实文件路径与依赖方向、备选方案、现有行为兼容、失败回退、测试分层和人工验证。给出 FR 到设计位置的映射。若出现新的公共契约或依赖决策，明确标记，先解决阻断项。只写计划产物。
```

### B5

**Tasks · 任务拆分**

```text
执行 speckit-tasks，目标 specs/015-agent-runtime-logging。读取 spec.md、plan.md 和本批设计产物，按可独立验收的用户故事生成 tasks.md。
拆为 L3.1 上下文和终态、L3.2 迭代与上下文加载、L3.3 模型结果与审计异常、L3.4 工具/MCP/沙箱、L3.5 会话保存与 CLI 时间线。各组要求事件次数、顺序、业务副作用及最终日志脱敏断言。
每项包含稳定任务号、故事、具体路径、交付物和验收方式。按依赖排序，标出真正可并行项；测试任务先于对应实现。列明 pnpm verify、pnpm build、逐文件评审、文档和真实环境待验项。给出 FR/SC 覆盖表、改动范围、依赖变化与风险。到此停下，供我审阅，不开始实现。
```

### B6

**Analyze · 只读一致性检查**

```text
执行 speckit-analyze，目标 specs/015-agent-runtime-logging。只读比对生效宪章、spec.md、plan.md、tasks.md、对应上游设计与现有代码。
核对错误归因、终态唯一性、计数是否依赖日志级别、并发串号、工具拒绝后继续、工具副作用重放、未知 Token 被置零、原始 sessionId 或推理内容泄漏、把 CLI 误当 Web 采集源。
输出按严重度排序的问题表、文件行号、影响及最小修复建议，列出无任务的需求、无来源的任务、验收遗漏及依赖冲突。明确是否可以实现。不要改文件，不要开始编码。
```

### B7

**Implement · 通过审阅后再发**

```text
我已审阅本批任务清单。执行 speckit-implement，严格限定 specs/015-agent-runtime-logging。先核对功能目录、清单状态、最新分析结果与当前分支。若有未关闭的阻断项、未审清单、错误目录或当前在 main，说明并停下，不自行放宽。
分 L3.1–L3.5 实施。用 Vitest、Mock Provider 和临时工作区覆盖多轮、多工具、沙箱拒绝、双失败、取消与保存失败；验证 CLI warn/info/debug 输出和 stderr 的 jq 查询。不得发起实际付费模型、外部 MCP 或通知调用，真实联调单列。
按 tasks.md 顺序完成已确认的本地工作，先测试后实现，实际完成才勾选。公开契约、依赖或范围超出方案时先停下说明。禁止修改无关工作、绕过断言或用模拟结果替代真实联调。运行受影响包验证、pnpm verify 与 pnpm build，修复本批问题并记录真实结果。不要提交、推送或部署。
展示脱敏的两轮运行时间线：工具拒绝后仍完成，以及模型成功但写审计或保存失败。检查唯一终态和调用次数，说明 traceId 查询审计的关联局限。
```

### B8

**Review · 验收与交接**

```text
对 specs/015-agent-runtime-logging 做交付评审。这是普通评审指令，不是新建功能。对照规格、设计、任务和实际工作区（含未跟踪文件）逐项检查，先报告影响正确性、保密性或兼容性的发现，附文件行号。
展示脱敏的两轮运行时间线：工具拒绝后仍完成，以及模型成功但写审计或保存失败。检查唯一终态和调用次数，说明 traceId 查询审计的关联局限。
输出 FR/SC → 任务 → 改动路径 → 验收证据对应表，区分已实现、已验证、受阻和待真实环境复核。汇总 pnpm verify、pnpm build 的实测结果；没有证据时写未执行。最后给出下一批是否可开始及准确依赖。只读评审，不自动修代码或操作生产。
```

## C · L4：Web 发布、日志轮转与版本关联

### C1

**Constitution · 只读核对**

```text
执行 speckit-constitution 阶段的只读基线核对，本次不创建、修订或升版宪章。批次：L4：Web 发布、日志轮转与版本关联。预定目录 specs/016-logging-deployment。
读取 .specify/memory/constitution.md、docs/Contributing.md、docs/structured-logging-design.md §4、§6、§11 L4；docs/logging-platform-design.md §3–5；docs/Deployment.md 与现有发布工作流。以当前生效的宪章和 ADR 为准。
确认 L2 的脱敏输出、release 处理和查询可用。读 .github/workflows/deploy.yml、Dockerfile、apps/web/server/start.mjs、apps/web/src/server/deploy-config.test.ts、docker-compose.yml 和 docs/Deployment.md。区分线上 docker run 与本地 Compose。
列出现仓事实、前置依赖、已有设计建议、尚未确认项及冲突。确认目录编号可用或确为同一功能。不要写文件，只报告是否可进入 Specify。
```

### C2

**Specify · 需求规格**

```text
执行 speckit-specify，显式指定 SPECIFY_FEATURE_DIRECTORY=specs/016-logging-deployment。只创建或续写本批需求规格和规格质量清单，按本仓规范定位当前功能，不自动切分支。
来源：docs/structured-logging-design.md §4、§6、§11 L4；docs/logging-platform-design.md §3–5；docs/Deployment.md 与现有发布工作流。链接引用设计，区分已确认需求与待选方案，不复制整份设计。
目标：在隔离环境完成版本 A → B → A 替换和回滚，按实际镜像标签识别日志，限制 Docker 日志占用并减少停机时日志丢失。
覆盖自动发布和手动回滚的同一套参数、可读的日志驱动和轮转、优雅停机、CI 健康检查失败时的安全诊断。明确旧容器删除前的日志边界；本批不能承诺跨版本历史留存。
排除：部署 Loki 或 Grafana、连接云主机、触发真实发布、调整业务路由、数据库迁移。
写出按优先级排列的用户故事、独立验收场景、边界与异常、编号 FR、可测量的 SC、非目标、前置依赖及待确认项。输出实际目录、spec.md 和清单路径后停止。
```

### C3

**Clarify · 澄清**

```text
执行 speckit-clarify，目标 specs/016-logging-deployment。先核实 spec.md 和对应设计、现有接口、测试与部署约束，已明确的决策不重复询问。
核对实际镜像版本来源、回滚到无 release 支持的旧版、Docker 等待时间和应用 10 秒停机上限、失败诊断的脱敏回退。区分建议轮转值与实际容量，禁止假设目标主机资源。
只问会改变验收、兼容性、安全或交付范围的问题，一次一个，给推荐项、依据和影响。把回答回写 spec.md 对应章节，同步内置规格质量清单。没有关键歧义就报告可进入 Plan。不要写实现。
```

### C4

**Plan · 技术方案**

```text
执行 speckit-plan，目标 specs/016-logging-deployment。以本批 spec.md、docs/structured-logging-design.md §4、§6、§11 L4；docs/logging-platform-design.md §3–5；docs/Deployment.md 与现有发布工作流为输入，先做 Constitution Check，再核实真实源码、依赖和版本。
给出发布和回滚的参数对照。设计实际镜像标签到 release 的校验与注入、json-file 轮转建议值 20m × 5、先优雅停止再删除的超时及异常处理、CI 仅输出安全摘要。保持回环绑定、原挂载、密钥注入和独立迁移约束。隔离演练用独立名称、端口与临时卷。
生成 plan.md、research.md、data-model.md、quickstart.md，以及适用的 contracts/。数据模型可以是日志事件或配置结构，不据此新增表。列出真实文件路径与依赖方向、备选方案、现有行为兼容、失败回退、测试分层和人工验证。给出 FR 到设计位置的映射。若出现新的公共契约或依赖决策，明确标记，先解决阻断项。只写计划产物。
```

### C5

**Tasks · 任务拆分**

```text
执行 speckit-tasks，目标 specs/016-logging-deployment。读取 spec.md、plan.md 和本批设计产物，按可独立验收的用户故事生成 tasks.md。
拆分版本注入、容器日志参数、停机与异常处理、CI 脱敏、手动回滚文档、隔离 A→B→A 演练。明确如何验证轮转与近期 docker logs 可读，并标出无 Docker 时未完成的实测任务。
每项包含稳定任务号、故事、具体路径、交付物和验收方式。按依赖排序，标出真正可并行项；测试任务先于对应实现。列明 pnpm verify、pnpm build、逐文件评审、文档和真实环境待验项。给出 FR/SC 覆盖表、改动范围、依赖变化与风险。到此停下，供我审阅，不开始实现。
```

### C6

**Analyze · 只读一致性检查**

```text
执行 speckit-analyze，目标 specs/016-logging-deployment。只读比对生效宪章、spec.md、plan.md、tasks.md、对应上游设计与现有代码。
检查脚本内 heredoc 的本地与远端变量展开、回滚标签错配、停机窗口不足、原始日志进入 CI、误改回环端口或迁移约束，以及把根 Compose 误当作线上部署入口。
输出按严重度排序的问题表、文件行号、影响及最小修复建议，列出无任务的需求、无来源的任务、验收遗漏及依赖冲突。明确是否可以实现。不要改文件，不要开始编码。
```

### C7

**Implement · 通过审阅后再发**

```text
我已审阅本批任务清单。执行 speckit-implement，严格限定 specs/016-logging-deployment。先核对功能目录、清单状态、最新分析结果与当前分支。若有未关闭的阻断项、未审清单、错误目录或当前在 main，说明并停下，不自行放宽。
只修改仓库内的发布配置、相关日志接入、验收用例与手册。若本地 Docker 可用，使用全新隔离项目演练，禁止操作已有 oryxjs 容器、真实 .env 或业务卷。禁止 SSH、触发 Actions、推送和部署。
按 tasks.md 顺序完成已确认的本地工作，先测试后实现，实际完成才勾选。公开契约、依赖或范围超出方案时先停下说明。禁止修改无关工作、绕过断言或用模拟结果替代真实联调。运行受影响包验证、pnpm verify 与 pnpm build，修复本批问题并记录真实结果。不要提交、推送或部署。
提供发布/回滚参数对照、A→B→A 的实际或待验记录、版本字段与轮转证据、停机处理及 CI 脱敏结果。
```

### C8

**Review · 验收与交接**

```text
对 specs/016-logging-deployment 做交付评审。这是普通评审指令，不是新建功能。对照规格、设计、任务和实际工作区（含未跟踪文件）逐项检查，先报告影响正确性、保密性或兼容性的发现，附文件行号。
提供发布/回滚参数对照、A→B→A 的实际或待验记录、版本字段与轮转证据、停机处理及 CI 脱敏结果。
输出 FR/SC → 任务 → 改动路径 → 验收证据对应表，区分已实现、已验证、受阻和待真实环境复核。汇总 pnpm verify、pnpm build 的实测结果；没有证据时写未执行。最后给出下一批是否可开始及准确依赖。只读评审，不自动修代码或操作生产。
```

## D · L5 + L6：日志平台演练与生产验收

### D1

**Constitution · 只读核对**

```text
执行 speckit-constitution 阶段的只读基线核对，本次不创建、修订或升版宪章。批次：L5 + L6：日志平台演练与生产验收。预定目录 specs/017-logging-platform。
读取 .specify/memory/constitution.md、docs/Contributing.md、docs/logging-platform-design.md 全文、docs/structured-logging-design.md §4、§7、§11 L5/L6，以及 L4 发布与回滚约定。以当前生效的宪章和 ADR 为准。
确认 L2 脱敏样本可用，核对 L4 发布、回滚与轮转状态。读 deploy/ 目录、docs/Deployment.md 和 .github/workflows/deploy.yml。核实本地 Docker/Compose 可用性；未完成 L4 时只可准备离线方案，不得声称完成换版演练。
列出现仓事实、前置依赖、已有设计建议、尚未确认项及冲突。确认目录编号可用或确为同一功能。不要写文件，只报告是否可进入 Specify。
```

### D2

**Specify · 需求规格**

```text
执行 speckit-specify，显式指定 SPECIFY_FEATURE_DIRECTORY=specs/017-logging-platform。只创建或续写本批需求规格和规格质量清单，按本仓规范定位当前功能，不自动切分支。
来源：docs/logging-platform-design.md 全文、docs/structured-logging-design.md §4、§7、§11 L5/L6，以及 L4 发布与回滚约定。链接引用设计，区分已确认需求与待选方案，不复制整份设计。
目标：为生产 Web 容器设计独立的 Alloy → Loki → Grafana 日志路径，能通过 traceId、release、错误、慢请求检索已入库日志。切换应用容器后仍能查到已采集的历史，日志栈停机时应用独立运行。
L5 交付隔离演练和可复用部署配置。L6 单列生产前置检查、上线操作手册、首次查询、真实发布复核、容量校准、过期清理与回退；实际生产操作需单独授权。
只采生产 Web；不采开发链接、其他容器、独立 CLI 或审计库。排除指标系统、告警、分布式追踪、公开管理端口。
写出按优先级排列的用户故事、独立验收场景、边界与异常、编号 FR、可测量的 SC、非目标、前置依赖及待确认项。输出实际目录、spec.md 和清单路径后停止。
```

### D3

**Clarify · 澄清**

```text
执行 speckit-clarify，目标 specs/017-logging-platform。先核实 spec.md 和对应设计、现有接口、测试与部署约束，已明确的决策不重复询问。
核对 Docker API 最小访问权限、主机资源、镜像版本兼容性、持久卷、保留期与回退方案。将 3030、7 天等标成建议值；需要实机数据的内容列为 L6 前置条件，不阻断安全的离线工作。
只问会改变验收、兼容性、安全或交付范围的问题，一次一个，给推荐项、依据和影响。把回答回写 spec.md 对应章节，同步内置规格质量清单。没有关键歧义就报告可进入 Plan。不要写实现。
```

### D4

**Plan · 技术方案**

```text
执行 speckit-plan，目标 specs/017-logging-platform。以本批 spec.md、docs/logging-platform-design.md 全文、docs/structured-logging-design.md §4、§7、§11 L5/L6，以及 L4 发布与回滚约定为输入，先做 Constitution Check，再核实真实源码、依赖和版本。
规划 deploy/observability/ 下独立 Compose、Alloy 配置、Loki 存储与 Compactor、Grafana 数据源和脱敏查询。锁定验证过的镜像版本及摘要，低基数标签，持久化读取位置、Loki 和 Grafana 数据。Docker socket 的 :ro 不等于只读 API。隔离演练与正式环境分开，Grafana 仅回环，Loki/Alloy 不发布公网端口。
生成 plan.md、research.md、data-model.md、quickstart.md，以及适用的 contracts/。数据模型可以是日志事件或配置结构，不据此新增表。列出真实文件路径与依赖方向、备选方案、现有行为兼容、失败回退、测试分层和人工验证。给出 FR 到设计位置的映射。若出现新的公共契约或依赖决策，明确标记，先解决阻断项。只写计划产物。
```

### D5

**Tasks · 任务拆分**

```text
执行 speckit-tasks，目标 specs/017-logging-platform。读取 spec.md、plan.md 和本批设计产物，按可独立验收的用户故事生成 tasks.md。
明确区分 L5 离线配置、权限与过滤、真实隔离演练、重启/停采/换版、L6 本地运维手册、L6 生产只读预检、授权部署、下次换版复核、24–72 小时容量校准与到期清理。每个真实环境步骤独立编号，禁止提前勾选。
每项包含稳定任务号、故事、具体路径、交付物和验收方式。按依赖排序，标出真正可并行项；测试任务先于对应实现。列明 pnpm verify、pnpm build、逐文件评审、文档和真实环境待验项。给出 FR/SC 覆盖表、改动范围、依赖变化与风险。到此停下，供我审阅，不开始实现。
```

### D6

**Analyze · 只读一致性检查**

```text
执行 speckit-analyze，目标 specs/017-logging-platform。只读比对生效宪章、spec.md、plan.md、tasks.md、对应上游设计与现有代码。
核对非目标容器与开发预览泄漏、伪只读 socket、高基数标签、卷或配置随发布被删、断采后补读范围、未启用清理、Grafana 端口误暴露、把采集位置当写入确认、未授权生产操作。
输出按严重度排序的问题表、文件行号、影响及最小修复建议，列出无任务的需求、无来源的任务、验收遗漏及依赖冲突。明确是否可以实现。不要改文件，不要开始编码。
```

### D7

**Implement · 通过审阅后再发**

```text
我已审阅本批任务清单。执行 speckit-implement，严格限定 specs/017-logging-platform。先核对功能目录、清单状态、最新分析结果与当前分支。若有未关闭的阻断项、未审清单、错误目录或当前在 main，说明并停下，不自行放宽。
本次只实施 L5 与 L6 的本地配置、文档、验收手册。使用合成或已脱敏样本，在独立本地环境验证采集过滤、LogQL、旧 ID 和新 ID、停止与重启。未具备受限 Docker 权限时用离线样本并保留真实采集待验。禁止接入生产、挂载高权限原始 socket 作为替代、操作现有容器或删除已有卷。
按 tasks.md 顺序完成已确认的本地工作，先测试后实现，实际完成才勾选。公开契约、依赖或范围超出方案时先停下说明。禁止修改无关工作、绕过断言或用模拟结果替代真实联调。运行受影响包验证、pnpm verify 与 pnpm build，修复本批问题并记录真实结果。不要提交、推送或部署。
交付配置清单、脱敏 LogQL 示例、演练结果、生产预检/变更/回退步骤和待验表。L6 生产部分保留待执行，转到本文末尾的分步提示词。
```

### D8

**Review · 验收与交接**

```text
对 specs/017-logging-platform 做交付评审。这是普通评审指令，不是新建功能。对照规格、设计、任务和实际工作区（含未跟踪文件）逐项检查，先报告影响正确性、保密性或兼容性的发现，附文件行号。
交付配置清单、脱敏 LogQL 示例、演练结果、生产预检/变更/回退步骤和待验表。L6 生产部分保留待执行，转到本文末尾的分步提示词。
输出 FR/SC → 任务 → 改动路径 → 验收证据对应表，区分已实现、已验证、受阻和待真实环境复核。汇总 pnpm verify、pnpm build 的实测结果；没有证据时写未执行。最后给出下一批是否可开始及准确依赖。只读评审，不自动修代码或操作生产。
```

## Extras

以下是可选步骤。中途换 IDE 或新对话时，先发开场，再发「续接」，最后粘贴要继续的那一步。可选提示中的「本批」仅指刚刚明确过的一个规格目录；不明确时先让助手列出目录供选择。

**续接已有进度**

```text
只读扫描 specs/*-logging* 和本手册列出的四个实际目录。对照已有 spec.md、plan.md、tasks.md、清单、代码改动和验证记录，列出每批最后完成的阶段、未完成任务以及推荐从哪条提示继续。不要只凭 .specify/feature.json 认定当前批次。等我发下一条带明确目录的步骤，不重新初始化或覆盖任何文件。
```

**可选的规格质量清单：在 Plan 之后、Tasks 之前**

```text
对刚指定的本批目录执行 speckit-checklist，聚焦日志字段含义、敏感信息边界、失败语义、查询兼容及与本批有关的留存规则。只检查需求是否明确、一致、完整、可验收，引用 FR 编号和文档位置。保留人工审阅状态，不代勾、不改实现。若无法唯一确定本批目录，先问我。
```

**Analyze 未通过：修订后回到本批第 6 步**

```text
只处理本批上一份分析报告中经核实的问题，先列目标规格目录和问题编号。按 spec → plan/相关契约 → tasks 的依赖顺序做最小修订，保留已有决策和稳定编号。需要我决定的范围、接口或依赖问题先逐条询问。不要修改业务代码。给出更改摘要、剩余问题和需重新审阅的任务，然后停下。
```

**Implement 跑过后仍有缺项：Converge**

```text
只对本批已经执行过 speckit-implement 的完整 tasks.md 执行 speckit-converge。核对规格与当前实现，只将现有任务未覆盖的真实缺口追加到 tasks.md 的新 Convergence 阶段，不重写原有任务、不重复追加待验项目、不修改实现。无缺口则保持文件原样。报告新增任务与依赖，等待我审阅；之后重新做本批 Analyze，再按需 Implement。
```

## L6

**仅试 IDE 时到 D8 结束。** 以下普通提示用于 D 批后续实机工作。逐条单独发送，不属于一次性的 Implement。生产部署消息只在你确实要部署、目标已确认且已有具体方案时发送。真实换版和到期检查在对应时间回来执行。

### L6.1 · 只读预检

```text
针对 specs/017-logging-platform 做生产接入预检。先读 D 批本地验收证据与 docs/logging-platform-design.md。若没有我明确指定的目标主机或只读访问授权，先列出所需信息及可由我执行的命令，不猜测 SSH 别名，不连接。
仅在已授权目标只读检查可用内存、磁盘、端口、Docker/Compose 版本、日志驱动、目标容器、脱敏版本、目录权限及受限 Docker API 方案。不要打印 .env、凭据、完整 inspect 或原始生产日志。给出目标、配置版本、预计新增资源、回退命令与阻断项。此步不上传、不启动、不修改服务器。
```

### L6.2 · 明确要上线时才发

```text
我确认执行上一条已审阅且通过的 L6.1 方案，仅授权其中明确列出的目标主机、配置和独立日志项目。先复述目标，并核对配置摘要及预检条件；目标不唯一、结果过期或配置变化时停止。
按 specs/017-logging-platform 和已审阅手册部署日志栈。只采已验收脱敏的 Web 容器，只在回环地址提供 Grafana。不得重建业务容器、开放公网、删除已有卷或回灌旧容器日志。核对日志源、Loki 入库、Grafana 数据源及一次安全探测的 ID。失败时按方案暂停有问题的采集并保留卷。记录脱敏结果；跨版本、容量、到期清理仍为待验。
```

### L6.3 · 下一次正常发布后

```text
只读复核 specs/017-logging-platform 的跨版本查询。使用上次已记录的旧请求 ID 和本次正常发布后的新请求 ID，在已获授权的环境中核对 release 与时间范围、旧记录可查性和新容器自动发现情况。不要触发发布或重建容器。缺少 ID 或真实换版时保留待验。给出脱敏证据、缺口及原因。
```

### L6.4 · 累积 24–72 小时及保留期届满后分别执行

```text
只读复核 specs/017-logging-platform 的容量和留存。按实际时间跨度对照日志增量、剩余空间、构建峰值与当前保留期，给出容量建议。只有保留期及异步清理窗口均已过去时，才对照已知过期与仍有效样本、Compactor 状态和磁盘变化判断清理效果。不要删数据、缩短保留期或自行调配置。区分已验证、待到期与异常，列出仍需补的证据。
```
