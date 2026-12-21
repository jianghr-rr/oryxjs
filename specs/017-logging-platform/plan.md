# Implementation Plan: 独立日志平台演练与生产验收（L5 + L6）

**Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支） | **Date**: 2026-12-21 | **Spec**: [`specs/017-logging-platform/spec.md`](spec.md)

**Input**: [`specs/017-logging-platform/spec.md`](spec.md)；[`docs/logging-platform-design.md`](../../docs/logging-platform-design.md) 全文；[`docs/structured-logging-design.md`](../../docs/structured-logging-design.md) §4、§7、§11（L5 / L6）；L4 发布与回滚约定（[`specs/016-logging-deployment/`](../016-logging-deployment/spec.md)、[`docs/Deployment.md`](../../docs/Deployment.md)、[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml)）。

## Summary

在仓库 `deploy/observability/` 下交付一套与 Web 应用完全解耦的独立日志平台配置（Compose 项目 `oryxjs-logs`，包含 `socket-proxy → alloy → loki → grafana` 四个受版本与 digest 锁定的容器），实现：

- 通过**受限只读代理**（非直接挂载原始 Docker socket）发现并仅采集目标生产 Web 容器（精确匹配 `^/oryxjs$`）；
- 按 **Q2 Option B** 校验 JSON 格式、目标进程 `oryxjs-web` 与禁用事件（`magic_link_dev_preview`），丢弃不合规行且不打印原文，合规记录原样保留正文并依赖 L1 源头脱敏；
- 仅使用 `service_name`、`environment` 两个低基数流标签；`traceId`、`release` 等字段仅保留在 JSON 正文；
- 单进程 Loki（TSDB + schema v13 + filesystem + Compactor，起步建议保留 7 天 / `168h`）、持久卷保存读取位置/Loki/Grafana 数据；
- Grafana 仅绑定 `127.0.0.1`（建议端口 `3030`）、关闭匿名与注册、预置 `oryxjs-loki` 数据源与 **6 面板最小只读看板**（Q3 Option A）；
- 隔离演练（`oryxjs-logs-rehearsal`）与 L6 生产接入严格分离，L6 单列前置检查、上线手册、首次对照、真实发布复核、24–72h 容量校准、过期清理与暂停回退预案。

## Technical Context

**Language/Version**: Docker Compose Specification YAML、Grafana Alloy configuration language（HCL-like）、Loki YAML、Grafana Provisioning YAML/JSON；契约测试沿用仓库 Node.js >= 22.13 ESM + TypeScript + Vitest\
**Primary Dependencies**: **无新增 npm/workspace 依赖**；新增 4 个独立运维容器镜像：`grafana/alloy`（`>= v1.21.0`，建议 `v1.22.1`）、`grafana/loki`（`3.7.11`）、`grafana/grafana`（`13.4.0`）、`tecnativa/docker-socket-proxy`（`3.4` 稳定流；实际 SHA256 digest 在 L5 实施首步联网实测锁定）\
**Storage**: 三个固定具名 Docker 持久卷（`alloy_data`、`loki_data`、`grafana_data`）；**无 PostgreSQL / Prisma Schema 变更**\
**Testing**: Vitest 静态契约测试（配置安全、端口隔离、标签基数、镜像锁定、看板口径）+ `alloy validate` / `loki -verify-config` + `docker-compose config` + 纯合成正负样本与隔离容器演练（A→B 替换、重启、停机独立、匿名拦截）；仓库 `pnpm verify && pnpm build`\
**Target Platform**: Linux 腾讯云单机 CVM（L6，待授权）及本地 macOS/Linux Docker 隔离演练环境（L5）\
**Project Type**: 独立运维配置包（`deploy/observability/`）+ 文档与契约测试\
**Performance Goals**: 最小单机资源开销（起步资源上限为建议值，L6 实测校准）；流标签维度严格 = 2；默认查询窗口 `now-15m`..`now`\
**Constraints**: Grafana 仅 `127.0.0.1` 回环；Loki/Alloy/`socket-proxy` 零宿主机/公网端口映射；Alloy 零原始 Docker socket 挂载；仓库零明文凭据；`DIRECT_URL` 严禁进入任何运行时；不改动 Web 源码/core/DB/根目录 `docker-compose.yml`/`deploy.yml`\
**Scale/Scope**: 仅单生产 Web 容器（`^/oryxjs$`）；起步保留期建议 7 天（`168h`），无多副本、无高可用、无指标/告警/追踪

