#!/bin/sh
# Restore from backup files:  ./deploy/restore.sh /opt/jbi-backups/db_X.dump /opt/jbi-backups/uploads_X.tgz
set -e
cd "$(dirname "$0")/.."
[ -f "$1" ] || { echo "Usage: $0 db.dump [uploads.tgz]"; exit 1; }
docker compose exec -T db pg_restore -U jbi -d jbi --clean --if-exists < "$1"
if [ -n "$2" ]; then
  docker compose run --rm -T --no-deps -v "$(dirname "$2")":/backup --entrypoint sh api -c "tar xzf /backup/$(basename "$2") -C /data"
fi
echo "Restore complete. Restart: docker compose restart api web"
