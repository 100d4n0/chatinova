#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Execute como root: sudo bash gateway-sms/install.sh" >&2
  exit 1
fi

command -v docker >/dev/null 2>&1 || {
  echo "Docker não encontrado. Instale Docker Engine e o plugin Compose antes de continuar." >&2
  exit 1
}
docker compose version >/dev/null 2>&1 || {
  echo "Docker Compose v2 não encontrado." >&2
  exit 1
}

if [[ ! -f .env ]]; then
  cp .env.example .env
  API_KEY="$(openssl rand -hex 32)"
  DEVICE_TOKEN="$(openssl rand -hex 32)"
  sed -i "s|^GATEWAY_API_KEY=.*|GATEWAY_API_KEY=$API_KEY|; s|^GATEWAY_DEVICE_TOKEN=.*|GATEWAY_DEVICE_TOKEN=$DEVICE_TOKEN|" .env
  chmod 600 .env
  echo "Criado .env com chaves aleatórias. Guarde o token do Android mostrado abaixo."
fi

docker compose up -d --build
sleep 2
curl -fsS http://127.0.0.1:"$(grep '^GATEWAY_PORT=' .env | cut -d= -f2)"/health >/dev/null || {
  echo "O container iniciou, mas o healthcheck local falhou." >&2
  docker compose logs --tail=80 gateway >&2
  exit 1
}

echo
echo "Gateway SMS instalado separadamente em: $ROOT_DIR"
echo "Status: docker compose ps"
echo "Logs:   docker compose logs -f gateway"
echo "API local: http://127.0.0.1:$(grep '^GATEWAY_PORT=' .env | cut -d= -f2)"
echo "Token do Android: $(grep '^GATEWAY_DEVICE_TOKEN=' .env | cut -d= -f2)"
echo
echo "Para publicar com Cloudflare Tunnel, aponte o hostname para http://127.0.0.1:$(grep '^GATEWAY_PORT=' .env | cut -d= -f2)."
