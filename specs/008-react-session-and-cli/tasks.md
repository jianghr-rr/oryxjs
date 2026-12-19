# Tasks: ReAct、会话审计与命令行对话

[设计](../../docs/react-session-and-cli-design.md) · [规格](spec.md) · [计划](plan.md) · [契约](contracts/package-api.md) · [验收](quickstart.md)

**32 项任务已完成，真实厂商联调未验证。** 范围和依赖已确认。核心测试先写并观察预期失败；每个实现增量完成后运行对应包 test、typecheck、Biome，跨包消费前先构建上游。以下路径均相对仓库根。

## Phase 1: Setup

- [x] T001 在 `apps/cli/package.json` 声明 @oryxjs/provider、@oryxjs/storage（workspace:*）、zod ^4.6.7 和 yaml ^2.9.1，使用 pnpm 更新 `pnpm-lock.yaml`，核对无额外版本或原生放行变更。
- [x] T002 核对 `apps/cli/node_modules/commander/typings/index.d.ts`、`apps/cli/node_modules/yaml/dist/index.d.ts`、`apps/cli/node_modules/zod/index.d.ts` 与 `packages/storage/src/generated/prisma/internal/prismaNamespace.ts`，将实际签名证据写入 `specs/008-react-session-and-cli/research.md`，不可核实时暂停。

## Phase 2: Foundational

- [x] T003 在 `packages/core/src/contracts/agent-runtime.ts` 定义 §4.2 的 SandboxActionType 四值、SandboxAction、Sandbox、SandboxViolationError（FORBIDDEN）、ToolLookup、LongTermMemoryReader、LlmChatPort、AgentSession 及状态和渠道、两个存储端口、ToolInvocationAuditInput、ReActStopReason 与 AgentProcessResult。由 `packages/core/src/index.ts` 导出并构建。（FR-004、FR-005、FR-006、FR-007、FR-008）

## Phase 3: US1 本机管理工作区（P1，首个可演示增量）

独立验收 SC-001：无库无 Key 执行 §6 全部轻命令，检查零模型装配、二次初始化和归档内容。

- [x] T004 [P] [US1] 在 `apps/cli/src/cli-commands.test.ts` 覆盖 init 模板和不覆盖、根路径优先级、agent/profile 全部子命令、重名与非法名称、软链接、归档、损坏目录、缺凭据、provider list、tool list 授权子集、status 和纯 JSON；断言重模块未加载。（FR-001、FR-002、FR-003）
- [x] T005 [P] [US1] 在 `apps/cli/src/program.test.ts` 保留版本断言，补充帮助、错误输出、日志流与退出码 0/1/2。（FR-012）
- [x] T006 [US1] 在 `apps/cli/src/cli-io.ts` 注入 CliIo 和 pino stderr（默认 warn，支持 LOG_LEVEL），在 `apps/cli/src/program.ts`、`apps/cli/src/index.ts` 接入 --root、exitOverride、parseAsync 和脱敏错误映射。（FR-012）
- [x] T007 [US1] 在 `apps/cli/src/workspace.ts` 实现 §4.1 工作区全套模板、排他创建、逐项 created/skipped、名称正则与目录边界、拒绝链接、默认绑定及覆盖选项、UTC 时间戳无覆盖归档。（FR-001、FR-002）
- [x] T008 [US1] 在 `apps/cli/src/light-commands.ts` 注册 init、status、agent list、agent create、agent show、agent delete 和 profile 别名、provider list、tool list；仅读取声明及变量就绪状态，脱敏配置与摘要，注入空 ToolLookup，支持 §6.1 对应筛选与 --json。在 `apps/cli/src/program.ts` 接线。（FR-002、FR-003、FR-012）

## Phase 4: US2 最新指令与顺序推理（P1）

独立验收 SC-002：临时目录、Mock 模型、计数工具与内存记录器，无数据库。按 §10.1 核对顺序、次数和异常路径。

