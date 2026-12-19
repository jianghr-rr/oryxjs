# Tasks: 010 五个增强内置工具

[上游 §10.3 Phase 2](../../docs/tool-mcp-and-notify-design.md) · [规格](spec.md) · [方案](plan.md) · [接口](contracts/package-api.md) · [验收](quickstart.md)

状态：19 项工程任务已完成，真实网络及模型联调情况见文末。以下 Phase 仅为 010 内部顺序。Q1 → T002–T016；Q5 → T003–T016。依赖增量为零。

## Phase 1: Setup

- [x] T001 按 specs/010-enhance-builtin-tools/plan.md 核对 Phase 1 未提交基线、packages/tool/package.json 与 apps/cli/package.json，保留工作区已有改动。

## Phase 2: Foundational

- [x] T002 核对 packages/tool/src/define-tool.ts、packages/tool/src/whitelist-sandbox.ts、packages/tool/src/http-tools.ts 的参数、授权、取消与错误传递，确认本地 Node 与 Zod 类型声明，供后续测试复用（FR-007）。

## Phase 3: US1 精确编辑（P1，首个增量）

独立验收：只有唯一命中时修改目标片段，其余场景原文件哈希相同。

- [x] T003 [US1] 在 packages/tool/src/builtin-tools-phase2.test.ts 测 edit_file 唯一、零次、多次与重叠、空旧文本、删除、字面替换符、BOM、非法编码、拒绝及哈希（FR-001、FR-007）。
- [x] T004 [P] [US1] 在 packages/tool/src/edit-file.ts 实现 edit_file，FILE_READ 与 FILE_WRITE 均通过后再打开，确认匹配与取消状态后写回（FR-001）。

## Phase 4: US2 文件和内容查找（P1）

独立验收：临时目录中核对相对路径与行号，200 条无提示，201 条时两种工具均只返回 200 条并提示。

- [x] T005 [US2] 在 packages/tool/src/builtin-tools-phase2.test.ts 覆盖 grep、glob 的递归、include、默认根、空授权、越界、受保护项、链接、非法 UTF-8、NUL、200/201 条与取消（FR-002、FR-003、FR-007）。
- [x] T006 [P] [US2] 在 packages/tool/src/file-search.ts 实现逐项授权的遍历、grep 行匹配、glob 相对路径匹配及精确截断（FR-002、FR-003）。

## Phase 5: US3 终端追问（P1）

独立验收：一次追问只得到一行，后续输入仍可用；无交互和 EOF 均不挂起。

- [x] T007 [US3] 在 packages/tool/src/builtin-tools-phase2.test.ts 覆盖 ask_user 顺序读行、空白、EOF、取消、不支持交互和非法问题（FR-004、FR-007）。
- [x] T008 [P] [US3] 在 packages/tool/src/user-interaction.ts 实现 UserInteraction、CliUserInteraction、UnsupportedUserInteraction 与 ask_user，支持 signal 和明确失败（FR-004）。
- [x] T009 [P] [US3] 在 apps/cli/src/tool-runtime.test.ts 用模拟模型与终端输入覆盖两种 chat 的追问、下一轮、管道不抢行、EOF、审计和异常回收（FR-004、FR-007）。
- [x] T010 [US3] 在 packages/tool/src/builtin-tools.ts、packages/tool/src/index.ts 接入交互并构建 tool；在 apps/cli/src/runtime.ts、apps/cli/src/cli-channel.ts、apps/cli/src/tool-runtime.ts 共享单个读行器，按 TTY 注入并在 finally 关闭。同步保留并扩展 packages/tool/src/oryx-tool-contract.test.ts、apps/cli/src/tool-runtime.test.ts 的清单断言（FR-004、FR-006）。

## Phase 6: US4 网页检索（P1）

独立验收：拒绝时调用数和请求数均为零；通过时回环服务可核对查询参数、条数及三字段。

- [x] T011 [US4] 在 packages/tool/src/builtin-tools-phase2.test.ts 覆盖 web_search 先授权后调用、空结果、分组主题、限条、非法响应、超时、跳转、取消、超限及非成功状态（FR-005、FR-007）。
- [x] T012 [P] [US4] 在 packages/tool/src/web-search.ts 实现 SearchProvider、WebSearchResultItem、DuckDuckGoSearchProvider 和 web_search，复用 packages/tool/src/http-tools.ts 的 request 并校验响应（FR-005）。

## Phase 7: US5 完整注册与授权（P1）

独立验收：无 MCP 恰好 12 项，授权集合与调用一致，已有七项及外部工具保护继续有效。

