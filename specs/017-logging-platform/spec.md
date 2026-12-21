# Feature Specification: 独立日志平台演练与生产验收（L5 + L6）

**Feature Branch**: `codex/docs-web-init`（沿用当前分支，不自动切分支）\
**Feature Dir**: `specs/017-logging-platform`\
**Created**: 2026-12-21\
**Status**: L5 已完成，L6 已上线并完成首次对照，后续验收见 [Quickstart §5](quickstart.md#5-l6-生产验收记录)\
**Input**: [docs/logging-platform-design.md](../../docs/logging-platform-design.md) 全文；[docs/structured-logging-design.md](../../docs/structured-logging-design.md) §4、§7、§11（L5 / L6）；L4 发布与回滚约定（[`specs/016-logging-deployment/spec.md`](../016-logging-deployment/spec.md)、[`contracts/deployment-logging-contract.md`](../016-logging-deployment/contracts/deployment-logging-contract.md)、[`docs/Deployment.md`](../../docs/Deployment.md)、[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml)）。

**上游约束与链接引用（单一事实来源，不在此复制整份设计）**：

- 项目宪章：[`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)（v2.0.0 — 原则 I、IV、V、VI、VII 及技术栈约束）
- 持久化 ADR：[`docs/adr/0001-postgresql-prisma7-persistence.md`](../../docs/adr/0001-postgresql-prisma7-persistence.md)（无数据库变更；`DIRECT_URL` 严禁进入生产应用运行时）
- 协作与提交规范：[`docs/Contributing.md`](../../docs/Contributing.md)
- 日志平台设计主文档：[`docs/logging-platform-design.md`](../../docs/logging-platform-design.md)（目标与边界 §1、拓扑与文件 §2、部署衔接 §3、采集与索引 §4、存储/轮转/故障 §5、查询方式 §6、访问控制 §7、取舍 §8、实施前核对 §9、交付与验收 §10）
- 应用结构化日志设计：[`docs/structured-logging-design.md`](../../docs/structured-logging-design.md)（公共字段与事件 §4、脱敏边界 §7、落地顺序与停止条件 §11 L5/L6）
- 前置阶段规格与样本：
  - L1 + L2：[`specs/014-structured-logging/spec.md`](../014-structured-logging/spec.md)（已提交于 `7ba1b9d`）及脱敏查询样本 [`specs/014-structured-logging/fixtures/mixed-query-sample.log`](../014-structured-logging/fixtures/mixed-query-sample.log)
  - L4：[`specs/016-logging-deployment/spec.md`](../016-logging-deployment/spec.md) 与 [`contracts/deployment-logging-contract.md`](../016-logging-deployment/contracts/deployment-logging-contract.md)（已随 `sha-b080acf` 上线）

> **阶段分层与需求状态标注**：
> - **已确认需求**：源自上述设计文档、宪章与用户指令的确定性约束（见 FR-001–FR-002、FR-004–FR-009、FR-011–FR-012、FR-014–FR-016）。
> - **待选/待澄清方案**：Q1 / FR-010、Q2 / FR-003、Q3 / FR-013 已全部于 2026-12-21 Clarify 收敛，正文已无 `[NEEDS CLARIFICATION]` 标记。
> - **建议值与 L6 前置边界**：可视化端口 `3030`、保留期 `7 天（168h）`、索引周期 `24h` 及起步资源上限均为**建议值**（可按 L6 实机数据校准）；依赖实机数据的核查项统一列为 L6 前置条件，不阻断 L5 离线配置与隔离演练。
> - **L5 与 L6 严格分离**：L5 交付可复用配置、过滤规则验证与隔离演练（在无真实生产授权下仅限离线/本地隔离环境）；L6 仅编写生产前置检查、上线手册、验证与回退门禁，**所有实际生产操作（主机核查、部署、首次对照、真实发布复核、容量校准、过期清理）必须等待单独授权后执行**。

## Clarifications

### Session 2026-12-21

- Q: 采集器发现目标 Web 容器并读取其日志时，应采用哪种 Docker API 最小权限授权方案？ (FR-010) → A: Option A — 在独立 Compose 中内置受限只读代理（仅放行容器发现与日志读取接口，拒绝创建/启停/exec 等写接口）作为 L5 隔离演练与 L6 生产统一基线；具体代理镜像与 digest 在 Plan 阶段选型锁定，L6 仍须核实同机多应用隔离边界。
- Q: 采集管道对已通过 JSON 解析与事件名检查的生产 Web 日志，应按白名单重建 JSON 正文还是原样保留正文？ (FR-003) → A: Option B — 仅校验 JSON 格式、目标进程（`oryxjs-web`）与允许/禁用事件（拒绝非 JSON、非目标进程与 `magic_link_dev_preview`），合规记录原样保留 JSON 正文，依赖 L1 应用源头脱敏；丢弃原文不得进入采集器日志。
- Q: L5 阶段是否同步交付预置的只读运维看板，还是先只交付数据源预置与 Explore 查询手册？ (FR-013) → A: Option A — L5 同步交付最小可用只读 JSON 看板（请求量、5xx、失败/中断、P95 延迟、慢请求列表、最近错误，默认分离探活与静态资源）并纳入 `grafana/dashboards/` 预置，同时交付 Explore 数据源与查询手册。

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - 按请求、版本、错误与慢请求检索生产 Web 日志（L5） (Priority: P1)

作为排障人员，我希望在独立部署的日志平台查询界面中，选择时间范围后能按响应头 `x-trace-id`、实际镜像版本 `release`、错误/HTTP 5xx 以及慢请求四类条件检索生产 Web 容器已入库的结构化日志，且统计请求量或 5xx 数时不会重复计入诊断事件，从而快速还原故障现场。

**Why this priority**: 跨时间、可检索的单机集中排障是引入日志平台的核心价值；若无法稳定完成四类查询或统计口径出错，后续部署与运维均失去意义。

**Independent Test**: 无需连接生产主机或等待真实上线，即可将基于 L2 脱敏样本扩展的合成混合日志（含两个不同版本、无版本旧日志、200/401/500、legacy `info` 级 500、慢请求、探活、静态资源、中断及第三方非 JSON 行）导入隔离日志平台或离线校验管道，逐项执行四类查询与每分钟 5xx 统计，核对命中结果与计数准确性。

**Acceptance Scenarios**:

1. **Given** 已入库日志中包含同一次请求的 `api_error` 诊断行与 `http_request` 访问行（共享同一 `traceId`），**When** 排障人员按时间范围和该 `traceId` 执行查询，**Then** 能准确返回关联的全部记录并区分状态、耗时与错误码。
2. **Given** 已入库日志混有版本 A（`sha-000000a`）、版本 B（`sha-000000b`）以及早于 L4 无 `release` 字段的历史记录，**When** 按目标 `release` 筛选，**Then** 仅命中该版本的记录，不会因旧记录缺失字段或第三方非 JSON 行而报错中断。
3. **Given** 已入库日志包含新版 `level=50` 错误、`status>=500`、旧版 `level=30` 且 `status=500` 的记录、401 诊断以及 `http_request_failed` 中断记录，**When** 执行错误/5xx 线索筛选及按分钟 5xx 响应数统计，**Then** 线索查询兼容旧版 `info` 级 500；5xx 响应数统计仅计访问事件，不将 `api_error` 重复计入，未处理异常与中断可单独检索。
4. **Given** 已入库日志包含耗时超过 1 秒的业务接口、探活（`/health`）与静态资源（`/assets/*`）记录，**When** 执行慢请求筛选，**Then** 准确命中慢业务请求，并支持默认排除探活与静态资源。

---

### User Story 2 - 与应用解耦的可复用部署配置与严格采集边界（L5） (Priority: P1)

作为运维人员，我希望获得一套独立于应用构建目录和发布流水线的日志平台部署配置（`deploy/observability/`，独立 Compose 项目 `oryxjs-logs`），仅采集目标生产 Web 容器（精确匹配 `^/oryxjs$`）的合规结构化日志，拒绝非目标容器、非 JSON 行与开发登录链接预览，并将动态高基数字段留在正文而非索引标签，从而既可复用交付，又不会污染存储或扩大敏感信息暴露面。

**Why this priority**: 采集边界与低基数/防泄漏契约是平台安全与稳定性的前提；若误采其他容器或开发预览链接，敏感内容将持久化扩散至查询平台，若将 `traceId` 或 `release` 建为流标签，则会导致存储索引爆炸。

**Independent Test**: 静态审查 `deploy/observability/` 全套非敏感配置并用合成正负样本（目标 Web 合规 JSON、非目标容器名、日志栈自身输出、非 JSON 行、`magic_link_dev_preview`、不合规事件与含合成敏感字段样本）执行采集过滤与配置校验，核对目标匹配规则、流标签集合、丢弃计数与敏感零泄漏。

**Acceptance Scenarios**:

1. **Given** 配置目录包含独立 Compose、采集、存储及可视化预置文件且固定镜像版本与摘要，**When** 审查仓库依赖与发布流水线，**Then** 应用无需引入日志推送 SDK 或加入日志网络，不修改应用代码、核心 logger、数据库或根目录 `docker-compose.yml`，配置不依赖 `/opt/oryxjs/build/src` 等临时构建目录。
2. **Given** 同一宿主机同时运行 `oryxjs`、`oryxjs-other`、日志栈自身容器与测试 CLI 进程，**When** 采集器执行容器发现与筛选，**Then** 仅精确匹配 `^/oryxjs$` 的生产 Web 容器进入采集目标，其余容器、宝塔日志、独立 CLI 及审计库均不被采集。
3. **Given** 输入流混有合规生产 JSON、第三方非 JSON 诊断行、`magic_link_dev_preview` 开发登录链接预览及不合规事件，**When** 经采集处理管道后准备写入存储，**Then** 仅合规记录进入存储，非合规/预览/非 JSON 行被丢弃并仅记录丢弃计数，采集器自身日志不打印被丢弃原文。
4. **Given** 合规日志已写入存储，**When** 检查该条日志的索引流标签与正文结构，**Then** 流标签仅含 `service_name="oryxjs-web"` 与 `environment="production"`（无容器 ID、实例名、`traceId` 或 `release` 等动态标签）；`traceId`、`release`、`event`、`module`、`level`、`path`、`method`、`status`、`durationMs`、`code`、`msg` 均保留在 JSON 正文。

---

### User Story 3 - 跨容器替换留存、平台重启恢复与故障独立性演练（L5） (Priority: P1)

作为运维人员，我希望在隔离演练中验证：应用容器按 L4 约定替换为新版本后，新旧请求 ID 均可检索；重启日志平台各组件后，历史日志、账户与采集读取位置仍保留；停止或中断日志平台时，Web 应用仍能独立启动、服务与本地查日志。从而确认集中日志栈真正解决“换容器丢历史”问题且不成为 Web 的单点故障。

**Why this priority**: 这是相对 L2/L4 本地 `docker logs` 的核心增量价值；同时保障 Web 高可用不被日志栈拖累。

**Independent Test**: 在具备可用容器运行时且隔离的测试环境（独立容器/网络/卷/端口，不触碰生产与既有 `oryxjs` 容器）按顺序执行：(1) 启动旧版合成 Web 并产生旧 ID；(2) 在平台查到旧 ID；(3) 优雅替换 Web 为新版并产生新 ID；(4) 核对新旧 ID 均在平台可查；(5) 重启日志栈三组件核对历史/账户/读取位置；(6) 停用日志栈验证 Web 独立可用并记录采集中断后的补读、缺口与重复行为。_（若执行环境无可用 Docker daemon 或 L4 未收口，须保留为“待容器实测”并严禁虚报通过。）_

**Acceptance Scenarios**:

1. **Given** 目标 Web 容器运行版本 A 并已通过平台查到请求 ID `old-id`，**When** 按 L4 流程优雅停止（15s 超时）、移除旧容器并启动同名版本 B 容器且发起请求 `new-id`，**Then** 平台自动发现并采集新容器日志，在保留期内 `old-id` 与 `new-id` 均可检索（无需修改平台配置或绑定容器 ID）。
2. **Given** 日志平台已入库历史日志并配置好账号与采集读取位置，**When** 在隔离环境重启采集、存储与可视化三个服务（保留持久卷），**Then** 重启前已入库历史、账号状态与读取位置均保留，恢复后继续采集新日志。
3. **Given** 日志平台任意组件或全部服务已停止或不可达，**When** Web 容器继续处理请求、执行重启或模拟回滚，**Then** Web 保持正常响应且本地容器日志查询仍可用；恢复日志平台后，演练记录如实区分仍保留在容器轮转窗口内的补读内容以及可能出现的缺口或重复。

---

### User Story 4 - 受控访问、查询手册与运维可视化入口（L5） (Priority: P2)

作为值班人员，我希望可视化入口仅在本机回环地址监听并经 SSH 隧道访问，关闭匿名访问与自助注册，管理员凭据不入库且日常使用只读账户，并配有清晰的查询示例、空结果排查与存储留存说明，从而在不暴露任何公网管理面的前提下安全高效地完成排查。

**Why this priority**: 单租户日志存储本身无内置认证，管理端口或匿名访问一旦暴露将带来严重信息泄漏风险；明确的查询与边界说明则是团队日常可自助使用的保障。

**Independent Test**: 检查编排与预置配置确认无公网/宿主机多余端口映射、匿名访问与注册关闭、无硬编码凭据；在隔离演练中通过受限本机地址验证未登录访问被拦截、只读账户可查不可改，并按查询手册逐条复核示例可用性与空结果排查步骤。

**Acceptance Scenarios**:

1. **Given** 日志平台按配置启动，**When** 检查宿主机端口映射与访问策略，**Then** 仅可视化入口绑定 `127.0.0.1:3030`（转发至容器 `3000`），日志存储与采集管理端口均不映射到宿主机或公网；匿名访问与自助注册已关闭。
2. **Given** 运维准备首次登录与日常排查，**When** 对照部署配置与文档，**Then** 初始管理员凭据通过外部受限文件注入（仓库中零明文凭据），日常排查使用只读账户，停止维护命令严禁默认销毁持久卷。
3. **Given** 查询结果为空，**When** 排查人员查阅手册，**Then** 手册明确给出检查顺序（时间范围、`LOG_LEVEL`、采集目标匹配、写入错误、轮转/过期或采集中断缺口），并指出哪些场景应回到本地 `docker logs` 或既有数据库审计表核对。

---

### User Story 5 - L6 生产前置检查、上线手册、长期验收与回退门禁（L6 · 待单独授权） (Priority: P3)

作为项目维护者，我希望在进入真实生产接入前拥有一份独立的 L6 操作与验收手册，明确列出主机前置核实项、分步上线流程、首次 Docker/Grafana 对照验收、下一次真实发布的新旧 ID 复核、24–72 小时容量校准、保留期届满后的过期清理核对，以及异常/回滚时的暂停采集与回退预案，确保每一步都可追溯且未经单独授权绝不触发生产操作。

**Why this priority**: 生产主机资源、授权边界与长期留存行为无法靠离线演练证明；单列 L6 可防止把“配置写好/本地跑通”误报为“生产已验收”。

**Independent Test**: 审查 L6 交付清单与操作手册是否覆盖全部前置核实项、验收记录字段（含“待授权 / 待实测 / 通过 / 暂停”状态）、保留期/容量计算口径、回退触发条件与停止条件（[§11.2](../../docs/structured-logging-design.md#112-遇到问题时停在哪一步)），并确认本批实施未执行任何未经授权的 SSH 或生产操作。

**Acceptance Scenarios**:

1. **Given** 维护者准备评估是否可接入生产，**When** 核查 L6 前置检查表，**Then** 清晰列出主机 `free -h` / `df -h` / 构建峰值 `docker stats --no-stream`、宿主机 Docker 日志驱动与 `/etc/docker/daemon.json` 覆写核查、端口 `3030` 占用、Docker API 授权方案、固定镜像版本与架构兼容性、以及“采集起点必须为已完成脱敏验收的 L4 新 Web 容器”等硬门禁。
2. **Given** L6 获得单独授权并完成首次生产部署，**When** 执行首次对照与后续真实发布复核，**Then** 有可记录模板分别核验：(a) 200 `ping` 与 401 `me` 在本地容器日志与平台中的一致性；(b) 下一次真实发布后新旧 ID 均在平台可查。未发生的事件明确标记为“待复核”。
3. **Given** 平台运行满 24–72 小时或到达 7 天保留期，**When** 执行容量校准与清理复核，**Then** 手册提供实测日均增量、WAL/压缩临时空间、轮转与镜像构建余量的核算方法，以及检查异步过期删除与磁盘回收的步骤；未届满时明确标记为“待复核”。
4. **Given** 线上发生资源紧张、采集异常或 Web 需回滚到未通过脱敏验收的旧版本，**When** 执行回退步骤，**Then** 先暂停受影响采集并保留持久卷与读取位置，恢复前确认目标版本与补读范围合规并记录可能缺失的时间段；期间 Web 仍独立可用。

---

### Edge Cases

- **历史版本缺失 `release` 或第三方非 JSON 混杂**：早于 L4 的旧容器日志无 `release` 字段，Prisma 等第三方可能输出非 JSON 行；查询必须容忍缺失字段，采集端必须丢弃非 JSON 行且不打印原文、不中断流水线。
- **回滚到未通过脱敏验收的旧 Web 版本**：按 [§11.2](../../docs/structured-logging-design.md#112-遇到问题时停在哪一步)，必须先暂停受影响采集，保留持久卷与读取位置，避免将历史未脱敏日志永久扩散至查询平台；记录缺口时段。
- **宿主机 Docker 日志驱动不支持读取或全局覆写**：若宿主机非可读驱动（如非 `json-file` 或被 `/etc/docker/daemon.json` 覆盖上限），采集可能失败或提前丢失轮转窗口，须在 L6 前置门禁拦截。
- **Loki 不可用、容器过早删除或轮转覆盖**：读取位置不等同于写入确认；重试耗尽、容器在采集前被删除、日志轮转或平台重启均可能造成缺口或重复，禁止承诺无损或严格一次投递。
- **保留期非磁盘硬上限 & 异步清理延迟**：`168h`（7 天）依赖 Compactor 异步删除，突发流量或写入峰值可能使磁盘先于到期时间打满；且若磁盘满仍会影响同机 Web 与镜像构建。
- **Docker Compose 命令形态差异**：设计文档使用 `docker compose`（V2 插件），规划时的沙盒内仅可见独立二进制 `docker-compose v2.38.2-desktop.1`；部署与演练文档须兼容并提醒先确认目标环境命令版本。
- **单机磁盘损坏或误删持久卷**：单实例本地存储无副本，磁盘故障或执行 `down -v` 将导致历史日志永久不可恢复。
- **开发登录链接或疑似凭据误入生产流**：即便应用源头已做隔离，采集管道仍须以规则拒绝 `magic_link_dev_preview` 等禁用事件且丢弃时不把原文写入采集器日志。由于采纳 Option B（不重建裁剪 JSON 正文），应用侧若新增未脱敏字段将原样入库，因此**源头脱敏（L1/L2）验收与 L6 采集起点核查不可省略**；若回滚至未通过脱敏验收的版本须暂停采集。

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001（独立平台拓扑与零侵入 · L5，已确认）**: 系统 MUST 以独立 Compose 项目（`oryxjs-logs`）及非敏感目录（`deploy/observability/`）交付可复用配置（参见 [平台设计 §2](../../docs/logging-platform-design.md#2-架构与部署位置)），保持 Web 应用无需引入采集 SDK、无需同步等待日志写入或加入日志网络；不得改动应用源码、核心 logger、数据库 Schema 或根目录本地 `docker-compose.yml`。
- **FR-002（精确采集范围与排除 · L5，已确认）**: 采集器 MUST 仅发现并采集名称精确匹配 `^/oryxjs$` 的生产 Web 容器 stdout/stderr；MUST 排除同机其他容器、日志栈自身容器、宝塔日志、独立 CLI、PostgreSQL 审计表及本地开发预览日志。
- **FR-003（格式过滤与防泄漏保护 · L5，已确认）**: 采集管道 MUST 仅校验 JSON 格式、目标进程（`oryxjs-web`）与事件规则，丢弃非 JSON 第三方行、非目标进程输出及开发登录链接预览（`magic_link_dev_preview`）；合规记录原样保留 JSON 正文，依赖 L1 应用源头脱敏（不强制在采集端按白名单重建裁剪字段，以降低后续新字段演进摩擦）；MUST 记录丢弃量且严禁将丢弃原文打印到采集器自身日志。L6 接入与回滚前仍须核实目标版本已通过应用源头脱敏验收。
- **FR-004（低基数流标签与正文承载 · L5，已确认）**: 存储流标签 MUST 仅保留 `service_name="oryxjs-web"` 与 `environment`（生产固定 `"production"`；隔离演练固定 `"rehearsal"` 以隔离测试数据），去除容器 ID、实例名等动态自动标签；`traceId`、`release`、`event`、`module`、`level`、`path`、`method`、`status`、`durationMs`、`code`、`msg` 必须仅保留在 JSON 正文，严禁作为流标签索引（参见 [平台设计 §4](../../docs/logging-platform-design.md#4-谁能被采集哪些字段能作为索引) 与 [主设计 §11.1](../../docs/structured-logging-design.md#111-依赖与交付边界)）。
- **FR-005（四类核心查询与统计口径 · L5，已确认）**: 平台 MUST 预置唯一数据源（UID：`oryxjs-loki`）并支持按时间范围执行四类排查检索：(1) 按 `traceId` 检索；(2) 按 `release` 检索（兼容无 `release` 的旧记录）；(3) 筛选错误与 HTTP 5xx（兼容旧版 `info` 级 500）；(4) 筛选慢请求（如 `durationMs > 1000`，支持排除 `/health` 与 `/assets/*`）。请求量与 5xx 响应数统计 MUST 仅数访问事件（不将 `api_error` 重复计入），未处理异常与中断单独查看 `http_request_failed`。
- **FR-006（跨容器替换历史留存 · L5，已确认）**: 采集发现 MUST 不绑定固定容器 ID；当同名目标容器经 L4 流程优雅停止、移除并替换为新版本容器后，已写入存储的旧版本记录在保留期内 MUST 仍可检索，新容器日志自动开始采集。
- **FR-007（持久化与重启恢复 · L5，已确认）**: 日志存储（数据根目录、WAL、索引、日志块与 Compactor 工作目录 `/loki`）、采集读取位置（`/var/lib/alloy/data`）以及可视化状态（`/var/lib/grafana`）MUST 使用固定名称的独立具名持久卷；平台组件重启后历史、账号与读取位置均 MUST 保留。文档 MUST 明确禁止默认使用销毁卷的停机命令。
- **FR-008（应用独立运行与故障边界 · L5，已确认）**: 日志平台任意组件或全部停机、重启或写入失败时，Web 应用 MUST 保持独立启动、响应、发布与回滚能力，本地容器日志查询不受影响。规格与手册 MUST 如实声明读取位置不等同于写入确认，不承诺无损或严格一次投递。
- **FR-009（访问控制与零公开管理端口 · L5，已确认）**: 可视化入口 MUST 仅绑定宿主机回环地址（建议端口 `127.0.0.1:3030`，转发容器 `3000`；端口为可配置建议值，L6 核实占用），通过 SSH 隧道访问；MUST 关闭匿名访问与自助注册，管理员初始凭据从外部受限文件注入且不入库，日常排查采用只读账户；日志存储、受限只读代理与采集管理端口严禁映射到宿主机或公网，组件置于独立专用容器网络。
- **FR-010（Docker API 最小权限授权 · L5，已确认）**: 采集器获取容器发现与日志读取能力 MUST 遵循最小权限原则，不得把 `:ro` 挂载原始 Docker socket 误认为只读限制（参见 [平台设计 §7](../../docs/logging-platform-design.md#7-访问控制)）。独立 Compose 编排 MUST 内置受限只读代理（仅放行容器发现与日志读取所需的只读接口，拒绝创建/启停/exec 等写接口），作为 L5 隔离演练与 L6 生产的统一基线；采集器仅连接代理而非直接挂载原始 Docker socket（代理自身的具体镜像与 digest 在 Plan 阶段选型锁定，L6 仍须核实同机多应用隔离边界）。
- **FR-011（版本锁定、资源限制与可复用配置 · L5，已确认）**: `deploy/observability/` 中 MUST 固定 Grafana、Loki、Alloy 及受限只读代理镜像版本与摘要（digest），配置重启策略、资源上限（起步建议值，L6 按实机校准）、自身日志轮转上限，且不依赖临时构建目录；使用指南需注明兼容 `docker compose` / `docker-compose` 环境差异。
- **FR-012（保留期与异步过期清理 · L5，已确认）**: 日志存储 MUST 采用单进程本地磁盘架构（TSDB、schema v13、建议 `24h` 索引周期，起始日期覆盖最早待接收 UTC 日期），起步保留期建议为 **7 天（`168h`）**（可按 L6 实测增量校准），启用基于持久化工作目录的异步过期清理（`compactor.retention_enabled=true`、`compactor.delete_request_store=filesystem`）；文档 MUST 声明保留期并非磁盘硬上限且单机无副本。
- **FR-013（运维看板与查询手册交付 · L5，已确认）**: 平台 MUST 同步交付最小可用只读运维看板 JSON（纳入 `grafana/dashboards/` 预置，涵盖请求量、5xx 响应数、失败/中断数、P95 延迟、慢请求列表与最近错误，默认分离 `/health` 与 `/assets/*` 探活及静态资源；统计口径仅计访问事件，不重复计入 `api_error`），并提供按 ID、版本、错误、慢请求、每分钟 5xx 统计的 Explore 查询示例、空结果排查清单及与本地容器日志/数据库审计查询的边界说明。
- **FR-014（隔离演练与合成样本验证 · L5，已确认）**: L5 MUST 提供并执行（在环境具备条件时）基于 L2 脱敏样本扩展的合成正负样本验证与隔离环境演练，覆盖过滤/丢弃、低基数标签、四类查询、跨容器替换留存、三组件重启恢复、平台停机时 Web 独立运行及故障恢复缺口记录。若执行环境无可用 Docker daemon 或前置 L4 尚未完全收口，MUST 明确标注“待容器实测 / 待 L4 收口”，严禁声称已完成换版演练。
- **FR-015（L6 生产前置检查与上线手册 · L6，待授权）**: 必须单列 L6 生产前置检查清单与分步上线操作手册，覆盖：主机 `free -h` / `df -h` / Web 构建期间 `docker stats --no-stream`、Docker 日志驱动与 `/etc/docker/daemon.json` 覆写核查、端口 `3030` 占用、Docker API 授权确认、镜像版本与主机架构核实、以完成脱敏验收的 L4 新 Web 容器作为采集起点、独立同步 `/opt/oryxjs/observability/` 与受限凭据注入步骤；未获单独授权严禁执行任何生产操作。
- **FR-016（L6 长期验收、容量校准、过期清理与回退 · L6，待授权）**: 必须单列 L6 验收与回退记录模板，明确四项实测门禁与暂停回退预案：(1) 首次接入交叉核对本地容器日志与平台中的同一请求（200 `ping` 与 401 `me`）；(2) 下一次真实发布后复核新旧 ID；(3) 测量 24–72 小时日志日增量以校准 7 天保留期与磁盘预算；(4) 保留期届满后检查异步过期清理与磁盘回收；以及遇到资源不足、采集异常或回滚到未通过脱敏验收版本时的“暂停采集、保留卷与读取位置、核实补读范围、记录缺失时段”回退步骤。

### Key Entities

- **采集目标（Target Container）**: 被精确筛选规则选中的唯一生产 Web 容器实例（`^/oryxjs$`），随发布/回滚变更实例 ID 但保持容器名稳定。
- **流标签与正文载荷（Stream Labels vs. Log Body）**: 低基数检索边界（`service_name`、`environment`）与高基数请求/版本属性（`traceId`、`release` 等）的分离模型。
- **读取位置（Collector Position State）**: 采集器持久化保存的读取偏移状态，用于重启后衔接读取，但不等同于服务端写入确认。
- **留存与清理策略（Retention & Compaction Policy）**: 控制日志保留窗口（起步 7 天 / `168h`）、索引分片周期（`24h`）及异步过期回收的行为约束。
- **L6 生产验收记录（Production Acceptance Gate Record）**: 记录前置核实、首次对照、真实发布复核、24–72 小时容量校准、到期清理与回退事件的证据条目（严格区分“已实测 / 待授权 / 待届满”）。

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001（目标隔离与零误采）**: 使用包含目标 Web 合规样本、其他容器名、日志栈自身输出、非 JSON 第三方行及开发登录链接预览的混合测试集验证时，合规样本命中率达 **100%**，非目标容器、非 JSON 行与开发登录链接预览入库数为 **0**，且采集器自身日志中敏感原文或丢弃原文出现数为 **0**。
- **SC-002（四类核心检索与统计准确度）**: 在包含多版本、无版本旧日志、200/401/500、legacy `info` 级 500、慢请求、探活、静态资源与中断的已入库样本上执行四类检索（单请求 ID、版本、错误/5xx、慢请求），命中准确率达 **100%**；仅按访问事件统计的请求数与 5xx 响应数误差为 **0**（不重复计入诊断事件）。
- **SC-003（低基数索引合规）**: 检查已写入日志的流标签集合，维度数量严格为 **2**（`service_name`、`environment`），动态容器 ID、实例名、`traceId`、`release` 等高基数流标签数为 **0**。
- **SC-004（跨容器替换留存）**: 在隔离演练中执行容器版本替换并产生新旧请求后，保留期内旧请求 ID 与新请求 ID 在平台的可检索率均为 **100%**，且报告如实记录采集中断场景下的补读、缺口或重复情况。
- **SC-005（重启恢复与故障独立性）**: 重启日志平台后，重启前已入库历史查询命中率保持 **100%**、账号与读取位置完整保留；停止日志平台期间，目标 Web 服务健康探测与正常请求成功率保持 **100%**，本地容器日志查询仍可用。
- **SC-006（访问控制与零公开端口）**: 核查部署配置与监听端口，存储、采集与受限代理管理端口宿主机/公网暴露数为 **0**，采集器直接挂载原始 Docker socket 次数为 **0**，可视化端口仅绑定 `127.0.0.1`（建议 `3030`），匿名访问与自助注册可用数为 **0**，仓库配置中明文凭据出现数为 **0**。
- **SC-007（L6 门禁完整度与诚实标注）**: L6 前置核查、上线步骤、首次对照、真实发布复核、24–72 小时容量校准、到期清理与暂停回退预案 **100%** 具备可勾选记录模板与停止条件；未授权或未发生的真实生产/到期项明确标注“待授权 / 待实测”，虚报完成项数为 **0**。
- **SC-008（零越界与仓库门禁）**: 本批不修改应用运行时代码、核心 logger、数据库 Schema、根目录本地 Compose 或应用发布流水线；仓库既有门禁与配置校验退出码均为 `0`，密钥扫描零新增告警。

---

## Out of Scope / Non-Goals

以下事项明确**不属于**本批（L5 + L6 规格范围）：

1. 指标系统（Prometheus）、告警引擎/通知渠道（Alertmanager、邮件/Webhook 告警）或分布式追踪（Tempo / OpenTelemetry）。
2. 采集独立 CLI 进程日志、PostgreSQL 审计表（`llm_calls` / `tool_invocations`）、同机其他容器、宝塔 Nginx 日志或本地开发预览日志。
3. 在应用内引入 Loki SDK、同步等待日志网络写入、修改 Web 业务路由/认证/核心 logger 或改变 L4 容器发布参数。
4. 对外公开任何日志平台管理/查询端口、启用匿名访问、自助注册或接入外部托管云日志服务。
5. 承诺无损投递、严格一次投递、高可用多副本或单机磁盘故障后的数据恢复。
6. 数据库表结构变更、Prisma 迁移或将 `DIRECT_URL` 引入运行时环境。
7. 在未获专门授权前连接腾讯云主机、操作生产容器、执行生产部署/回滚或修改 GitHub Secrets。

---

## Dependencies & Assumptions

### Dependencies（前置依赖）

- **L1 + L2 已就绪（`7ba1b9d`）**：公共日志字段、源头脱敏、`magic_link_dev_preview` 开发隔离及基础查询样本 [`mixed-query-sample.log`](../014-structured-logging/fixtures/mixed-query-sample.log) 已入库；样本目前缺少 `release`、非目标进程与 `magic_link_dev_preview` 负样本，L5 需补充纯合成测试样本。
- **L4 状态（[`specs/016-logging-deployment/`](../016-logging-deployment/spec.md)）**：`T001`–`T019` 已完成，已上线。**真实换版与 L6 生产接入强依赖 L4 完成收口与上线**。
- **本地容器运行时差异**：开发机存在 `/usr/local/bin/docker`（`28.3.2`）与独立 `/usr/local/bin/docker-compose`（`v2.38.2-desktop.1`），本次隔离演练已核实 Docker daemon 与 `docker compose` 插件可用。
- **L6 外部前置核实**：目标腾讯云主机资源（内存/Swap/磁盘/构建峰值）、Docker 日志驱动与 `/etc/docker/daemon.json` 覆写、建议端口 `3030` 占用、同机多应用隔离及受限代理运行权限、各组件镜像（Grafana/Loki/Alloy/代理）固定版本及摘要架构兼容性、7 天建议保留期的实测容量校准均须在 L6 前置核实阶段确认。

### Assumptions（合理默认假设）

- 目标生产 Web 容器名保持为 `oryxjs`，宿主机监听仍为 `127.0.0.1:3020`（内部 `3000`），L4 启动参数维持 `json-file`（`max-size=20m`、`max-file=5`）与 `--stop-timeout 15`。
- 集中日志平台独立同步至服务器 `/opt/oryxjs/observability/`，不依赖应用临时构建目录 `/opt/oryxjs/build/src`；`.github/workflows/deploy.yml` 已通过 `--exclude='./deploy'` 与之解耦。
- 起步保留期建议值 `168h`（7 天）、索引周期建议值 `24h`、可视化建议绑定 `127.0.0.1:3030`、数据源 UID 固定为 `oryxjs-loki`；建议值均须在 L6 依据实机占用与实测日增量校准。
- 本地隔离演练仅使用纯合成数据与占位凭据，不连接生产主机或生产数据库。
- 沿用当前分支 `codex/docs-web-init`，不自动切分支、不自动 commit/push/开 PR。

---

## Pending Confirmations（待确认项）

以下 **3 项** 已于 2026-12-21 Clarify 全部收敛，正文已无 `[NEEDS CLARIFICATION]` 标记：

1. **已收敛 · Q1 / FR-010（Docker API 最小权限授权）**：采用 Option A — 内置受限只读代理（仅放行容器发现与日志读取接口）作为 L5 隔离演练与 L6 生产统一基线，采集器不直接挂载原始 Docker socket；代理镜像与 digest 留至 Plan 锁定。
2. **已收敛 · Q2 / FR-003（采集管道过滤与防泄漏深度）**：采用 Option B — 仅校验 JSON 格式、目标进程与禁用/允许事件，合规记录原样保留 JSON 正文并依赖 L1 应用源头脱敏；丢弃原文不得打印到采集器自身日志，L6 须严守目标版本已过脱敏验收门禁。
3. **已收敛 · Q3 / FR-013（首屏看板是否纳入 L5）**：采用 Option A — L5 同步交付最小可用只读 JSON 看板（请求量、5xx、失败/中断、P95 延迟、慢请求列表、最近错误，默认分离探活与静态资源）并纳入 `grafana/dashboards/` 预置。

以下为 **L6 生产前外部核实项（不阻塞 L5 离线 Spec/Plan/配置准备，但硬阻塞 L6 生产接入）**：

- 目标主机 `free -h`、`df -h`、Web 构建期间 `docker stats --no-stream` 余量；
- 宿主机实际 Docker 日志驱动及 `/etc/docker/daemon.json` 是否覆盖 `max-size`/`max-file`；
- 端口 `3030` 占用情况与 SSH 隧道访问路径；
- 同机多应用隔离边界及 Docker API 授权落地方式；
- Grafana、Loki、Alloy 及受限只读代理（`socket-proxy`）四个镜像的固定版本、摘要（digest）与宿主机架构兼容性；
- 24–72 小时实际日均增量及对 7 天保留期的容量校准结论；
- `docs/structured-logging-design.md` 仍标“未实施”的状态同步时机（独立文档收口或随批次更新）。