- [x] T009 [P] [US2] 在 `packages/core/src/agent/context-loader.test.ts` 和 `packages/core/src/agent/prompt-builder.test.ts` 检查正文及 SOUL 热改、缺省文件 warn、非法引用报错、记忆有无、固定时钟时区、25→20 轮配对及授权工具。（FR-004）
- [x] T010 [P] [US2] 在 `packages/core/src/agent/tool-executor.test.ts` 测成功、返回失败、抛错、未授权、未知、非法参数、Sandbox 拒绝零副作用、取消和审计失败。断言每次尝试最多一次分派及一次审计、深层凭据与错误脱敏、超长多字节结果截断。（FR-006）
- [x] T011 [P] [US2] 在 `packages/core/src/agent/react-loop.test.ts` 覆盖一步文本、单/多工具有序回填、跨步历史与 reasoningContent、失败续聊、重复编号防重复执行、持续请求恰好 10 次后收尾、自定义上限与中途取消。（FR-005、FR-008）
- [x] T012 [P] [US2] 在 `packages/core/src/agent/context-loader.ts`、`packages/core/src/agent/prompt-builder.ts` 实现 ContextLoader 和 PromptBuilder：每步重读工作区文件，按 §4.3 拼接身份、正文、时区时钟和可选记忆，truncateMessagesByTurns 保留最近完整轮次，工具按授权筛选。（FR-004）
- [x] T013 [P] [US2] 在 `packages/core/src/logger/redact-audit-payload.ts` 实现 redactAuditPayload，复用文本脱敏，递归覆盖 §7 键名和 URL，结果含标记最多 16 KiB；在 `packages/core/src/agent/tool-executor.ts` 集中授权、参数检查、执行、真实计时、失败回填和一次审计。取消或审计失败向外传播。（FR-006）
- [x] T014 [US2] 在 `packages/core/src/agent/react-loop.ts` 实现 ReActLoop.run：副本追加 user，逐步构建 Prompt 和单次 chat，仅通过 ToolExecutor 顺序分派，聚合 toolCallId 匹配的结果；正常和超限均闭合并返回次数、原因与完整工作副本。更新 `packages/core/src/index.ts` 导出。（FR-004、FR-005、FR-008）

## Phase 5: US3 恢复会话与审计（P1）

独立验收 SC-003：内存验证四维隔离、异常与上下文；真实 PostgreSQL 重连验证消息、审计和筛选。

- [x] T015 [P] [US3] 在 `packages/core/src/agent/session-manager.test.ts` 覆盖相对路径归一化、四维幂等与逐项隔离、连续归档后新一代及复用、列表顺序、消息校验和内存快照隔离。（FR-007、FR-009）
- [x] T016 [P] [US3] 在 `packages/core/src/agent/agent-service.test.ts` 覆盖工具内可读 profile、并发用户隔离、异常后上下文清理、正常或超限仅保存一次、取消、模型和审计异常不写半轮、重试沿用旧历史。（FR-008）
- [x] T017 [P] [US3] 在 `packages/storage/src/agent-session-and-tool-audit.integration.test.ts` 写入多轮含工具链，销毁客户端重建 SessionManager，核对编号、筛选、非法 JSON 拒绝、五个索引、成功/失败与脱敏原始列，清理唯一测试数据并断连。（FR-006、FR-007、FR-009）
- [x] T018 [US3] 在 `packages/core/src/contracts/model-message.ts` 定义 modelMessageArraySchema 校验消息结构和配对；在 `packages/core/src/agent/in-memory-stores.ts` 实现 InMemoryAgentSessionStore 和两类内存审计。（FR-006、FR-009）
- [x] T019 [US3] 在 `packages/core/src/agent/session-manager.ts` 实现 SessionManager、buildAgentSessionId、归一化根路径 SHA-256 前 12 位、workspaceId:channel:userId:agentName 和归档世代；只复用 active。（FR-007）
- [x] T020 [US3] 在 `packages/core/src/agent/agent-service.ts` 实现 AgentService.process，以 runWithRequestContext 绑定 traceId、userId、profile，透传 AbortSignal，闭合后提交。更新 `packages/core/src/index.ts` 并构建。（FR-008）
- [x] T021 [US3] 在 `packages/storage/prisma/schema.prisma` 按 §4.4 追加 AgentSession → agent_sessions 与 ToolInvocation → tool_invocations，保留 Json、可空列、时间、默认值与五个索引，不改认证表。隔离开发库执行 pnpm --filter @oryxjs/storage db:migrate --name add_agent_sessions_and_tool_invocations，核对 `packages/storage/prisma/migrations/<timestamp>_add_agent_sessions_and_tool_invocations/migration.sql`，生成客户端并核对类型。（FR-009）
- [x] T022 [US3] 在 `packages/storage/src/agent-session-store.ts` 实现 PrismaAgentSessionStore 的 findById、upsert、list 及 Zod 回读；在 `packages/storage/src/tool-invocation-audit-store.ts` 实现 PrismaToolInvocationAuditStore，写前再次脱敏。由 `packages/storage/src/index.ts` 导出。（FR-006、FR-007、FR-009）
- [x] T023 [US3] 据 `specs/008-react-session-and-cli/quickstart.md` 在独立空库执行 pnpm db:deploy 和 pnpm --filter @oryxjs/storage test:integration，核对重连和既有登录、模型审计回归。（FR-009）

