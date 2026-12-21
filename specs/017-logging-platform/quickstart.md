# Quickstart & Validation Guide: 独立日志平台演练与生产验收（L5 + L6）

**Feature**: [`specs/017-logging-platform/spec.md`](spec.md)\
**Contracts**: [`contracts/observability-platform-contract.md`](contracts/observability-platform-contract.md) | **Data Model**: [`data-model.md`](data-model.md)

> **环境与授权声明**：§1–§3 为 **L5 离线与隔离演练**（仅使用合成数据、独立项目名 `oryxjs-logs-rehearsal`、独立端口 `127.0.0.1:13030`，绝不触碰生产主机与既有 `oryxjs` 容器）。§4–§5 为 **L6 生产接入与验收记录模板**，**未获单独授权严禁执行**。

---

## 1. 前置检查与镜像 Digest 锁定（L5 实施首步）

1. 检查本地工具可用性（兼容插件与独立二进制）：

   ```sh
   docker --version
   docker compose version || docker-compose --version
   jq --version
   ```
2. **实测锁定的镜像引用**（2026-12-21 经 `docker buildx imagetools inspect` 验证，均支持 `linux/amd64` 与 `linux/arm64`，已写入 `deploy/observability/compose.yaml`）：
   - `grafana/alloy:v1.22.1@sha256:74a1164f67d9ca7aa08e2d83cbe757bfcc1347376f89b90ac41ab1b668881ee9`
   - `grafana/loki:3.7.11@sha256:4c86f2ad5003304c8da84d29da2279b04eb999d716f8089c88e4fa4a44b0781e`
   - `grafana/grafana:13.4.0@sha256:0dcf4655bb133fe9f477dadc16c89b28d3da234b4598221ea693c391ac0d68b2`
   - `tecnativa/docker-socket-proxy:3.4@sha256:c515059ceacd2c91caae8c89476d2bdd16d5380cd87fd408dabc11a1ba106c78`

---

## 2. 离线静态与配置校验（无需生产权限）

1. **Compose 展开校验**：

   ```sh
   cp deploy/observability/.env.example /tmp/oryxjs-l5.env
   # 编辑填入临时随机 GRAFANA_ADMIN_PASSWORD 与演练参数（勿提交）
   docker-compose --env-file /tmp/oryxjs-l5.env -f deploy/observability/compose.yaml config >/dev/null
   # 或：docker compose --env-file /tmp/oryxjs-l5.env -f deploy/observability/compose.yaml config >/dev/null
   ```
2. **契约测试（Vitest）与全仓门禁**：

   ```sh
   pnpm --filter @oryxjs/web exec vitest run src/server/observability-config.test.ts src/server/deploy-config.test.ts
   pnpm verify && pnpm build
   ```
3. **镜像内语法校验（需可用 Docker daemon）**：
   - Alloy：`docker run --rm --network none -e LOG_ENVIRONMENT=rehearsal -e TARGET_CONTAINER_NAME=oryxjs-l5-rehearsal -e DOCKER_PROXY_URL=http://socket-proxy:2375 -v "$PWD/deploy/observability/config.alloy:/etc/alloy/config.alloy:ro" grafana/alloy:<pinned> validate /etc/alloy/config.alloy`（使用 Compose 中锁定的版本与摘要；新版 Alloy 使用 `sys.env()`）。
   - Loki：`docker run --rm -v "$PWD/deploy/observability/loki.yaml:/etc/loki/loki.yaml:ro" grafana/loki:<pinned> -config.file=/etc/loki/loki.yaml -verify-config`

---

## 3. L5 合成过滤验证与隔离演练（A → B 换容器、重启、停机独立）

> 无 Docker daemon 时标注“待容器实测”；L4 未收口时，按 FR-014 标注“待 L4 收口”，单独记录合成样本结果。

1. **启动隔离日志栈**（`LOG_ENVIRONMENT=rehearsal`、`TARGET_CONTAINER_NAME=oryxjs-l5-rehearsal`、`GRAFANA_PORT=13030`）：

   ```sh
   docker-compose -p oryxjs-logs-rehearsal --env-file /tmp/oryxjs-l5.env -f deploy/observability/compose.yaml up -d
   ```
2. **最小权限代理验证**：在 `socket-internal` 网络内执行一次性探针容器校验：
   - `GET http://socket-proxy:2375/containers/json`、`GET http://socket-proxy:2375/networks` → 均返回 `200`
   - `POST http://socket-proxy:2375/containers/create`、`POST .../exec`、`POST .../stop`、`DELETE /containers/<id>`、`GET /secrets` → 均返回 `403`
3. **注入混合正负样本**（复用 `specs/014-structured-logging/fixtures/mixed-query-sample.log` + 新增 L5 合成样本）：
   - 启动 `oryxjs-l5-rehearsal`（标签/输出含 `release="sha-000000a"` 及 `014` 中 `legacy-500-01` 无 `release` 样本）与一个干扰容器 `oryxjs-l5-other`；
   - 输出合规 `oryxjs-web` JSON（含 `old-id-a`、401/500/legacy 500/慢请求/`/health`/`/assets/*`/中断）、非 JSON 第三方行、非目标 `name`（如 `other-app`）、`magic_link_dev_preview` 模拟行；
   - **核对**：干扰容器、**4 个日志栈自身容器**、非 JSON 行、非目标 `name`、`magic_link_dev_preview` 入库数均为 **0**；Alloy 自身日志中无丢弃原文；流标签严格仅 `service_name` 与 `environment`（演练为 `rehearsal`）。
