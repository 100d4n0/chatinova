#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  echo "Uso: sudo bash install.sh --app-domain chat.exemplo.com --livekit-domain rtc.exemplo.com [--local-http] [--direct-livekit]"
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

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git openssl python3 ufw unattended-upgrades

cat > /etc/apt/apt.conf.d/20chatinova-auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Download-Upgradeable-Packages "1";
APT::Periodic::AutocleanInterval "7";
APT::Periodic::Unattended-Upgrade "1";
EOF
systemctl enable --now apt-daily.timer apt-daily-upgrade.timer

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

bash "$ROOT_DIR/scripts/setup-docker.sh" "$@"

set -a
# shellcheck disable=SC1091
. "$ROOT_DIR/.env"
set +a

DIRECT_LIVEKIT_REQUESTED=false
for arg in "$@"; do
  [[ "$arg" == "--direct-livekit" ]] && DIRECT_LIVEKIT_REQUESTED=true
done

configure_firewall() {
  echo "Configurando firewall local (UFW). Regras existentes serão preservadas."
  ufw default deny incoming
  ufw default allow outgoing

  # Keep the active SSH port reachable to avoid locking out the administrator.
  ssh_ports="$(sshd -T 2>/dev/null | awk '$1 == "port" {print $2}' | sort -nu || true)"
  if [[ -z "$ssh_ports" ]]; then ssh_ports="22"; fi
  while read -r port; do
    [[ -n "$port" ]] && ufw allow "${port}/tcp" comment 'SSH'
  done <<< "$ssh_ports"

  ufw allow 80/tcp comment 'Nexo Chat HTTP'
  ufw allow 443/tcp comment 'Nexo Chat HTTPS'
  ufw allow 7881/tcp comment 'LiveKit RTC TCP'
  if [[ "$DIRECT_LIVEKIT_REQUESTED" == true ]]; then
    ufw allow 7880/tcp comment 'LiveKit signaling direct'
  fi
  ufw allow "${LIVEKIT_UDP_MUX_PORT:-7882}/udp" comment 'LiveKit RTC UDP multiplexed'
  ufw allow 3478/udp comment 'LiveKit TURN UDP'
  ufw --force enable
}

install_auto_update_timer() {
  local service=/etc/systemd/system/chatinova-update.service
  local timer=/etc/systemd/system/chatinova-update.timer
  cat > "$service" <<EOF
[Unit]
Description=Atualiza e reinicia o Nexo Chat a partir do GitHub
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=$ROOT_DIR
ExecStart=/usr/bin/env bash $ROOT_DIR/scripts/update-docker.sh
EOF
  cat > "$timer" <<'EOF'
[Unit]
Description=Atualização diária do Nexo Chat

[Timer]
OnCalendar=*-*-* 04:00:00
Persistent=true
RandomizedDelaySec=30m

[Install]
WantedBy=timers.target
EOF
  chmod 644 "$service" "$timer"
  systemctl daemon-reload
  systemctl enable --now chatinova-update.timer
}

configure_firewall
install_auto_update_timer

cat <<EOF

Instalação concluída.
  Chat:        https://${APP_DOMAIN:-chat.seudominio.com}
  Atualização: diária, por volta de 04:00 (systemd timer)

Verifique:
  sudo docker compose ps
  sudo systemctl status chatinova-update.timer
  sudo journalctl -u chatinova-update.service -n 100 --no-pager
EOF