## Phase 6: US4 终端多轮对话（P1）

独立验收 SC-004：注入 CliIo 与 Mock，验证两轮、EOF、故障和切换模式；真实跨进程验收另记。

- [x] T024 [P] [US4] 在 `apps/cli/src/cli-commands.test.ts` 覆盖 chat --ephemeral 两轮、默认值、--profile、/quit、/exit、EOF、临时无库、持久连接失败单行与 finally 断连、session list 工作区限制、--agent、--limit、--json、退出码。（FR-010、FR-011、FR-012）
- [x] T025 [P] [US4] 在 `packages/storage/src/db.test.ts` 增加 quiet 回归；在 `packages/storage/src/db.ts` 可选禁用 Prisma 直接输出，保留默认日志行为及原断言。（FR-012）
- [x] T026 [US4] 在 `apps/cli/src/cli-channel.ts` 使用 readline/promises 实现 CliChannel 的提示、逐行等待 AgentService、优雅退出及释放输入流。（FR-010）
- [x] T027 [US4] 在 `apps/cli/src/runtime.ts` 按需组装 ProviderService、空工具、会话与两类审计。临时模式纯内存，持久模式调用 getDb、SELECT 1、单行安全指引和 finally disconnectDb()。（FR-010、FR-011、FR-012）
- [x] T028 [US4] 在 `apps/cli/src/heavy-commands.ts` 和 `apps/cli/src/program.ts` 接入 chat、session list；校验选项、默认 default/local、兼容旧选项，仅列当前工作区摘要，验证轻命令不加载重模块。（FR-010、FR-011、FR-012）

## Final Phase: 联调、门禁、评审和交付

- [x] T029 按 `specs/008-react-session-and-cli/quickstart.md` 复现无库轻命令与真实缺库失败（stdout 为空），单列真实模型两轮、热改、退出重启、session list 与 llm_calls 结果，缺环境标未验证。（FR-001、FR-004、FR-009、FR-010、FR-011、FR-012）
- [x] T030 对照 `package.json` 依次运行 pnpm verify（Biome、typecheck、test、audit）和 pnpm build，按 `specs/008-react-session-and-cli/plan.md` 十项检查依赖方向、执行点、密钥、日志、抑制、跳测及旧标识。
- [x] T031 按 `.agents/skills/oryxjs-feature-dev/SKILL.md` 评审本期全部变更，优先 open-code-review-delegate 或逐文件核对差异；修复有效 Critical/High/Medium 后复跑全量门禁。
- [x] T032 在 `specs/008-react-session-and-cli/tasks.md` 回填需求闭环、全仓结果、分层实测、十项自查、代码评审与 Reviewer 导读六项证据，更新 `specs/008-react-session-and-cli/spec.md` 和 `specs/008-react-session-and-cli/plan.md` 状态。

## Dependencies & Execution Order

T001 → T002 → T003；US1 与 US2 可独立推进。US3 的仓储与会话测试可先做，T020 依赖 US2，T022 依赖 T018、T021。US4 集成前三者，最后 T029–T032。

并行示例（[P] 表示文件独立，前置仍须满足）：US1 T004/T005；US2 T009/T010/T011，通过预期失败后 T012/T013；US3 T015/T016/T017；US4 T024/T025。

## Implementation Strategy

先以 US1 无库管理作为最小演示，再交付 US2 内存循环、US3 重连与 US4 交互。全部故事均属于本次交付，验收分层见 [quickstart](quickstart.md)。

## 上游对照

