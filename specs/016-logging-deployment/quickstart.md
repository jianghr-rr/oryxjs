# Quickstart & Isolated Validation Guide: L4 Web 发布、日志轮转与版本关联

**Feature**: [`specs/016-logging-deployment/spec.md`](spec.md)\
**Contract**: [`contracts/deployment-logging-contract.md`](contracts/deployment-logging-contract.md)\
**Data Model**: [`data-model.md`](data-model.md)

> [!IMPORTANT]
> 本指引仅用于**本地离线检查与隔离 Docker 演练**（使用独立容器名 `oryxjs-l4-rehearsal`、独立回环端口 `127.0.0.1:13020:3000` 和临时目录）。**严禁**在本批演练中连接腾讯云主机、修改生产 Secrets、触发真实 `main` 分支发布或操作已有 `oryxjs` 容器。

## 1. 前置条件

- 已安装 Node.js `>=22.13`、`pnpm@11.5.2`、`Docker`（本机实测 `28.3.2`）与 `jq`（本机实测 `1.6`）。
- 确保本地回环端口 `13020` 未被占用，且不存在同名测试容器 `oryxjs-l4-rehearsal`。

## 2. 离线自动化检查与全仓门禁

```sh
pnpm verify
pnpm build
```

预期：`apps/web/src/server/deploy-config.test.ts` 中覆盖 `Dockerfile`、`deploy.yml`、`start.mjs`、`filter-ci-logs.jq` 与 `docs/Deployment.md` 的全部契约断言通过，`pnpm verify` 与 `pnpm build` 退出码均为 `0`。

## 3. 隔离环境 A → B → A 与优雅停机演练

准备临时目录与纯合成 `.env`（不包含真实凭据，不包含 `DIRECT_URL` 或 `ORYX_RELEASE`）：

```sh
REHEARSAL_DIR=$(mktemp -d /tmp/oryxjs-l4-rehearsal-XXXXXX)
mkdir -p "${REHEARSAL_DIR}/data"
# 仅用于 /tmp 一次性隔离演练目录（便于容器 UID 1001 写入）；生产 /opt/oryxjs/data 仍使用 chown 1001:1001
chmod 777 "${REHEARSAL_DIR}/data"
cat > "${REHEARSAL_DIR}/test.env" <<'EOF'
NODE_ENV=production
HOST=0.0.0.0
PORT=3000
LOG_LEVEL=info
DATABASE_URL=postgresql://dummy:dummy@127.0.0.1:5432/dummy
BETTER_AUTH_SECRET=rehearsal-only-non-secret-placeholder-0123456789
BETTER_AUTH_URL=http://127.0.0.1:13020
EOF
chmod 600 "${REHEARSAL_DIR}/test.env"
```

### 3.1 构建版本 A 与 B（以及可选无 `APP_RELEASE` 的旧版模拟镜像）

```sh
docker build --build-arg APP_RELEASE=sha-000000a -t oryxjs-l4-rehearsal:sha-000000a .
docker build --build-arg APP_RELEASE=sha-000000b -t oryxjs-l4-rehearsal:sha-000000b .
docker build -t oryxjs-l4-rehearsal:no-release .
```

### 3.2 启动版本 A → 验证日志与 `release`

```sh
docker run -d \
  --name oryxjs-l4-rehearsal \
  --stop-timeout 15 \
  --log-driver json-file \
  --log-opt max-size=20m \
  --log-opt max-file=5 \
  -p 127.0.0.1:13020:3000 \
  -v "${REHEARSAL_DIR}/data:/app/.oryxjs" \
  --env-file "${REHEARSAL_DIR}/test.env" \
  --restart unless-stopped \
  oryxjs-l4-rehearsal:sha-000000a

curl -fsS http://127.0.0.1:13020/health
curl -sS -D - -o /dev/null -H 'x-trace-id: l4-step-a' http://127.0.0.1:13020/api/v1/ping
# 触发 webLogger -> api_error（无真实 DB 时可能返回 401 或 500，均应携带目标 release）
curl -sS -D - -o /dev/null -H 'x-trace-id: l4-step-a-err' http://127.0.0.1:13020/api/v1/me
docker logs oryxjs-l4-rehearsal 2>&1 |
  jq -Rc --arg rel 'sha-000000a' 'fromjson? | objects | select(.release == $rel) | {event, module, release, traceId, path, status}'
```

预期：`server_started`、`http_request` 以及 `api_error`（来自 `apps/web/src/server/logger.ts` 的 `webLogger`）均含 `"release":"sha-000000a"`。

### 3.3 优雅停机并切换至版本 B