## Constitution Check

_GATE: Pre-design（Phase 0 前）与 Post-design（Phase 1 后）均须通过。_

| 宪章条款（v2.0.0）                       | Pre-design | Post-design | 核验说明                                                                                                                           |
| ---------------------------------------- | ---------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **I. 单机内核优先（YAGNI）**             | PASS       | PASS        | 独立轻量 Compose（无 Prometheus/Tempo/Alertmanager/云服务），不向应用内核预埋复杂度。                                              |
| **II. ReAct 与工具执行掌控**             | N/A        | N/A         | 不涉及 Agent 推理与工具调度。                                                                                                      |
| **III. 职责分离，契约优先**              | PASS       | PASS        | `deploy/observability/` 完全独立于 `packages/*`、`apps/*`；`deploy.yml` 已排除 `./deploy`；零反向依赖。                            |
| **IV. 安全与密钥零容忍**                 | PASS       | PASS        | `socket-proxy` 最小 GET 只读隔离（规避 `:ro` 假安全）、关闭匿名/注册、仅回环暴露、外部 `.env`（`chmod 600`）注入、仓库零明文凭据。 |
| **V. 审计与 Prisma 7 显式迁移**          | PASS       | PASS        | 无 DB 表结构或审计表变更，不接触 `DIRECT_URL`；运行日志不替代审计表。                                                              |
| **VI. 可演示、可检查（区分离线与实机）** | PASS       | PASS        | 明确区分 Vitest 离线契约测试、L5 隔离容器演练（受 daemon 可用性约束）与 L6 生产实测（待授权/待观察期）。                           |
| **VII. 规格/方案/任务/实现一致**         | PASS       | PASS        | 完整承接 Clarify 全部裁决（Q1=A、Q2=B、Q3=A），建议值与 L6 前置条件清晰标注。                                                      |
| **技术栈约束**                           | PASS       | PASS        | 零新增 npm 依赖、零裸 `console.log`、契约测试复用 Vitest + TypeScript + Biome。                                                    |

**Post-design 复核结论**：全部适用条款通过，无须破例或修订宪章。

## Project Structure

### Documentation (this feature)

```text
specs/017-logging-platform/
├── spec.md                                      # 需求规格（已完成 Clarify：Q1=A, Q2=B, Q3=A）
├── checklists/
│   └── requirements.md                          # 质量清单（16/16 通过）
├── research.md                                  # Phase 0 调研与版本/兼容性决策
├── data-model.md                                # Phase 1 逻辑数据与配置模型（无 DB 表）
├── contracts/
│   └── observability-platform-contract.md       # Phase 1 部署/代理/采集/存储/查询/回退契约
├── quickstart.md                                # Phase 1 L5 演练与 L6 验收手册
└── plan.md                                      # 本文件
```

### Target Files & Dependency Direction（真实仓库路径，尚未创建）

```text
deploy/observability/                            # L5 新增：独立运维配置目录（不进入 Web 构建上下文）
├── .env.example                                 # 非敏感参数占位
├── compose.yaml                                 # socket-proxy / alloy / loki / grafana 四服务编排
├── config.alloy                                 # 发现、精确筛选、Option B 过滤、Loki 写入
├── loki.yaml                                    # 单进程 TSDB v13 + Compactor 168h（建议值）
└── grafana/
    ├── provisioning/
    │   ├── datasources/loki.yaml                # 固定 UID: oryxjs-loki
    │   └── dashboards/dashboards.yaml           # 自动加载只读看板
    └── dashboards/
        └── oryxjs-web-logs.json                 # 6 面板最小只读运维看板

apps/web/src/server/
└── observability-config.test.ts                 # L5 新增：Vitest 静态契约测试（只读检查 deploy/observability/）

specs/017-logging-platform/fixtures/             # L5 新增：纯合成补充样本（不修改 014 既有 fixture）
└── alloy-filter-sample.log                      # release A/B、非目标 name、magic_link_dev_preview、非 JSON

docs/
├── Deployment.md                                # L5 仅按需补充 L5/L6 入口链接（可选，不改变既有回滚与契约断言）
└── logging-platform-design.md                   # L5 顶部补充进度与 Q1=A/Q2=B/Q3=A 裁决引用（不宣称已上线）
```

