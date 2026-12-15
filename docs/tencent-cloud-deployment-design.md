# oryxjs 腾讯云单机部署（GitHub Actions 流水线）— 需求与技术设计文档

- **文档状态**：需求已确认（等待 `/oryxjs-feature-dev` 承接）
- **生成模式**：模式 A（原生需求单会话直出，对齐 `OryxOS` 腾讯云安全基线）
- **来源输入**：用户需求「通过 GitHub 流水线将当前 `oryxjs` 服务部署到腾讯云」，结合 `chore/deploy-baseline` 现有部署草案
- **日期**：2026-12-15
- **已生效宪章与规格（仅引用，不复制正文）**：[`.specify/memory/constitution.md`](../.specify/memory/constitution.md)（v1.0.0）、[`docs/Contributing.md`](./Contributing.md)、[`docs/Deployment.md`](./Deployment.md)、[`.github/workflows/repo-guard.yml`](../.github/workflows/repo-guard.yml)（参考同源实践：`../OryxOS/docs/TencentCloudDeployment.md`）

---

## 1. 目标与非目标

### 1.1 本期目标（In Scope）
- **G1**：将当前 `oryxjs` Walking Skeleton（`@oryxjs/web`，包含 `/`、`/health`、`/info`、`/metrics`、`/api/v1/ping`）通过 GitHub Actions 自动化流水线安全、可重复、可回滚地部署到腾讯云 CVM。
- **G2**：沿用现仓三阶段 BuildKit Docker 镜像构建链路，修复现仓 `chore/deploy-baseline` 草案中的安全与门禁缺口：
  1. 容器端口强制回环绑定 `127.0.0.1:3020:3000`（消除 `0.0.0.0:3020` 绕过主机防火墙的风险）；
  2. 部署前强制执行全量质量门禁 `pnpm verify`；
  3. 强制限制 `push` 与 `workflow_dispatch` 仅在 `main` 分支生效；
  4. SSH Secrets 统一为腾讯云语义 `TENCENT_SSH_HOST` / `TENCENT_SSH_PORT` / `TENCENT_SSH_USER` / `TENCENT_SSH_KEY`。
- **G3**：确立宝塔面板 Nginx 反向代理安全基线：**强制 HTTPS + 公网 `403` 屏蔽 `/metrics` + 全站 HTTP Basic Auth**。

### 1.2 明确非目标与局部边界（Out of Scope / YAGNI）
- 不引入镜像仓库（GHCR / 腾讯云 TCR），不改造成多机调度、Kubernetes 或分布式部署。
- 不在 GitHub Actions 中自动修改腾讯云安全组、系统防火墙或宝塔站点配置（云主机与宝塔配置采用一次性手工初始化 + 可复用模板）。
- 不在本期提前部署 Prometheus / Grafana 监控栈（仅在应用层保留 `/metrics` 本机采集口并在公网侧屏蔽）。
- 不改动 `packages/*`、`apps/web`、`apps/cli` 业务源码，不新增未确认的 Agent 业务端点或管理台功能。
- 不在仓库任何文件写入真实公网 IP、真实域名、SSH 私钥、`.htpasswd` 口令或模型 API Key。

---

## 2. Monorepo 包边界与受影响模块

- **依赖方向核查**：本次仅涉及运维流水线、部署文档与反代配置模板，不触碰 `packages/*` 与 `apps/*` 源码依赖图，无循环依赖与反向依赖风险。

| Workspace / 资产路径 | 职责定位 | 影响级别 | 改动摘要 |
| --- | --- | --- | --- |
| `.github/workflows/deploy.yml` | GitHub Actions 腾讯云部署流水线 | **修改**（后续落地） | 前置 `quality` (`pnpm verify`) job、限制 `github.ref == 'refs/heads/main'`、改用 `TENCENT_SSH_*`（支持自定义端口）、容器端口改为 `-p 127.0.0.1:3020:3000` |
| `docs/Deployment.md` | 单机与腾讯云部署运维手册 | **修改**（后续落地） | 同步更新 Secrets 命名（`TENCENT_SSH_*`）、修正手动回滚命令的 `-p 127.0.0.1:3020:3000`、补充宝塔 HTTPS / Basic Auth / `/metrics` 403 与云主机 Swap 检查说明 |
| `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` | 宝塔 Nginx 反代配置模板 | **新增**（后续落地） | 提供脱敏的标准反代片段（强制 HTTPS、`/metrics` 返回 403、全站 Basic Auth、透传 `X-Request-ID`） |
| `Dockerfile` / `docker-compose.yml` / `apps/web/server/start.mjs` | 镜像构建、本地自托管与生产 HTTP 入口 | **复用不变** | 保留 `node:22.13.1-alpine3.20` 三阶段 BuildKit、`node-app` (`1001:1001`) 非 root 运行、`/app/.oryxjs` 挂载与 `/health` 探活 |
| `packages/*` / `apps/cli` | 内核包与 CLI 应用 | **无改动** | 本期不涉及业务内核与 CLI 发布 |