| 交付与决策            | 需求                           | 任务                                    | 独立证据                   |
| --------------------- | ------------------------------ | --------------------------------------- | -------------------------- |
| G5、Q4、C4            | FR-001、FR-002、FR-003、FR-012 | T004–T008                               | SC-001，场景 1             |
| G1、G2、Q1            | FR-004、FR-005                 | T009、T011、T012、T014                  | SC-002，场景 3、4          |
| G3、C3                | FR-006                         | T003、T010、T013、T017、T018、T021–T023 | SC-002、SC-003，工具与审计 |
| G4、C1、C2、D5、TBD-1 | FR-007、FR-008、FR-009         | T014–T023                               | SC-003，重连与异常         |
| G5、Q4、D5            | FR-010、FR-011、FR-012         | T024–T029                               | SC-004，场景 2             |
| Q1、§10.1             | 全量                           | T001–T003、T029–T032                    | 依赖、分层验证与门禁       |

## 交付证据

核验日期：2026-12-16。环境：Node 24.4.1、pnpm 11.5.2、PostgreSQL 16、Prisma 7.10.1。

1. **需求闭环**：上表 12 条 FR、Q1、Q4、D5、C1–C4 对应 32 项任务。TBD-1 按世代保留归档历史。全部目标有实现；SC-004 的真实厂商部分待人工验证。
2. **全量门禁**：评审修复后 `pnpm verify` 通过：Biome 210 文件、类型检查 10/10、测试任务 10/10，Vitest 共 125 项（core 36、provider 21、storage 10、cli 10、web 48），audit 无已知漏洞。`pnpm build` 7/7；Web 仍有既有 routes/index.test.tsx 不导出 Route 的警告。
3. **分层验收**：
   - 离线 Mock + 临时工作区：幂等初始化、归档、无密钥展示、拒绝链接、纯 JSON、热读、25→20 整轮裁剪、授权与拒绝、顺序执行、编号配对、10 次上限、请求隔离、执行中取消、审计离线和重试均通过。
   - 真实 PostgreSQL：独立开发库生成 `20261216125732_add_agent_sessions_and_tool_invocations`；空测试库执行 `pnpm db:deploy` 成功应用全部 3 个迁移。`pnpm --filter @oryxjs/storage test:integration` 6/6；核对重连、五个索引、原始脱敏列、旧副本写入冲突、坏历史、既有登录和模型审计。临时容器已回收。
   - 编译后 CLI + 本地模拟 HTTP 模型 + 真 PostgreSQL：临时两轮、持久两轮后退出，修改正文并重启续聊，模拟端实际收到的消息数依次 2、4、2、4、6（含系统段），读取新指令并复述暗号。每个工作区仅 1 条会话、6 条消息、3 条成功 llm_calls；无 DATABASE_URL 和拒绝连接均退出 1、stdout 为空且 stderr 仅一行。
   - **未验证**：缺真实厂商模型凭据，按 [手动验收](quickstart.md) 另测。真实工具、MCP、Webhook 不在本期。
4. **十项检查**：① SDK 单步、唯一执行点、编号及上限；② 复用显式路由；③ provider/storage 仅向 core 依赖；④ 路径校验、拒绝无副作用、无 Shell；⑤ 递归脱敏与 16 KiB 截断；⑥ 独立审计和显式迁移；⑦ ALS、取消及清理；⑧ 严格 ESM、Zod；⑨ 日志与输出分流；⑩ 分层验收。检索未发现新增反向依赖、裸 console、明文凭据、类型抑制、跳过测试或旧标识；Web 既有生成文件存在 as any。
5. **评审**：OCR delegation 工作区模式，预览 83 个文件，限定本切片并按规则排除 57 个。total_files=26、reviewed_files=26、skipped_files=0、coverage_rate=100%。已修复并回归：CLI 展示脱敏遗漏、非法工具参数在审计前报错、旧快照覆盖完整会话、损坏的落库数据误判为命令行参数错误。未遗留已知 Critical/High/Medium。
6. **Reviewer 导读**：优先核对 `packages/core/src/agent/react-loop.ts` 的顺序回填、`packages/core/src/agent/tool-executor.ts` 的执行与审计边界、`packages/storage/src/agent-session-store.ts` 的并发提交及 `apps/cli/src/runtime.ts` 的按需连接与断连。CLI 从仅版本入口扩展为异步子命令；quiet 仅对显式启用的客户端生效。复现步骤见 [验收指南](quickstart.md)。
