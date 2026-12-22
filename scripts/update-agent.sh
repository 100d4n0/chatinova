#!/usr/bin/env bash
# Instale uma vez no HOST (Ubuntu/Docker Desktop Linux), fora do container da aplicação.
# O painel nunca executa comandos: este processo local busca jobs e chama apenas o script aprovado.
set -Eeuo pipefail
: "${UPDATE_AGENT_URL:?Defina UPDATE_AGENT_URL, por exemplo https://chat.example.com}"
: "${UPDATE_AGENT_TOKEN:?Defina UPDATE_AGENT_TOKEN com pelo menos 32 caracteres}"
ROOT_DIR="${CHATINOVA_ROOT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
POLL_SECONDS="${UPDATE_AGENT_POLL_SECONDS:-15}"
API="${UPDATE_AGENT_URL%/}/api/trpc"

curl_json() { curl --fail-with-body --silent --show-error --connect-timeout 10 --max-time 30 -H "x-update-agent-token: ${UPDATE_AGENT_TOKEN}" "$@"; }
heartbeat() { curl_json -G --data-urlencode 'input={}' "${API}/admin.agentHeartbeat" >/dev/null 2>&1 || true; }
callback() {
  local id="$1" status="$2" summary="$3" logs="$4"
  python3 - "$id" "$status" "$summary" "$logs" <<'PY' | curl_json -X POST -H 'content-type: application/json' --data-binary @- "${API}/admin.agentCallback"
import json, sys
print(json.dumps({"json":{"jobId":sys.argv[1],"status":sys.argv[2],"summary":sys.argv[3],"logs":sys.argv[4][:8000]}}))
PY
}
run_job() {
  local id="$1" type="$2" version="$3" log status
  log="$(mktemp)"; trap 'rm -f "$log"' RETURN
  {
    echo "job=${id} type=${type} ref=${version}"
    cd "$ROOT_DIR"
    [[ "$version" == "main" || "$version" =~ ^atualiza-v[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$ || "$version" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$ ]] || { echo "ref rejeitada"; return 2; }
    [[ "$type" == database || "$type" == web || "$type" == full ]] || { echo "tipo rejeitado"; return 2; }
    umask 077
    mkdir -p backups/agent-$(date +%Y%m%d-%H%M%S)
    [[ ! -f .env ]] || cp -p .env backups/agent-*/.env 2>/dev/null || true
    if [[ "$type" == database ]]; then
      docker compose up -d mysql redis minio minio-init app
      docker compose exec -T app pnpm db:migrate
    else
      # Reutiliza backup/configuração, fetch/tag, build, healthcheck e rollback existentes.
      NEXO_UPDATE_REF="$version" bash scripts/update-docker.sh
    fi
    docker compose ps
  } 2>&1 | tee "$log"
  status="${PIPESTATUS[0]}"
  if [[ "$status" -eq 0 ]]; then callback "$id" succeeded "Execução concluída pelo agente local." "$(cat "$log")" >/dev/null; else callback "$id" failed "Execução falhou; verifique o resumo sem segredos." "$(cat "$log")" >/dev/null || true; fi
}
while true; do
  heartbeat
  response="$(curl_json -G --data-urlencode 'input={}' "${API}/admin.agentPoll" 2>/dev/null || true)"
  job_json="$(python3 -c 'import json,sys; d=json.load(sys.stdin); print(json.dumps(d.get("result",{}).get("data",{}).get("json") or {}))' <<<"$response" 2>/dev/null || true)"
  if [[ -n "$job_json" && "$job_json" != "{}" ]]; then
    read -r id type version < <(python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["id"],d["type"],d["requestedVersion"])' <<<"$job_json")
    run_job "$id" "$type" "$version"
  else
    sleep "$POLL_SECONDS"
  fi
done