---

## 3. 现状证据与已生效基线

### 3.1 现仓已核实文件证据
- [`Dockerfile`](../Dockerfile)：三阶段 BuildKit 构建（`node:22.13.1-alpine3.20`、`pnpm@11.5.2`、`turbo@2.11.13`），`turbo prune --scope=@oryxjs/web --docker`，非 root 用户 `node-app`（UID/GID `1001`），创建 `/app/.oryxjs`，容器内默认 `PORT=3000`，`HEALTHCHECK` 探测 `http://127.0.0.1:${PORT}/health`。
- [`apps/web/server/start.mjs`](../apps/web/server/start.mjs)：基于 `srvx/node` + `pino`（生产纯 JSON 日志，自动脱敏），监听 `HOST:PORT`（默认 `0.0.0.0:3000`），支持 `SIGINT`/`SIGTERM` 10s 优雅停机。
- [`apps/web/src/routes/`](../apps/web/src/routes/)：已具备 `/`、`GET /health`、`GET /info`、`GET /metrics`（`prom-client`）、`GET /api/v1/ping`。
- [`docs/Contributing.md`](./Contributing.md) 与 [`.github/workflows/repo-guard.yml`](../.github/workflows/repo-guard.yml)：`main` 分支启用 PR-only 保护策略，CI 强制执行 `Secret Scan`、`Repo Hygiene & Commit Lint` 与 `Verify & Build`（`pnpm verify` + `pnpm build`）。

### 3.2 已识别冲突与缺口（必须修正）
1. **文档声明与工作流实际绑定端口冲突**：[`docs/Deployment.md`](./Deployment.md) 第 7 行声称宿主机监听 `127.0.0.1:3020`，但 [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) 第 188 行与 [`docs/Deployment.md`](./Deployment.md) 第 104 行回滚命令实际均为 `-p 3020:3000`（默认绑定 `0.0.0.0:3020` 且 Docker iptables 规则会绕过主机防火墙，导致未受 Basic Auth/HTTPS 保护的端口直接暴露公网）。
2. **门禁与分支保护缺口**：现仓 `deploy.yml` 草案未前置 `pnpm verify`，也未限制 `workflow_dispatch` 仅可在 `main` 执行，存在未过门禁或未合入分支代码被直接发布到生产的风险。
3. **SSH 凭据语义与端口灵活性不足**：现仓 `deploy.yml` 沿用 `EC2_IP`/`EC2_USER`/`EC2_PEM` 且写死默认 SSH 端口，无法适配自定义 SSH 端口的腾讯云 CVM。
4. **反代与内部指标端点防护缺失**：[`docs/Deployment.md`](./Deployment.md) 仅提及宝塔反向代理到 `127.0.0.1:3020`，缺少 `/metrics` 公网 403 屏蔽与全站 Basic Auth 基线要求。

---

## 4. 核心概念、配置模型与环境契约

### 4.1 GitHub Repository Secrets 契约

在 GitHub 仓库 `Settings → Secrets and variables → Actions` 中配置：

| Secret 名称 | 必填 | 默认值 | 用途与约束 |
| --- | --- | --- | --- |
| `TENCENT_SSH_HOST` | 必填 | — | 腾讯云 CVM 公网 IP 或域名 |
| `TENCENT_SSH_PORT` | 可选 | `22` | SSH 端口；未配置时脚本默认取 `22` |
| `TENCENT_SSH_USER` | 必填 | — | 登录用户名，须具备执行 `docker` 与读写 `/opt/oryxjs` 的权限 |
| `TENCENT_SSH_KEY` | 必填 | — | SSH 私钥全文（对应公钥已写入服务器 `~/.ssh/authorized_keys`） |
| `ORYX_LOG_LEVEL` | 可选 | `info` | 运行时日志级别（`debug` / `info` / `warn` / `error`） |
| `ORYX_OPENAI_API_KEY` | 预留 | 空（跳过写入） | 非空时以 `OPENAI_API_KEY=...` 写入服务器 `.env` |
| `ORYX_ANTHROPIC_API_KEY` | 预留 | 空（跳过写入） | 非空时以 `ANTHROPIC_API_KEY=...` 写入服务器 `.env` |