4. **跨容器替换演练**：
   - 确认 Grafana Explore（`http://127.0.0.1:13030`，将查询中的 `environment` 切为 `"rehearsal"`）与预置只读看板可查到 `old-id-a`、`legacy-500-01` 与 `sha-000000a`；
   - 按 L4 约定 `docker stop --time 15 oryxjs-l5-rehearsal && docker rm oryxjs-l5-rehearsal`，以相同容器名启动版本 B（输出 `new-id-b`、`release="sha-000000b"`）；
   - **核对**：无需重启/改配日志栈，`old-id-a` 与 `new-id-b` 均可查，按 `release` 可分别过滤。
5. **三组件重启恢复**：
   - 执行 `docker-compose -p oryxjs-logs-rehearsal --env-file /tmp/oryxjs-l5.env -f deploy/observability/compose.yaml restart alloy loki grafana`；
   - **核对**：`old-id-a`、`new-id-b`、管理员/只读账户与读取位置仍保留，继续输出新行可自动采集。
6. **平台停机 Web 独立性 & 恢复记录**：
   - 停止日志栈（**不用 `-v`**），继续向 `oryxjs-l5-rehearsal` 写入请求与检查 `docker logs`；
   - **核对**：Web 独立运行无异常；重新启动日志栈后，如实记录仍在容器轮转窗口内的补读行数及任何缺口或重复行数（若停采期间日志已被轮转覆盖或容器被删，则不可补读，须作为缺口记录）。
7. **匿名/注册拦截 & 只读账户核对**：
   - 未登录访问 `http://127.0.0.1:13030/api/search` 返回 `401`；登录页无注册入口；新建 Viewer 账户仅可查不可改看板/数据源。
8. **清理演练环境**（仅影响 `oryxjs-logs-rehearsal` 项目隔离卷，严禁对生产项目使用 `down -v`）：

   ```sh
   docker-compose -p oryxjs-logs-rehearsal --env-file /tmp/oryxjs-l5.env -f deploy/observability/compose.yaml down -v
   docker rm -f oryxjs-l5-rehearsal oryxjs-l5-other || true
   rm -f /tmp/oryxjs-l5.env
   ```

---

<a id="l5-results"></a>

### 2026-12-21 本地实测记录

Docker Desktop 28.3.2、Compose 2.38.2、Linux arm64，使用 Compose 锁定的四个镜像。目标是输出合成日志的临时 HTTP 服务。L4 本地评审完成（`fd9eb33`）后复核了这次合成换版结果。真实生产换版由 L6 单独验收。

- **配置和隔离**：改用 `sys.env()` 后 Alloy 校验通过，Loki 校验通过且 `/ready` 返回 200。仅 Grafana 映射 `127.0.0.1:13030`。Alloy 未挂载 Docker socket。代理的容器列表、网络列表和日志读取均返回 200；创建、执行、停止、删除及读取 secrets 均返回 403。
- **样本与过滤**：目标容器先写入 [017 样本](fixtures/alloy-filter-sample.log) 前 14 行与 [014 样本](../014-structured-logging/fixtures/mixed-query-sample.log) 全部 10 行。19 行合规正文逐行匹配；两行非 JSON、错误进程、缺失进程、预览事件及干扰容器的一行均未入库，Alloy 日志未命中丢弃标记。仅有一条流，标签为 `service_name=oryxjs-web` 与 `environment=rehearsal`。
- **查询与权限**：`old-5xx-a` 命中 2 行，`sha-000000a` 命中 9 行。首批样本在同一分钟内有 9 个业务请求、4 个 5xx 响应、2 次中断，P95 为 1450.25 ms，慢请求 4 行，错误与诊断 6 行。两份样本各含一条 `legacy-500-01`。浏览器登录 Viewer 后六面板均有数据；匿名搜索返回 401，无注册入口，Viewer 写看板与数据源均返回 403。
- **同名替换与重启**：替换合成目标容器后，旧版 9 行、新版 1 行、无版本 10 行均可查。观察 123 秒，未见周期性断流。重启 Alloy、Loki、Grafana 后历史 20 行完整，账户与读取位置保留，新增 `post-restart-01` 入库一次。
- **停采恢复**：停止四个服务后向目标发送 3 次请求，均返回 200，`docker logs` 可见 3 行。恢复后补读 3 行，最终 24 行合规正文按出现次数核对，缺失 0、额外重复 0。未覆盖停采期间发生轮转或删除容器的情况。已清理演练容器、网络、卷及临时口令文件。

---

## 4. L6 生产接入操作手册（需单独授权后执行）

