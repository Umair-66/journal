#!/usr/bin/env bash
# Restores a backup made by backup.sh: the database into an EMPTY database,
# then both buckets.
#
#   scripts/restore.sh backups/agriome-20261028T020000Z
#
# DATABASE_URL names the target database, which must exist and be empty —
# restore never overwrites a live journal. S3_* name the target storage.
# Tools as in backup.sh (TOOLS_IN_DOCKER=1 + DOCKER_NETWORK, or on the PATH).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/lib.sh
source "$here/lib.sh"

[ $# -eq 1 ] || die "usage: $0 <backup directory>"
src="$(cd "$1" && pwd)"
[ -f "$src/db.dump" ] && [ -f "$src/manifest.txt" ] || die "$src is not a backup (no db.dump or manifest.txt)"

load_env
require DATABASE_URL S3_ENDPOINT S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY S3_BUCKET_PRIVATE S3_BUCKET_PUBLIC

expected="$(grep '^db_sha256=' "$src/manifest.txt" | cut -d= -f2)"
[ "$(sha256 "$src/db.dump")" = "$expected" ] || die "db.dump does not match its manifest checksum"

tables="$(run_psql "$DATABASE_URL" -Atc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
[ "$tables" = "0" ] || die "the target database is not empty ($tables tables); restore only into a fresh database"

log "database ← $src/db.dump"
pg_tool pg_restore --no-owner --no-acl --exit-on-error --dbname="$DATABASE_URL" < "$src/db.dump"

for role in private public; do
  if [ "$role" = private ]; then bucket="$S3_BUCKET_PRIVATE"; else bucket="$S3_BUCKET_PUBLIC"; fi
  log "bucket $bucket ← $src/buckets/$role"
  run_mc mb --ignore-existing "src/$bucket" >/dev/null
  run_mc_mirror "$src/buckets/$role" "src/$bucket"
done
run_mc anonymous set none "src/$S3_BUCKET_PRIVATE" >/dev/null
run_mc anonymous set download "src/$S3_BUCKET_PUBLIC" >/dev/null

log "done; run 'pnpm db:migrate' to apply any migrations newer than the backup"