### 4.2 云主机目录、权限与容器契约

| 宿主机路径 / 资源 | 权限与属主 | 职责说明 |
| --- | --- | --- |
| `/opt/oryxjs/build/` | `<deploy_user>:<deploy_user>` | CI 上传的源码压缩包与临时解压目录，容器启动后立即清理 |
| `/opt/oryxjs/data/` | `1001:1001`（对应容器内 `node-app`） | 持久化工作区，挂载为容器内 `/app/.oryxjs` |
| `/opt/oryxjs/.env` | `0600`（`<deploy_user>:<deploy_user>`） | 由 runner `umask 077` 渲染后通过 `scp` 上传，以 `--env-file` 注入容器 |
| Docker 容器 `oryxjs` | `--restart unless-stopped` | 宿主机固定绑定 `-p 127.0.0.1:3020:3000`，镜像保留 `oryxjs:sha-<7位>` 与 `oryxjs:latest` |

---

## 5. 关键流程、流水线拓扑与并发/回滚设计

### 5.1 流水线拓扑

```mermaid
flowchart LR
  A["Push main / workflow_dispatch on main"] --> B["Job 1: quality (if refs/heads/main)\npnpm install --frozen-lockfile && pnpm verify"]
  B --> C["Job 2: deploy (needs quality, if refs/heads/main)\n打包源码 tar + umask 077 渲染 .env"]
  C --> D["SSH/SCP 到腾讯云 CVM\n上传 .env (0600) 与 context.tgz"]
  D --> E["服务器本地 BuildKit docker build\n打标 oryxjs:sha-7 & oryxjs:latest"]
  E --> F["替换容器 docker rm -f && docker run -d\n-p 127.0.0.1:3020:3000 -v /opt/oryxjs/data:/app/.oryxjs"]
  F --> G["本机健康检查轮询 (<=60s)\ncurl -fsS http://127.0.0.1:3020/health"]
  G --> H["清理 build 源码 & dangling 镜像\nRunner if:always() 清理本地密钥与 tar"]
```

### 5.2 触发、分支守卫与并发互斥
- **触发条件**：
  - `push` 到 `main`（`paths` 过滤：`apps/web/**`、`packages/**`、`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`turbo.json`、`Dockerfile`、`.github/workflows/deploy.yml`）；
  - `workflow_dispatch`（可选输入 `clear_cache: boolean`，默认 `false`）。
- **强制 `main` 分支守卫**：`quality` 与 `deploy` 两个 job 均显式设置 `if: github.ref == 'refs/heads/main'`，防止从特性分支手动触发绕过 PR 评审。
- **并发互斥**：`concurrency: group: deploy-oryxjs-tencent-cloud` 且 `cancel-in-progress: false`，确保同一时间只有一次构建/替换容器在云主机上运行。

### 5.3 失败保留现场与手动回滚
- **健康检查失败**：轮询 `http://127.0.0.1:3020/health` 30 次（每 2 秒 1 次，共 60 秒）仍失败时，打印 `docker ps -a` 与 `docker logs --tail=200 oryxjs`，**保留容器现场不自动回滚**，便于排查。
- **手动回滚**：服务器保留历史 `oryxjs:sha-<old_sha7>` 镜像标签，排查后执行：
  ```bash
  TARGET_IMAGE="oryxjs:sha-<old_sha7>"
  docker rm -f oryxjs
  docker run -d \
    --name oryxjs \
    -p 127.0.0.1:3020:3000 \
    -v /opt/oryxjs/data:/app/.oryxjs \
    --env-file /opt/oryxjs/.env \
    --restart unless-stopped \
    "${TARGET_IMAGE}"
  docker image tag "${TARGET_IMAGE}" oryxjs:latest
  curl -fsS http://127.0.0.1:3020/health
  ```

---

## 6. 外部接口、云主机初始化与宝塔 Nginx 反代契约

### 6.1 云主机一次性初始化清单
1. **Docker 与 BuildKit 就绪**：确认服务器已安装 Docker（支持 BuildKit）且 `<deploy_user>` 可免密或直接运行 `docker` 命令（加入 `docker` 用户组）。
2. **创建隔离目录并授权**：
   ```bash
   sudo mkdir -p /opt/oryxjs/build /opt/oryxjs/data
   sudo chown -R <deploy_user>:<deploy_user> /opt/oryxjs
   sudo chown -R 1001:1001 /opt/oryxjs/data
   ```
