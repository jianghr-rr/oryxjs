# Deployment Guide

本文档说明 `oryxjs` 的腾讯云单机私有部署基线：包括服务器首次前置准备、GitHub Actions 自动发布门禁、外部 PostgreSQL（Prisma 7）显式迁移、宝塔面板 Nginx 安全基线、本地生产与 Docker Compose 验证，以及故障时的手动回滚操作。完整架构与决策记录参见 [`docs/tencent-cloud-deployment-design.md`](./tencent-cloud-deployment-design.md) 与 [`docs/auth-and-database-design.md`](./auth-and-database-design.md)。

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

- 建议至少具备 **2GB 可用内存 + 2GB Swap** 与 **≥ 10GB 可用磁盘**，防止服务器本地执行 `pnpm install` + `@oryxjs/storage` 编译 + `vite build` 时发生 OOM。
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
| `ORYX_DATABASE_URL` | **必填** | — | 外部托管 PostgreSQL **运行时连接池地址**（如 Supabase Transaction pooler `6543` 端口），注入容器 `.env` 的 `DATABASE_URL` |
| `ORYX_BETTER_AUTH_SECRET` | **必填** | — | Better Auth 会话签名密钥（≥ 32 位高熵随机串，如 `openssl rand -base64 32`） |
| `ORYX_BETTER_AUTH_URL` | **必填** | — | 站点对外 HTTPS 根地址（如 `https://<your-domain>`，末尾无斜杠） |
| `ORYX_GITHUB_CLIENT_ID` | 推荐必填 | 空 | GitHub OAuth App Client ID（回调地址 `<ORYX_BETTER_AUTH_URL>/api/auth/callback/github`） |
| `ORYX_GITHUB_CLIENT_SECRET` | 推荐必填 | 空 | GitHub OAuth App Client Secret |
| `ORYX_EMAIL_HOST` | 推荐必填 | 空 | 魔法链接 SMTP 主机（如 `smtp.qq.com`）；生产环境启用魔法链接发信时须与其余 `ORYX_EMAIL_*` 一同配齐 |
| `ORYX_EMAIL_PORT` | 推荐必填 | 空 | SMTP 端口（如 `465` SSL/TLS） |
| `ORYX_EMAIL_FROM` | 推荐必填 | 空 | 发件人完整邮箱地址 |
| `ORYX_EMAIL_PASSWORD` | 推荐必填 | 空 | 邮箱 SMTP 授权码（非邮箱登录密码） |
| `ORYX_AUTH_ALLOWED_EMAILS` | 可选 | 空 | 登录邮箱白名单（逗号分隔、大小写不敏感；留空表示不限制） |
| `ORYX_OPENAI_API_KEY` | 预留 | 空 | 后续接入 Provider 时按需配置，自动注入 `.env` 中的 `OPENAI_API_KEY` |
| `ORYX_ANTHROPIC_API_KEY` | 预留 | 空 | 后续接入 Provider 时按需配置，自动注入 `.env` 中的 `ANTHROPIC_API_KEY` |

> [!IMPORTANT]
> **数据库凭据隔离约束**：**严禁**将 `DIRECT_URL`（或 `ORYX_DIRECT_URL`）放入 GitHub Deploy Secrets 或服务器 `/opt/oryxjs/.env`。容器镜像在启动阶段绝不自动跑迁移；Schema 变更须按第 1.4 节在受控终端手动执行。

> 安全约束：所有运行时变量均在 runner 上以 `umask 077` 渲染为 `.env`，上传至 `/opt/oryxjs/.env`（`chmod 600`）并通过 `docker run --env-file` 注入，严禁在镜像、代码或 `docker run -e` 命令行中传递密钥；runner 结尾通过 `if: always()` 步骤强制清理临时 `.env`、SSH 密钥与构建压缩包。

### 1.4 外部 PostgreSQL 显式迁移（Prisma 7）