**依赖方向**：`宿主机 Docker API` → `socket-proxy`（`socket-internal`）→ `alloy`（`logs-internal`）→ `loki`（`logs-internal`）← `grafana`（`grafana-access`，仅 `127.0.0.1:3030`）；Web 应用容器仅向自身 stdout/stderr 输出 Pino JSON，**零反向依赖**。

**严格零改动路径**：`packages/**`、`apps/cli/**`、`apps/web/server/**`、`apps/web/src/server/{logger,deploy-config.test}.ts`、`Dockerfile`、`docker-compose.yml`、`.github/workflows/deploy.yml`、`.github/scripts/**`、`package.json`、`pnpm-lock.yaml`、`specs/014-*`、`specs/015-*`、`specs/016-*`。

---

## FR → 设计位置映射

| FR 编号 | 核心要求                                             | 设计 / 文件落位                                                                                      | 验证方式                                              |
| ------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| FR-001  | 独立拓扑、零侵入                                     | `deploy/observability/compose.yaml`（`oryxjs-logs`）；`deploy.yml` 已排除 `./deploy`                 | 契约测试 + diff 边界核查                              |
| FR-002  | 精确仅采 `^/oryxjs$`                                 | `config.alloy`（`discovery.relabel` `action = "keep"`）                                              | 契约测试 + L5 干扰容器演练                            |
| FR-003  | Option B 格式/进程/禁用事件过滤                      | `config.alloy`（`stage.json` + `drop_malformed` + `stage.template` + `stage.drop`）                  | 合成正负样本 + L5 演练（检查丢弃原文 0 泄漏）         |
| FR-004  | 低基数双流标签 + 正文承载                            | `config.alloy`（仅 `service_name`、`environment`）；`data-model.md` §1–2                             | 契约测试 + L5 查 Loki labels API                      |
| FR-005  | 四类核心查询与统计口径                               | `contracts/observability-platform-contract.md` §6；`oryxjs-web-logs.json`                            | L5 混合样本查询准确率校验                             |
| FR-006  | 跨容器替换留存                                       | `config.alloy` 动态发现（无固定容器 ID）+ `loki_data` 持久卷                                         | L5 A→B 容器替换演练                                   |
| FR-007  | 三组件持久化与重启恢复                               | `compose.yaml`（`alloy_data`、`loki_data`、`grafana_data`）                                          | L5 三服务 `restart` 验证                              |
| FR-008  | Web 独立运行与非无损边界                             | 零应用代码依赖；`quickstart.md` §3.6 & 契约 §7                                                       | L5 停栈测 Web + 恢复记录                              |
| FR-009  | 仅回环（建议 `3030`）、关匿名/注册、零公开管理端口   | `compose.yaml`（仅 `grafana` 映射回环）、`GF_*` 环境变量                                             | 契约测试 + L5 端口与 `401` 检查                       |
| FR-010  | Docker API 最小权限代理（Q1 Option A）               | `compose.yaml` `socket-proxy`（`CONTAINERS=1,EVENTS=1,INFO=1,NETWORKS=1,POST=0`）+ `socket-internal` | 契约测试 + L5 `GET 200` / `POST 403` 探针             |
| FR-011  | 镜像版本与 digest 锁定、资源限制、Compose 兼容       | `compose.yaml`（无 `version:` 字段，锁定 `tag@sha256:...`，建议资源限额与轮转）                      | 联网 digest 检验 + `docker-compose config` + 契约测试 |
| FR-012  | 单进程 TSDB v13、Compactor 异步清理（建议 `168h`）   | `loki.yaml`                                                                                          | `loki -verify-config` + 契约测试                      |
| FR-013  | 6 面板最小只读看板 + Explore 查询手册（Q3 Option A） | `grafana/dashboards/oryxjs-web-logs.json`、`provisioning/`、`quickstart.md`                          | JSON 校验 + L5 看板渲染/口径检查                      |
| FR-014  | L5 合成样本与隔离演练（诚实标注无 daemon）           | `fixtures/alloy-filter-sample.log`、`quickstart.md` §1–§3                                            | L5 演练报告                                           |
| FR-015  | L6 生产前置检查与上线手册（待授权）                  | `quickstart.md` §4–§5（`L6-PRE`、`L6-DEPLOY`）                                                       | 文档完整性核查                                        |
| FR-016  | L6 长期验收、容量校准、到期清理与回退（待授权）      | `quickstart.md` §4–§5；`contracts/` §7                                                               | 文档与回退步骤核查                                    |

