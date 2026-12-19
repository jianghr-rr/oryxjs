# Tasks: 009 沙箱、七工具、Notify、MCP 与 CLI

范围：[上游 §10.3 Phase 1](../../docs/tool-mcp-and-notify-design.md)；[规格](spec.md) · [方案](plan.md) · [契约](contracts/package-api.md) · [验收指南](quickstart.md)。以下阶段只用于本切片内排序。**已确认并实现；真实外部服务验收待补。**

## Phase 1: Setup

- [x] T001 按确认范围更新 packages/tool/package.json（@modelcontextprotocol/sdk 1.32.2、zod ^4.6.7）、apps/cli/package.json（@oryxjs/tool workspace:*）与 pnpm-lock.yaml；核对本地 SDK Client、StdioClientTransport、请求选项、结果和关闭声明，不新增 allowBuilds。
- [x] T002 更新 packages/tool/tsconfig.json，新增 packages/tool/tsconfig.typecheck.json，调整 packages/tool/package.json 的 typecheck 与 test；测试参与类型检查、排除出生产构建，移除 --passWithNoTests。

## Phase 2: Foundational

- [x] T003 [P] 在 packages/core/src/workspace/tool-config.test.ts 覆盖 FR-001、FR-008：旧配置、缺段、限额、缺文件、非法传输、重名、变量缺失与无泄漏。
- [x] T004 在 packages/core/src/workspace/sandbox-config.ts 与 packages/core/src/workspace/workspace-config.ts 实现 FR-001：默认空清单、禁私网，超时 1000..120000 ms 默认 15000，正整数输出/响应上限默认 65536/262144 B。
- [x] T005 在 packages/core/src/workspace/mcp-servers-config.ts 实现 FR-008：loadMcpServersConfig，名称唯一且匹配 `^[a-z0-9][a-z0-9_-]{0,63}$`，仅 stdio、非空 command、args 默认 []、env 标量插值、超时默认 30000 ms；在 packages/core/src/index.ts 导出两组配置并构建。
- [x] T006 [P] 在 packages/tool/src/oryx-tool-contract.test.ts、packages/tool/src/tool-registry.test.ts 覆盖 FR-002、FR-003：非法参数先于沙箱失败、名称描述与对象 Schema、空/部分授权、未知工具和重名告警。
- [x] T007 在 packages/tool/src/define-tool.ts、packages/tool/src/tool-registry.ts 实现 defineTool、z.toJSONSchema、signal 传递、ToolRegistry 来源和授权交集，保持内置优先（FR-002、FR-003）。
- [x] T008 [P] 在 packages/tool/src/whitelist-sandbox.test.ts 覆盖 FR-004–006：穿越、相似前缀、链接、待建祖先、敏感文件、非法命令、协议、通配边界及私网拒绝。
- [x] T009 在 packages/tool/src/whitelist-sandbox.ts 实现 WhitelistSandbox 和 createWhitelistSandbox，按 §7 检查规范路径与真实祖先，拒绝读写 .env、.env.*、.git/config，禁止写工作区 config.yaml 和 mcp_servers.yaml，检查命令和 URL，安全抛出 SandboxViolationError（FR-004–006、FR-011）。

## Phase 3: US1 受控操作（P1，首个独立增量）

独立验收：临时目录、计数进程与本地 HTTP 服务分别证明六工具可用，拒绝时无业务副作用。

- [x] T010 [US1] 在 packages/tool/src/builtin-tools-phase1.test.ts 为六工具写成对允许/拒绝用例，覆盖二进制、上限、cwd、假凭证隔离、跳转、取消和超时（FR-004–006）。
- [x] T011 [P] [US1] 在 packages/tool/src/file-tools.ts 实现 read_file、write_file、list_dir：UTF-8、256 KiB、拒绝 NUL，核查待建父目录，直接子项排序标注、最多 500 项（FR-004）。
- [x] T012 [P] [US1] 在 packages/tool/src/shell-tool.ts 实现 shell：命令精确匹配、cwd 先过 FILE_READ，execFile 参数数组、shell:false、最小环境、取消与限额（FR-005）。
- [x] T013 [P] [US1] 在 packages/tool/src/http-tools.ts 实现 http_get、http_post：对象序列化、手动跳转逐跳授权、跨源头隔离、总超时、响应流超限取消（FR-006）。
- [x] T014 [US1] 在 packages/tool/src/builtin-tools-phase1.test.ts 经 ToolExecutor 核对成功、失败、拒绝各一次脱敏审计及工具结果编号（FR-011）。

