# 010 技术取舍

上游[设计](../../docs/tool-mcp-and-notify-design.md)已确定 Q1、Q5；以下是补足实现细节的建议，随清单确认。

## 编辑与遍历

- 编辑先分别授权读、写，再以不截断的方式打开已有普通文件。严格解码 UTF-8，保留 BOM 和换行；第二次查找从首次位置加一开始，覆盖重叠。只在唯一命中后用切片拼接字面文本、检查取消并写回。直接用 replace 会解释替换符，先开截断写句柄则无法保证拒绝时原文不变。
- 复用 [WhitelistSandbox](../../packages/tool/src/whitelist-sandbox.ts) 的 resolvePath，以工作区父目录解析显式路径。glob 缺省以首个 allowedPaths 为根，空清单拒绝，避免隐式遍历当前进程目录。根拒绝上抛；枚举中逐项授权，跳过受保护子项、非普通文件及链接，其他错误不可静默吞掉。
- Node 内置 path.matchesGlob 自 22.5 可用，满足 22.13 下限。用受控目录遍历配合相对路径匹配，不调用外部 grep 或先全盘枚举再过滤。grep 建议按区分大小写的字面串逐行匹配，避免任意正则回溯阻塞；include 使用 glob。按文件确认全文为合法文本后才接纳该文件命中。找到第 201 条才提示截断。

## 终端

[CliChannel](../../apps/cli/src/cli-channel.ts) 当前使用 for await 读行。每次 chat 只创建一个 readline.Interface 和一个迭代器，让外层与工具顺序取行，避免 question() 与迭代器各自缓冲。取消要清理监听；若继续会话则复用尚未完成的读行，不能遗留另一个消费者。stdin.isTTY 为真时装配交互实现，管道仍供外层使用。列表不创建读行器。

## 检索

将请求 URL 构造与 SearchProvider 成对装配，避免为了取目标而改写上游 search 签名。工具先检查完整目标，默认实现复用 [request](../../packages/tool/src/http-tools.ts) 逐跳复核并合并超时、取消及响应限额。通过回环地址测试真实请求构造，禁止另开不受控 fetch。采用上游示例域名 api.duckduckgo.com 的 Instant Answer JSON，解析摘要、结果及分组主题。该来源可能无命中，不能承诺完整网页索引；也不回退到其他域名或抓取 HTML。
