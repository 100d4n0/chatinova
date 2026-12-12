#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  echo "Uso: sudo bash scripts/install-ubuntu.sh --app-domain chat.exemplo.com --livekit-domain rtc.exemplo.com"
  exit 0
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ "$EUID" -ne 0 ]]; then
  exec sudo -E bash "$0" "$@"
fi

if [[ ! -r /etc/os-release ]]; then
  echo "Não foi possível identificar o sistema operacional." >&2
  exit 1
fi
# shellcheck disable=SC1091
. /etc/os-release
if [[ "${ID:-}" != ubuntu ]]; then
  echo "Este instalador automático é para Ubuntu. Em Debian/outra distro, instale Docker Engine e Compose v2 pela documentação oficial e execute scripts/setup-docker.sh." >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  conflicts=()
  for package in docker.io docker-compose docker-compose-v2 docker-doc docker-buildx podman-docker containerd runc; do
    if dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q 'install ok installed'; then
      conflicts+=("$package")
    fi
  done
  if ((${#conflicts[@]})); then
    printf 'Pacotes Docker potencialmente conflitantes encontrados: %s\n' "${conflicts[*]}" >&2
    echo "Nada foi removido automaticamente. Consulte https://docs.docker.com/engine/install/ubuntu/ antes de continuar." >&2
    exit 1
  fi

  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  if [[ ! -s /etc/apt/keyrings/docker.asc ]]; then
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  fi
  chmod a+r /etc/apt/keyrings/docker.asc
  suite="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
  [[ -n "$suite" ]] || { echo "Não foi possível determinar a versão Ubuntu para o repositório APT Docker." >&2; exit 1; }
  arch="$(dpkg --print-architecture)"
  cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${suite}
Components: stable
Architectures: ${arch}
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Docker está presente, mas Docker Compose v2 não está. Instale docker-compose-plugin pela documentação oficial." >&2
  exit 1
fi
systemctl enable --now docker
docker info >/dev/null

exec bash "$ROOT_DIR/scripts/setup-docker.sh" "$@"
