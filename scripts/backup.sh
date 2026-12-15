#!/usr/bin/env bash
# Daily backup of MySQL and the object store (attachments + avatars).
#
# Usage:
#   sudo bash scripts/backup.sh              # run once
#   sudo bash scripts/backup.sh --install-timer   # daily at 03:15 via systemd
#
# Restore (MySQL):
#   gunzip -c /var/backups/chatinova/mysql-<stamp>.sql.gz | \
#     docker compose exec -T mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
# Restore (objects):
#   tar -xzf /var/backups/chatinova/objects-<stamp>.tar.gz -C /var/backups/chatinova/objects-<stamp>
#   then mirror the folder back with `mc mirror` (see the log line printed below).
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ "${1:-}" == "--install-timer" ]]; then
  [[ "$EUID" -eq 0 ]] || { echo "Execute com sudo para instalar o timer." >&2; exit 1; }
  cat > /etc/systemd/system/chatinova-backup.service <<EOF
[Unit]
Description=Backup do Nexo Chat (MySQL + objetos)
After=docker.service

[Service]
Type=oneshot
WorkingDirectory=${ROOT_DIR}
ExecStart=/usr/bin/env bash ${ROOT_DIR}/scripts/backup.sh
Nice=10
IOSchedulingClass=idle
EOF
  cat > /etc/systemd/system/chatinova-backup.timer <<'EOF'
[Unit]
Description=Backup diário do Nexo Chat

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true
RandomizedDelaySec=600

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now chatinova-backup.timer
  echo "Timer instalado: systemctl status chatinova-backup.timer"
  exit 0
fi

[[ -f .env ]] || { echo "Arquivo .env não encontrado." >&2; exit 1; }
set -a
# shellcheck disable=SC1091
. ./.env
set +a

BACKUP_DIR="${BACKUP_DIR:-/var/backups/chatinova}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
STAMP="$(date +%Y%m%d-%H%M%S)"
umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

echo "[$(date -Is)] Iniciando backup em $BACKUP_DIR"

docker compose ps --status running --services | grep -qx mysql || {
  echo "O serviço mysql não está em execução." >&2
  exit 1
}

echo "Dump do MySQL..."
docker compose exec -T mysql sh -c \
  'exec mysqldump --single-transaction --quick --routines --events -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' \
  | gzip -9 > "$BACKUP_DIR/mysql-$STAMP.sql.gz"

network="$(docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}' "$(docker compose ps -q minio)" | awk '{print $1}')"
if [[ -n "$network" ]]; then
  echo "Espelhando objetos do bucket..."
  objects_dir="$BACKUP_DIR/objects-$STAMP"
  mkdir -p "$objects_dir"
  docker run --rm \
    --network "$network" \
    -v "$objects_dir:/backup" \
    -e MINIO_ROOT_USER -e MINIO_ROOT_PASSWORD -e S3_BUCKET \
    --entrypoint /bin/sh \
    "${OBJECT_STORE_CLI_IMAGE:-pgsty/mc:latest}" -c \
    'mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc mirror --overwrite local/"$S3_BUCKET" /backup'
  tar -czf "$BACKUP_DIR/objects-$STAMP.tar.gz" -C "$BACKUP_DIR" "objects-$STAMP"
  rm -rf "$objects_dir"
else
  echo "Não foi possível descobrir a rede do MinIO; objetos não foram copiados." >&2
fi

( cd "$BACKUP_DIR" && sha256sum "mysql-$STAMP.sql.gz" > "mysql-$STAMP.sql.gz.sha256" )

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'mysql-*.sql.gz' -o -name 'objects-*.tar.gz' -o -name '*.sha256' \) \
  -mtime "+$RETENTION_DAYS" -print -delete

echo "[$(date -Is)] Backup concluído: mysql-$STAMP.sql.gz$([[ -f "$BACKUP_DIR/objects-$STAMP.tar.gz" ]] && echo " objects-$STAMP.tar.gz")"
echo "Teste o restore periodicamente; um backup nunca verificado não conta como backup."
