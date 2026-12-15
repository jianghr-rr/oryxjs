# Feature Specification: Web Linear Console Shell & Real Node Observability Console (Phase 2)

**Feature Branch**: `feat/web-linear-design-system` (Feature Dir: `specs/003-web-console-shell`)

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "继续Phase 2" (承接 `docs/web-linear-design-system.md` Phase 2，已拍板 `TBD-1` 与 `TBD-2`)

**Upstream Design & Governance References** _(link-by-reference — single source of truth; details are not duplicated here)_:

- Upstream Design Document: [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) — specifically §1 (Goals & Non-Goals), §2 (Monorepo Scope), §4–§6 (Dual Density `ConsoleShell`, High-Density Patterns, Accessibility), §9 (`TBD-1` & `TBD-2`), §10.3 (Phase 2 Slice).
- Phase 1 Foundation Spec: [`specs/002-web-linear-design-system/spec.md`](../002-web-linear-design-system/spec.md) (shared dual-theme tokens, self-hosted fonts, `ThemeProvider`, and base UI primitives).
- Project Constitution: [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) (v1.0.0).
- UI Style Skill Baseline: [`.agents/skills/oryxjs-ui-style/SKILL.md`](../../.agents/skills/oryxjs-ui-style/SKILL.md) (and `references/components-and-patterns.md` §1.2, §7, §8).

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - High-Density Console Primitives & Responsive Console Shell (Priority: P1) 🎯 MVP

As a developer building and operating `oryxjs` console views, I want a cohesive set of high-density Console UI primitives (structured data lists, key-value rows, keyboard-navigable tabs, audit/payload log blocks, and native accessible dialogs/drawers) inside a responsive `ConsoleShell` with a fixed desktop sidebar, glassmorphic topbar, mobile navigation drawer, and Dark/Light theme switching, without adding third-party UI dependencies, so that operational views look crisp, dense, and consistent across desktop and mobile viewports.

**Why this priority**: Establishes the Phase 2 high-density layout shell and reusable interactive primitives (`TBD-2` zero-dependency choice) required before real observability panels can render cleanly.

**Independent Test**: Can be independently verified by rendering `DataList`, `DataListRow`, `KeyValueList`, `Tabs`, `AuditLogBlock`, `Dialog`, `Drawer`, and `ConsoleShell` in automated tests to verify semantic token classes, keyboard/ARIA semantics, and zero hardcoded single-theme utility classes.

**Acceptance Scenarios**:

1. **Given** any screen rendered inside `ConsoleShell` on a desktop viewport (`1440×900`), **When** the page loads, **Then** a fixed `240px` sidebar displays active observability views alongside read-only "敬请期待" placeholders for upcoming kernel modules, paired with a `56px` topbar containing the theme toggle.
2. **Given** a mobile viewport (`390×844`), **When** the user opens the mobile menu trigger in the console topbar, **Then** the navigation drawer opens cleanly over the viewport, supports closing via `Escape` key, backdrop click, or close button, and introduces zero horizontal document overflow.

---

### User Story 2 - Real Node Observability Console (`/console`) with Live Endpoints & Honest Placeholders (Priority: P2)

As an `oryxjs` node operator visiting `/console`, I want to inspect live node liveness (`/health`), build metadata (`/info`), Prometheus metrics (`/metrics`), and interactively run API ping probes (`GET /api/v1/ping?echo=...` showing real HTTP status, latency, and `x-trace-id`) across three switchable views (`节点概览`, `接口探测`, `指标观测`), while clearly labeling unbuilt kernel modules (`Agents`, `Sessions`, `Memory`, `Tools`, `Audit`) as upcoming without fabricating mock operational data, so that I can troubleshoot the running node truthfully.

**Why this priority**: Delivers the core Phase 2 operational value (`TBD-1` real node observability console) while strictly obeying Constitution Principle V & VI (never fabricate metrics, latencies, or runtime statuses).

**Independent Test**: Can be independently verified by automated tests on the console data fetcher/parser (valid/malformed JSON responses, HTTP non-200 errors, Prometheus metric parsing, `x-trace-id` extraction, and cancellation propagation) and `/console` route rendering, followed by live browser probes against the running server.