生产环境首次建表或后续存在新的 `packages/storage/prisma/migrations/` 迁移脚本时，在操作端（受控本地终端或受控迁移任务）通过直连/会话池地址（例如 Supabase Session pooler `5432` 端口）手动执行一次显式迁移，然后再合并发布：

```bash
DIRECT_URL="postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres" pnpm db:deploy
```

### 1.5 流水线门禁与触发规则

[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) 强制执行以下门禁：

- **仅限 `main` 分支**：`quality` 与 `deploy` 两个 job 均显式设置 `if: github.ref == 'refs/heads/main'`；在非 `main` 分支手动触发 `workflow_dispatch` 时两个 job 均会 skipped。
- **发布前全量验证**：`deploy` 依赖 `quality`（执行 `pnpm install --frozen-lockfile && pnpm verify`），门禁未通过不会触发构建或替换容器。
- **并发互斥**：使用 `concurrency: group: deploy-oryxjs-tencent-cloud`（`cancel-in-progress: false`），串行保护单机 BuildKit 构建与容器切换。
- **版本固化、轮转与失败安全诊断（L4）**：构建阶段通过 `--build-arg "APP_RELEASE=sha-${SHORT_SHA}"` 将实际镜像版本固化为镜像内 `ENV ORYX_RELEASE`（不写入 `/opt/oryxjs/.env`）；替换前先 `docker stop --time 15` 优雅停机再 `docker rm`；容器启用 `--stop-timeout 15` 与 `json-file` 轮转（`max-size=20m`、`max-file=5`）；健康检查失败时保留现场不自动回滚，并在 runner 端经 `.github/scripts/filter-ci-logs.jq`（fail-closed）仅输出受控 JSON 白名单摘要。

### 1.6 宝塔面板 Nginx 反向代理安全基线

为 `oryxjs` 分配独立子域名（如 `<your-domain>`）并完成 DNS 解析后，在宝塔面板创建纯静态站点：

1. **开启强制 HTTPS**：申请并部署 SSL 证书，开启「强制 HTTPS」。
2. **移除全站 Basic Auth**：站点访问控制已由应用层 Better Auth（GitHub OAuth / 邮箱魔法链接）、`/console` 路由守卫、服务端 `requireAuthUser()` 及可选 `AUTH_ALLOWED_EMAILS` 接管；请确保 Nginx 配置中**不包含**全站 HTTP Basic Auth 指令，以免拦截 `/login` 与 `/api/auth/callback/github`。
3. **应用反代配置模板**：参考仓库脱敏模板 [`deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`](../deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl) 配置宝塔站点 Nginx：
   - `location = /metrics { return 403; }`：公网屏蔽 Prometheus 内部指标端点（仅本机 `http://127.0.0.1:3020/metrics` 可采）；
   - `location /`：反向代理至 `http://127.0.0.1:3020`，透传 `Host`、`X-Real-IP`、`X-Forwarded-For`、`X-Forwarded-Proto` 与 `X-Request-ID`。

配置完成后，向 `main` 合入触发路径内的变更，或在 GitHub Actions（选择 `main` 分支）手动运行 `Deploy oryxjs`（可选勾选 `clear_cache` 清理服务器 BuildKit 缓存）即可自动部署。

---

## 2. 本地生产运行与 Docker Compose

### 2.1 本机 Node.js 生产模式启动

```bash
docker compose up -d postgres
DIRECT_URL="postgresql://oryxjs:oryxjs@127.0.0.1:5432/oryxjs" pnpm db:deploy
pnpm build
NODE_ENV=production pnpm start
```

启动前需在根目录 `.env` 或环境变量中提供 `DATABASE_URL`、`BETTER_AUTH_SECRET` 与 `BETTER_AUTH_URL`（参见 [`.env.example`](../.env.example)）。默认监听 `0.0.0.0:3000`（可通过 `HOST`、`PORT`、`LOG_LEVEL` 环境变量覆盖）。启动日志与运行时日志在 `NODE_ENV=production` 下均为纯 JSON。

