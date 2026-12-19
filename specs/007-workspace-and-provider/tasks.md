# Tasks: 工作区、Agent 与模型调用审计

[设计](../../docs/workspace-and-provider-design.md) · [规格](spec.md) · [计划](plan.md) · [契约](contracts/package-api.md) · [验收步骤](quickstart.md)

**状态：28 项任务完成，真实厂商调用未验证。**每项按实际完成情况勾选；核心行为先写 Vitest 断言，确认能捕获缺失行为再实现。每个实现增量跑受影响包的 test、typecheck、Biome，依赖方执行前先 build core。

## Phase 1: Setup

- [x] T001 在 `packages/core/package.json` 新增 yaml，在 `packages/provider/package.json` 新增 ai、@ai-sdk/openai-compatible、@ai-sdk/openai、@ai-sdk/anthropic 并声明仓内 zod v4；以 pnpm 更新 `pnpm-lock.yaml`，核查 peer、原生脚本与 audit，不自行调整 `pnpm-workspace.yaml`。
- [x] T002 核对 `packages/core/node_modules/yaml`、`packages/provider/node_modules/ai` 和 `packages/provider/node_modules/@ai-sdk` 的本地类型声明：解析选项、工厂、generateText、tool/jsonSchema、消息、usage、取消与重试。将实际版本和签名位置记在 `specs/007-workspace-and-provider/research.md`，无法核实时暂停。

## Phase 2: Foundational

- [x] T003 [P] 在 `packages/core/src/logger/redact-sensitive-text.test.ts` 覆盖 Bearer、密钥前缀、查询参数及混合文本，用运行时生成的值断言无泄漏。（FR-002、FR-008）
- [x] T004 [P] 在 `packages/core/src/contracts/llm.ts` 定义 §4.4 的 JsonSchemaObject、OryxTool、ToolResult、ToolCallRequest、ToolResultPart、ModelMessage、LlmPrompt、LlmUsage、LlmResponse、LlmCallAuditInput 和 LlmCallAuditStore；保留 reasoningContent、结构化角色、编号、可空用量和异步端口。（FR-005）
- [x] T005 在 `packages/core/src/logger/redact-sensitive-text.ts` 实现 redactSensitiveText；通过 `packages/core/src/index.ts` 导出脱敏函数和 T004 契约，构建 core。（FR-002、FR-005）

## Phase 3: US1 加载工作区和 Agent（P1，首个可演示增量）

独立验收：临时工作区按 SC-001 验证正常项可用、坏项可定位、凭证不外泄。

- [x] T006 [US1] 在 `packages/core/src/workspace/workspace-and-agent-loader.test.ts` 覆盖根路径优先级、重复连接、缺失地址、变量缺失或空白、连接 options、完整字段与默认值、正文和消息不展开、非法名称、链接、坏文件与好文件并存、未知 Provider、日志与 errors 脱敏、注册表和并发上下文。（FR-001、FR-002、FR-003、FR-004）
- [x] T007 [P] [US1] 在 `packages/core/src/workspace/workspace-config.ts` 实现 resolveWorkspaceRoot（rootDir > ORYXJS_ROOT > cwd/.oryxjs）、interpolateEnvVars、workspaceConfigSchema 和 loadWorkspaceConfig。解析 YAML 后按允许路径替换标量；缺失变量仅报变量名。连接名非空唯一，api_key 非空，openai-compatible 必填 HTTP(S) base_url；保留 sandbox/memory，输出只读 camelCase。（FR-001、FR-002）
- [x] T008 [P] [US1] 在 `packages/core/src/workspace/profile-registry.ts` 实现 ProfileRegistry 的 register/get/has/list/remove，以 Agent 名索引。（FR-004）
- [x] T009 [US1] 在 `packages/core/src/workspace/agent-loader.ts` 实现 agentFrontmatterSchema、deriveAgentProfile。按 §4.3 归一化全部字段，name 缺省取目录名，显式值必须一致；reasoning_effort 允许 low/medium/high，temperature 0..2 且未设时省略，maxOutputTokens 正整数，maxIterations 1..50 默认 10，maxHistoryTurns 1..200 默认 20，时区合法 IANA 默认 Asia/Shanghai。工具、MCP、通知、调度默认空，渠道默认 cli/web，bootstrap 默认 AGENTS.md、SOUL.md、USER.md，首个未命名通知渠道取 default。仅允许凭证位置插值，正文、description、identity.prompt、schedules.message 原样保留。（FR-002、FR-003）
- [x] T010 [US1] 在 `packages/core/src/workspace/agent-loader.ts` 完成 loadAgentProfiles：只扫一层，忽略隐藏项，lstat 拒绝 agents、子目录和 AGENT.md 链接，目录满足 `/^[a-z0-9][a-z0-9_-]{0,63}$/`。检查分隔符、绝对 agentDir、Provider 绑定；逐项隔离，返回 registry 和 errors，pino error 仅含安全摘要。（FR-003）
- [x] T011 [US1] 在 `packages/core/src/context/request-context.ts` 增加可选 agentProfile 和 getCurrentAgentProfile；在 `packages/core/src/index.ts` 补齐 §6.1 导出及配置和 Agent 类型。验证异步隔离与异常退出，重建 core。（FR-004）