**Acceptance Scenarios**:

1. **Given** an operator opens `/console`, **When** the console queries `/health`, `/info`, and `/metrics`, **Then** `节点概览` displays verified live uptime, version, timestamp, and node status, while unimplemented kernel modules (`Agents`, `Sessions`, `Memory`, `Tools`, `Audit`) appear only as disabled/read-only placeholders with zero fabricated records.
2. **Given** the operator switches to `接口探测`, enters a custom `echo` query string, and triggers a probe, **When** `GET /api/v1/ping` responds, **Then** the view records the actual measured round-trip latency, HTTP status code, response `x-trace-id`, and formatted JSON payload inside `AuditLogBlock`.
3. **Given** the operator switches to `指标观测`, **When** `/metrics` returns Prometheus exposition text, **Then** the user can filter metrics by keyword and open a `Dialog` detail view for any metric family without leaving the page.

---

### User Story 3 - Homepage & Navigation Integration for `/console` (Priority: P3)

As a user arriving on the `oryxjs` homepage (`/`), I want direct Chinese navigation links to `/console` in the top navbar, hero actions, and footer alongside existing observability endpoints, so that I can move seamlessly between the landing overview and the live operations console.

**Why this priority**: Connects Phase 1's landing experience to Phase 2's operational console while keeping all existing endpoints (`/health`, `/info`, `/metrics`, `/api/v1/ping`) intact.

**Independent Test**: Can be independently verified by automated markup tests asserting `/console` links in `Navbar`, `LandingShell`, and `HomePage` alongside existing `/health`, `/info`, `/metrics`, and `/api/v1/ping` routes.

**Acceptance Scenarios**:

1. **Given** a visitor viewing `/` in either Dark or Light mode, **When** clicking `进入控制台` in the hero actions or `控制台` in the top navbar/footer, **Then** the application navigates to `/console` smoothly in the active theme.

---

### Edge Cases

- **Unreachable or failing endpoint**: If `/health`, `/info`, `/metrics`, or `/api/v1/ping` fails (network error or HTTP 4xx/5xx), the console MUST display `ErrorState` with a manual retry action and MUST NEVER display stale fake green status or fabricated latencies.
- **Malformed API payload**: If an endpoint returns unexpected JSON failing runtime schema validation, the data client MUST reject it with an explicit validation message rather than crashing the page.
- **In-flight request cancellation**: Rapidly re-triggering refresh or leaving the page MUST propagate cancellation signals cleanly without updating unmounted state.
- **Empty or comment-only Prometheus output**: Metric parsing MUST safely ignore `# HELP` / `# TYPE` metadata lines (or preserve metadata cleanly), handle empty input, and return zero-match empty states when keyword filtering finds no metrics.
- **Native dialog/drawer dismissal & focus**: Pressing `Escape` or clicking the backdrop MUST keep React open state synchronized with the native `<dialog>` element.
- **Mobile `390×844` responsiveness**: Long trace IDs, metric names, and JSON payloads inside `DataList` and `AuditLogBlock` MUST truncate or scroll horizontally inside their container without causing document-level horizontal scrolling.

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: System MUST implement all Phase 2 UI primitives (`DataList`, `DataListRow`, `KeyValueList`, `Tabs`, `AuditLogBlock`, `Dialog`, `Drawer`) and `ConsoleShell` using React 19, native HTML `<dialog>`, and Tailwind CSS v4 with **zero new third-party dependencies**.
- **FR-002**: `ConsoleShell` MUST provide a fixed `240px` desktop sidebar (`bg-bg-panel`), `56px` hairline topbar (`bg-header-bg`), mobile `Drawer` menu trigger, and integrated `ThemeToggle`, styled strictly via theme-aware semantic tokens and Chinese UI copy.
- **FR-003**: `Dialog` and `Drawer` MUST synchronize open/close state cleanly with native `<dialog>` `showModal()`/`close()`, handle `Escape` (`cancel`) and backdrop clicks, and remain SSR-safe without referencing `window` or `document` during initial server render.
- **FR-004**: `Tabs` MUST support accessible `tablist`/`tab`/`tabpanel` semantics and left/right arrow keyboard navigation.
- **FR-005**: System MUST provide a dedicated node observability client (`console-api`) that fetches `/health`, `/info`, `/metrics`, and `/api/v1/ping` with `AbortSignal` support and validates JSON responses via Zod schemas before rendering.
- **FR-006**: System MUST parse Prometheus exposition text from `/metrics` into structured metric summaries (name, type, help, sample lines/value) and support keyword filtering plus detail inspection via `Dialog`.
- **FR-007**: `/console` MUST provide three real operational views (`节点概览`, `接口探测`, `指标观测`) backed exclusively by real HTTP responses, measured round-trip latency, and `x-trace-id` response headers, with zero fabricated metrics or logs.
- **FR-008**: Upcoming kernel modules (`Agents`, `Sessions`, `Memory`, `Tools`, `Audit`) in the console sidebar MUST be clearly marked as read-only "敬请期待" placeholders and MUST NOT fabricate sample operational items.
- **FR-009**: System MUST add Chinese `/console` entry links (`控制台` / `进入控制台`) to `Navbar`, `LandingShell`, and `/` `HomePage` while keeping `/health`, `/info`, `/metrics`, and `/api/v1/ping` contracts untouched.
- **FR-010**: All Phase 2 UI text, status labels, empty states, and error messages MUST be written in clear Chinese (preserving technical identifiers like `GET /health`, `x-trace-id`, `Prometheus`, `JSON`) and maintain WCAG AA contrast in both Dark and Light themes.
- **FR-011**: System MUST isolate all Phase 2 code inside `apps/web`, leaving `packages/*`, `apps/cli`, `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` unmodified.
- **FR-012**: System MUST NOT introduce bare console logging, `any` types, `@ts-ignore`, hardcoded single-theme classes, or plaintext secrets.

