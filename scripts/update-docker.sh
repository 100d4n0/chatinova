#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

host_os="$(uname -s 2>/dev/null || true)"
is_windows_host=false
case "$host_os" in
  MINGW*|MSYS*|CYGWIN*) is_windows_host=true ;;
esac
if [[ "${OS:-}" == "Windows_NT" || -n "${MSYSTEM:-}" || "${OSTYPE:-}" == msys* || "${OSTYPE:-}" == cygwin* ]]; then
  is_windows_host=true
fi
if command -v cmd.exe >/dev/null 2>&1 || command -v powershell.exe >/dev/null 2>&1; then
  is_windows_host=true
fi
if [[ -n "${DOCKER_CLI_EXE:-}" ]]; then
  docker() { "$DOCKER_CLI_EXE" "$@"; }
fi

if [[ "$is_windows_host" != true && "$EUID" -ne 0 ]]; then
  echo "Execute com sudo: sudo bash scripts/update-docker.sh" >&2
  exit 1
fi

for command in docker git openssl; do
  command -v "$command" >/dev/null 2>&1 || { echo "Comando obrigatório não encontrado: $command" >&2; exit 1; }
done
if [[ "$is_windows_host" != true ]]; then
  command -v python3 >/dev/null 2>&1 || { echo "Comando obrigatório não encontrado: python3" >&2; exit 1; }
fi
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 não encontrado." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "O daemon Docker não está disponível." >&2; exit 1; }

configure_docker_networking() {
  local daemon_json=/etc/docker/daemon.json
  local backup_json=/etc/docker/daemon.json.chatinova.backup
  local before after
  mkdir -p /etc/docker
  before="$(cat "$daemon_json" 2>/dev/null || true)"
  if [[ -f "$daemon_json" && ! -f "$backup_json" ]]; then
    cp -p "$daemon_json" "$backup_json"
  fi
  python3 - "$daemon_json" <<'PY'
import json
import sys
from pathlib import Path

path = Path(sys.argv[1])
try:
    data = json.loads(path.read_text()) if path.exists() else {}
except json.JSONDecodeError as exc:
    raise SystemExit(f"/etc/docker/daemon.json inválido: {exc}")
if not isinstance(data, dict):
    raise SystemExit("/etc/docker/daemon.json precisa conter um objeto JSON")
data["userland-proxy"] = False
path.write_text(json.dumps(data, indent=2) + "\n")
PY
  after="$(cat "$daemon_json")"
  if [[ "$before" != "$after" ]]; then
    echo "Configurando Docker para o intervalo UDP do LiveKit (userland-proxy=false)."
    systemctl restart docker
    docker info >/dev/null 2>&1 || { echo "Docker não voltou após a alteração de daemon.json." >&2; exit 1; }
  fi
}

if [[ "${CHATINOVA_IN_CONTAINER:-0}" == "1" ]]; then
  echo "Agente Docker detectado; configuração do daemon do host será ignorada."
elif [[ "$is_windows_host" != true ]]; then
  configure_docker_networking
else
  echo "Docker Desktop/Windows detectado; ignorando configuração Linux de daemon.json."
fi

[[ -f .env ]] || { echo "Arquivo .env não encontrado. Execute setup-docker.sh primeiro." >&2; exit 1; }
[[ -f deploy/livekit.yaml ]] || { echo "deploy/livekit.yaml não encontrado. Execute setup-docker.sh primeiro." >&2; exit 1; }

set -a
# shellcheck disable=SC1091
. ./.env
set +a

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

git fetch origin --prune --tags

# Deploy by release tag, not by whatever is on main. A compromised or broken
# commit can no longer reach production as root on the next scheduled run.
target_ref="${NEXO_UPDATE_REF:-$(git tag --sort=-v:refname | head -n 1)}"
if [[ -z "$target_ref" ]]; then
  target_ref="origin/main"
  echo "Nenhuma tag de release encontrada; atualizando para origin/main (configure NEXO_UPDATE_REF para fixar uma versão)." >&2
fi
if [[ "${REQUIRE_SIGNED_TAGS:-0}" == "1" ]]; then
  git tag -v "$target_ref" >/dev/null 2>&1 || {
    echo "A tag $target_ref não tem assinatura válida (REQUIRE_SIGNED_TAGS=1)." >&2
    exit 1
  }
