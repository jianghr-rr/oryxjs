# Contract: Web 发布、日志轮转与版本关联（L4）

**Feature**: [`specs/016-logging-deployment/spec.md`](spec.md)\
**Scope**: 内部部署/运行时日志契约。不改变任何 HTTP API、认证响应、`@oryxjs/core` 导出签名或数据库 Schema。

## 1. 镜像元数据契约（`Dockerfile`）

- 位置：Stage 3 `runner` 的 `COPY` 指令之后、`USER node-app` 之前（避免破坏构建缓存）。
- 参数与元数据：
  - `ARG APP_RELEASE=`（默认空串）
  - `ENV ORYX_RELEASE=${APP_RELEASE}`
  - `LABEL org.opencontainers.image.version="${APP_RELEASE}"`
- 禁止事项：
  - 不在 `Dockerfile` 中执行 `prisma migrate`、`db push` 或引用 `DIRECT_URL`。
  - 保留 `USER node-app`、`HEALTHCHECK` 与 `CMD ["node", "server/start.mjs"]`。
- 兼容语义：本地 `docker build -t oryxjs:local .` 不传 `--build-arg APP_RELEASE` 时必须正常构建，运行时省略 `release` 字段。

## 2. 启动入口版本接线契约（`apps/web/server/start.mjs` & `apps/web/src/server/logger.ts`）

- 输入：环境变量 `process.env.ORYX_RELEASE`（来源应仅为镜像固化 `ENV`）。
- 校验：调用 `@oryxjs/core` 的 `validateReleaseTag(process.env.ORYX_RELEASE)`。
- 接线范围（已核查 `apps/web` 内全部生产 `createLogger` 实例）：
  - `apps/web/server/start.mjs`（行 12）：负责 `server_started`、`http_request`、`http_request_failed`、`server_stopping`、`server_stopped`、`server_shutdown_timeout`、`server_shutdown_failed`。
  - `apps/web/src/server/logger.ts`（行 3，`webLogger`）：负责 `api_error` 等服务端业务诊断日志。
  - `apps/web/vite.config.ts`（行 12）：仅用于本地开发，不在生产容器运行，保持不变。
- 输出：
  - 合法时传入 `createLogger({ name: "oryxjs-web", release })`；上述全部生产事件均自动携带受保护的 `release` 字段。
  - 缺失、空串或非法时省略 `release` 字段，服务正常启动。

## 3. 自动发布与手动回滚容器参数契约

自动发布（`.github/workflows/deploy.yml`）与手动回滚（`docs/Deployment.md` §3）必须严格一致：

1. **镜像标签与构建**：
   - 自动发布：`--build-arg "APP_RELEASE=sha-${SHORT_SHA}"` 构建 `oryxjs:sha-${SHORT_SHA}` 并同步 `oryxjs:latest`。
   - 手动回滚：直接选用本机保留的 `oryxjs:sha-<old_sha7>`，不重建。
2. **env-file 约束**：
   - 继续使用 `umask 077`、`chmod 600` 生成 `/opt/oryxjs/.env` 并以 `--env-file` 注入。
   - **严禁**写入 `DIRECT_URL`、`ORYX_DIRECT_URL`、`ORYX_RELEASE` 或 `APP_RELEASE`。
3. **停止与移除顺序**：
   - 容器存在时：`docker stop --time 15 oryxjs` → `docker rm oryxjs`（禁止直接 `docker rm -f`）。
   - 手动回滚指引在停止/移除前标注可选导出命令（用于需要留存旧容器记录的场景）。
4. **启动参数**（两者除镜像标签外零差异）：

   ```text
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
     <IMAGE_REF>
   ```
5. **回滚早于 L4 的旧镜像兼容**：不传额外版本参数；旧镜像正常启动并自然省略 `release` 字段。

## 4. CI 失败诊断过滤契约（`.github/scripts/filter-ci-logs.jq`）

- **调用方式**（GitHub Actions runner，兼容 `jq 1.6`；**必须与健康轮询拆分为独立 SSH 调用**，确保 SSH stdout 仅含原始容器日志，不混杂轮询进度或 `docker ps`）：

  ```sh
  # 仅在健康检查轮询失败后执行；容器状态使用精确锚定过滤 --filter "name=^/${CONTAINER_NAME}$"
  if command -v jq >/dev/null 2>&1; then
    ssh tencent "docker logs --tail=200 '${CONTAINER_NAME}' 2>&1" | \
      jq -Rc -s -f .github/scripts/filter-ci-logs.jq || \
      echo '{"diagnostic":"ci_log_filter_summary","omittedLines":"all","reason":"filter_failed"}'
  else
    echo '{"diagnostic":"ci_log_filter_summary","omittedLines":"all","reason":"filter_unavailable"}'
  fi
  ```
- **输入**：最多 200 行容器 stdout/stderr（`docker logs --tail=200 "${CONTAINER_NAME}" 2>&1`）。
- **输出**：
  - 0..200 行受控 JSON（仅含 [`data-model.md`](../data-model.md) §4.1 白名单字段，所有字段按正则/范围严格校验，不符合的字段直接丢弃而非原样输出）。
  - 若一行解析为 JSON 对象但没有任何有效白名单字段，视为不可用并计入 `omittedLines`。
  - 末尾固定输出 1 行 `ci_log_filter_summary` JSON（含 `totalLines`、`emittedLines`、`omittedLines`、`reason`）。
- **Fail-closed 保证**：任何解析错误、非 JSON 行、`err.summary`、自由文本 `msg`、`jq` 缺失或异常退出均不得回退打印原始日志文本。
- **现场保留**：健康检查失败后不执行 `docker rm`、不执行自动回滚，job 以退出码 `1` 结束。

## 5. 文档查询契约（`docs/Deployment.md` §4）

- 保留既有按 `traceId`、错误/5xx、慢请求与实时跟随示例及 `docker logs -t` 禁令。
- 新增按 `release` 筛选的兼容 `jq` 示例（容忍缺失 `release` 的旧日志与第三方非 JSON 行）：

  ```sh
  docker logs --since 1h oryxjs 2>&1 |
    jq -Rc --arg rel 'sha-<7位>' 'fromjson? | objects | select(.release == $rel)'
  ```
- 新增旧容器删除前导出提醒、手动回滚完整顺序、回滚早于 L4 旧镜像无 `release` 提醒、禁止手工把 `ORYX_RELEASE` 写入 `/opt/oryxjs/.env` 提醒、以及 `docker-compose.yml` 与线上 `docker run` 独立提醒。