## Phase 4: US2 通知（P1）

独立验收：假接收端核对五种 JSON；拒绝时发送次数为零，失败无地址泄漏。

- [x] T015 [P] [US2] 在 packages/tool/src/notify.test.ts 覆盖 ALS 隔离、缺省/指定/缺失渠道、enforce 先于 send、拒绝、五种载荷、500、取消、跳转与地址保密（FR-007、FR-011）。
- [x] T016 [US2] 在 packages/tool/src/notify.ts 实现 NotifyTarget、NotifyChannelAdapter、WebhookPayloadFormat、WebhookNotifyAdapter 和 createNotifyTool；默认 generic，兼容 feishu、wecom、dingtalk、slack，复用 HTTP 限额，不回传底层错误或正文（FR-007）。
- [x] T017 [US2] 在 packages/tool/src/oryx-tool-contract.test.ts 扩展七项契约断言，在 packages/tool/src/builtin-tools.ts 汇总 createBuiltinTools，更新 packages/tool/src/index.ts 导出（FR-002、FR-003、FR-007）。

## Phase 5: US3 本地 MCP（P1）

独立验收：一好一坏两个受控服务同时发现，正常调用保留、同名拒绝、失败仅告警、退出无残留。

- [x] T018 [P] [US3] 在 packages/tool/src/mcp-client-service.test.ts 覆盖 listTools、callTool、错误映射、重名、失联、超时取消、部分连接失败与重复关闭（FR-003、FR-008、FR-009）。
- [x] T019 [US3] 在 packages/tool/src/mcp-tool-adapter.ts 实现 McpToolAdapter：保留输入 Schema、校验 JSON 参数、透传 signal 和超时、映射 ToolResult（FR-008、FR-011）。
- [x] T020 [US3] 在 packages/tool/src/mcp-client-service.ts 实现 McpClientService.connectAll、stdio 发现注册、最小环境、隔离失败、脱敏 warn 和 closeAll 并发限时回收（每项 3000 ms）；补齐 packages/tool/src/index.ts 并构建（FR-008、FR-009）。

## Phase 6: US4 CLI 接线（P1）

独立验收：免密钥列表 7 项、按 Agent 精确过滤，模拟天气查询和推送均仅执行一次，退出关闭资源。

- [x] T021 [P] [US4] 在 apps/cli/src/tool-runtime.test.ts 覆盖列表 JSON、非空配置和显式发现、注入优先、无模型凭据、stderr、EOF 和异常回收（FR-003、FR-009、FR-010）。
- [x] T022 [US4] 在 apps/cli/src/tool-runtime.ts 实现命令级 try/finally 装配，在 apps/cli/src/program.ts、apps/cli/src/cli-io.ts 区分显式 ToolLookup 和默认生产路径（FR-009、FR-010）。
- [x] T023 [US4] 在 apps/cli/src/light-commands.ts 为 tool list 接入 --with-mcp、--agent、--json，保留轻命令声明视图；在 apps/cli/src/runtime.ts 为两种 chat 注入同一注册表及真实沙箱（FR-003、FR-010）。
- [x] T024 [US4] 在 apps/cli/src/tool-runtime.test.ts 用模拟 Provider 与本地接收端走 http_get → notify，核对声明、调用、回填、审计、密钥和终止；验证持久与临时路径（FR-007、FR-010、FR-011）。

## Final Phase: 验收与交付

- [x] T025 依 specs/009-tool-mcp-and-notify/quickstart.md 分项登记离线与真实 PostgreSQL、MCP、模型和授权测试群 Demo 一结果，缺少条件明确留待验证。
- [x] T026 依 specs/009-tool-mcp-and-notify/plan.md 核对十项不变量；按根 package.json 执行 pnpm verify、pnpm build，逐项记录门禁。
- [x] T027 对 packages/core/src、packages/tool/src、apps/cli/src、清单和 pnpm-lock.yaml 做代码评审，修复有效问题并重跑门禁。
- [x] T028 回填 specs/009-tool-mcp-and-notify/tasks.md 与 specs/009-tool-mcp-and-notify/spec.md 状态、FR/Q 闭环、遗留项及 Reviewer 导读。