fi
previous_ref="$(git rev-parse HEAD)"
git checkout --force "$target_ref"
echo "Código atualizado para $target_ref (anterior: $previous_ref)."
set_env_value() {
  local name="$1" value="$2"
  if grep -q "^${name}=" .env; then
    sed -i "s|^${name}=.*|${name}=${value}|" .env
  else
    printf '%s=%s\n' "$name" "$value" >> .env
  fi
}
set_env_value APP_VERSION "$target_ref"
set_env_value LATEST_UPDATE_TAG "$target_ref"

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
append_env_if_missing LIVEKIT_UDP_MUX_PORT 7882
append_env_if_missing CADDY_APP_ADDRESS "${APP_DOMAIN:-}"
append_env_if_missing CADDY_LIVEKIT_ADDRESS "${LIVEKIT_DOMAIN:-}"
append_env_if_missing LIVEKIT_URL "wss://${LIVEKIT_DOMAIN:-}"
append_env_if_missing LIVEKIT_SIGNALING_BIND 127.0.0.1
append_env_if_missing SESSION_SECRET "$(openssl rand -hex 32)"
append_env_if_missing APP_VERSION "1.0.2"
append_env_if_missing LATEST_UPDATE_TAG "atualiza-v0.8.76"
if grep -q '^APP_VERSION=unknown$' .env; then
  sed -i 's/^APP_VERSION=unknown$/APP_VERSION=1.0.2/' .env
fi
append_env_if_missing COOKIE_SAME_SITE lax
append_env_if_missing LIVEKIT_UDP_PORT_START 50000
append_env_if_missing LIVEKIT_UDP_PORT_END 50009
if grep -q '^LIVEKIT_UDP_PORT_END=\(51000\|60000\)$' .env; then
  sed -i 's/^LIVEKIT_UDP_PORT_END=\(51000\|60000\)$/LIVEKIT_UDP_PORT_END=50009/' .env
fi
if grep -q '^  port_range_end: 60000$' deploy/livekit.yaml; then
  sed -i 's/^  port_range_end: 60000$/  port_range_end: 50009/' deploy/livekit.yaml
  echo "Intervalo UDP do LiveKit ajustado para 50000-50009 para evitar demora no Docker."
elif grep -q '^  port_range_end: 51000$' deploy/livekit.yaml; then
  sed -i 's/^  port_range_end: 51000$/  port_range_end: 50009/' deploy/livekit.yaml
  echo "Intervalo UDP do LiveKit ajustado para 50000-50009 para evitar demora no Docker."
fi
if ! grep -q '^  udp_port:' deploy/livekit.yaml; then
  sed -i "/^  tcp_port: 7881$/a\\  udp_port: ${LIVEKIT_UDP_MUX_PORT}" deploy/livekit.yaml
  echo "LiveKit configurado para usar UDP multiplexado na porta ${LIVEKIT_UDP_MUX_PORT}."
fi
chmod 600 .env deploy/livekit.yaml

docker compose config --quiet
docker compose pull
# O update-agent permanece ativo para enviar o callback final do job. A imagem
# dele é atualizada no próximo `docker compose up --build -d` normal da stack.
compose_services=(minio mysql redis livekit app caddy)
docker compose build "${compose_services[@]}"
docker compose up -d "${compose_services[@]}"

# Wait for the app healthcheck; roll back automatically when the new version
# does not come up (migration errors, bad build, misconfiguration).
healthy=0
for _ in $(seq 1 36); do
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 5
done

if [[ "$healthy" -ne 1 ]]; then
  echo "A nova versão não respondeu ao healthcheck. Revertendo para $previous_ref." >&2
  docker compose logs --tail=80 app >&2 || true
  git checkout --force "$previous_ref"
  docker compose up --build -d || true
  exit 1
fi

docker compose ps

cat <<'EOF'

Atualização concluída sem remover volumes.
Verifique os logs com:
    sudo docker compose logs --tail=100 app minio caddy livekit

Não use "docker compose down -v": isso apagaria os dados do banco, storage e certificados.
EOF