1. **同步非敏感配置**至 `/opt/oryxjs/observability/`，确保目录权限受控。
2. **创建生产环境文件** `/opt/oryxjs/observability/.env`（`umask 077 && chmod 600`）：`COMPOSE_PROJECT_NAME=oryxjs-logs`、`TARGET_CONTAINER_NAME=oryxjs`、`LOG_ENVIRONMENT=production`、`GRAFANA_PORT=3030`（`compose.yaml` 已硬编码 `127.0.0.1` 绑定；按实测空闲端口确认）、高熵随机 `GRAFANA_ADMIN_PASSWORD`（必填，缺失时拒绝启动）。
3. **启动**：`docker compose -p oryxjs-logs --env-file .env -f compose.yaml up -d`（或 `docker-compose`）。
4. **本地 SSH 隧道访问**：

   ```sh
   ssh -N -L 127.0.0.1:3030:127.0.0.1:3030 tencent
   ```

   浏览器打开 `http://127.0.0.1:3030`，登录后创建 Viewer（只读）账户供日常排障。
5. **异常/回滚暂停采集**：执行 `docker compose -p oryxjs-logs -f compose.yaml stop alloy socket-proxy`（**严禁 `down -v`**），保留 Loki、Grafana 与全部卷，记录缺失时段。

---

## 5. L6 生产验收记录

2026-12-21，以下时间为 UTC。[Web 发布记录](https://github.com/jianghr-rr/oryxjs/actions/runs/50727226023)对应版本 `sha-b080acf`。平台从该版本的新容器开始采集，未导入旧容器历史。

- **04:21–04:23 前置检查**：主机为 linux/amd64、2 核，内存 3674 MiB、Swap 2047 MiB；构建期间抽样可用内存最低 1130 MiB，并非连续峰值监测。Docker 26.1.4，使用 `docker compose` 2.27.1。新容器为 healthy，`json-file` 20m × 5、停机 15 秒，覆盖宿主默认的 10m × 3。接入前检查已有的 4 行 Web 日志，版本一致、未发现禁用预览事件或敏感顶层字段。
- **04:23–04:27 部署**：四个镜像均核对摘要，只有 Grafana 绑定宿主 `127.0.0.1:3030`，匿名查询返回 401。代理网络只有代理和 Alloy；采集器不挂载原始 socket。同机其他应用未进入日志流。该隔离不限制代理对 Docker 元数据的只读访问范围，勿向其他容器开放代理。Loki 就绪，数据源健康，Viewer 可查看 6 个面板。Grafana 初始化时 256 MiB 上限引发频繁换页，调整为内存 448 MiB、含 Swap 总计 512 MiB。
- **04:27:29 首次对照**：`l6-ping-f4cf27f62427` 返回 200（54.68 ms）；`l6-me-79588b487a27` 返回 401（58.96 ms）。响应头 ID 一致。两条访问和一条 API 诊断在 Docker 与 Grafana 查询中逐条相同。Loki 仅有 `service_name=oryxjs-web` 和 `environment=production` 两个流标签。
- **04:27:44 容量基线**：卷已用空间（KiB）：Alloy 20、Loki 140、Grafana 13584；主机磁盘剩余约 20 GiB，可用内存 1314 MiB。后续应在 Web 构建时复核内存余量。容量和到期清理仍须按下表观察。

| gateId          | 验收项                                                                                                                                           | 状态             | 实测依据与记录要求                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | ------------------------------------------- |
| `L6-PRE`        | 主机前置核查（`free -h`、`df -h`、构建峰值 `docker stats`、`/etc/docker/daemon.json`、`3030` 占用、同机多应用隔离、镜像架构、L4 脱敏新容器就绪） | `passed`         | 见前置检查，04:21–04:23                     |
| `L6-DEPLOY`     | 独立部署 `/opt/oryxjs/observability/`，核对仅 `127.0.0.1:3030` 映射、Loki 就绪、数据源 `oryxjs-loki` 正常、Alloy 仅发现 `/oryxjs`                | `passed`         | 见部署记录，04:23–04:27                     |
| `L6-CROSSCHECK` | 首次接入交叉核对：带唯一 `x-trace-id` 请求 200 `ping` 与 401 `me`，对照 `docker logs` 与 Grafana Explore                                         | `passed`         | 见首次对照，04:27:29                        |
| `L6-RELEASE`    | 下一次真实发布复核：发布后旧版与新版请求 ID 均可在 Grafana 检索并按 `release` 区分                                                               | `pending_window` | 未发生真实发布前严禁标记通过                |
| `L6-CAPACITY`   | 24–72 小时容量校准：实测日均增量 × 7 天 + WAL + 压缩临时空间 + Docker 轮转 + 构建余量                                                            | `pending_window` | 据实测结果确认维持或下调 `retention_period` |
| `L6-EXPIRY`     | 7 天保留期届满核对：在 `168h + 2h(delete_delay) + compaction 周期` 后检查 Compactor 异步删除日志与 `/loki` 磁盘回收                              | `pending_window` | 未届满前严禁标记通过                        |
| `L6-ROLLBACK`   | 暂停采集与回退核对（保留卷与读取位置、记录缺口时段、Web 独立可用）                                                                               | `pending_window` | 按需实测或结合异常事件登记                  |
