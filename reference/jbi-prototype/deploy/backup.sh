#!/bin/sh
# Nightly backup of the database and uploaded files. Keeps 14 days.
# Install: crontab -e  →  30 2 * * * /opt/jbi/deploy/backup.sh >> /var/log/jbi-backup.log 2>&1
set -e
cd "$(dirname "$0")/.."
DEST=${BACKUP_DIR:-/opt/jbi-backups}
STAMP=$(date +%Y-%m-%d_%H%M)
mkdir -p "$DEST"
docker compose exec -T db pg_dump -U jbi -d jbi --format=custom > "$DEST/db_$STAMP.dump"
docker compose run --rm -T --no-deps -v "$DEST":/backup --entrypoint sh api -c "tar czf /backup/uploads_$STAMP.tgz -C /data uploads"
find "$DEST" -type f -mtime +14 -delete
echo "Backup done: $STAMP"
