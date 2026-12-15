# Feature Specification: Tencent Cloud Single-Host Deployment Pipeline & Proxy Hardening (Phase 1)

**Feature Branch**: `chore/deploy-baseline` (Feature Dir: `specs/001-tencent-cloud-deploy`)

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "承接 `docs/tencent-cloud-deployment-design.md` 的 Phase 1 开发"

**Upstream Design & Governance References** _(link-by-reference — single source of truth; details are not duplicated here)_:

- Upstream Design Document: [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) — specifically §1 (Goals & Non-Goals), §2 (Module Scope), §3.2 (Identified Gaps), §4 (Secrets & Host Contracts), §5 (Pipeline Topology, Guards & Rollback), §6 (Host Init & Baota Nginx Proxy Contract), §7 (Security & Secret Zero-Leakage), §8 (Confirmed Decisions Q1–Q4), §9 (Non-blocking TBDs), §10 (Acceptance Split & Phase 1 Slice).
- Project Constitution: [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) (v1.0.0).
- Baseline Operations & Guardrails: [`docs/Contributing.md`](../../docs/Contributing.md), [`docs/Deployment.md`](../../docs/Deployment.md), [`.github/workflows/repo-guard.yml`](../../.github/workflows/repo-guard.yml).

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Hardened Tencent Cloud GitHub Actions Deployment Pipeline (Priority: P1) 🎯 MVP

As a repository maintainer deploying `@oryxjs/web` to Tencent Cloud CVM, I want the GitHub Actions deployment workflow to enforce pre-deploy quality gates, restrict execution to `main`, serialize concurrent deployments, authenticate via Tencent Cloud SSH secrets (supporting custom SSH ports), and bind the container strictly to loopback (`127.0.0.1:3020:3000`), so that unverified or non-`main` code cannot ship and the application port is never directly exposed on the public internet.

