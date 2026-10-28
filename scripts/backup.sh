#!/usr/bin/env bash
# Backs up the journal: a pg_dump of the database and a copy of both buckets,
# into one timestamped directory under BACKUP_DIR, with a manifest.
#
#   scripts/backup.sh                 # uses the environment (or .env)
#
# Needs: DATABASE_URL, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY,
# S3_BUCKET_PRIVATE, S3_BUCKET_PUBLIC. Optional: BACKUP_DIR (default
# ./backups), BACKUP_KEEP (how many to keep, default 14).
#
# Tools: pg_dump and mc on the PATH, or TOOLS_IN_DOCKER=1 to run them in
# containers (postgres:15-alpine, pgsty/mc) on DOCKER_NETWORK; then
# DATABASE_URL and S3_ENDPOINT must be the addresses as seen from that
# network (e.g. postgres:5432, http://minio:9000).
#
# This makes the local copy. Copying it off the server (rsync, rclone) is the
# second half of the nightly job; see deploy/README.md.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/lib.sh
source "$here/lib.sh"

load_env
require DATABASE_URL S3_ENDPOINT S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY S3_BUCKET_PRIVATE S3_BUCKET_PUBLIC

BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_KEEP="${BACKUP_KEEP:-14}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$BACKUP_DIR/agriome-$stamp"
mkdir -p "$out/buckets"
out="$(cd "$out" && pwd)"

log "database → $out/db.dump"
run_pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL" > "$out/db.dump"

# Stored by role, not name, so a restore can target differently named buckets.
for role in private public; do
  if [ "$role" = private ]; then bucket="$S3_BUCKET_PRIVATE"; else bucket="$S3_BUCKET_PUBLIC"; fi
  log "bucket $bucket → $out/buckets/$role"
  mkdir -p "$out/buckets/$role"
  run_mc_mirror "src/$bucket" "$out/buckets/$role"
done

{
  echo "created_utc=$stamp"
  echo "db_sha256=$(sha256 "$out/db.dump")"
  for role in private public; do
    echo "objects_$role=$(find "$out/buckets/$role" -type f | wc -l | tr -d ' ')"
  done
} > "$out/manifest.txt"
cat "$out/manifest.txt"

# Keep the newest BACKUP_KEEP backups.
ls -1d "$BACKUP_DIR"/agriome-* 2>/dev/null | sort | head -n -"$BACKUP_KEEP" | while read -r old; do
  log "removing old backup $old"
  rm -rf "$old"
done

log "done: $out"