### 2.2 本地 Docker Compose 启动

仅启动本地 PostgreSQL（配合本机开发或集成测试）：

```bash
docker compose up -d postgres
DIRECT_URL="postgresql://oryxjs:oryxjs@127.0.0.1:5432/oryxjs" pnpm db:deploy
```

本地全栈容器验证（`oryxjs` + `postgres`）：

```bash
docker compose up -d --build
```

- 默认将容器内 `3000` 映射到宿主机 `3000`；如需指定其他宿主机端口：
  ```bash
  PORT=3020 docker compose up -d --build
  ```
- 如根目录存在 `.env`，会自动加载（缺失时不影响 `postgres` 启动）；容器内连接同 Compose 网络的 Postgres 应使用主机名 `postgres:5432`（例如 `DATABASE_URL=postgresql://oryxjs:oryxjs@postgres:5432/oryxjs`）；
- 本地工作区数据挂载在 `./.oryxjs:/app/.oryxjs`（已被 `.gitignore` 忽略）。
- **边界提示**：根目录 `docker-compose.yml` 仅用于本地验证与快速自托管；修改它不会自动影响线上 `docker run` 发布流水线或手动回滚参数。

### 2.3 基础探活与鉴权验收端点

以本地 `3000` 端口为例（生产服务器本机排查请使用 `127.0.0.1:3020`）：

```bash
# 公开探活与指标
curl -fsS http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/info
curl -fsS http://127.0.0.1:3000/metrics
curl -fsS "http://127.0.0.1:3000/api/v1/ping?echo=ok"
curl -fsS -I http://127.0.0.1:3000/

# 认证闭环与纵深防御基线（未登录状态下）
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/v1/me   # 预期 401
curl -sS -I http://127.0.0.1:3000/console                                   # 预期重定向至 /login?redirect=%2Fconsole
```

---

## 3. 手动回滚

自动部署在健康检查失败时会输出经白名单过滤的安全诊断摘要（完整原始日志仅留在服务器容器现场）并**保留现场不自动回滚**。每次部署都会在服务器保留精确的 `oryxjs:sha-<7位>` 镜像标签，排查后可手动切回上一个稳定版本（注意核对目标回滚版本是否与当前外部数据库 Schema 兼容）。

> [!WARNING]
> **旧容器删除与版本边界**：
> - 在接入集中日志平台（L5/L6）前，日志仅随当前容器生命周期保留；执行 `docker rm` 后，未提前导出的旧容器日志将**不可恢复**（本阶段不承诺跨版本历史留存）。
> - `json-file` 的 `max-size=20m` / `max-file=5` 为起步建议容量上限（单容器约 100 MB），不等同于固定保留天数，实际可补读时长取决于写入速率；目标宿主 `/etc/docker/daemon.json` 是否覆盖该选项需另行核实。
> - **严禁**手工在 `/opt/oryxjs/.env` 中写入 `ORYX_RELEASE` 或 `APP_RELEASE`（否则 `--env-file` 会覆盖目标镜像固化的版本元数据）。
> - 若回滚目标为**早于 L4** 的旧镜像，其自身未固化版本元数据且不输出 `release` 字段，属正常兼容行为，勿据此误判回滚失败。