**Why this priority**: Fixes critical security and release-governance gaps identified in [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §3.2 (`0.0.0.0:3020` firewall bypass, missing `pnpm verify` gate, missing `main` branch guard, and EC2-named SSH secrets) and delivers the core Phase 1 deployment pipeline.

**Independent Test**: Can be independently verified by validating YAML syntax of `.github/workflows/deploy.yml`, checking static contract assertions (`quality` job running `pnpm verify`, `refs/heads/main` guard on both jobs, `deploy-oryxjs-tencent-cloud` concurrency, `TENCENT_SSH_*` secrets with port default `22`, `127.0.0.1:3020:3000` loopback binding, and `if: always()` secret cleanup), and optionally smoke-testing the container locally on `127.0.0.1:3020:3000` (if Docker is available). Live Tencent Cloud run is verified in Phase 2.

**Acceptance Scenarios**:

1. **Given** a `push` to `main` touching watched paths or a `workflow_dispatch` on `main`, **When** the deployment workflow runs, **Then** the `quality` job executes `pnpm install --frozen-lockfile` and `pnpm verify` before the `deploy` job can start.
2. **Given** a `workflow_dispatch` triggered manually on a non-`main` branch (such as `chore/deploy-baseline`), **When** the workflow evaluates job conditions, **Then** both `quality` and `deploy` jobs are skipped without connecting to Tencent Cloud or touching the running container.
3. **Given** `TENCENT_SSH_HOST`, `TENCENT_SSH_USER`, `TENCENT_SSH_KEY`, and optional `TENCENT_SSH_PORT` configured in GitHub Secrets, **When** `deploy` runs, **Then** SSH connects using `TENCENT_SSH_PORT` (defaulting to `22` when unset), deploys the container with `-p "127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}"` (`127.0.0.1:3020:3000`), verifies `http://127.0.0.1:3020/health`, and removes all temporary `.env`, SSH key/config, and build context tarballs in an `if: always()` cleanup step.

---

### User Story 2 - Reusable Sanitized Baota Nginx Reverse-Proxy Template (Priority: P2)

As an operations engineer configuring the Baota (宝塔) panel Nginx site for `oryxjs`, I want a committed, sanitized Nginx reverse-proxy configuration template that blocks public access to `/metrics` with `403`, enforces site-wide HTTP Basic Auth, documents forced HTTPS and `.htpasswd` permissions, and forwards traffic to `127.0.0.1:3020` with standard proxy and request-tracing headers, so that public access is properly authenticated and internal Prometheus metrics are never exposed externally.

**Why this priority**: Establishes the reverse-proxy security boundary (`G3` / `Q3` in [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §6.2–§6.3) using a secret-free template ready for Phase 2 server setup.

**Independent Test**: Can be independently verified by inspecting `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` for all required directives (`location = /metrics { return 403; }`, `auth_basic`, `auth_basic_user_file`, `proxy_pass http://127.0.0.1:3020`, `X-Request-ID`, forwarded headers, timeouts, HTTPS & `0640` `.htpasswd` notes) and confirming zero real IPs, domains, or credentials. Live HTTP `401`/`200`/`403` verification occurs in Phase 2.

**Acceptance Scenarios**:

1. **Given** the sanitized Baota Nginx template file, **When** an operator copies its rules into a Baota HTTPS-forced site config and creates `.htpasswd_oryxjs` (`0640`), **Then** public requests to `/metrics` return `403`, unauthenticated requests to other routes return `401`, and authenticated requests proxy to `http://127.0.0.1:3020` with `Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, and `X-Request-ID`.
2. **Given** the template is committed to Git, **When** repository secret and hygiene scans run, **Then** the template contains only placeholder domains/paths and zero real IPs, domains, passwords, or private keys.

---

### User Story 3 - Synchronized Single-Host & Tencent Cloud Deployment Runbook (Priority: P3)

As an operator preparing the Tencent Cloud host or performing a manual rollback, I want `docs/Deployment.md` to accurately reflect the `TENCENT_SSH_*` secrets, `main`-only + `pnpm verify` pipeline gates, loopback `-p 127.0.0.1:3020:3000` rollback command, CVM memory/Swap & disk requirements, security group restrictions, and Baota HTTPS + Basic Auth + `/metrics` 403 setup, so that documented commands never reintroduce the `0.0.0.0:3020` exposure or reference obsolete `EC2_*` secrets.

**Why this priority**: Resolves documentation-vs-workflow conflicts ([`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §3.2) and ensures safe manual operations during Phase 2 setup and incident rollback.

**Independent Test**: Can be independently verified by checking `docs/Deployment.md` for consistency with `.github/workflows/deploy.yml` and `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` (zero `EC2_*` or `-p 3020:3000` leftovers, accurate links, and all required §6 checklists present).

**Acceptance Scenarios**:

1. **Given** an operator following `docs/Deployment.md` for first-time setup, **When** configuring GitHub Secrets, CVM directories, Swap/disk checks (`free -h && df -h`), security groups (only `80`, `443`, and controlled SSH; forbid `3020`), and Baota Nginx proxy, **Then** every secret name, command, and template path matches `.github/workflows/deploy.yml` and `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`.
2. **Given** an operator executing manual rollback from `docs/Deployment.md`, **When** running the documented `docker run` command, **Then** the container binds exclusively to `-p 127.0.0.1:3020:3000` and checks `http://127.0.0.1:3020/health`.

---

### Edge Cases

- **Manual trigger on non-`main` branch**: `workflow_dispatch` launched from any branch other than `main` MUST skip both `quality` and `deploy` without executing remote commands or failing unexpectedly.
- **Omitted or invalid `TENCENT_SSH_PORT`**: When `TENCENT_SSH_PORT` secret is unset/empty, SSH and SCP MUST default to port `22`; if set to a non-numeric or out-of-range value, the SSH setup step MUST fail fast before attempting connection.
- **Missing required SSH secrets**: Missing `TENCENT_SSH_HOST`, `TENCENT_SSH_USER`, or `TENCENT_SSH_KEY` MUST fail fast via shell parameter checks (`:?`) and still execute the `if: always()` cleanup step.
- **Unhealthy container after deploy**: If `http://127.0.0.1:3020/health` does not respond `200` within 60 seconds (30 attempts × 2s), the workflow MUST print `docker ps -a` and `docker logs --tail=200 oryxjs`, leave the container intact for inspection (no automatic rollback), and fail the job.
- **Concurrent deployment triggers**: Multiple pushes/dispatches MUST serialize under concurrency group `deploy-oryxjs-tencent-cloud` with `cancel-in-progress: false` so an in-flight BuildKit build/container swap on the single CVM is never aborted mid-flight.
- **Public vs loopback `/metrics` access**: Public requests to `/metrics` via Nginx MUST receive `403`, while localhost requests to `http://127.0.0.1:3020/metrics` continue returning `200` for local scraping.

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: `.github/workflows/deploy.yml` MUST define a `quality` job that checks out the repository, sets up pnpm and Node.js 22, runs `pnpm install --frozen-lockfile`, and runs `pnpm verify`; the `deploy` job MUST declare `needs: quality`.
- **FR-002**: `.github/workflows/deploy.yml` MUST enforce `if: github.ref == 'refs/heads/main'` on both `quality` and `deploy` jobs so neither `push` nor `workflow_dispatch` can deploy from non-`main` branches.
- **FR-003**: `.github/workflows/deploy.yml` MUST configure workflow-level `concurrency` with `group: deploy-oryxjs-tencent-cloud` and `cancel-in-progress: false`.
- **FR-004**: `.github/workflows/deploy.yml` MUST replace `EC2_IP`, `EC2_USER`, and `EC2_PEM` with `TENCENT_SSH_HOST`, optional `TENCENT_SSH_PORT` (defaulting to `22` when empty, validated as an integer between `1` and `65535`), `TENCENT_SSH_USER`, and `TENCENT_SSH_KEY`, using SSH host alias `tencent` and private key path `~/.ssh/tencent_key`.
- **FR-005**: `.github/workflows/deploy.yml` MUST bind the container port strictly to host loopback using `-p "127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}"` (resolving to `127.0.0.1:3020:3000`).
- **FR-006**: `.github/workflows/deploy.yml` MUST preserve `umask 077` `.env` rendering (`0600` on server, `--env-file`), `if: always()` cleanup of `oryxjs.env`, `~/.ssh/tencent_key`, `~/.ssh/config`, and `/tmp/oryxjs-build-context.tgz`, 60-second `/health` polling that retains failed containers for inspection, and MUST additionally exclude `./specs` and `./deploy` from the packed build context tarball.
- **FR-007**: Repository MUST add `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` as a sanitized Baota Nginx reverse-proxy template containing `location = /metrics { return 403; }`, site-wide HTTP Basic Auth (`auth_basic` and `auth_basic_user_file`), `proxy_pass http://127.0.0.1:3020`, `proxy_http_version 1.1`, `Host` / `X-Real-IP` / `X-Forwarded-For` / `X-Forwarded-Proto` / `X-Request-ID` headers, timeouts (`proxy_connect_timeout 10s; proxy_read_timeout 60s;`), and concise instructions for forced HTTPS and `.htpasswd` (`chmod 640`) setup with placeholder-only domain/paths.
- **FR-008**: `docs/Deployment.md` MUST update GitHub Repository Secrets documentation from `EC2_*` to `TENCENT_SSH_HOST`, `TENCENT_SSH_PORT` (optional, default `22`), `TENCENT_SSH_USER`, and `TENCENT_SSH_KEY`, and update `<deploy_user>` references accordingly.
- **FR-009**: `docs/Deployment.md` MUST fix the manual rollback `docker run` command to bind `-p 127.0.0.1:3020:3000` instead of `-p 3020:3000`.
- **FR-010**: `docs/Deployment.md` MUST document `main`-only + `pnpm verify` deployment gating, CVM memory/Swap & disk check (`free -h && df -h`, recommending >= 2GB RAM + 2GB Swap and >= 10GB disk), Tencent Cloud security group rules (allow `80`, `443`, and controlled SSH only; forbid `3020`), and Baota forced HTTPS + HTTP Basic Auth + `/metrics` `403` blocking referencing `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` and `docs/tencent-cloud-deployment-design.md`.
- **FR-011**: All Phase 1 artifacts MUST contain zero plaintext secrets, real public IPs, real domain names, or `.htpasswd` credentials.
- **FR-012**: Phase 1 MUST fix only the missing root `tsconfig.base.json` copy in `Dockerfile` Stage 2 (`builder`) required for `docker build` to succeed (approved Option A), MUST NOT modify `packages/*`, `apps/web`, `apps/cli`, `docker-compose.yml`, `package.json`, `pnpm-workspace.yaml`, or `pnpm-lock.yaml`, and MUST preserve all pre-existing uncommitted workspace changes.

### Out of Scope

- Phase 2 live Tencent Cloud CVM initialization, GitHub Repository Secrets entry, Baota site/DNS/TLS provisioning, and live production deployment (documented in [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §10.2 Phase 2).
- Container registries (GHCR / TCR), Kubernetes, multi-node orchestration, or Prometheus/Grafana stack deployment.
- Any changes to runtime application code in `packages/*` or `apps/*`.

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: `pnpm verify` (`biome check`, `turbo typecheck`, `turbo test`, `pnpm audit`) and `pnpm build` pass 100% after all Phase 1 edits.
- **SC-002**: `.github/workflows/deploy.yml` passes Python `yaml.safe_load_all` validation (matching `.github/workflows/repo-guard.yml`) and 100% of static security/contract checks (`quality` gate, `refs/heads/main` guard on both jobs, `TENCENT_SSH_*` secrets, `127.0.0.1:` loopback binding, `if: always()` cleanup).
- **SC-003**: Zero occurrences of legacy `EC2_IP` / `EC2_USER` / `EC2_PEM` identifiers or unprefixed `-p 3020:3000` bindings remain in `.github/workflows/deploy.yml` or `docs/Deployment.md`.
- **SC-004**: Static secret/hygiene checks confirm zero real credentials, IPs, or domains across all Phase 1 files.
- **SC-005**: Local Docker loopback smoke test (`127.0.0.1:3020:3000`) is verified if a Docker daemon is available locally, or explicitly logged as a remaining manual/Phase 2 verification item alongside Scenarios 1–4 in [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §10.1.

---

## Assumptions

- Decisions **Q1–Q4** in [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §8 are final and ratified for Phase 1.
- Open items **TBD-1**, **TBD-2**, and **TBD-3** in [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §9 are confirmed non-blocking for Phase 1 implementation and are deferred to Phase 2 live setup.
- Existing `chore/deploy-baseline` baseline files (`docker-compose.yml`, `apps/web/server/start.mjs`, `package.json`, `pnpm-lock.yaml`, `.dockerignore`, `.gitignore`) remain untouched; `Dockerfile` receives only the Stage 2 `COPY --from=pruner /repo/tsconfig.base.json ./tsconfig.base.json` fix needed so `turbo prune` builds succeed.

---

## Acceptance Index

| Tier                                               | Scope                                                                                                                                      | Verification Mechanism                                                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Automated / Local Static & Build Gates**         | Repo lint, typecheck, Vitest, audit, full build, YAML syntax, workflow/doc/Nginx contract checks                                           | `pnpm verify`, `pnpm build`, `python3` PyYAML check, grep/regex contract & 10-invariant checks                                                  |
| **Local Container Smoke (Environment-Dependent)**  | Image build & loopback port binding `127.0.0.1:3020:3000`                                                                                  | `docker build` + `docker run` probing `/health`, `/info`, `/metrics`, `/api/v1/ping?echo=ok` (if Docker daemon is running locally)              |
| **Phase 2 Live Tencent Cloud Acceptance (Manual)** | Scenarios 1–4: non-`main` skip, `main` auto-deploy + `ss -lntp`, HTTPS + Basic Auth + `/metrics` `403`, data persistence + manual rollback | Executed manually after PR merge to `main` per [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §10.1 |