```sh
docker stop --time 15 oryxjs-l4-rehearsal
docker logs oryxjs-l4-rehearsal 2>&1 |
  jq -Rc 'fromjson? | objects | select(.event == "server_stopping" or .event == "server_stopped") | {event, release, signal}'
docker rm oryxjs-l4-rehearsal

docker run -d \
  --name oryxjs-l4-rehearsal \
  --stop-timeout 15 \
  --log-driver json-file \
  --log-opt max-size=20m \
  --log-opt max-file=5 \
  -p 127.0.0.1:13020:3000 \
  -v "${REHEARSAL_DIR}/data:/app/.oryxjs" \
  --env-file "${REHEARSAL_DIR}/test.env" \
  --restart unless-stopped \
  oryxjs-l4-rehearsal:sha-000000b

curl -fsS http://127.0.0.1:13020/health
curl -sS -D - -o /dev/null -H 'x-trace-id: l4-step-b' http://127.0.0.1:13020/api/v1/ping
curl -sS -D - -o /dev/null -H 'x-trace-id: l4-step-b-err' http://127.0.0.1:13020/api/v1/me
docker logs oryxjs-l4-rehearsal 2>&1 |
  jq -Rc 'fromjson? | objects | {event, module, release, traceId}'
```

预期：停止前日志完整含 `server_stopping` 与 `server_stopped`（`release: "sha-000000a"`）；新容器全部记录为 `release: "sha-000000b"`，无 A 标识。

### 3.4 手动回滚回版本 A（验证不漂移）及无 `APP_RELEASE` 镜像验证

按 3.3 同样执行 `docker stop --time 15` → `docker rm` → `docker run` 切回 `oryxjs-l4-rehearsal:sha-000000a`，发起 `x-trace-id: l4-step-rollback-a` 验证所有日志均为 `release: "sha-000000a"`、0 条 `sha-000000b`；再用 `oryxjs-l4-rehearsal:no-release` 重复一次验证服务正常启动且日志不含 `release` 字段。

## 4. 日志轮转验证（隔离缩小阈值）

生产参数为 `max-size=20m max-file=5`；隔离演练使用缩小阈值 `max-size=1m max-file=3` 验证真实 Docker `json-file` 轮转可读性与体积约束（使用一次性 `alpine` 或 `node` 测试容器写入 > 3.5 MB 合成 JSON 日志并末尾写入标记 `l4-rotation-tail`）：

```sh
docker run --name oryxjs-l4-rot \
  --log-driver json-file --log-opt max-size=1m --log-opt max-file=3 \
  node:22.13.1-alpine3.20 sh -c \
  'for i in $(seq 1 4000); do echo "{\"event\":\"rot_test\",\"i\":$i,\"pad\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}"; done; echo "{\"event\":\"rot_marker\",\"marker\":\"l4-rotation-tail\"}"'

docker logs oryxjs-l4-rot 2>&1 | grep 'l4-rotation-tail'
docker inspect --format '{{.LogPath}}' oryxjs-l4-rot
docker rm oryxjs-l4-rot
```

（若宿主支持查看 `LogPath` 所在分片目录，可一并确认分片数 ≤ 3、单分片 ≤ 1 MB；然后执行 `docker rm oryxjs-l4-rot`。）

## 5. CI 失败诊断过滤验证（合成敏感 + 非 JSON）

```sh
printf '%s\n' \
  '{"time":1797638400100,"level":50,"name":"oryxjs-web","module":"server","event":"server_shutdown_failed","release":"sha-000000b","err":{"type":"Error","code":"ECONNREFUSED","summary":"postgres://user:secret@host/db"},"password":"should-not-appear","msg":"secret leak attempt"}' \
  'Prisma error: postgresql://admin:supersecret@db.local:5432/app' \
  '{"time":1797638400200,"level":40,"name":"oryxjs-web","module":"api","event":"api_error","release":"sha-000000b","traceId":"t-01","status":401,"code":"UNAUTHORIZED","url":"https://x.test/login?token=secret"}' \
  | jq -Rc -s -f .github/scripts/filter-ci-logs.jq
```

预期：输出中绝不含 `supersecret`、`should-not-appear`、`secret leak attempt`、`token=secret` 或原始 Prisma 行；末尾输出 `ci_log_filter_summary` 且 `omittedLines` 为 `1`。

## 6. 清理隔离环境

```sh
docker stop --time 15 oryxjs-l4-rehearsal 2>/dev/null || true
docker rm oryxjs-l4-rehearsal 2>/dev/null || true
docker rm -f oryxjs-l4-rot 2>/dev/null || true   # 仅清理一次性测试容器，非生产替换步骤
docker rmi oryxjs-l4-rehearsal:sha-000000a oryxjs-l4-rehearsal:sha-000000b oryxjs-l4-rehearsal:no-release 2>/dev/null || true
rm -rf "${REHEARSAL_DIR}"
```

## 7. 待授权的生产主机核实项（不在本批执行）

- 腾讯云 CVM 宿主机 `/etc/docker/daemon.json` 是否覆盖 `json-file` / `max-size` / `max-file`、可用内存/Swap 与磁盘余量（对应 `spec.md` PC-5）。
- 下一次经授权的真实 `main` 发布后，在云主机核对 `docker logs` 中的 `release` 与真实镜像标签一致、容器优雅替换成功。
