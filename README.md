# BrandBees Scanner Engine

Public scanner: [scanner.brandbees.net](https://scanner.brandbees.net)

Node 20 + Express service. Docker image listens on `9001`; nginx proxies `/api/` in production.

## Local

```bash
cp .env.example .env
npm ci
npm start
```

Health: `http://127.0.0.1:9001/health`

## Docker

```bash
docker build -t brandbees-scanner-v2 .
docker run --rm -p 9001:9001 --env-file .env brandbees-scanner-v2
```

## GitHub flow

| Branch / event | Action | Runner |
|----------------|--------|--------|
| PR → `main` | CI: `node --check` + Docker build | GitHub-hosted (`ubuntu-latest`) |
| Push → `main` | CI + deploy | Deploy on **self-hosted** `scanner-prod` |
| Manual | Actions → **Deploy production** | same VPS runner |

CI intentionally stays on GitHub-hosted runners so untrusted PR code never executes on the production VPS.

### Self-hosted runner

- Host: production VPS (`admin`)
- Labels: `self-hosted`, `linux`, `scanner-prod`
- App path: `/home/admin/scanner-app` (admin-owned; avoids legacy `engineer90` perms on `scanner-engine`)
- Env file (not in git): `/home/admin/scanner-app/scanner-rebuild.env`
- No `DEPLOY_SSH_KEY` secret required

Optional: GitHub Environment **production** (approval rules).