```bash
# 1. 查看服务器本机保留的 oryxjs 镜像版本
docker images oryxjs

# 2. 指定要回滚的目标 tag（将 <old_sha7> 替换为目标 7 位 commit SHA）
TARGET_IMAGE="oryxjs:sha-<old_sha7>"

# 3. 可选：删除旧容器前导出所需日志留档（建议写入受限目录，避免公开传播）
# docker logs oryxjs > "/opt/oryxjs/backup-oryxjs-$(date +%Y%m%d-%H%M%S).log" 2>&1

# 4. 优雅停止并移除旧容器（预留 15 秒，高于应用内部 10 秒强退期限）
if docker container inspect oryxjs >/dev/null 2>&1; then
  docker stop --time 15 oryxjs
  docker rm oryxjs
fi

# 5. 使用与自动发布完全一致的参数启动目标镜像（强制仅绑定 127.0.0.1:3020）
docker run -d \
  --name oryxjs \
  --stop-timeout 15 \
  --log-driver json-file \
  --log-opt max-size=20m \
  --log-opt max-file=5 \
  -p 127.0.0.1:3020:3000 \
  -v /opt/oryxjs/data:/app/.oryxjs \
  --env-file /opt/oryxjs/.env \
  --restart unless-stopped \
  "${TARGET_IMAGE}"

# 5.5 若服务器已启用 Prometheus 采集专网 oryxjs-scrape，非阻塞自动接网（不阻断回滚与 /health 门禁）
if docker network inspect oryxjs-scrape >/dev/null 2>&1; then
  NET_DRIVER="$(docker network inspect --format '{{.Driver}}' oryxjs-scrape 2>/dev/null || true)"
  NET_INTERNAL="$(docker network inspect --format '{{.Internal}}' oryxjs-scrape 2>/dev/null || true)"
  if [ "${NET_DRIVER}" = "bridge" ] && [ "${NET_INTERNAL}" = "true" ]; then
    CONNECTED_NETS="$(docker container inspect --format '{{range $k, $_ := .NetworkSettings.Networks}}{{$k}} {{end}}' oryxjs 2>/dev/null || true)"
    case " ${CONNECTED_NETS} " in
      *" oryxjs-scrape "*) ;;
      *) docker network connect oryxjs-scrape oryxjs || echo "WARNING: failed to connect oryxjs to oryxjs-scrape" ;;
    esac
  else
    echo "WARNING: oryxjs-scrape has unexpected attributes (driver=${NET_DRIVER}, internal=${NET_INTERNAL}); skipping connect"
  fi
fi

# 6. 可选：将 :latest 同步回滚到目标镜像
docker image tag "${TARGET_IMAGE}" oryxjs:latest

# 7. 验证健康状态与日志中的实际版本标识（早于 L4 的旧镜像会自然省略 release）
curl -fsS http://127.0.0.1:3020/health
docker logs --tail 20 oryxjs 2>&1 |
  jq -Rc 'fromjson? | objects | {event, release, status, traceId}'
```

---

## 4. 日志排查（Docker + `jq`）

