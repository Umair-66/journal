#!/usr/bin/env bash
# Deploys one commit of the api side to this VPS (deploy/DEPLOY_VERCEL.md).
#
#   deploy/deploy.sh [commit]     default: origin/main
#
#   1. fetch, and check out the commit (detached; tracked files must be clean)
#   2. build the image, tagged jbi:<commit>
#   3. run the migrations (the one-shot migrate service)
#   4. start api and worker on the new image
#   5. health: /health/ready inside the api container, then
#      https://$API_DOMAIN/health/ready through Caddy
#   6. on failure: start the previous image again, check it, and exit 1
#
# Migrations are not rolled back: they are additive (CLAUDE.md), so the
# previous release runs against the newer schema. That is also why a
# rollback starts api and worker without their dependencies: the previous
# build's migrate step would refuse a database with a migration it does not
# know. The commit that ran last is kept in .deploy/current; the five newest
# images are kept for rollbacks. CI runs this over SSH after the tests pass on
# main (.github/workflows/ci.yml).

set -euo pipefail

# git checkout replaces this file while it runs, and bash reads scripts as it
# goes: run from a copy.
if [ -z "${JBI_DEPLOY_COPY:-}" ]; then
  root=$(cd "$(dirname "$0")/.." && pwd)
  copy=$(mktemp)
  cp "$0" "$copy"
  JBI_DEPLOY_COPY=1 JBI_DEPLOY_ROOT="$root" exec bash "$copy" "$@"
fi
trap 'rm -f "$0"' EXIT

cd "$JBI_DEPLOY_ROOT"
STATE="$JBI_DEPLOY_ROOT/.deploy"
mkdir -p "$STATE"
exec 9>"$STATE/lock"
flock -n 9 || { echo "deploy: another deploy is running" >&2; exit 1; }

COMPOSE=(docker compose -f docker-compose.prod.yml --env-file .env.production)
log() { printf '%s deploy: %s\n' "$(date -u +%FT%TZ)" "$*"; }

[ -f .env.production ] || { echo "deploy: .env.production is missing (deploy/VPS_ENV.md)" >&2; exit 1; }
API_DOMAIN=$(sed -n 's/^API_DOMAIN=//p' .env.production | tr -d '"' | tail -1)

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "deploy: tracked files have local changes; refusing to deploy over them" >&2
  git status --short --untracked-files=no >&2
  exit 1
fi

REF=${1:-origin/main}
git fetch --prune --quiet origin
TARGET=$(git rev-parse --verify "$REF^{commit}")
TAG=${TARGET:0:12}
PREVIOUS=$(cat "$STATE/current" 2>/dev/null || true)
PREV_TAG=${PREVIOUS:0:12}
log "deploying $TAG (previous: ${PREV_TAG:-none})"

ready() {
  local i
  # Inside the container first: the api itself, whatever DNS and TLS do.
  for i in $(seq 1 40); do
    if "${COMPOSE[@]}" exec -T api wget -qO- http://127.0.0.1:4000/health/ready >/dev/null 2>&1; then
      break
    fi
    [ "$i" = 40 ] && return 1
    sleep 3
  done
  # Then as Vercel reaches it: through Caddy, over TLS.
  [ -z "$API_DOMAIN" ] && return 0
  for i in $(seq 1 20); do
    curl -fsS --max-time 10 "https://$API_DOMAIN/health/ready" >/dev/null 2>&1 && return 0
    sleep 3
  done
  return 1
}

# Starts api and worker on the image tagged $1, without their dependencies
# (no migrate step), then makes sure the rest of the stack is up.
start() {
  JBI_VERSION=$1 "${COMPOSE[@]}" up -d --no-build --no-deps api worker
  JBI_VERSION=$1 "${COMPOSE[@]}" up -d --no-build --no-deps caddy
}

rollback() {
  log "health check failed for $TAG"
  "${COMPOSE[@]}" logs --tail 80 api >&2 || true
  if [ -z "$PREV_TAG" ] || ! docker image inspect "jbi:$PREV_TAG" >/dev/null 2>&1; then
    log "no previous image to roll back to; leaving $TAG running for inspection"
    exit 1
  fi
  log "rolling back to $PREV_TAG"
  git checkout --quiet --detach "$PREVIOUS"
  start "$PREV_TAG"
  if ready; then
    log "rolled back to $PREV_TAG; it is healthy"
  else
    log "the previous release is not healthy either: see '${COMPOSE[*]} logs api'"
  fi
  exit 1
}

git checkout --quiet --detach "$TARGET"

log "building jbi:$TAG"
JBI_VERSION=$TAG "${COMPOSE[@]}" build api

log "starting the data services"
JBI_VERSION=$TAG "${COMPOSE[@]}" up -d --no-build postgres redis minio
JBI_VERSION=$TAG "${COMPOSE[@]}" up --no-build minio-init >/dev/null

log "migrating"
if ! JBI_VERSION=$TAG "${COMPOSE[@]}" run --rm --no-deps migrate; then
  log "migration failed; the running release is untouched"
  [ -n "$PREVIOUS" ] && git checkout --quiet --detach "$PREVIOUS"
  exit 1
fi

log "starting api and worker on $TAG"
start "$TAG"

ready || rollback

echo "$TARGET" >"$STATE/current"
log "deployed $TAG; healthy"

# Keep the five newest release images (and whatever is running).
docker image ls jbi --format '{{.CreatedAt}}\t{{.Tag}}' | sort -r | awk -F'\t' 'NR > 5 {print $2}' |
  while read -r tag; do
    [ "$tag" = "$TAG" ] || [ "$tag" = "$PREV_TAG" ] || docker image rm "jbi:$tag" >/dev/null 2>&1 || true
  done
