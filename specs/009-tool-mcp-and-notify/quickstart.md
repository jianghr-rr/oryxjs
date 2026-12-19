# 009 验收指南（实施后执行）

预期结果如下，实际证据另记 [tasks.md](tasks.md)。仓库根目录，Node >=22.13、pnpm 11.5.2，使用独立临时工作区。

## 无模型密钥、无数据库

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @oryxjs/core test
pnpm --filter @oryxjs/tool test
pnpm --filter @oryxjs/cli test
export ORYXJS_ROOT="$(mktemp -d)/.oryxjs"
node apps/cli/dist/index.js init
node apps/cli/dist/index.js tool list --json
node apps/cli/dist/index.js tool list --agent default --json
node apps/cli/dist/index.js tool list --with-mcp --json
```

三次分别为 7 项、空数组、7 项。将 default 的 tools 改为 [read_file, notify] 再列出，恰有两项。注册不代表允许访问目标。通过本地临时目录、假 HTTP 服务、模拟模型和受控 stdio 子进程核对 [规格](spec.md) SC-001–004 的自动化部分。无需外部网络或真实群。

## 真实环境（分项记录）

1. 按 [008](../008-react-session-and-cli/quickstart.md) 准备独立已迁移 PostgreSQL、实际 Provider 环境变量和模型。参照[上游 §4.1](../../docs/tool-mcp-and-notify-design.md) 配置受信任的本地 stdio 服务，另加一个不存在的启动命令。执行 `node apps/cli/dist/index.js tool list --with-mcp --json`，核对正常项、stderr 告警和退出回收。把一个可用工具名加入 default.tools，运行 `node apps/cli/dist/index.js chat --agent default` 并实际调用，按会话核对 tool_invocations。
2. 执行 `node apps/cli/dist/index.js agent create weather`，核对模型绑定，指定 tools 为 [http_get, notify]。按 §6.2 选择测试群格式，notify_channels 首项为 type: webhook，url 写字面占位 `${TEAM_WEBHOOK_URL}`，只从环境注入值。在 sandbox.http.allowed_domains 添加 api.open-meteo.com 与测试群主机。仅向已授权测试群发送。
3. 执行 `node apps/cli/dist/index.js chat --agent weather`，按 §10.1 Demo 一查询北京天气并推送穿搭建议。核对实际收件、llm_calls 与 tool_invocations，确认会话、日志、错误和审计无 URL 密钥。另以未授权域名核对失败审计与零送达。无凭据或收件确认时保留未验证状态。

## 收尾

```sh
pnpm verify
pnpm build
```

记录 Biome、类型、Vitest、audit 与构建结果；评审修复后重跑。
