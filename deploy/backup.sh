#!/bin/sh
# Daily backup of the database and the report photos, kept 14 days.
# Run from the folder with docker-compose.yml; schedule with cron, e.g.:
#   15 3 * * *  cd /opt/balligh && ./deploy/backup.sh >> backups/backup.log 2>&1
set -eu
cd "$(dirname "$0")/.."
. ./.env
STAMP=$(date +%Y-%m-%d_%H%M)
mkdir -p backups

docker compose exec -T db mariadb-dump -u root -p"$DB_ROOT_PASSWORD" --single-transaction --routines balligh \
  | gzip > "backups/db-$STAMP.sql.gz"
docker compose run --rm -T --no-deps --entrypoint tar app -czf - -C /data uploads > "backups/uploads-$STAMP.tar.gz"

find backups -name 'db-*.sql.gz' -mtime +14 -delete
find backups -name 'uploads-*.tar.gz' -mtime +14 -delete
echo "$STAMP backup done: $(du -sh backups | cut -f1) in backups/"

# Restore (careful: replaces current data):
#   gunzip -c backups/db-XXXX.sql.gz | docker compose exec -T db mariadb -u root -p"$DB_ROOT_PASSWORD" balligh
#   docker compose run --rm -T --no-deps --entrypoint tar app -xzf - -C /data < backups/uploads-XXXX.tar.gz
