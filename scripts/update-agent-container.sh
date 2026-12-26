#!/usr/bin/env bash
# Agente de atualização do Chatinova executado dentro do Docker Compose.
# Este processo é separado do app e usa somente o socket do Docker Engine.
set -Eeuo pipefail

: "${UPDATE_AGENT_URL:?Defina UPDATE_AGENT_URL no .env}"
: "${UPDATE_AGENT_TOKEN:?Defina UPDATE_AGENT_TOKEN no .env com pelo menos 32 caracteres}"
ROOT_DIR="${CHATINOVA_ROOT_DIR:-/workspace}"
POLL_SECONDS="${UPDATE_AGENT_POLL_SECONDS:-15}"
API="${UPDATE_AGENT_URL%/}/api/trpc"

if [[ "${#UPDATE_AGENT_TOKEN}" -lt 32 ]]; then
  echo "UPDATE_AGENT_TOKEN precisa ter pelo menos 32 caracteres" >&2
  exit 1
fi

cd "$ROOT_DIR"
mkdir -p /var/log/chatinova
LOG_FILE="/var/log/chatinova/update-agent.log"

log() {
  printf '%s %s\n' "$(date -Is)" "$*" | tee -a "$LOG_FILE"
}

curl_json() {
  curl --fail-with-body --silent --show-error --connect-timeout 10 --max-time 30 \
    -H "x-update-agent-token: ${UPDATE_AGENT_TOKEN}" "$@"
}

heartbeat() {
  curl_json -G --data-urlencode 'input={}' "${API}/admin.agentHeartbeat" >/dev/null 2>&1 || true
}

callback() {
  local id="$1" status="$2" summary="$3" logs="$4"
  jq -n --arg id "$id" --arg status "$status" --arg summary "$summary" --arg logs "${logs:0:8000}" \
    '{json:{jobId:$id,status:$status,summary:$summary,logs:$logs}}' |
    curl_json -X POST -H 'content-type: application/json' --data-binary @- "${API}/admin.agentCallback"
}

run_job() {
  local id="$1" type="$2" version="$3" log_file status
  log_file="$(mktemp)"
  trap 'rm -f "$log_file"' RETURN
  {
    echo "job=${id} type=${type} ref=${version}"
    cd "$ROOT_DIR"
    [[ "$version" == "main" || "$version" =~ ^atualiza-v[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$ || "$version" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$ ]] || { echo "ref rejeitada"; return 2; }
    [[ "$type" == database || "$type" == web || "$type" == full ]] || { echo "tipo rejeitado"; return 2; }
    umask 077
    backup_dir="backups/agent-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$backup_dir"
    [[ ! -f .env ]] || cp -p .env "$backup_dir/.env"
    [[ ! -f deploy/livekit.yaml ]] || cp -p deploy/livekit.yaml "$backup_dir/livekit.yaml"
    echo "Backup salvo em $backup_dir"
    if [[ "$type" == database ]]; then
      docker compose up -d mysql redis minio app
      docker compose exec -T app pnpm db:migrate
    else
      # O agente permanece ativo durante a atualização; ele não recria o próprio serviço.
      NEXO_UPDATE_REF="$version" CHATINOVA_IN_CONTAINER=1 bash scripts/update-docker.sh
    fi
    docker compose ps
  } 2>&1 | tee "$log_file"
  status="${PIPESTATUS[0]}"
  if [[ "$status" -eq 0 ]]; then
    callback "$id" succeeded "Execução concluída pelo agente Docker." "$(cat "$log_file")" >/dev/null || true
  else
    callback "$id" failed "Execução falhou; verifique o resumo sem segredos." "$(cat "$log_file")" >/dev/null || true
  fi
}

log "Agente Docker iniciado. Root=${ROOT_DIR} Api=${API}"
while true; do
  heartbeat
  response="$(curl_json -G --data-urlencode 'input={}' "${API}/admin.agentPoll" 2>/dev/null || true)"
  job_json="$(jq -c '.result.data.json // {}' <<<"$response" 2>/dev/null || true)"
  if [[ -n "$job_json" && "$job_json" != "{}" ]]; then
    id="$(jq -r '.id' <<<"$job_json")"
    type="$(jq -r '.type' <<<"$job_json")"
    version="$(jq -r '.requestedVersion' <<<"$job_json")"
    log "Job recebido: id=${id} type=${type} ref=${version}"
    run_job "$id" "$type" "$version"
  else
    sleep "$POLL_SECONDS"
  fi
done
