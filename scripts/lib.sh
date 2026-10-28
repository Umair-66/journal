# Shared helpers for backup.sh, restore.sh and restore-drill.sh. Sourced, not run.

log() { printf '[%s] %s\n' "$(date -u +%H:%M:%S)" "$*" >&2; }
die() { log "error: $*"; exit 1; }

# Values already in the environment win over .env.
load_env() {
  local root
  root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  if [ -f "$root/.env" ]; then
    while IFS='=' read -r key value; do
      case "$key" in '' | \#*) continue ;; esac
      if [ -z "${!key:-}" ]; then export "$key=$value"; fi
    done < "$root/.env"
  fi
}

require() {
  local missing=()
  for v in "$@"; do [ -n "${!v:-}" ] || missing+=("$v"); done
  [ ${#missing[@]} -eq 0 ] || die "missing: ${missing[*]}"
}

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

# A host path as Docker on this OS wants it (Git Bash on Windows needs C:/…).
docker_path() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

PG_IMAGE="${PG_IMAGE:-postgres:15-alpine}"
MC_IMAGE="${MC_IMAGE:-pgsty/mc:RELEASE.2026-09-16T00-00-00Z}"

in_docker() { [ "${TOOLS_IN_DOCKER:-0}" = "1" ]; }

pg_tool() {
  local tool="$1"; shift
  if in_docker; then
    require DOCKER_NETWORK
    MSYS_NO_PATHCONV=1 docker run --rm -i --network "$DOCKER_NETWORK" "$PG_IMAGE" "$tool" "$@"
  else
    "$tool" "$@"
  fi
}
run_pg_dump() { pg_tool pg_dump "$@"; }
run_psql() { pg_tool psql "$@"; }

# mc with the alias "src" pointing at S3_ENDPOINT. Local paths are mounted.
mc_env() {
  local scheme="${S3_ENDPOINT%%://*}" rest="${S3_ENDPOINT#*://}"
  printf 'MC_HOST_src=%s://%s:%s@%s' "$scheme" "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY" "$rest"
}

# mirror FROM TO, where either side may be a local directory.
run_mc_mirror() {
  local from="$1" to="$2"
  if in_docker; then
    require DOCKER_NETWORK
    local mounts=() f="$from" t="$to"
    if [ -d "$from" ]; then mounts+=(-v "$(docker_path "$from"):/data/from"); f=/data/from; fi
    if [ -d "$to" ]; then mounts+=(-v "$(docker_path "$to"):/data/to"); t=/data/to; fi
    MSYS_NO_PATHCONV=1 docker run --rm --network "$DOCKER_NETWORK" -e "$(mc_env)" "${mounts[@]}" "$MC_IMAGE" mirror --quiet --overwrite "$f" "$t" >/dev/null
  else
    env "$(mc_env)" mc mirror --quiet --overwrite "$from" "$to" >/dev/null
  fi
}

run_mc() {
  if in_docker; then
    MSYS_NO_PATHCONV=1 docker run --rm --network "$DOCKER_NETWORK" -e "$(mc_env)" "$MC_IMAGE" "$@"
  else
    env "$(mc_env)" mc "$@"
  fi
}
