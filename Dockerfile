# syntax=docker/dockerfile:1.7
#
# oryxjs 单机生产镜像（Walking Skeleton Deployment）
#
# 构建命令（必须在仓库根目录执行，构建上下文需要完整 monorepo）：
#   docker build -t oryxjs:local .
#
# 运行命令：
#   docker run --rm -p 3000:3000 -v "$(pwd)/.oryxjs:/app/.oryxjs" --env-file .env oryxjs:local

ARG NODE_VERSION=22.13.1
ARG ALPINE_VERSION=3.20
ARG PNPM_VERSION=11.5.2
ARG TURBO_VERSION=2.11.13

#############################################################
# Stage 1 - Pruner: 用 turbo prune 抽出 @oryxjs/web 子集     #
#############################################################
FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS pruner

ARG PNPM_VERSION
ARG TURBO_VERSION

WORKDIR /repo

RUN apk add --no-cache git openssl \
 && corepack enable \
 && npm config set registry https://mirrors.cloud.tencent.com/npm/ \
 && npm i -g pnpm@${PNPM_VERSION} turbo@${TURBO_VERSION} --force

COPY . .

# turbo prune 产出 out/{json,full}：
#   json/  仅 package.json + pnpm-workspace.yaml（最大化依赖安装层缓存）
#   full/  被选 workspace 及上游依赖包的完整源码
RUN turbo prune --scope=@oryxjs/web --docker --out-dir=./out

#############################################################
# Stage 2 - Builder: 冻结安装依赖 + 构建上游包与 @oryxjs/web  #
#############################################################
FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS builder

ARG PNPM_VERSION

WORKDIR /repo

RUN apk add --no-cache git openssl \
 && corepack enable \
 && npm config set registry https://mirrors.cloud.tencent.com/npm/ \
 && npm i -g pnpm@${PNPM_VERSION} --force \
 && pnpm config set registry https://mirrors.cloud.tencent.com/npm/

# 先只复制依赖描述与 lockfile：lockfile 不变时直接命中依赖安装层缓存
COPY --from=pruner /repo/out/json/ ./
COPY --from=pruner /repo/out/pnpm-lock.yaml ./pnpm-lock.yaml

RUN pnpm install --frozen-lockfile

# 再复制完整源码构建：源码变更不会使上面的 pnpm install 层失效
COPY --from=pruner /repo/out/full/ ./
COPY --from=pruner /repo/tsconfig.base.json ./tsconfig.base.json

# `...` 确保 @oryxjs/core 等上游 workspace 包先完成编译
RUN pnpm --filter @oryxjs/web... build

#############################################################
# Stage 3 - Runner: 最小运行时镜像（保留 pnpm 相对 symlink）  #
#############################################################
FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS runner

# 保留 monorepo 相对层级（/app/node_modules + /app/packages/* + /app/apps/web/*），
# 确保 pnpm 在子包 node_modules 中创建的相对 symlink（指向 /app/node_modules/.pnpm/
# 与 /app/packages/core）在运行时完整解析。
WORKDIR /app/apps/web

RUN apk add --no-cache tzdata wget \
 && addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 --ingroup nodejs node-app \
 && mkdir -p /app/.oryxjs \
 && chown -R node-app:nodejs /app/.oryxjs

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

# 1) pnpm 根依赖仓（含 .pnpm 真实包）
COPY --from=builder --chown=node-app:nodejs \
     /repo/node_modules                       /app/node_modules
# 2) 上游 workspace 包（@oryxjs/core 与 @oryxjs/storage 编译产物、描述文件及其依赖 symlink）
COPY --from=builder --chown=node-app:nodejs \
     /repo/packages/core/node_modules         /app/packages/core/node_modules
COPY --from=builder --chown=node-app:nodejs \
     /repo/packages/core/dist                 /app/packages/core/dist
COPY --from=builder --chown=node-app:nodejs \
     /repo/packages/core/package.json         /app/packages/core/package.json
COPY --from=builder --chown=node-app:nodejs \
     /repo/packages/storage/node_modules      /app/packages/storage/node_modules
COPY --from=builder --chown=node-app:nodejs \
     /repo/packages/storage/dist              /app/packages/storage/dist
COPY --from=builder --chown=node-app:nodejs \
     /repo/packages/storage/package.json      /app/packages/storage/package.json
# 3) @oryxjs/web 运行时依赖、构建产物、启动器与描述文件
COPY --from=builder --chown=node-app:nodejs \
     /repo/apps/web/node_modules              ./node_modules
COPY --from=builder --chown=node-app:nodejs \
     /repo/apps/web/dist                      ./dist
COPY --from=builder --chown=node-app:nodejs \
     /repo/apps/web/server                    ./server
COPY --from=builder --chown=node-app:nodejs \
     /repo/apps/web/package.json              ./package.json

# L4: 仅在最终 runner 尾部固化构建版本元数据，避免 commit SHA 变化失效上方构建与 COPY 层缓存
ARG APP_RELEASE=
ENV ORYX_RELEASE=${APP_RELEASE}
LABEL org.opencontainers.image.version="${APP_RELEASE}"

USER node-app

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget --quiet --spider --tries=1 http://127.0.0.1:${PORT}/health || exit 1

CMD ["node", "server/start.mjs"]
