#!/usr/bin/env bash
# The restore drill (DELIVERY_PLAN 5): back up the journal, restore it into a
# fresh database and fresh buckets, and prove the copy is complete — every
# table has the same row count and every object came back. Run in CI, and
# quarterly onto a fresh VPS (Phase 8).
#
# Uses the same variables as backup.sh. The copy goes to DRILL_DATABASE
# (default <db>_restore_drill on the same server, dropped and recreated) and
# to buckets named <bucket>-drill. The live database and buckets are only read.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/lib.sh
source "$here/lib.sh"

load_env
require DATABASE_URL S3_BUCKET_PRIVATE S3_BUCKET_PUBLIC

export BACKUP_DIR="${BACKUP_DIR:-$(mktemp -d)}"
"$here/backup.sh"
backup="$(ls -1d "$BACKUP_DIR"/agriome-* | sort | tail -n 1)"

source_url="$DATABASE_URL"
base="${source_url%/*}"
name="${source_url##*/}"; name="${name%%\?*}"
drill_db="${DRILL_DATABASE:-${name}_restore_drill}"
case "$drill_db" in *_restore_drill) ;; *) die "DRILL_DATABASE must end in _restore_drill";; esac

log "fresh database $drill_db"
run_psql "$source_url" -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $drill_db" -c "CREATE DATABASE $drill_db"

DATABASE_URL="$base/$drill_db" S3_BUCKET_PRIVATE="$S3_BUCKET_PRIVATE-drill" S3_BUCKET_PUBLIC="$S3_BUCKET_PUBLIC-drill" \
  "$here/restore.sh" "$backup"

counts() {
  run_psql "$1" -Atc "SELECT string_agg(format('%s=%s', c.relname,
      (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I', c.relname), false, true, '')))[1]::text), ' ' ORDER BY c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'"
}
live="$(counts "$source_url")"
copy="$(counts "$base/$drill_db")"
[ "$live" = "$copy" ] || { log "live: $live"; log "copy: $copy"; die "row counts differ"; }
log "row counts match: $(echo "$live" | wc -w | tr -d ' ') tables"

objects() { run_mc ls --recursive "src/$1" | wc -l | tr -d ' '; }
for pair in "$S3_BUCKET_PRIVATE:$S3_BUCKET_PRIVATE-drill" "$S3_BUCKET_PUBLIC:$S3_BUCKET_PUBLIC-drill"; do
  a="$(objects "${pair%%:*}")"; b="$(objects "${pair##*:}")"
  [ "$a" = "$b" ] || die "${pair%%:*}: $a objects live, $b restored"
  log "${pair%%:*}: $a objects restored"
done

# The audit log's append-only trigger came back with the data.
triggers="$(run_psql "$base/$drill_db" -Atc "SELECT count(*) FROM pg_trigger WHERE tgrelid = 'audit_events'::regclass AND NOT tgisinternal")"
[ "$triggers" != "0" ] || die "audit_events has no trigger in the restored copy"
log "audit_events append-only trigger present"

log "restore drill passed ($backup)"
