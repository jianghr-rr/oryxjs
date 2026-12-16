# Specification Quality Checklist: Docker & Tencent Cloud Deployment Synchronization (Phase 3)

**Purpose**: Validate specification completeness, link-by-reference hygiene, and Constitution v2.0.0 compliance before implementation.  
**Created**: 2026-12-16  
**Feature**: [`specs/006-docker-tencent-deploy-sync/spec.md`](../spec.md)

## Content & Governance Quality

- [x] Links cleanly to [`docs/auth-and-database-design.md`](../../../docs/auth-and-database-design.md) (§7, §8, §10.1, §10.3) without duplicating upstream architecture/decision prose
- [x] Links cleanly to preceding specs (`001-tencent-cloud-deploy`, `004-postgres-prisma7-storage`, `005-web-auth-linear-ui`) and Constitution v2.0.0
- [x] Explicitly enforces Constitution v2.0.0 Principle V & Architecture constraints (`DIRECT_URL` excluded from production container & GitHub Deploy Secrets; zero runtime auto-migration)
- [x] Preserves existing Walking Skeleton security controls (`127.0.0.1:3020:3000`, `node-app` UID `1001`, `main`-only + `pnpm verify`, `/metrics` 403, `umask 077` / `0600` `.env`, `if: always()` cleanup)

## Requirement & Acceptance Completeness

- [x] Covers all Phase 3 deliverables: `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`, `docs/Deployment.md`, `.env.example`, `docker-compose.yml`, and automated contract tests
- [x] Functional requirements (`FR-001`–`FR-008`) are testable offline via Vitest contract tests and YAML validation
- [x] Edge cases and out-of-scope boundaries explicitly forbid unrequested app/schema edits or live remote mutations
- [x] Verification separates offline automated checks, local Docker container smoke tests, and real Tencent Cloud / Baota / external provider checks
