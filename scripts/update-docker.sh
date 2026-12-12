#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ "$EUID" -ne 0 ]]; then
  echo "Execute com sudo: sudo bash scripts/update-docker.sh" >&2
  exit 1
fi

for command in docker git openssl; do
  command -v "$command" >/dev/null 2>&1 || { echo "Comando obrigatório não encontrado: $command" >&2; exit 1; }
done
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 não encontrado." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "O daemon Docker não está disponível." >&2; exit 1; }

[[ -f .env ]] || { echo "Arquivo .env não encontrado. Execute setup-docker.sh primeiro." >&2; exit 1; }
[[ -f deploy/livekit.yaml ]] || { echo "deploy/livekit.yaml não encontrado. Execute setup-docker.sh primeiro." >&2; exit 1; }

backup_dir="backups/$(date +%Y%m%d-%H%M%S)"
umask 077
mkdir -p "$backup_dir"
cp -p .env deploy/livekit.yaml "$backup_dir/"
echo "Backup da configuração salvo em $backup_dir"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Existem alterações locais no código. Faça commit ou stash antes de atualizar:" >&2
  git status --short >&2
  exit 1
fi

git fetch origin --prune
git pull --ff-only origin main

# Complete older installations without replacing existing secrets.
append_env_if_missing() {
  local name="$1" value="$2"
  if ! grep -q "^${name}=" .env; then
    printf '%s=%s\n' "$name" "$value" >> .env
  fi
}
append_env_if_missing S3_BUCKET nexochat-files
append_env_if_missing S3_REGION us-east-1
append_env_if_missing MINIO_ROOT_USER "nxroot$(openssl rand -hex 8)"
append_env_if_missing MINIO_ROOT_PASSWORD "$(openssl rand -hex 32)"
append_env_if_missing S3_ACCESS_KEY_ID "nxapp$(openssl rand -hex 10)"
append_env_if_missing S3_SECRET_ACCESS_KEY "$(openssl rand -hex 32)"
append_env_if_missing OBJECT_STORE_IMAGE "pgsty/minio:latest"
append_env_if_missing OBJECT_STORE_CLI_IMAGE "pgsty/mc:latest"
chmod 600 .env deploy/livekit.yaml

docker compose config --quiet
docker compose pull
docker compose up --build -d
docker compose ps

cat <<'EOF'

Atualização concluída sem remover volumes.
Verifique os logs com:
  sudo docker compose logs --tail=100 app minio minio-init caddy livekit

Não use "docker compose down -v": isso apagaria os dados do banco, storage e certificados.
EOF
