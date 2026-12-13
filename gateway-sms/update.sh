#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"
if [[ "${EUID}" -ne 0 ]]; then echo "Execute como root: sudo bash gateway-sms/update.sh" >&2; exit 1; fi
[[ -f .env ]] || { echo ".env não encontrado. Rode install.sh primeiro." >&2; exit 1; }
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
docker compose ps
