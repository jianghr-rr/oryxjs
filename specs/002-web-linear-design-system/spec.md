# Feature Specification: Web Linear Design System Foundation & Homepage Redesign (Phase 1)

**Feature Branch**: `feat/web-linear-design-system` (pending user branch checkout confirmation; currently on `main`, Feature Dir: `specs/002-web-linear-design-system`)

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "请用 /oryxjs-feature-dev 承接 docs/web-linear-design-system.md 的 Phase 1 开发"

**Upstream Design & Governance References** _(link-by-reference — single source of truth; details are not duplicated here)_:

- Upstream Design Document: [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) — specifically §1 (Goals & Non-Goals), §2 (Monorepo Scope), §3 (Evidence & Resolved Conflicts), §4 (Theme Contracts & Token Summary), §5 (No-Flash Theme Flow & Dual Density), §6 (Web Interaction Contracts), §7 (Security & Offline Hygiene), §8 (Confirmed Decisions Q1–Q6), §9 (Non-blocking TBDs), §10 (Acceptance Split & Phase 1 Slice).
- Project Constitution: [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) (v1.0.0).
- UI Style Skill Baseline: [`.agents/skills/oryxjs-ui-style/SKILL.md`](../../.agents/skills/oryxjs-ui-style/SKILL.md) (and its `references/design-tokens.md` and `references/components-and-patterns.md`).
- Repository Contribution Rules: [`docs/Contributing.md`](../../docs/Contributing.md).

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Dual-Theme Linear Foundation & No-Flash Theme Switching (Priority: P1) 🎯 MVP

As a self-hosted `oryxjs` operator opening the web interface in either bright office lighting or a dark terminal environment, I want the application to load self-hosted typography offline and support instant, flicker-free Dark and Light theme switching with persistent preferences, so that the visual hierarchy remains crisp, legible, and free of network dependencies or blinding flashes on page reload.

**Why this priority**: Establishes the foundational dual-theme token architecture, offline typography, and flicker-free preference state required before any UI component or page can render consistently in both Dark and Light modes.

**Independent Test**: Can be independently verified via automated tests on theme preference parsing/validation, fallback behavior, and initialization script generation, combined with reloading the built web page in both Dark and Light modes and checking browser network logs for zero external font requests.

**Acceptance Scenarios**:

1. **Given** a first-time visitor with no stored preference, **When** the page loads in a browser reporting a light or dark system color preference, **Then** the interface renders immediately in the matching theme before first paint without flashing the opposite theme.
2. **Given** a user viewing the site in Dark mode, **When** the user switches to Light mode and performs a hard browser refresh, **Then** the Light theme persists across reloads and renders immediately without an initial dark flash.
3. **Given** an air-gapped or private-network deployment without public internet access, **When** a user loads the web page, **Then** all UI and monospace fonts load strictly from self-hosted application assets with zero external font requests.

---

### User Story 2 - Reusable Linear-Style UI Primitives & Glassmorphic Topbar (Priority: P2)

As a user navigating `oryxjs` and a developer building future Console pages, I want a cohesive set of lightweight, keyboard-accessible UI primitives (buttons, status badges, hairline Bento grids, code/log blocks, empty/error/skeleton states, theme toggle, glassmorphic navbar, and landing shell) styled via semantic tokens, so that every interactive element behaves predictably across both Dark and Light themes without ad-hoc styling drift.

**Why this priority**: Provides the shared component vocabulary needed by the redesigned homepage (US3) and future Phase 2 Console views while guaranteeing accessible states (normal, hover, keyboard focus, disabled, loading, error).

**Independent Test**: Can be independently verified by rendering each UI primitive in automated tests to confirm semantic token classes, interactive variants, disabled/loading attributes, and accessible labels, and inspecting hover/focus states in Dark and Light modes.

**Acceptance Scenarios**:

