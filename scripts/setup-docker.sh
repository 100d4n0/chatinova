#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DOMAIN=""
LIVEKIT_DOMAIN=""
LOCAL_HTTP=false
DIRECT_LIVEKIT=false
LOCAL_HTTP=false

usage() {
  cat <<'EOF'
Uso:
  sudo bash scripts/setup-docker.sh --app-domain chat.exemplo.com --livekit-domain rtc.exemplo.com [--local-http] [--direct-livekit]

Cria .env e deploy/livekit.yaml (segredos locais, não versionados) e inicia a stack.
EOF
}

while (($#)); do
  case "$1" in
    --app-domain)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      APP_DOMAIN="$2"; shift 2 ;;
    --livekit-domain)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      LIVEKIT_DOMAIN="$2"; shift 2 ;;
    --local-http)
      LOCAL_HTTP=true; shift ;;
    --direct-livekit)
      DIRECT_LIVEKIT=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Argumento desconhecido: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ "$EUID" -ne 0 ]]; then
  echo "Execute com sudo para criar os segredos locais e administrar Docker." >&2
  exit 1
fi

valid_domain() {
  local domain="$1"
  [[ "$domain" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] && [[ "$domain" == *.* ]] && [[ "$domain" != *..* ]]
}

if ! valid_domain "$APP_DOMAIN" || ! valid_domain "$LIVEKIT_DOMAIN"; then
  echo "Informe dois nomes DNS válidos, por exemplo chat.exemplo.com e rtc.exemplo.com." >&2
  exit 2
fi
if [[ "$APP_DOMAIN" == "$LIVEKIT_DOMAIN" && "$DIRECT_LIVEKIT" != true ]]; then
  echo "O domínio do chat e o domínio do LiveKit devem ser diferentes." >&2
  exit 2
fi

CADDY_APP_ADDRESS="$APP_DOMAIN"
CADDY_LIVEKIT_ADDRESS="$LIVEKIT_DOMAIN"
LIVEKIT_URL="wss://${LIVEKIT_DOMAIN}"
LIVEKIT_SIGNALING_BIND="127.0.0.1"
if [[ "$LOCAL_HTTP" == true ]]; then
  CADDY_APP_ADDRESS="http://${APP_DOMAIN}"
  CADDY_LIVEKIT_ADDRESS="http://${LIVEKIT_DOMAIN}"
  LIVEKIT_URL="ws://${LIVEKIT_DOMAIN}"
fi
if [[ "$DIRECT_LIVEKIT" == true ]]; then
  LIVEKIT_URL="ws://${LIVEKIT_DOMAIN}:7880"
  LIVEKIT_SIGNALING_BIND="0.0.0.0"
fi

write_caddyfile() {
  if [[ -f deploy/Caddyfile && ! -f deploy/Caddyfile.chatinova.backup ]]; then
    cp -p deploy/Caddyfile deploy/Caddyfile.chatinova.backup
  fi
  if [[ "$DIRECT_LIVEKIT" == true ]]; then
    cat > deploy/Caddyfile <<'EOF'
{$CADDY_APP_ADDRESS} {
  encode zstd gzip
  handle /{$S3_BUCKET} /{$S3_BUCKET}/* {
    reverse_proxy minio:9000
  }
  handle {
    reverse_proxy app:3000 {
      header_up X-Forwarded-For {remote_host}
    }
  }
}
EOF
  else
    cat > deploy/Caddyfile <<'EOF'
{$CADDY_APP_ADDRESS} {
  encode zstd gzip
  handle /{$S3_BUCKET} /{$S3_BUCKET}/* {
    reverse_proxy minio:9000
  }
  handle {
    reverse_proxy app:3000 {
      header_up X-Forwarded-For {remote_host}
    }
  }
}

{$CADDY_LIVEKIT_ADDRESS} {
  reverse_proxy livekit:7880
}
EOF
  fi
}

for command in docker openssl python3; do
  command -v "$command" >/dev/null 2>&1 || { echo "Comando obrigatório não encontrado: $command" >&2; exit 1; }
done
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 não encontrado. Instale o plugin oficial docker-compose-plugin." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "O daemon Docker não está disponível. Inicie o serviço Docker e tente novamente." >&2; exit 1; }

# LiveKit publishes a large UDP range. Disable Docker's legacy per-port
# userland proxy, which can time out while creating thousands of UDP mappings.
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

configure_docker_networking

cd "$ROOT_DIR"
mkdir -p deploy
if [[ -e .env || -e deploy/livekit.yaml ]]; then
  if [[ -f .env && -f deploy/livekit.yaml ]]; then
    umask 077
    append_env_if_missing() {
      local name="$1" value="$2"
      if ! grep -q "^${name}=" .env; then printf '%s=%s\n' "$name" "$value" >> .env; fi
    }
    ensure_env_secret() {
      local name="$1" existing generated
      existing="$(grep -m1 "^${name}=" .env | cut -d= -f2- || true)"
      if ((${#existing} < 32)); then
        generated="$(openssl rand -hex 32)"
        if grep -q "^${name}=" .env; then
          sed -i "s|^${name}=.*|${name}=${generated}|" .env
        else
          printf '%s=%s\n' "$name" "$generated" >> .env
        fi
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
    append_env_if_missing LIVEKIT_UDP_MUX_PORT 7882
    append_env_if_missing CADDY_APP_ADDRESS "$CADDY_APP_ADDRESS"
    append_env_if_missing CADDY_LIVEKIT_ADDRESS "$CADDY_LIVEKIT_ADDRESS"
    append_env_if_missing LIVEKIT_URL "$LIVEKIT_URL"
    append_env_if_missing LIVEKIT_SIGNALING_BIND "$LIVEKIT_SIGNALING_BIND"
    append_env_if_missing SMS_GATEWAY_URL ""
    append_env_if_missing SMS_GATEWAY_API_KEY ""
    append_env_if_missing BOOTSTRAP_ADMIN_PHONE ""
    sed -i "s|^APP_DOMAIN=.*|APP_DOMAIN=${APP_DOMAIN}|; s|^LIVEKIT_DOMAIN=.*|LIVEKIT_DOMAIN=${LIVEKIT_DOMAIN}|; s|^CADDY_APP_ADDRESS=.*|CADDY_APP_ADDRESS=${CADDY_APP_ADDRESS}|; s|^CADDY_LIVEKIT_ADDRESS=.*|CADDY_LIVEKIT_ADDRESS=${CADDY_LIVEKIT_ADDRESS}|; s|^LIVEKIT_URL=.*|LIVEKIT_URL=${LIVEKIT_URL}|; s|^LIVEKIT_SIGNALING_BIND=.*|LIVEKIT_SIGNALING_BIND=${LIVEKIT_SIGNALING_BIND}|" .env
    ensure_env_secret SESSION_SECRET
    ensure_env_secret OTP_CODE_SECRET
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
    write_caddyfile
    chmod 600 .env deploy/livekit.yaml
    echo "Configuração local preservada; valores ausentes foram gerados localmente. Baixando imagens e subindo a stack."
    docker compose config --quiet
    docker compose pull
    docker compose up --build -d
    docker compose ps
    exit 0
  fi
  echo "Há uma configuração parcial (.env ou deploy/livekit.yaml). Nada foi sobrescrito; revise os arquivos antes de continuar." >&2
  exit 1
fi

MYSQL_DATABASE="nexochat"
MYSQL_USER="nexochat"
S3_BUCKET="nexochat-files"
S3_REGION="us-east-1"
MYSQL_PASSWORD="$(openssl rand -hex 24)"
MYSQL_ROOT_PASSWORD="$(openssl rand -hex 32)"
REDIS_PASSWORD="$(openssl rand -hex 32)"
LIVEKIT_API_KEY="NX$(openssl rand -hex 12)"
LIVEKIT_API_SECRET="$(openssl rand -hex 32)"
MINIO_ROOT_USER="nxroot$(openssl rand -hex 8)"
MINIO_ROOT_PASSWORD="$(openssl rand -hex 32)"
S3_ACCESS_KEY_ID="nxapp$(openssl rand -hex 10)"
S3_SECRET_ACCESS_KEY="$(openssl rand -hex 32)"
OBJECT_STORE_IMAGE="pgsty/minio:latest"
OBJECT_STORE_CLI_IMAGE="pgsty/mc:latest"
LIVEKIT_UDP_PORT_START="50000"
LIVEKIT_UDP_PORT_END="50009"
LIVEKIT_UDP_MUX_PORT="7882"
CADDY_APP_ADDRESS="${CADDY_APP_ADDRESS}"
CADDY_LIVEKIT_ADDRESS="${CADDY_LIVEKIT_ADDRESS}"
LIVEKIT_URL="${LIVEKIT_URL}"
LIVEKIT_SIGNALING_BIND="${LIVEKIT_SIGNALING_BIND}"
# Signs short-lived attachment tokens; rotating it only invalidates open links.
SESSION_SECRET="$(openssl rand -hex 32)"
OTP_CODE_SECRET="$(openssl rand -hex 32)"

umask 077
cat > .env <<EOF
APP_DOMAIN=${APP_DOMAIN}
LIVEKIT_DOMAIN=${LIVEKIT_DOMAIN}
CADDY_APP_ADDRESS=${CADDY_APP_ADDRESS}
CADDY_LIVEKIT_ADDRESS=${CADDY_LIVEKIT_ADDRESS}
LIVEKIT_URL=${LIVEKIT_URL}
LIVEKIT_SIGNALING_BIND=${LIVEKIT_SIGNALING_BIND}
SESSION_SECRET=${SESSION_SECRET}
# SameSite do cookie de sessão: use "none" apenas em previews incorporados cross-site.
COOKIE_SAME_SITE=lax
# Telefone E.164 opcional para indicar o admin de bootstrap.
BOOTSTRAP_ADMIN_PHONE=
MYSQL_DATABASE=${MYSQL_DATABASE}
MYSQL_USER=${MYSQL_USER}
MYSQL_PASSWORD=${MYSQL_PASSWORD}
MYSQL_ROOT_PASSWORD=${MYSQL_ROOT_PASSWORD}
REDIS_PASSWORD=${REDIS_PASSWORD}
LIVEKIT_API_KEY=${LIVEKIT_API_KEY}
LIVEKIT_API_SECRET=${LIVEKIT_API_SECRET}
# S3/MinIO local para anexos e avatares.
S3_BUCKET=${S3_BUCKET}
S3_REGION=${S3_REGION}
MINIO_ROOT_USER=${MINIO_ROOT_USER}
MINIO_ROOT_PASSWORD=${MINIO_ROOT_PASSWORD}
S3_ACCESS_KEY_ID=${S3_ACCESS_KEY_ID}
S3_SECRET_ACCESS_KEY=${S3_SECRET_ACCESS_KEY}
OBJECT_STORE_IMAGE=${OBJECT_STORE_IMAGE}
OBJECT_STORE_CLI_IMAGE=${OBJECT_STORE_CLI_IMAGE}
LIVEKIT_UDP_MUX_PORT=${LIVEKIT_UDP_MUX_PORT}
LIVEKIT_UDP_PORT_START=${LIVEKIT_UDP_PORT_START}
LIVEKIT_UDP_PORT_END=${LIVEKIT_UDP_PORT_END}
# Opcionais: habilitam recursos de IA que ainda usam os serviços Manus.
MANUS_API_URL=
MANUS_API_KEY=
# Configure somente o gateway próprio e mantenha a chave apenas neste arquivo local.
SMS_GATEWAY_URL=
SMS_GATEWAY_API_KEY=
OTP_CODE_SECRET=${OTP_CODE_SECRET}
EOF

cat > deploy/livekit.yaml <<EOF
port: 7880
log_level: info
redis:
  address: redis:6379
  password: "${REDIS_PASSWORD}"
keys:
  "${LIVEKIT_API_KEY}": "${LIVEKIT_API_SECRET}"
rtc:
  tcp_port: 7881
  udp_port: ${LIVEKIT_UDP_MUX_PORT}
  port_range_start: ${LIVEKIT_UDP_PORT_START}
  port_range_end: ${LIVEKIT_UDP_PORT_END}
  use_external_ip: true
turn:
  enabled: true
  udp_port: 3478
EOF
write_caddyfile
chmod 600 .env deploy/livekit.yaml

# Preserve ownership for the person who invoked sudo, while keeping secrets private.
if [[ -n "${SUDO_USER:-}" && "$SUDO_USER" != root ]]; then
  owner_group="$(id -gn "$SUDO_USER")"
  chown "$SUDO_USER:$owner_group" .env deploy/livekit.yaml
fi

echo "Segredos e configuração LiveKit criados com permissão restrita. Os valores não serão exibidos."
echo "Subindo os containers; na primeira execução a imagem da aplicação será compilada e as migrations aplicadas."
docker compose config --quiet
docker compose pull
docker compose up --build -d
docker compose ps
cat <<EOF

Instalação iniciada.
  Chat:      https://${APP_DOMAIN}
  Chamadas:  wss://${LIVEKIT_DOMAIN}

Confirme que DNS aponta para este servidor e que o firewall do provedor permite TCP 80/443,
TCP 7881, UDP ${LIVEKIT_UDP_MUX_PORT} e UDP 3478. Confira os logs com: docker compose logs -f app livekit caddy
EOF
