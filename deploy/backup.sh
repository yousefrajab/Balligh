#!/bin/sh
# Daily backup of the database and the report photos.
#
#  1. Dump + archive, kept 14 days on the server (backups/).
#  2. ENCRYPTED when BACKUP_PASSPHRASE is set in .env (AES-256, openssl, PBKDF2 with 600 000 rounds):
#     a stolen backup file reveals nothing — reports, exact locations and accounts stay unreadable.
#  3. COPIED OFF THE SERVER when BACKUP_REMOTE is set (an rclone remote, e.g. "gdrive:balligh-backups";
#     Google Drive gives 15 GB free). If the server is lost, hacked or wiped, the data is not.
#     Only encrypted files ever leave the server; 60 days are kept there.
#
# Run from the folder with docker-compose.yml; schedule with cron, e.g.:
#   15 3 * * *  cd /opt/balligh && ./deploy/backup.sh >> backups/backup.log 2>&1
set -eu
cd "$(dirname "$0")/.."
. ./.env
STAMP=$(date +%Y-%m-%d_%H%M)
mkdir -p backups
umask 077 # backup files readable by their owner only
export BACKUP_PASSPHRASE="${BACKUP_PASSPHRASE:-}"

# Encrypt stdin to the given file when a passphrase is set; plain otherwise.
seal() {
  if [ -n "$BACKUP_PASSPHRASE" ]; then
    openssl enc -aes-256-cbc -salt -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -out "$1.enc"
  else
    cat > "$1"
  fi
}

docker compose exec -T db mariadb-dump -u root -p"$DB_ROOT_PASSWORD" --single-transaction --routines balligh \
  | gzip | seal "backups/db-$STAMP.sql.gz"
docker compose run --rm -T --no-deps --entrypoint tar app -czf - -C /data uploads | seal "backups/uploads-$STAMP.tar.gz"

find backups -name 'db-*' -mtime +14 -delete
find backups -name 'uploads-*' -mtime +14 -delete
echo "$STAMP backup done: $(du -sh backups | cut -f1) in backups/"

if [ -n "${BACKUP_REMOTE:-}" ]; then
  if [ -z "$BACKUP_PASSPHRASE" ]; then
    echo "$STAMP BACKUP_REMOTE is set but BACKUP_PASSPHRASE is not: refusing to send unencrypted data off the server." >&2
    exit 1
  fi
  rclone copy backups "$BACKUP_REMOTE" --include '*.enc' --max-age 25h
  rclone delete "$BACKUP_REMOTE" --min-age 60d --include '*.enc'
  echo "$STAMP copied off the server to $BACKUP_REMOTE"
fi

# Restore (careful: replaces current data). Encrypted files first go through:
#   openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in FILE.enc > FILE
# then:
#   gunzip -c backups/db-XXXX.sql.gz | docker compose exec -T db mariadb -u root -p"$DB_ROOT_PASSWORD" balligh
#   docker compose run --rm -T --no-deps --entrypoint tar app -xzf - -C /data < backups/uploads-XXXX.tar.gz
