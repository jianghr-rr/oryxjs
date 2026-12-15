# Quickstart Validation Guide: Tencent Cloud Deployment (Phase 1)

**Feature**: [`specs/001-tencent-cloud-deploy/spec.md`](./spec.md)  
**Upstream Design**: [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md)

## 1. Phase 1 Local & Static Verification (Automated Gates)

Run from the repository root (`/Users/jianghaoran/github/oryxjs`):

1. **Full repository quality gate and build**:

   ```bash
   pnpm verify && pnpm build
   ```

   Expected: `biome check`, `turbo typecheck`, `turbo test`, `pnpm audit`, and `turbo build` all exit `0`.

2. **GitHub Actions YAML syntax check** (mirrors `.github/workflows/repo-guard.yml`):

   ```bash
   python3 -c 'import yaml, pathlib; list(yaml.safe_load_all(pathlib.Path(".github/workflows/deploy.yml").read_text(encoding="utf-8"))); print("YAML OK")'
   ```

   Expected: prints `YAML OK` with exit code `0`.

3. **Static contract & hygiene checks**:
   - Confirm `.github/workflows/deploy.yml` contains `quality` job (`pnpm verify`), `if: github.ref == 'refs/heads/main'` on both `quality` and `deploy`, `group: deploy-oryxjs-tencent-cloud`, `TENCENT_SSH_HOST` / `TENCENT_SSH_PORT` / `TENCENT_SSH_USER` / `TENCENT_SSH_KEY`, `127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}`, and zero `EC2_` references.
   - Confirm `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` contains `location = /metrics` (`return 403;`), `auth_basic`, `auth_basic_user_file`, `proxy_pass http://127.0.0.1:3020`, `X-Request-ID`, and placeholder-only paths/domains.
   - Confirm `docs/Deployment.md` contains zero `EC2_` or `-p 3020:3000` occurrences and links cleanly to `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl`.

4. **10-invariant grep self-check**:
   Run the grep checks from `.agents/skills/oryxjs-feature-dev/references/invariants-and-gates.md`.

## 2. Optional Local Docker Loopback Smoke Test

If a local Docker daemon is available:

```bash
docker build -t oryxjs:local .
docker run -d --name oryxjs-smoke -p 127.0.0.1:3020:3000 -v "$(pwd)/.oryxjs:/app/.oryxjs" oryxjs:local
```

Wait for startup and verify loopback endpoints:

```bash
curl -fsS http://127.0.0.1:3020/health
curl -fsS http://127.0.0.1:3020/info
curl -fsS http://127.0.0.1:3020/metrics
curl -fsS "http://127.0.0.1:3020/api/v1/ping?echo=ok"
docker rm -f oryxjs-smoke
```

## 3. Phase 2 Live Tencent Cloud Verification (Manual, Post-Merge)

After Phase 1 is merged via PR into `main`, complete the host/Secrets initialization and execute Scenarios 1–4 documented in [`docs/tencent-cloud-deployment-design.md`](../../docs/tencent-cloud-deployment-design.md) §6 and §10.1 (`main`-only branch skip, `ss -lntp | grep 3020`, HTTPS + Basic Auth `401`/`200` + `/metrics` `403`, `/opt/oryxjs/data` persistence and manual rollback).
