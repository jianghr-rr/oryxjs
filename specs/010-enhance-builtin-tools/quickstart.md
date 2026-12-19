# 010 验收指南（实施后）

从仓库根目录执行。使用 Node >=22.13、pnpm 11.5.2 及已安装的工作区依赖，按依赖顺序构建。这里只列预期，实际结果记在 [tasks.md](tasks.md)。

## 离线验收

```sh
pnpm --filter @oryxjs/core build
pnpm --filter @oryxjs/tool test
pnpm --filter @oryxjs/tool typecheck
pnpm --filter @oryxjs/tool build
pnpm --filter @oryxjs/cli test
pnpm --filter @oryxjs/cli typecheck
pnpm exec biome check packages/tool/src apps/cli/src specs/010-enhance-builtin-tools
```

- 工具用临时目录验证唯一替换、拒绝前后哈希、受保护路径、二进制和 200/201 条分界；用模拟输入和回环 HTTP 服务验证单行回答、EOF、取消、重定向、超时、限额与拒绝零请求。
- CLI 用模拟模型和存储覆盖两种 chat，按编号核对问答顺序、审计、脱敏及资源回收。列表冒烟使用独立目录：

```sh
pnpm build
export ORYXJS_ROOT="$(mktemp -d)/.oryxjs"
node apps/cli/dist/index.js init
node apps/cli/dist/index.js tool list --json
node apps/cli/dist/index.js tool list --agent default --json
```

默认分别为 12 项和空数组。将临时工作区 agents/default/AGENT.md 的 tools 设置为 [glob, ask_user]，重复最后一条命令，恰有两项。

## 真实环境（单独登记）

按 [008 指南](../008-react-session-and-cli/quickstart.md) 配好真实模型，使用交互终端。将临时助手授权给五个新工具，文件白名单只含临时样例目录。执行 `node apps/cli/dist/index.js chat --ephemeral`，要求助手先追问文件名、定位目标行再编辑，核对下一轮输入和原文。先在未授权下请求搜索，再按[上游 §4.1](../../docs/tool-mcp-and-notify-design.md) 放行 api.duckduckgo.com 核对返回或真实网络错误。持久模式需已迁移的独立 PostgreSQL，去掉 --ephemeral 后按调用编号核对 tool_invocations。真实 MCP 与群 Webhook 见 009，不能沿用旧证据宣称本次已验证。

## 收尾

```sh
pnpm verify
pnpm build
```

分别记录检查、类型、测试、依赖审计和构建；修复评审问题后复跑。