### Key Entities

- **HealthSnapshot**: Validated liveness status (`status`, `uptimeSeconds`, `timestamp`) retrieved from `GET /health`.
- **AppInfoSnapshot**: Validated application identity (`name`, `version`) retrieved from `GET /info`.
- **PingProbeRecord**: Live probe result (`echo`, `httpStatus`, `latencyMs`, `traceId`, `timestamp`, `payload` or `error`) captured from `GET /api/v1/ping`.
- **PrometheusMetricFamily**: Parsed metric group (`name`, `type`, `help`, `samples`) derived from `GET /metrics`.
- **ConsoleSectionId**: Active console view key (`"overview" | "probe" | "metrics"`).

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Operators can open `/console` from `/` in one click and view live `/health`, `/info`, and `/metrics` telemetry populated from actual HTTP responses.
- **SC-002**: Executing an interactive `/api/v1/ping` probe in `/console` displays the real HTTP status, measured latency, `x-trace-id`, and JSON payload within the UI without page reload.
- **SC-003**: Filtering Prometheus metrics and inspecting a metric family in `Dialog`, or opening the mobile `Drawer` at `390×844` and closing via `Escape`, completes cleanly with zero console errors or horizontal document overflow.
- **SC-004**: Zero third-party dependencies are added (`apps/web/package.json` and `pnpm-lock.yaml` remain unchanged), and zero fabricated Agent/Session/Memory records exist.
- **SC-005**: Automated Vitest suites for `console-api`, high-density UI primitives, `/console` rendering, and updated `/` entry links plus full repository `pnpm verify` and `pnpm build` pass with zero errors or skipped assertions.
- **SC-006**: Both Dark and Light themes render cleanly across `/console` at `1440×900` and `390×844` with accessible contrast and clear keyboard focus rings.

---

## Assumptions

- `packages/{provider,memory,tool,storage}` remain placeholder packages in Phase 2, so Agent/Session/Memory/Tool/Audit management views will be populated in future feature slices once those kernel packages are implemented.
- Native HTML `<dialog>` (`showModal()` / `close()`) is supported across all modern target browsers used for the `oryxjs` self-hosted admin console.