## Phase 4: US2 显式路由和单步调用（P1）

独立验收：双 Mock + 内存审计记录器复现 SC-002 和 SC-003 的失败分支，不连接数据库或模型。

- [x] T012 [P] [US2] 在 `packages/provider/src/tool-schema-adapter.test.ts` 断言嵌套参数、required、描述、工具名完整，运行时无 execute 键，工具从未执行。（FR-005、FR-007）
- [x] T013 [P] [US2] 在 `packages/provider/src/vercel-ai-model-adapter.test.ts` 离线捕获 SDK 入参，覆盖 Kimi 无温度、推理强度、推理与工具组合的两轮请求，以及三协议、参数和信号、结构化多工具配对、单步无 execute/stopWhen、纯文本和工具响应、缺失与非数值用量。（FR-005、FR-006、FR-007）
- [x] T014 [P] [US2] 在 `packages/provider/src/provider-service.test.ts` 覆盖 deepseek/kimi 计数 0/1、未知名称 NOT_FOUND、取消、超时、401、429、断网、成功与失败审计顺序、traceId、脱敏、审计单独失败及双失败仅调用一次 record。（FR-006、FR-007、FR-008）
- [x] T015 [US2] 调整 `packages/provider/package.json` 为 vitest run，移除 --passWithNoTests；`packages/provider/tsconfig.json` 排除测试产物，`packages/provider/tsconfig.typecheck.json` 纳入测试与配置。（FR-010）
- [x] T016 [P] [US2] 在 `packages/provider/src/model-adapter.ts` 和 `packages/provider/src/mock-llm-model-adapter.ts` 定义 LlmModelAdapter 与可注入的离线 MockLlmModelAdapter。（FR-006）
- [x] T017 [P] [US2] 在 `packages/provider/src/tool-schema-adapter.ts` 实现 toAiSdkToolSet，仅从描述和输入 JSON Schema 构造 SDK 工具，不传执行回调。（FR-005、FR-007）
- [x] T018 [US2] 在 `packages/provider/src/vercel-ai-model-adapter.ts` 实现 toAiSdkMessages、createVercelAiModelAdapter；映射推理字段，适配三协议并传模型参数和取消信号，单步 generateText，禁自动重试和工具循环。校验返回参数、保留 toolCallId、finishReason，缺失或 NaN 用量逐项为 null，真实 0 保留。（FR-005、FR-006、FR-007）
- [x] T019 [US2] 在 `packages/provider/src/provider-service.ts` 实现 ProviderService、createProviderService 与 chat：按声明构建 Map，支持同名注入，无回退；默认 60_000 ms，AbortSignal.timeout 与外部信号用 any 组合。实测耗时，读取 getTraceId，成功与失败分支各 await 一次审计；失败错误先脱敏，双失败保留模型 cause，成功后审计失败抛 INTERNAL_ERROR。通过 `packages/provider/src/index.ts` 导出 §6.1 契约。（FR-006、FR-007、FR-008）

