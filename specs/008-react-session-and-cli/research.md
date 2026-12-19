# 008 调研决策

依据 [上游 §3–9](../../docs/react-session-and-cli-design.md)、[007 验收记录](../007-workspace-and-provider/tasks.md) 和当前工作区源码。分支非 main；007 相关修改与三份设计文档含未提交文件，作为前置输入保留。

| 主题       | 决策与证据                                                                                                                                                                                                                                                           | 未采用方案                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 轻命令     | core 的 workspace-config.ts 会严格展开 api_key、headers 与 base_url，agent-loader.ts 会插值通知 URL。CLI 只校验展示所需声明、识别变量是否存在，通知字段仅展示脱敏值；借助已有 loadAgentProfiles 和显式隔离的展示环境。调用模型仍走 loadWorkspaceConfig。             | 不为展示连接模型，不伪造可调用的密钥或放宽 007 校验。                        |
| CLI 输出   | Commander typings/index.d.ts 有 parseAsync、exitOverride、configureOutput、optsWithGlobals。core createLogger 接收 destination。Prisma 生成的 internal/prismaNamespace.ts 明确字符串日志等价于 stdout；建议 getDb({ quiet: true })，保留默认模式及 db.test.ts 断言。 | 不劫持全局输出流，不输出底层错误对象。                                       |
| 工具与模型 | provider-service.ts 的 chat 已接受 sessionId、profile、prompt、signal，剥离执行回调并记录实际调用。core contracts/llm.ts 只有类型，另补运行时消息校验。                                                                                                              | 不修改模型路由，不新增第二个调度点，不把 JSON Schema 当作现成的 Zod 校验器。 |
| 归档       | §9 允许新一代。仅基础 ID 被占用且已归档时依次检查 :1、:2 等，命中 active 即复用，否则使用首个空位。无归档写命令。                                                                                                                                                    | 原地重置会丢失可追溯的旧历史。                                               |
| 审计       | core 提供共用脱敏，内存及 Prisma 写前均把关；审计可早于主会话。工作缓冲只在闭合后写一次。                                                                                                                                                                            | 不能为一次调用反复写审计，不能将审计放入失败即整体撤销的会话事务。           |
| 终端       | readline/promises 异步迭代逐行处理，等待处理完成再取下一行；finally 关闭读入并释放持久连接。                                                                                                                                                                         | 连续 question 可能漏掉管道一次送入的后续行。                                 |

新增 SDK 使用在实施前再核实本地声明；两张新表的生成类型需先生成迁移与客户端。无新增阻塞性产品问题，故跳过额外澄清。

## T002 本地声明核实（2026-12-16）

- apps/cli/node_modules/commander/typings/index.d.ts:552、589、843、886、921（15.1.0）：exitOverride、configureOutput、parseAsync、optsWithGlobals、alias。
- yaml 2.9.1 的 dist/index.d.ts:19 转出 public-api.d.ts:35、43 的 parse 与 stringify；解析结果先视为 unknown。zod 4.6.7 的 index.d.ts 转出 v4/classic，schemas.d.ts:27、530、577、815 支持 safeParse、object、record、json。
- Prisma 7.10.1 生成的 internal/prismaNamespace.ts:1023、1044：log 可传空数组；internal/class.ts:155 支持模板化 $queryRaw。
