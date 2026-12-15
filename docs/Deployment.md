# Deployment Guide

本文档说明 `oryxjs` 的腾讯云单机私有部署基线（Walking Skeleton）：包括服务器首次前置准备、GitHub Actions 自动发布门禁、宝塔面板 Nginx 安全基线、本地生产验证、Docker Compose 快速自托管，以及故障时的手动回滚操作。完整架构与决策记录参见 [`docs/tencent-cloud-deployment-design.md`](./tencent-cloud-deployment-design.md)。

## 1. 服务器首次前置准备（腾讯云 CVM）

生产部署链路为 **GitHub Actions `quality` (`pnpm verify`) → 打包源码 `scp` → 云主机本地 BuildKit `docker build` → `docker run` → 轮询 `/health`**，部署目录隔离在 `/opt/oryxjs`，宿主机强制仅在回环地址监听 **`127.0.0.1:3020`（映射到容器内 `3000`）**，避免与同机已有服务端口冲突或绕过主机防火墙暴露公网。

### 1.1 创建服务器目录并授权

在目标腾讯云 CVM 执行（将 `<deploy_user>` 替换为 `TENCENT_SSH_USER` 对应的登录用户）：

```bash
sudo mkdir -p /opt/oryxjs/build /opt/oryxjs/data
sudo chown -R <deploy_user>:<deploy_user> /opt/oryxjs
# 容器运行用户为 node-app（UID/GID 1001），持久化数据目录需赋予 1001:1001 读写权限
sudo chown -R 1001:1001 /opt/oryxjs/data
```

确认服务器已安装 Docker（支持 BuildKit）且 `<deploy_user>` 具备执行 `docker` 的权限（已加入 `docker` 用户组）。

### 1.2 内存、Swap、磁盘与安全组核查

在首次上线前登录云主机检查资源余量（尤其是 2 核 4GiB 或与其他服务同机部署时）：

```bash
free -h && df -h
```

- 建议至少具备 **2GB 可用内存 + 2GB Swap** 与 **≥ 10GB 可用磁盘**，防止服务器本地执行 `pnpm install` + `vite build` 时发生 OOM。
- **腾讯云安全组**：仅放行 `80`、`443` 与受控 SSH 端口（`TENCENT_SSH_PORT`），**严禁放行 `3020`**。

### 1.3 配置 GitHub Repository Secrets

在仓库 `Settings → Secrets and variables → Actions` 中配置：

| Secret 名称 | 是否必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `TENCENT_SSH_HOST` | 必填 | — | 腾讯云 CVM 公网 IP 或域名 |
| `TENCENT_SSH_PORT` | 可选 | `22` | SSH 端口；未配置时脚本默认取 `22`（须为 `1..65535` 整数） |
| `TENCENT_SSH_USER` | 必填 | — | SSH 登录用户名 |
| `TENCENT_SSH_KEY` | 必填 | — | SSH 私钥全文（对应公钥写入服务器 `~/.ssh/authorized_keys`，workflow 结束时自动销毁） |
| `ORYX_LOG_LEVEL` | 可选 | `info` | 运行时日志级别（`debug` / `info` / `warn` / `error`） |
| `ORYX_OPENAI_API_KEY` | 预留 | 空 | 后续接入 Provider 时按需配置，自动注入 `.env` 中的 `OPENAI_API_KEY` |
| `ORYX_ANTHROPIC_API_KEY` | 预留 | 空 | 后续接入 Provider 时按需配置，自动注入 `.env` 中的 `ANTHROPIC_API_KEY` |

> 安全约束：所有运行时变量均在 runner 上以 `umask 077` 渲染为 `.env`，上传至 `/opt/oryxjs/.env`（`chmod 600`）并通过 `docker run --env-file` 注入，严禁在镜像、代码或 `docker run -e` 命令行中传递密钥；runner 结尾通过 `if: always()` 步骤强制清理临时 `.env`、SSH 密钥与构建压缩包。

### 1.4 流水线门禁与触发规则

[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) 强制执行以下门禁：