3. **内存与 Swap 检查（2核 4GiB 或与 `OryxOS` 同机部署时必查）**：
   - 运行 `free -h && df -h`，建议云主机至少具备 **2GB 可用内存 + 2GB Swap** 与 **≥ 10GB 可用磁盘**，避免在服务器本地执行 `pnpm install` + `vite build` 时发生 OOM。
4. **腾讯云安全组**：仅放行 `80`、`443` 与受控 SSH 端口，**严禁放行 `3020`**。

### 6.2 宝塔面板 Nginx 反向代理契约（参考模板）
在域名 DNS 解析到云主机后，于宝塔面板创建独立站点（纯静态），申请并开启 **强制 HTTPS**，生成 `.htpasswd`（权限 `0640`），并在配置文件加入以下反代与访问控制规则（后续将固化为 `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`）：

```nginx
# 1. 屏蔽 Prometheus 内部指标端点公网访问（仅本机 127.0.0.1:3020/metrics 可采）
location = /metrics {
    return 403;
}

# 2. 全站 HTTP Basic Auth + 反向代理到本机回环端口
location / {
    auth_basic "oryxjs Restricted Access";
    auth_basic_user_file /www/server/panel/vhost/nginx/.htpasswd_oryxjs;

    proxy_pass http://127.0.0.1:3020;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Request-ID $request_id;
    proxy_connect_timeout 10s;
    proxy_read_timeout 60s;
}
```

### 6.3 端点暴露与访问权限矩阵

| 端点 | 本机 `127.0.0.1:3020` | 公网 `https://<域名>` |
| --- | --- | --- |
| `GET /` | `200`（需无认证） | Basic Auth 通过后 `200`，未认证 `401` |
| `GET /health` / `/info` / `/api/v1/ping` | `200`（CI 部署脚本本机探活） | Basic Auth 通过后 `200`，未认证 `401` |
| `GET /metrics` | `200`（Prometheus 本机采集） | **一律 `403 Forbidden`** |

---

## 7. 安全、Sandbox 与审计设计

- **网络最小暴露面**：容器仅绑定 `127.0.0.1:3020`；安全组禁止放行 `3020`；`/metrics` 公网一律 `403`；全站强制 HTTPS + Basic Auth。
- **密钥零泄漏链**：
  - 所有凭证托管于 GitHub Secrets；
  - Runner 侧在 `umask 077` 下写入临时 `oryxjs.env` 与 SSH 私钥，`scp` 到服务器 `/opt/oryxjs/.env` 后立即 `chmod 600`；
  - 容器通过 `--env-file` 读取环境变量，严禁写入 `Dockerfile` 镜像层或 `docker run -e` 命令行参数；
  - Runner 结尾通过 `if: always()` 步骤强制删除 `oryxjs.env`、`~/.ssh/tencent_key`、`~/.ssh/config` 与源码压缩包。
- **日志脱敏与可追溯**：容器以 `NODE_ENV=production` 启动，[`apps/web/server/start.mjs`](../apps/web/server/start.mjs) 输出纯 JSON `pino` 日志（自动按 `REDACT_PATHS` 脱敏 `password`/`token`/`apiKey`/`secret`/`authorization` 并注入 `traceId`）。
- **代码侧 Sandbox 说明**：本期不修改业务运行时工具代码，不涉及 `Sandbox` 规则变更。

---

## 8. 已确认决策（Decision Log）

| 编号 | 关键决策 | 已确认结论 | 依据、影响与需同步文档 |
| --- | --- | --- | --- |
| **Q1** | 运行与构建形态 | **A（已确认）**：沿用现仓 Docker 方案（`GitHub Actions scp 源码 → 云主机 BuildKit docker build → docker run`），按腾讯云安全边界加固 | 复用现有 `Dockerfile` 缓存与 `node-app` 非 root 镜像；须在首次上线前核查云主机内存与 Swap |
| **Q2** | 流水线门禁与 Secrets | **A（已确认）**：部署前强制执行 `pnpm verify`，限制仅 `main` 分支（含手动触发）可发布；Secrets 改用 `TENCENT_SSH_HOST` / `TENCENT_SSH_PORT` / `TENCENT_SSH_USER` / `TENCENT_SSH_KEY` | 对齐 `constitution.md` 与 `OryxOS` 腾讯云习惯；需同步修改 `.github/workflows/deploy.yml` 与 `docs/Deployment.md` |
| **Q3** | 宝塔 Nginx 安全边界 | **A（已确认）**：Docker 强制 `-p 127.0.0.1:3020:3000`；宝塔 Nginx 开启强制 HTTPS + 公网 `403` 屏蔽 `/metrics` + 全站 HTTP Basic Auth | 修复现仓 `0.0.0.0:3020` 隐患，防止容器端口与内部指标裸奔 |
| **Q4** | 文档落盘路径 | **A（已确认）**：落盘于 `docs/tencent-cloud-deployment-design.md` | 与上游 `oryxjs-design-doc` 规范一致，后续由 `/oryxjs-feature-dev` 承接 |