---

## 现有行为兼容、失败回退与风险

- **现有行为兼容**：不改 Web、CLI、Agent、审计库、`Dockerfile`、`deploy.yml` 或既有 `deploy-config.test.ts`；旧版（早于 L4）无 `release` 及 `level=30` 的 5xx 记录通过兼容 LogQL 查询继续可用。
- **失败回退与停止条件**：
  - L5 阶段遇到镜像 digest 无法解析、Alloy 报错或 `socket-proxy` 长连接异常时，停留在 L5 修复，绝不接入生产。
  - L6 生产上线后若遇到资源紧张、采集异常或 Web 需回滚至未通过源头脱敏验收的版本，按 [`contracts/observability-platform-contract.md`](contracts/observability-platform-contract.md) §7 仅停止 `alloy` 与 `socket-proxy`，保留 `loki`/`grafana` 与全部持久卷，Web 独立运行，记录缺失时段。
- **已知风险**：
  1. `tecnativa/docker-socket-proxy` 与 Alloy 长连接偶发 `unexpected EOF`（已通过锁定 `Alloy >= v1.21.0` 规避 60s 断开缺陷，仍需在 L5 演练中复核）；
  2. `Q2 Option B` 不裁剪合规 JSON 字段，源头脱敏验收与 L6 回滚核查为硬防线；
  3. 规划时沙盒受权限限制无法访问 Docker daemon，`tasks.md` 实施阶段若环境仍无 daemon 访问权限，容器实测任务必须保留 `[ ]` 待测状态。

---

## 测试分层与人工验证

| 层级                               | 内容                                                                                                                                                                                                                                                                                                                                                                                            | 环境                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **Tier 1 静态契约测试（自动）**    | `apps/web/src/server/observability-config.test.ts`（Vitest）：校验端口仅硬编码 `127.0.0.1`、口令 `:?` fail-closed、禁止共享顶层卷 `name:`、零原始 socket 挂载给 Alloy、代理写接口全关、双低基数标签、`drop_malformed=true`、禁用 `magic_link_dev_preview`、固定 digest 格式、TSDB v13 + Compactor `168h`、数据源 UID `oryxjs-loki`、6 面板口径与关匿名/注册；再跑 `pnpm verify && pnpm build`。 | 离线                     |
| **Tier 2 配置校验（工具）**        | `docker-compose config`、`alloy validate`、`loki -verify-config`                                                                                                                                                                                                                                                                                                                                | 本地 / 容器              |
| **Tier 3 隔离演练（实测）**        | 独立项目 `oryxjs-logs-rehearsal` + 合成样本 + `A→B` 容器替换 + 三服务重启 + 停栈测 Web + 匿名 `401` + `socket-proxy` `POST/DELETE 403`                                                                                                                                                                                                                                                          | 本地隔离 Docker daemon   |
| **Tier 4 生产验收（L6 · 待授权）** | `L6-PRE` 主机核查、`L6-DEPLOY`、`L6-CROSSCHECK`、`L6-RELEASE`、`L6-CAPACITY`（24–72h）、`L6-EXPIRY`（`168h + 2h + compaction`）、`L6-ROLLBACK`                                                                                                                                                                                                                                                  | 腾讯云主机（需单独授权） |

---

## 新增契约与依赖决策标记

- **新增外部容器镜像依赖（非 npm）**：`grafana/alloy`（`>= v1.21.0`）、`grafana/loki`（`3.7.x`）、`grafana/grafana`（`13.4.x`）、`tecnativa/docker-socket-proxy`（`3.4` 稳定流）。**零 `package.json` / `pnpm-lock.yaml` 变更**。
- **新增内部运维契约**：`deploy/observability/` 目录结构、固定数据源 UID `oryxjs-loki`、`compose.yaml` 内部双隔离网络（`socket-internal` / `logs-internal`）与外部 `.env` 变量表。
- **无公共业务契约变更**：HTTP API、CLI、`@oryxjs/core`、数据库 Schema 与发布流水线均无新增或破坏性变更。
- **阻断项核查**：**L5 离线规划与实现准备无阻断项**（实施首步须联网拉取并锁定真实 SHA256 digest）；**L6 生产接入存在前置硬门禁**（L4 收口上线 + 主机资源/驱动/端口/隔离核查 + 单独生产授权）。

## Complexity Tracking

> 无宪章违规，无需额外豁免项。