应用访问与业务诊断日志使用统一结构化字段（`module`、`event`、`traceId`、`path`、`status`、`durationMs`），完整字段约定、样本与排查细则见 [应用结构化日志设计 §6](structured-logging-design.md#6-查看和查询日志)。

在部署主机上需先安装 `jq`。**不要加 `docker logs -t`**，否则额外时间前缀会破坏 JSON 行结构。

```bash
# 按响应头 x-trace-id 查询单次请求（容忍第三方非 JSON 行）
docker logs --since 15m oryxjs 2>&1 |
  jq -Rc --arg id '<x-trace-id>' 'fromjson? | objects | select(.traceId == $id)'

# 最近 1 小时错误与 HTTP 5xx（兼容旧版 info 级 500；包含诊断行用于找线索）
docker logs --since 1h oryxjs 2>&1 |
  jq -Rc 'fromjson? | objects | select((.level // 0) >= 50 or (.status // 0) >= 500)'

# 最近 1 小时耗时 >= 1 秒的访问（排除探活和静态资源；统计请求量仅数访问事件）
docker logs --since 1h oryxjs 2>&1 |
  jq -Rc 'fromjson? | objects |
    select((.event // .msg) == "http_request" or (.event // .msg) == "http_request_failed") |
    select((.durationMs // 0) >= 1000 and .path != "/health" and ((.path // "") | startswith("/assets/") | not)) |
    {time, traceId, method, path, status, durationMs}'

# 按实际镜像版本 release 筛选（容忍缺失 release 的早于 L4 旧日志与非 JSON 行）
docker logs --since 1h oryxjs 2>&1 |
  jq -Rc --arg rel 'sha-<7位>' 'fromjson? | objects | select(.release == $rel)'

# 实时跟随访问事件
docker logs --tail 50 -f oryxjs 2>&1 |
  jq -Rc --unbuffered 'fromjson? | objects | select((.event // .msg) == "http_request" or (.event // .msg) == "http_request_failed")'
```

- **无命中时检查**：时间窗口（`--since`）、运行时 `LOG_LEVEL`（部署默认为 `info`）、容器是否已被替换（旧容器删除前须单独导出，本阶段不提供跨版本日志恢复）、目标镜像是否早于 L4（无 `release` 字段）、请求是否未到达应用（浏览器缓存命中或 Nginx 直接返回的 `/metrics` 403）、或误加了 `docker logs -t`。
- **仅当请求确实触发了 Agent 持久化调用时**：按 [设计 §6.3](structured-logging-design.md#63-仅当请求确实触发了-agent-调用) 用同一 `traceId` 查询既有 `llm_calls` / `tool_invocations` 审计表。
- **跨发布集中查询（L5 / L6）**：独立日志平台配置位于 [`deploy/observability/`](../deploy/observability/)，演练、L6 生产前置检查、上线、容量校准与暂停回退手册见 [`specs/017-logging-platform/quickstart.md`](../specs/017-logging-platform/quickstart.md) 及 [日志平台设计](logging-platform-design.md)。在完成 L6 生产接入前，旧容器删除前仍须按 §3 单独导出留档。

---

## 5. Prometheus 指标监控平台（P0 + P1）

在既有日志平台（`oryxjs-logs`）上通过叠加文件 [`deploy/observability/compose.metrics.yaml`](../deploy/observability/compose.metrics.yaml) 启用独立 Prometheus 实例并复用既有 Grafana，实现进程指标、白名单 HTTP 接口指标与日志看板一体化排障（设计依据见 [`docs/prometheus-monitoring-design.md`](./prometheus-monitoring-design.md)，完整演练与生产门禁见 [`specs/018-prometheus-monitoring/quickstart.md`](../specs/018-prometheus-monitoring/quickstart.md)）。

### 5.1 采集路径与安全边界

- **公网屏蔽不变**：宝塔 Nginx 继续对公网 `location = /metrics` 返回 `403`。
- **两条内部采集路径**：
  - 宿主机本机排查：`http://127.0.0.1:3020/metrics`（与 `/health` 共用宿主机回环映射）；
  - Prometheus 定时拉取：经一次性创建的内部 bridge 网络 `oryxjs-scrape` 访问容器 DNS `http://oryxjs:3000/metrics`（不依赖易漂移的容器 IP）。
- **零公网监控端口与最小权限**：Prometheus 不发布 `9090` 宿主机/公网端口，不加入 `socket-internal`/`logs-internal`，不挂载 Docker socket，且禁用管理、生命周期与远程写入接收接口；Grafana 仅通过内部网络 `metrics-query` 查询 `http://prometheus:9090`，并沿用 SSH 隧道（`127.0.0.1:3030`）与 Viewer 只读账户。
- **自动发布与回滚兼容**：`.github/workflows/deploy.yml` 与 §3 手动回滚均在 `docker run` 后非阻塞检查 `oryxjs-scrape`（`driver=bridge` 且 `internal=true`）并执行 `docker network connect oryxjs-scrape oryxjs`（已连接跳过）；缺失或连接失败仅输出警告，不阻断 Web 启动与 `/health` 门禁。

### 5.2 生产启用步骤（须单独授权并先完成容量复核）

```bash
# 1. 复核主机内存、磁盘余量并备份 /opt/oryxjs/observability/
free -h && df -h && docker stats --no-stream

# 2. 一次性创建内部采集专网，并将运行中的 Web 容器接入（无需重建 Web）
docker network create --driver bridge --internal oryxjs-scrape
docker network connect oryxjs-scrape oryxjs

# 3. 同步 deploy/observability/ 最新非敏感配置至 /opt/oryxjs/observability/ 后，先启动 Prometheus
cd /opt/oryxjs/observability
docker compose -p oryxjs-logs --env-file .env \
  -f compose.yaml -f compose.metrics.yaml up -d prometheus

# 4. 确认 Prometheus 抓取成功后，在短暂维护窗口重建 Grafana 加载新数据源与看板（保留原数据卷，日志采集不中断）
docker compose -p oryxjs-logs --env-file .env \
  -f compose.yaml -f compose.metrics.yaml up -d grafana
```

> 说明：仅部署日志平台时继续只使用 `-f compose.yaml`，无需创建 `oryxjs-scrape` 网络。

### 5.3 容量评估与 24–72h 复核口径（2 核 / ~4GB 内存基线）

- **起步预算**：Prometheus 默认配置 `cpus: 0.50`、`mem_limit: 384m`、容器日志轮转 `max-size=10m` × `max-file=3`，TSDB 挂载项目隔离卷 `prometheus_data` 并设 `--storage.tsdb.retention.time=15d` 与 `--storage.tsdb.retention.size=1GB`（先触发者优先）。
- **重要边界**：TSDB 保留参数按数据块清理，**不是磁盘硬配额**；须为 WAL、压缩临时文件、Loki 与云主机本地 Web 构建保留足够余量。
- **上线复核**：在 P0、P1 分别上线后观察 **24–72 小时**，记录活跃时间序列数、日磁盘增量、查询期内存与 Web 构建期间换页情况；若出现 OOM、持续换页或影响构建，优先按 §5.4 停采 Prometheus，再下调保留期或延长抓取间隔。

### 5.4 故障排查、应急停采与撤销回退

| 现象 | 排查与处置 |
| --- | --- |
| `up=0` | 检查 Prometheus 目标最近抓取错误、`docker network inspect oryxjs-scrape` 成员是否包含 `oryxjs` 与 `prometheus`、容器 DNS 解析、抓取超时及本机 `curl -fsS http://127.0.0.1:3020/metrics`（公网 403 属预期）。 |
| `up` 无序列或 Grafana 查询失败 | 检查数据源 `oryxjs-prometheus` 健康、时间范围、`$environment` 变量（生产选 `production`）、`prometheus.yml` 目标与 Prometheus 容器状态，再判断 Web 状态。 |
| 指标服务影响同机业务（应急降级） | 执行下方停采命令；Web、Loki、Alloy 与 Grafana 继续运行，保留全部卷（**严禁执行 `down -v`**），并记录缺失时段。 |

```bash
# 应急停采（保留 prometheus_data / loki_data / grafana_data 全部卷，不影响 Web 与日志查询）
cd /opt/oryxjs/observability
docker compose -p oryxjs-logs -f compose.yaml -f compose.metrics.yaml stop prometheus
```

**完整撤销监控接入**：
1. 停止并移除 `prometheus` 容器（保留或按需备份 `prometheus_data`，严禁 `down -v`）；
2. 仅用 `-f compose.yaml up -d grafana` 重建 Grafana 恢复日志-only 挂载；
3. 因既有 `dashboards.yaml` 配置了 `disableDeletion: true`，须通过 Grafana 管理员界面或 HTTP API 显式删除新增看板 UID（`oryxjs-web-metrics`）与数据源 UID（`oryxjs-prometheus`）；
4. 执行 `docker network disconnect oryxjs-scrape oryxjs` 断开 Web 后再执行 `docker network rm oryxjs-scrape` 移除空网络（按需同步撤销发布脚本中的接网步骤）。