## Dependencies & Execution Order

T001–002 → T003–009 → US1 → US2；US3 在基础完成后可独立推进。US2 与 US3 按序合并公共导出后进入 US4，最后 T025–028。每组测试先于对应实现；每组完成后运行包级 test、typecheck、Biome，消费上游前重建。

## Parallel Examples & Implementation Strategy

US1 的 T011–013 分文件并行；US2 的 T015 可与文件工具实现并行；US3 的 T018 可与 T015 并行；US4 的 T021 可在依赖接口固定后与 T020 并行。首个增量交付 US1，完整 Phase 1 需四个故事。Q1 → T003–017，Q5 → T001、T005–024，Q6 → T015–017、T024。

## Validation Results

2026-12-16，Node 24.4.1、pnpm 11.5.2。任务勾选对应工程工作与证据登记，外部验收状态以下表为准。

| 需求与决策              | 实测结果                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| FR-001–003 / Q1、Q5     | 旧配置与空配置默认拒绝，七项契约、精确授权、冲突不覆盖、非法输入先于沙箱失败通过。           |
| FR-004–006 / Q1         | 临时目录、真实子进程、回环 HTTP 验证越界无写入、最小环境、超时、输出限额、重定向和响应中止。 |
| FR-007 / Q6             | 五种 JSON、渠道选择、授权顺序、取消、500、业务拒绝和脱敏通过。本地接收端模拟收件。           |
| FR-008–009 / Q5         | 官方 SDK 1.32.2；本地 stdio 分页发现、调用、重名、失联、超时、取消与进程退出检查通过。       |
| FR-010–011 / Q1、Q5、Q6 | 免密钥列表、两种 chat 入口、失败回收、消息配对与审计通过。真实外部 Demo 一见下。             |

**全仓**：首次 verify 在 009 文档格式检查停止，修正后 pnpm verify 通过（Biome 240 文件，类型与测试任务各 11/11，Vitest 共 142 项：core 38、tool 11、CLI 14、provider 21、storage 10、web 48，audit 无已知漏洞）。pnpm build 7/7 通过，Web 既有测试路由警告不阻断。git diff --check 通过。

**本地端到端**：用临时工作区运行编译后 CLI。init 后列表为 7/0/7；配置一个自建 SDK stdio 服务和一个失联服务，列表为 8。临时 PostgreSQL 16 应用既有迁移，chat 通过真实 Provider 适配器访问本地模拟的 OpenAI 兼容接口。回读 llm_calls 5 条成功，tool_invocations 依次为 echo_weather 成功、http_get 成功、notify 成功、read_file 越界失败；重启 CLI 查到 1 个会话。模拟天气与 Webhook 服务仅本地运行，收到 1 条通知。模型请求体、CLI 输出与三表未检出测试凭据；临时容器已移除。

**待外部验证**：未配置真实模型密钥与授权群 Webhook，未进行公网天气查询、真实 LLM 调用外部工具和真实群收件核对。SC-004 的真实 Demo 部分保持开放，按 [quickstart.md](quickstart.md) 执行。

**十项复核**：①② 复用原 ReAct 与显式 Provider，真实适配器下每个调用编号一次；③ CLI → tool → core，无反向 React/TanStack 引用；④ Zod、白名单、参数数组和零副作用回归通过；⑤⑥ 假凭据抽查与真实 PostgreSQL 成败审计通过；⑦ ALS、取消与回收已覆盖；⑧ 严格类型、ESM 与 Biome 通过；⑨ 诊断与 JSON 分流；⑩ 模拟与真实环境分列。源码检索本期无 shell:true、裸 console、类型规避、skip/only 或硬编码密钥命中；仓库既有生成路由类型断言不属本期。

**评审**：OCR delegation，仅 009 相关工作区范围。total_files 24、reviewed_files 24、skipped_files 0、coverage_rate 100%。另核对测试与锁文件。已修复 MCP 普通环境值误脱敏、客户端与凭据可被序列化、部分 Webhook HTTP 200 业务错误误报成功，并补回归后复跑门禁。重点复核 whitelist-sandbox.ts 的路径与域名、notify.ts 的投递状态、mcp-client-service.ts 的关闭路径、tool-runtime.ts 的命令级生命周期。非空 MCP 配置现在会让 tool list 自动启动已配置的本地服务。