## Phase 5: US3 可追溯的成功与失败记录（P1）

独立验收：按 SC-003 用真实迁移建库，写入两条记录后重连回读，无需模型密钥。

- [x] T020 [P] [US3] 在 `packages/storage/src/llm-call-audit-store.integration.test.ts` 覆盖成功完整用量、失败空用量和脱敏原因、三个索引、独立 sessionId、重连回读、唯一测试数据清理及连接释放。（FR-009）
- [x] T021 [US3] 在 `packages/storage/prisma/schema.prisma` 按 §4.5 追加 LlmCall → llm_calls：sessionId 必填无外键，traceId、三个 Token 列和 errorMessage 可空，索引 (sessionId, createdAt)、traceId、(agentName, createdAt)。本地开发库用 prisma migrate dev --name add_llm_calls 生成 `packages/storage/prisma/migrations/<timestamp>_add_llm_calls/migration.sql`，核对只追加目标对象并生成客户端。（FR-009）
- [x] T022 [US3] 在 `packages/storage/src/llm-call-audit-store.ts` 实现 PrismaLlmCallAuditStore 和 createLlmCallAuditStore，写前再次脱敏，透传写入异常；在 `packages/storage/src/index.ts` 导出仓储、工厂和生成类型 LlmCall。（FR-009）
- [x] T023 [US3] 按 `specs/007-workspace-and-provider/quickstart.md` 在独立本地 PostgreSQL 16 测试库用 pnpm db:deploy 应用真实迁移，执行 pnpm --filter @oryxjs/storage test:integration，核对新审计和既有认证回归。（FR-009、FR-010）

## Final Phase: 联调、全仓门禁与交付

- [x] T024 在 `tools/provider-smoke/provider-smoke.integration.test.ts` 和 `tools/provider-smoke/tsconfig.json` 通过三包 dist 公共入口装配真实冒烟，检查环境与工作区，单次调用并核对同一会话的非空回复、成功记录和真实用量，最终断开连接。在 `packages/provider/vitest.smoke.config.ts` 单独选取该测试，`packages/provider/package.json` 提供 test:smoke；默认测试零模型网络请求。（FR-010）
- [x] T025 根据 `specs/007-workspace-and-provider/quickstart.md` 独立类型检查冒烟脚本，确认缺项提示与默认收集隔离。真实厂商手动联调结果单列，未配置则登记未验证。（FR-010）
- [x] T026 对照 `package.json` 依次运行 pnpm verify（Biome、typecheck、test、audit）和 pnpm build，登记各项结果；按 `specs/007-workspace-and-provider/plan.md` 十条约束检查依赖、密钥、日志、类型抑制、跳过测试、危险 Shell 与旧标识。
- [x] T027 按 `.agents/skills/oryxjs-feature-dev/SKILL.md` 评审全部新增和变更文件，优先 open-code-review-delegate，缺 CLI 时逐文件审阅；修复有效 Critical/High/Medium 并复跑门禁。
- [x] T028 在 `specs/007-workspace-and-provider/tasks.md` 回填六项交付证据，按状态和差异给出分包改动、重点评审位置及验证命令，标明尚未实测项。

## Dependencies & Execution Order

T001 → T002 → T003/T004 → T005。先以 US1 演示工作区；US2 依赖 US1 的公开类型，US3 只依赖基础端口。三者完成后合流至 T024–T028。每个故事先建立测试再实施，`[P]` 表示同一前置条件满足后可并行。

- US1：T006 后 T007 与 T008 可独立推进。
- US2：T012–T014 可并行；T015 后 T016 与 T017 可并行。
- US3：T020 可与 US1 或 US2 并行；T021–T023 按迁移顺序执行。

## 设计对照与交付证据

