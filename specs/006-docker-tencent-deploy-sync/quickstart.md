# Quickstart: Docker & Tencent Cloud Deployment Verification (Phase 3)

## 1. Offline Contract & Full Repo Gates

```bash
pnpm --filter @oryxjs/web test src/server/deploy-config.test.ts
python3 -c 'import yaml; list(yaml.safe_load_all(open(".github/workflows/deploy.yml")))'
pnpm verify
pnpm build
```

## 2. Local Docker Build & Loopback Smoke Test

1. Ensure local PostgreSQL 16 is running and schema is migrated:

```bash
docker compose up -d postgres
DIRECT_URL="postgresql://oryxjs:oryxjs@127.0.0.1:5432/oryxjs" pnpm db:deploy
```

2. Build the production image (must succeed without `DATABASE_URL` / `DIRECT_URL` / `BETTER_AUTH_SECRET`):

```bash
docker build -t oryxjs:local .
```

3. Run container bound strictly to loopback `127.0.0.1:3020:3000` and verify HTTP endpoints:

```bash
curl -fsS http://127.0.0.1:3020/health
curl -fsS http://127.0.0.1:3020/info
curl -fsS http://127.0.0.1:3020/metrics
curl -fsS "http://127.0.0.1:3020/api/v1/ping?echo=ok"
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3020/api/v1/me   # expect 401
curl -sS -I http://127.0.0.1:3020/console                                   # expect redirect to /login
```

## 3. Production Rollout Checklist (Tencent Cloud + Supabase)

1. Verify Supabase schema migrations are applied from an operator workstation (`DIRECT_URL` is NEVER added to GitHub Secrets or `/opt/oryxjs/.env`):

```bash
DIRECT_URL="postgresql://postgres.<ref>:<password>@<host>:5432/postgres" pnpm db:deploy
```

2. Update Baota Nginx config using `deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl` (remove `auth_basic` / `auth_basic_user_file`, keep forced HTTPS and `location = /metrics { return 403; }`), run `nginx -t && nginx -s reload`.
3. Merge PR to `main` and monitor the `Deploy oryxjs` GitHub Actions workflow.