- [x] T013 [P] [US5] 在 packages/tool/src/oryx-tool-contract.test.ts 精确核对十二项名称、描述、非空对象 Schema、非法输入零调用、注册后过滤与重名不覆盖（FR-006）。
- [x] T014 [P] [US5] 在 apps/cli/src/tool-runtime.test.ts 核对 12 项 JSON、指定助手子集、MCP 故障隔离及调用成功、失败、拒绝的脱敏审计与编号（FR-006、FR-007）。
- [x] T015 [US5] 在 packages/tool/src/builtin-tools.ts 完成五项汇总，packages/tool/src/index.ts 补全 §6.1 导出，重建 tool 并核对 apps/cli/src/tool-runtime.ts 的默认装配与显式注入优先级（FR-006、FR-007）。

## Final Phase: 工程验收与交付

- [x] T016 按 specs/010-enhance-builtin-tools/quickstart.md 执行包级及 CLI 验收，分别记录模拟与真实环境结果。
- [x] T017 对照 specs/010-enhance-builtin-tools/plan.md 核查十项不变量，按根 package.json 依次执行 pnpm verify、pnpm build。
- [x] T018 逐文件评审 packages/tool/src、apps/cli/src 本期改动，修复有效问题并重跑门禁。
- [x] T019 在 specs/010-enhance-builtin-tools/tasks.md 和 specs/010-enhance-builtin-tools/spec.md 回填 FR/Q 闭环、证据、剩余人工项和 Reviewer 导读。

## Dependencies & Execution Order

T001 → T002 → US1–US4 → US5 → T016–T019。每组先写对应 Vitest 后实现，随组跑包级 test、typecheck 和 Biome，消费包验证前重建上游。T010 的清单断言随注册进度扩展，T013–T015 收口十二项。

## Parallel Examples & Implementation Strategy

US1 可先独立交付工厂与单测。US1、US2、US3、US4 共用的测试文件按序编辑，各自对应测试就绪后 T004、T006、T008、T012 可并行；T009 可与 T008 并行。US5 的 T013 与 T014 分包并行，统一在 T015 完成注册。

## Validation Results

2026-12-16，Node 24.4.1，pnpm 11.5.2。任务勾选指完成实施及证据登记，外部服务可达性另记。

- FR-001 / Q1、Q5（T003–004）：双授权、唯一替换、字面替换符、删除和 BOM 通过；零次、重复、重叠、非法文本原文件哈希不变；写保护拒绝。
- FR-002–003 / Q1、Q5（T005–006）：递归、筛选、相对路径与行号、二进制及链接跳过、越界、取消、200/201 条、跨块 UTF-8 和末尾非法编码均通过。
- FR-004 / Q5（T007–010）：模拟终端及模型覆盖临时/持久入口、非交互拒绝、空回答、EOF、取消及后续输入；另用构建产物在伪终端输入 notes.txt 和 next message，分别由 ask_user 和下一次读行取得。
- FR-005 / Q1、Q5（T011–012）：回环 HTTP 服务验证 URL、摘要、分组、条数、失败、跳转重验、超时、限流及取消。拒绝先于调用。真实 api.duckduckgo.com 查询 TypeScript 返回 HTTP request failed，同目标诊断为 ECONNRESET，上游 TBD-2 仍开放。
- FR-006–007（T013–016）：全量契约与非法参数、重名保护、模拟会话编号配对、三类结果与脱敏审计通过。临时工作区 CLI 列表实测 12 项；默认助手 0 项；仅授予 glob 和 ask_user 后为这两项。
- 真实 LLM 对话、真实 PostgreSQL 落库、外部 MCP 和 Webhook 本轮未联调。持久入口用内存替身，不能据此判定真实写库成功。

### 不变量与评审

按 plan.md 十项逐一核对：① 仍由 ReActLoop 顺序配对；② 未改模型路由；③ CLI → tool → core；④ 参数与授权先于操作；⑤ 终端及审计脱敏；⑥ 沿用 ToolExecutor 与既有存储，无迁移；⑦ 保留 ALS、取消和 finally 回收；⑧ ESM、严格类型及 Zod；⑨ 复用结构化日志、无 REST 改动；⑩ 保留既有测试并区分模拟和实测。对本次 12 个源码及测试文件检索未命中禁止项。全仓命中的 as any 位于既有 Web 自动生成文件 routeTree.gen.ts。

OCR delegation 工作区预览排除前序切片后 total_files=9，reviewed_files=9，skipped_files=0，coverage_rate=100%；另审阅 3 个测试文件。Git 2.39.5 低于 OCR 建议版本，已核对预览清单与真实文件。评审修正 grep 整文件读取、终端控制字符与脱敏、取消监听清理和 HTTP 失败信息，补充回归。重点复核 edit-file.ts 的写入时机、file-search.ts 的子项授权和编码判定、runtime.ts 的输入共享、web-search.ts 的请求目标与校验顺序。

### 全仓门禁

评审后复跑时 Biome 指出本文件末尾多余空行，格式化后 pnpm verify 通过：Biome 253 个文件，类型和测试任务分别 11/11，Vitest 合计 155 项（core 38、provider 21、tool 21、CLI 17、storage 10、web 48），pnpm audit 未发现已知漏洞。pnpm build 7/7 通过，Web 既有 index.test.tsx 路由警告仍在。