| 上游                  | 需求                           | 任务                            | 证据位置                  |
| --------------------- | ------------------------------ | ------------------------------- | ------------------------- |
| Q3、G1、G2，场景 4    | FR-001、FR-002、FR-003、FR-004 | T001–T003、T005–T011            | core 临时工作区与脱敏测试 |
| Q2、G3、G4，场景 1、2 | FR-005、FR-006、FR-007         | T001–T002、T004–T005、T012–T019 | provider 离线测试         |
| D4、G5，场景 3        | FR-008、FR-009                 | T003–T005、T014、T019–T023      | Mock 异常链及真实 PG 回读 |
| Q1、§6.2、§10.1       | FR-010                         | T015、T023–T028                 | 独立冒烟及全仓记录        |

### 验收记录（2026-12-16）

1. **需求闭环**：上表 10 项 FR、Q1–Q3 和 D4 对应的代码及脚本均已实现。SC-001 至 SC-003 有自动化证据；SC-004 已验证默认隔离和本地模拟链路，真实模型部分待人工联调。
2. **全仓门禁**：评审修复后 `pnpm verify` 通过，Biome 176 文件，类型检查和测试各 9/9 个 Turbo 任务，Vitest 共 99 项（core 20、provider 21、storage 9、web 48、cli 1），audit 无已知漏洞。`pnpm build` 7/7；Web 仍提示既有 `routes/index.test.tsx` 未导出 Route。
3. **分层行为验收**：
   - 临时工作区与离线 Mock：坏目录及链接隔离、变量安全、并发上下文、双模型路由、三协议请求与响应、Kimi 两轮推理字段、工具零执行、取消与双失败通过。
   - 真实 PostgreSQL 16：隔离开发库运行 migrate dev，生成 `20261216120842_add_llm_calls`。在独立空库 `pnpm db:deploy` 应用 2 个迁移；`pnpm --filter @oryxjs/storage test:integration` 5/5，含重连回读、三个索引和认证回归。
   - `pnpm exec tsc -p tools/provider-smoke/tsconfig.json --noEmit` 通过。`test:smoke` 在缺少环境变量时按预期列出缺项并非零退出。使用临时工作区、本机模拟 HTTP 服务和真实 PostgreSQL 跑通成功路径；模拟 429 时发出 1 次请求，向调用方报错，数据库查得恰好 1 条失败记录，三项用量均为空且错误已脱敏。临时数据库容器已回收。
   - **未验证**：未配置真实厂商凭证与工作区，见 [手动联调](quickstart.md)。本次未涉及 MCP、Webhook 和生产部署。
4. **十项自查**：① 单步 SDK 无 execute、无 stopWhen；② 显式 Map；③ 两能力包只向 core 依赖；④ 拒绝链接，无工具副作用或 shell 拼串；⑤ 凭证不进入提示词，错误和日志脱敏；⑥ 显式 SQL 与双路径记账；⑦ ALS 隔离、取消与超时；⑧ 严格 ESM、Zod；⑨ pino、OryxError；⑩ 分层验收。检索未发现新增裸 console、明文密钥、抑制注释、as any、跳过测试、旧标识或反向依赖。既有命中为 Web 路由生成文件和旧测试的占位值。
5. **评审**：OCR delegation 工作区模式，预览 42 个文件、按规则排除 19 个；total_files=23，reviewed_files=23，skipped_files=0，coverage_rate=100%。逐文件复核后修复厂商原样回显凭证、带空格的敏感值、已取消请求仍可能分派的问题；另补本地 IP 地址与三协议用量回归。未遗留已知 Critical/High/Medium。
6. **Reviewer 导读**：优先检查 `packages/provider/src/provider-service.ts` 的成功与失败审计边界、`packages/core/src/workspace/agent-loader.ts` 的目录与插值限制、`packages/provider/src/vercel-ai-model-adapter.ts` 的推理和真实用量映射，以及 `packages/storage/prisma/migrations/20261216120842_add_llm_calls/migration.sql` 的新增对象。复现步骤见 [quickstart](quickstart.md)。
