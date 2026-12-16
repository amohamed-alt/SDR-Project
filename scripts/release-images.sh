#!/usr/bin/env bash
# Build and smoke-test just the files the application ships. No registry
# credentials, private checkout files, runtime settings or sample datasets.
set -euo pipefail

[[ "$DEPLOY_SHA" =~ ^[a-f0-9]{40}$ ]] && [ "$(git rev-parse HEAD)" = "$DEPLOY_SHA" ] || {
  echo "Refusing to build a different revision." >&2
  exit 1
}
REGISTRY=ghcr.io/amohamed-alt/sdr-project
WEB="$REGISTRY:web-$DEPLOY_SHA"
CACHE="$REGISTRY:cache-$DEPLOY_SHA"

# Public base images must not inherit a hosted runner's Docker Hub login.
# Scope this empty client configuration to the build script. Publication
# authenticates to GHCR separately after both offline smoke checks pass.
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  DOCKER_CONFIG="$(mktemp -d)"
  export DOCKER_CONFIG
fi

build() {
  docker build --platform linux/amd64 --pull \
    --label "org.opencontainers.image.source=https://github.com/amohamed-alt/SDR-Project" \
    --label "org.opencontainers.image.revision=$DEPLOY_SHA" -t "$1" -
}

git archive "$DEPLOY_SHA" -- Dockerfile .dockerignore package.json package-lock.json \
  tsconfig.json next.config.ts src public docker/sdr-entrypoint.sh scripts/maqsam-sync.mjs | build "$WEB"
git archive "$DEPLOY_SHA:services/dashboard-cache" -- Dockerfile requirements.txt \
  app.py extended_app.py inventory_engine.py | build "$CACHE"

# Exercise the final images offline as the production users. No host port or
# access to a real CRM, scheduler, dialer, runtime volume or network.
docker run --network none --rm --entrypoint sh "$WEB" -ec '
  test "$(id -u)" = 1001
  test -x /usr/local/bin/sdr-entrypoint
  test -f server.js && test -f scripts/maqsam-sync.mjs && test -f src/lib/maqsam-agent.mjs
  test -z "$(ls -A /app/data)" && test -z "$(ls -A /run/sdr-env)"
  test ! -e /app/.git && test ! -e /app/.env && test ! -e /app/.env.local
  node --check scripts/maqsam-sync.mjs
'
docker run --network none --rm --entrypoint python "$CACHE" -c '
import os, extended_app
assert os.getuid() == 1001 and extended_app.app is not None
assert not os.path.exists("/app/.env")
'
id=$(docker run --network none -d -e "SDR_BUILD_REF=$DEPLOY_SHA" -e HOSTNAME=127.0.0.1 \
  -e SDR_MORNING_QUEUE=0 -e DEMO_MODE=true --entrypoint node "$WEB" server.js)
trap 'docker rm -f "$id" >/dev/null 2>&1 || true' EXIT
for attempt in {1..25}; do
  if docker exec "$id" node -e '
    fetch("http://127.0.0.1:3000/api/health").then(async r=>{
      const data=await r.json();
      process.exit(r.ok && data.status==="ok" && data.buildRef===process.env.SDR_BUILD_REF?0:1)
    }).catch(()=>process.exit(1))
  '; then
    echo "Offline release smoke passed."
    exit 0
  fi
  sleep 2
done
echo "The web image failed its offline release smoke." >&2
exit 1
