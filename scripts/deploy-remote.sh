#!/usr/bin/env bash
# Runs on the VPS after code sync. Rebuilds and swaps brandbees-scanner-v2.
set -euo pipefail

APP_DIR="${APP_DIR:-/home/admin/scanner-app}"
IMAGE_TAG="${IMAGE_TAG:-brandbees-scanner-v2}"
CONTAINER_NAME="${CONTAINER_NAME:-brandbees-scanner-v2}"
ENV_FILE="${ENV_FILE:-/home/admin/scanner-app/scanner-rebuild.env}"
REPORTS_BIND="${REPORTS_BIND:-/opt/scanner/data/reports:/data/reports}"
FEEDS_VOLUME="${FEEDS_VOLUME:-scanner-feeds:/data/feeds}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:9001/health}"

cd "$APP_DIR"

echo "==> Building $IMAGE_TAG:$(git rev-parse --short HEAD 2>/dev/null || echo local)"
docker build -t "$IMAGE_TAG:latest" -t "$IMAGE_TAG:$(date +%Y%m%d%H%M%S)" .

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing env file: $ENV_FILE" >&2
  exit 1
fi

echo "==> Replacing container $CONTAINER_NAME"
docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
# Host network keeps the process on the VPS IPv6 path. Docker bridge is IPv4-only,
# and SiteGround answers that IPv4 with HTTP 202 captcha on sitemap/wp-json/xmlrpc.
docker run -d \
  --name "$CONTAINER_NAME" \
  --restart unless-stopped \
  --network host \
  -e HOST=127.0.0.1 \
  -e PORT=9001 \
  -v "$REPORTS_BIND" \
  -v "$FEEDS_VOLUME" \
  --env-file "$ENV_FILE" \
  "$IMAGE_TAG:latest"

echo "==> Waiting for health"
ok=0
for i in $(seq 1 30); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    ok=1
    break
  fi
  sleep 1
done

if [[ "$ok" -ne 1 ]]; then
  echo "Health check failed" >&2
  docker logs --tail 80 "$CONTAINER_NAME" || true
  exit 1
fi

curl -fsS "$HEALTH_URL"
echo
echo "==> Deploy OK"