1. **Given** any interactive button, link, or theme toggle rendered with the shared UI primitives, **When** a keyboard user tabs through controls, **Then** each control displays a clear focus indicator, triggers via keyboard activation, and communicates disabled or loading state accessibly.
2. **Given** any shared UI primitive rendered under either Dark or Light theme, **When** inspected visually or via rendered markup, **Then** its surface, text, and hairline borders adapt automatically through semantic design tokens with sufficient contrast and zero hardcoded single-theme colors.

---

### User Story 3 - Homepage (`/`) Linear Redesign & Observability Endpoint Preservation (Priority: P3)

As a developer or operator visiting the `oryxjs` homepage (`/`), I want a Linear-inspired landing layout featuring a concise runtime status badge, two-tone headline hierarchy, clear action buttons, a hairline Bento grid linking to `/health`, `/info`, and `/metrics`, and a quick verification command block, while keeping all existing HTTP health/info/metrics/ping endpoints intact, so that the entry experience looks production-grade without breaking existing probes or automation.

**Why this priority**: Delivers the user-visible Phase 1 surface transformation on top of the US1 foundation and US2 primitives while guaranteeing zero regression on operational endpoints.

**Independent Test**: Can be independently verified by automated rendering assertions on `/` (confirming links to `/health`, `/info`, `/metrics`, reference to `/api/v1/ping`, and absence of single-theme hardcoded classes) plus HTTP smoke checks confirming `/health`, `/info`, `/metrics`, and `/api/v1/ping` return their unchanged responses.

**Acceptance Scenarios**:

1. **Given** the redesigned homepage (`/`) viewed on desktop (`1440px`) and mobile (`390px`) viewports in both Dark and Light themes, **When** the page loads, **Then** all text, Bento grid cards, and action controls align cleanly with zero horizontal overflow or clipping.
2. **Given** existing monitoring or deployment scripts polling `/health`, `/info`, `/metrics`, and `/api/v1/ping`, **When** requests are sent after the Phase 1 UI changes, **Then** every endpoint continues returning the exact same HTTP status and payload contract as before.

---

### Edge Cases

- **Corrupted or unrecognized stored theme**: If `localStorage` contains an unexpected string (e.g., `"high-contrast"` or malformed JSON), the system MUST discard the invalid value, avoid throwing, and fall back safely to system preference or `"dark"`.
- **Restricted browser storage**: If accessing `localStorage` throws a security/quota error (e.g., strict privacy mode), theme resolution and page rendering MUST continue functioning in memory without crashing.
- **Missing `matchMedia` support**: In environments where `window.matchMedia` is unavailable (such as SSR or legacy/test runtimes), `"system"` preference MUST resolve deterministically to `"dark"`.
- **Reduced motion preference**: When the user enables `prefers-reduced-motion: reduce`, interactive transitions and status indicator animations MUST disable or complete instantaneously.
- **Narrow mobile viewport (`390px`)**: Long monospace endpoint labels, code blocks, and two-tone headings MUST wrap or scroll internally within containers without introducing document-level horizontal scrolling.
- **Endpoint route isolation**: Frontend styling and root document changes MUST NOT intercept, alter, or break JSON/Prometheus responses from `/health`, `/info`, `/metrics`, or `/api/v1/ping`.

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: System MUST provide complete Dark and Light semantic theme tokens (surface elevation steps, hairline borders, four-level text hierarchy, brand Indigo accents, inverted primary actions, and semantic status colors) aligned with [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) §4.2.
- **FR-002**: System MUST self-host open-source variable sans and monospace typography locally within the web build so all fonts load with zero external CDN requests and fall back gracefully for CJK text.
- **FR-003**: System MUST validate persisted client theme preferences (`"dark"`, `"light"`, `"system"`) through explicit runtime schema validation before applying or storing them, safely falling back when storage is missing, corrupted, or inaccessible.
- **FR-004**: System MUST apply the resolved theme (`"dark"` or `"light"`) before first browser paint via a synchronous early head script using strict literal allowlist checks without `eval` or `innerHTML` string injection.
- **FR-005**: System MUST provide an accessible theme toggle control in the persistent top navigation bar that switches themes immediately, updates persisted preferences, and responds to system preference changes when set to `"system"`.
- **FR-006**: System MUST provide a lightweight, reusable UI primitive set (`Button`, `Badge`, `BentoGrid`/`BentoCard`, `StatusDot`, `CodeInline`/`CodeBlock`, `EmptyState`/`ErrorState`/`Skeleton`, `ThemeToggle`) and landing layout shell (`Navbar`, `LandingShell`) styled strictly through theme-aware semantic classes.
- **FR-007**: All interactive UI primitives MUST expose clear visual and accessible states for normal, hover, keyboard `focus-visible`, disabled, loading, and error conditions where applicable, and respect reduced-motion preferences.
- **FR-008**: System MUST redesign the root homepage (`/`) using the Linear-inspired landing density layout (runtime status pill, two-tone headline, action row, hairline Bento observability grid, and verification snippet) without hardcoded single-theme background/text classes.
- **FR-009**: System MUST preserve the exact routes, HTTP status codes, and response contracts of `/health`, `/info`, `/metrics`, and `GET /api/v1/ping` with zero functional regressions.
- **FR-010**: System MUST maintain WCAG AA contrast ratios for body text (≥ 4.5:1) and large headings/icons (≥ 3:1) across both Dark and Light themes, and reserve green status indicators strictly for runtime/health semantics.
- **FR-011**: System MUST contain all Phase 1 UI, font, and theme changes strictly inside `apps/web`, leaving all `packages/*` libraries and `apps/cli` unmodified and free of UI framework dependencies.
- **FR-012**: System MUST NOT introduce commercial `Berkeley Mono` fonts, plaintext secrets, bare console logging, or unsafe dynamic HTML execution.

