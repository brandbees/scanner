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

| Branch / event | Action |
|----------------|--------|
| PR → `main` | CI: `node --check` + Docker build |
| Push → `main` | CI + deploy to production VPS |
| Manual | Actions → **Deploy production** → Run workflow |

### Required GitHub secrets (`Settings → Secrets and variables → Actions`)

| Secret | Example |
|--------|---------|
| `DEPLOY_HOST` | `92.113.149.240` |
| `DEPLOY_USER` | `admin` |
| `DEPLOY_PATH` | `/home/admin/scanner-engine` |
| `DEPLOY_SSH_KEY` | private key that can SSH as `DEPLOY_USER` |

Also create environment **production** (optional protection rules).

VPS pe pehle se `scanner-rebuild.env` hona chahiye (token / profile). Yeh file commit mat karo.

### VPS one-time

Deploy key / user key GitHub Actions se SSH allow karein. Env file path default:

`/home/admin/scanner-engine/scanner-rebuild.env`
