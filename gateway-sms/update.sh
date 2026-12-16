#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"
if [[ "${EUID}" -ne 0 ]]; then echo "Execute como root: sudo bash gateway-sms/update.sh" >&2; exit 1; fi
[[ -f .env ]] || { echo ".env não encontrado. Rode install.sh primeiro." >&2; exit 1; }
chmod 600 .env
read_env() {
  local key="$1"
  local count
  count="$(grep -c "^${key}=" .env || true)"
  [[ "$count" == "1" ]] || return 1
  grep -m1 "^${key}=" .env | cut -d= -f2- | tr -d '\r'
}
is_private_ipv4() {
  local value="$1" a b c d octet ipv4_re='^([0-9]{1,3}\.){3}[0-9]{1,3}$'
  [[ "$value" =~ $ipv4_re ]] || return 1
  IFS=. read -r a b c d <<< "$value"
  for octet in "$a" "$b" "$c" "$d"; do
    [[ "$octet" =~ ^(0|[1-9][0-9]{0,2})$ ]] || return 1
    (( 10#$octet <= 255 )) || return 1
  done
  (( 10#$a == 10 || (10#$a == 172 && 10#$b >= 16 && 10#$b <= 31) || (10#$a == 192 && 10#$b == 168) ))
}
API_KEY="$(read_env GATEWAY_API_KEY)" || { echo "GATEWAY_API_KEY ausente ou duplicada em .env." >&2; exit 1; }
DEVICE_TOKEN="$(read_env GATEWAY_DEVICE_TOKEN)" || { echo "GATEWAY_DEVICE_TOKEN ausente ou duplicado em .env." >&2; exit 1; }
if [[ ! "$API_KEY" =~ ^[[:xdigit:]]{64}$ || ! "$DEVICE_TOKEN" =~ ^[[:xdigit:]]{64}$ || "$API_KEY" == "$DEVICE_TOKEN" ]]; then
  echo "As chaves do .env devem ser distintas e conter 64 caracteres hexadecimais. Gere cada uma com: openssl rand -hex 32" >&2
  exit 1
fi
GATEWAY_PORT="$(read_env GATEWAY_PORT)" || { echo "GATEWAY_PORT ausente ou duplicada em .env." >&2; exit 1; }
if [[ ! "$GATEWAY_PORT" =~ ^[1-9][0-9]{0,4}$ ]] || (( GATEWAY_PORT > 65535 )); then
  echo "GATEWAY_PORT precisa estar entre 1 e 65535." >&2
  exit 1
fi
GATEWAY_BIND="$(read_env GATEWAY_BIND)" || { echo "GATEWAY_BIND ausente ou duplicada em .env." >&2; exit 1; }
if [[ "$GATEWAY_BIND" != "127.0.0.1" ]] && ! is_private_ipv4 "$GATEWAY_BIND"; then
  echo "GATEWAY_BIND precisa ser 127.0.0.1 ou um IPv4 privado RFC1918. Não use interface pública." >&2
  exit 1
fi
if [[ "$GATEWAY_BIND" != "127.0.0.1" ]]; then
  echo "AVISO: $GATEWAY_BIND será acessível por HTTP na LAN. O token pode ser interceptado; use apenas uma rede confiável." >&2
fi
command -v docker >/dev/null 2>&1 || { echo "Docker não encontrado." >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 não encontrado." >&2; exit 1; }
docker compose config --quiet
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
docker compose ps