### Key Entities

- **ThemePreference**: User-selected theme setting (`"dark"`, `"light"`, or `"system"`) stored under client storage key `oryxjs-theme`.
- **ResolvedTheme**: Concrete active visual theme (`"dark"` or `"light"`) derived from `ThemePreference` and system preference, applied to the root HTML element.
- **DesignTokenSet**: Named CSS custom properties and Tailwind theme mappings governing surfaces, hairline borders, text levels, brand accents, and semantic statuses across both themes.

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Users can switch between Dark and Light themes in a single interaction from the top navigation bar, with visual updates reflected immediately across 100% of visible homepage surfaces and controls.
- **SC-002**: Hard-refreshing the page under any persisted preference completes initial render with zero visible theme flash (FOUC) between Dark and Light modes.
- **SC-003**: Loading the homepage in a browser produces 0 external network requests for font files; 100% of typography assets resolve from local application resources.
- **SC-004**: 100% of existing observability and health endpoints (`/health`, `/info`, `/metrics`, `/api/v1/ping`) continue passing functional smoke checks with unchanged payloads after the redesign.
- **SC-005**: Automated unit tests covering theme validation/fallback, core UI primitives, and homepage rendering plus full repository quality gates pass with zero errors or skipped assertions.
- **SC-006**: Visual inspection across `1440px` desktop and `390px` mobile viewports in both Dark and Light themes confirms zero horizontal overflow and clear keyboard focus visibility on every interactive control.

---

## Assumptions

- Phase 2 Console pages (`ConsoleShell`, sidebar navigation, high-density operational tables) and complex interactive overlays (Dialog, Dropdown Menu, Command Menu) are intentionally deferred to Phase 2 per [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) §1.2 and §10.3.
- Adding pure JS/CSS frontend packages (`@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `lucide-react`, `clsx`, `tailwind-merge`) requires no native build scripts and will be explicitly confirmed by the user at the task soft-stop gate before installation.
- Automated Vitest tests verify logic, validation, and rendered markup via Node/`react-dom/server` and mocked browser globals, while visual contrast, zero-FOUC reload behavior, and responsive layout are verified separately in a real browser.