- **仅限 `main` 分支**：`quality` 与 `deploy` 两个 job 均显式设置 `if: github.ref == 'refs/heads/main'`；在非 `main` 分支手动触发 `workflow_dispatch` 时两个 job 均会 skipped。
- **发布前全量验证**：`deploy` 依赖 `quality`（执行 `pnpm install --frozen-lockfile && pnpm verify`），门禁未通过不会触发构建或替换容器。
- **并发互斥**：使用 `concurrency: group: deploy-oryxjs-tencent-cloud`（`cancel-in-progress: false`），串行保护单机 BuildKit 构建与容器切换。

### 1.5 宝塔面板 Nginx 反向代理安全基线

为 `oryxjs` 分配独立子域名（如 `<your-domain>`）并完成 DNS 解析后，在宝塔面板创建纯静态站点：

1. **开启强制 HTTPS**：申请并部署 SSL 证书，开启「强制 HTTPS」。
2. **创建 HTTP Basic Auth 凭据**（权限 `0640`，切勿提交至 Git）：
   ```bash
   sudo htpasswd -cB /www/server/panel/vhost/nginx/.htpasswd_oryxjs <admin_user>
   sudo chmod 640 /www/server/panel/vhost/nginx/.htpasswd_oryxjs
   sudo chown root:www /www/server/panel/vhost/nginx/.htpasswd_oryxjs
   ```
3. **应用反代配置模板**：参考仓库脱敏模板 [`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`](../deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl) 配置宝塔站点 Nginx：
   - `location = /metrics { return 403; }`：公网屏蔽 Prometheus 内部指标端点（仅本机 `http://127.0.0.1:3020/metrics` 可采）；
   - `location /`：开启全站 `auth_basic` 并反向代理至 `http://127.0.0.1:3020`，透传 `Host`、`X-Real-IP`、`X-Forwarded-For`、`X-Forwarded-Proto` 与 `X-Request-ID`。

配置完成后，向 `main` 合入触发路径内的变更，或在 GitHub Actions（选择 `main` 分支）手动运行 `Deploy oryxjs`（可选勾选 `clear_cache` 清理服务器 BuildKit 缓存）即可自动部署。

---

## 2. 本地生产运行与 Docker Compose

### 2.1 本机 Node.js 生产模式启动

```bash
pnpm build
NODE_ENV=production pnpm start
```

默认监听 `0.0.0.0:3000`（可通过 `HOST`、`PORT`、`LOG_LEVEL` 环境变量覆盖）。启动日志与运行时日志在 `NODE_ENV=production` 下均为纯 JSON。

### 2.2 本地 Docker Compose 启动

在仓库根目录执行：

```bash
docker compose up -d --build
```

- 默认将容器内 `3000` 映射到宿主机 `3000`；如需指定其他宿主机端口：
  ```bash
  PORT=3020 docker compose up -d --build
  ```
- 如根目录存在 `.env`，会自动加载（缺失时不影响启动）；
- 本地工作区数据挂载在 `./.oryxjs:/app/.oryxjs`（已被 `.gitignore` 忽略）。

### 2.3 基础探活与验收端点

以本地 `3000` 端口为例（生产服务器本机排查请使用 `127.0.0.1:3020`）：

```bash
curl -fsS http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/info
curl -fsS http://127.0.0.1:3000/metrics
curl -fsS "http://127.0.0.1:3000/api/v1/ping?echo=ok"
curl -fsS -I http://127.0.0.1:3000/
```

---

## 3. 手动回滚

自动部署在健康检查失败时会输出容器日志并**保留现场不自动回滚**。每次部署都会在服务器保留精确的 `oryxjs:sha-<7位>` 镜像标签，排查后可手动切回上一个稳定版本：

```bash
# 1. 查看服务器本机保留的 oryxjs 镜像版本
docker images oryxjs

# 2. 指定要回滚的目标 tag（将 <old_sha7> 替换为目标 7 位 commit SHA）
TARGET_IMAGE="oryxjs:sha-<old_sha7>"

# 3. 替换容器并重启（强制仅绑定 127.0.0.1:3020）
docker rm -f oryxjs
docker run -d \
  --name oryxjs \
  -p 127.0.0.1:3020:3000 \
  -v /opt/oryxjs/data:/app/.oryxjs \
  --env-file /opt/oryxjs/.env \
  --restart unless-stopped \
  "${TARGET_IMAGE}"

# 4. 可选：将 :latest 同步回滚到目标镜像
docker image tag "${TARGET_IMAGE}" oryxjs:latest

# 5. 验证健康状态
curl -fsS http://127.0.0.1:3020/health
```