---

## 9. 待决问题（未决项显式登记）

| 编号 | 待决问题 / 尚未证实的推测 | 是否阻塞代码开发 | 后续确认人 / 处理方式 |
| --- | --- | --- | --- |
| **TBD-1** | 线上使用的具体子域名 `<域名>`（如 `oryxjs.<domain>`） | **否**（不影响流水线与配置模板修改） | 首次宝塔建站与 DNS 解析前由用户确定 |
| **TBD-2** | 目标腾讯云 CVM 是否与 `OryxOS` 共用 2核 4GiB 机器，当前可用内存与 Swap 大小 | **否**（不影响流水线改造） | 首次上线前登录云主机执行 `free -h && df -h` 确认，不足时开启 2GB+ Swap |
| **TBD-3** | 后续是否需要为外部拨测单独放行免 Basic Auth 的 `GET /health` | **否**（当前 `deploy.yml` 本机探活不受 Basic Auth 影响） | 如需接入外部拨测告警时再在 Nginx 单独放行 `location = /health` |

---

## 10. 验收场景、测试分层与竖切分期

### 10.1 测试与验收分层

- **仓库与本地自动化验证（Mock / 静态与本地容器门禁）**：
  - `pnpm verify`（`biome check`、`typecheck`、`test`、`audit`）全绿，`pnpm build` 全绿；
  - `python3` YAML 语法校验通过（`.github/workflows/deploy.yml`）；
  - 本地 `docker build -t oryxjs:local .` 与 `docker run --rm -p 127.0.0.1:3020:3000` 冒烟通过（`/health`、`/info`、`/metrics`、`/api/v1/ping?echo=ok` 返回 `200`）。
- **腾讯云真实环境人工验收（不可由本地验证替代）**：
  - **场景 1（非 `main` 分支拦截）**：在非 `main` 分支手动触发 `Deploy oryxjs` → `quality` 与 `deploy` 两个 job 均显示 skipped，未触碰线上容器。
  - **场景 2（`main` 自动发布与回环绑定验证）**：合入 `main` 触发流水线 → 门禁通过并发布成功；服务器执行 `ss -lntp | grep 3020` 仅显示 `127.0.0.1:3020`，无 `0.0.0.0:3020` 或 `*:3020`。
  - **场景 3（公网 HTTPS、Basic Auth 与 `/metrics` 屏蔽）**：未认证访问 `https://<域名>/` 返回 `401`；认证后访问 `https://<域名>/` 与 `/api/v1/ping?echo=ok` 返回 `200`；访问 `https://<域名>/metrics` 返回 `403`；服务器本机 `curl -fsS http://127.0.0.1:3020/metrics` 返回 `200`。
  - **场景 4（容器重启数据保留与回滚）**：在 `/opt/oryxjs/data` 写入测试标记文件并执行回滚命令切回旧 `sha-<old_sha7>` 镜像 → `/health` 恢复 `200`，挂载目录数据不丢失。

### 10.2 竖切分期（喂给 `/oryxjs-feature-dev`）

| 分期 / 切片 | 可独立交付结果 | 依赖 | 涉及文件 | 下游承接指令 |
| --- | --- | --- | --- | --- |
| **Phase 1（流水线与反代模板加固）** | 加固 `.github/workflows/deploy.yml`、同步修正 `docs/Deployment.md`、新增宝塔 Nginx 模板 `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`，并与现仓 `chore/deploy-baseline` 改动一起提 PR 合入 `main` | 无 | `.github/workflows/deploy.yml`、`docs/Deployment.md`、`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` | `请用 /oryxjs-feature-dev 承接 docs/tencent-cloud-deployment-design.md 的 Phase 1 开发` |
| **Phase 2（云主机初始化与首次线上发布验收）** | 完成 GitHub Secrets 配置、云主机 `/opt/oryxjs` 目录初始化、宝塔 HTTPS + Basic Auth 配置，触发首次 `main` 部署并逐条完成 §10.1 线上验收 | Phase 1 合入 `main` | 云主机与 GitHub 仓库配置（无代码改动） | 人工按 §6 与 §10.1 执行验收 |
