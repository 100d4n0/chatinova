# Instale e execute uma vez no HOST Windows, nunca dentro do container da aplicação.
$ErrorActionPreference = 'Stop'
if (-not $env:UPDATE_AGENT_URL) { throw 'Defina UPDATE_AGENT_URL' }
if (-not $env:UPDATE_AGENT_TOKEN -or $env:UPDATE_AGENT_TOKEN.Length -lt 32) { throw 'Defina UPDATE_AGENT_TOKEN com pelo menos 32 caracteres' }
$Root = if ($env:CHATINOVA_ROOT_DIR) { $env:CHATINOVA_ROOT_DIR } else { Split-Path $PSScriptRoot -Parent }
$Api = "$($env:UPDATE_AGENT_URL.TrimEnd('/'))/api/trpc"
$Headers = @{ 'x-update-agent-token' = $env:UPDATE_AGENT_TOKEN }
function Get-Job {
  (Invoke-RestMethod -Uri "$Api/admin.agentPoll?input=%7B%7D" -Headers $Headers -Method Get).result.data.json
}
function Send-Heartbeat {
  try {
    Invoke-RestMethod -Uri "$Api/admin.agentHeartbeat?input=%7B%7D" -Headers $Headers -Method Get | Out-Null
    return $true
  } catch {
    # Compatibilidade com servidores anteriores: agentPoll também registra heartbeat.
    return $false
  }
}
function Send-Callback($id, $status, $summary, $logs) {
  $body = @{ json = @{ jobId=$id; status=$status; summary=$summary; logs=$logs.Substring(0, [Math]::Min(8000,$logs.Length)) } } | ConvertTo-Json -Depth 5
  Invoke-RestMethod -Uri "$Api/admin.agentCallback" -Headers ($Headers + @{ 'Content-Type'='application/json' }) -Method Post -Body $body | Out-Null
}
while ($true) {
  try {
    [void](Send-Heartbeat)
    $job = Get-Job
    if ($job -and $job.id) {
      $log = [System.Text.StringBuilder]::new(); Push-Location $Root
      try {
        if ($job.requestedVersion -notmatch '^main$|^atualiza-v\d+\.\d+\.\d+([+-][A-Za-z0-9.-]+)?$|^v?\d+\.\d+\.\d+([+-][A-Za-z0-9.-]+)?$') { throw 'ref rejeitada' }
        if ($job.type -notin @('database','web','full')) { throw 'tipo rejeitado' }
        $backup = Join-Path $Root ("backups/agent-" + (Get-Date -Format 'yyyyMMdd-HHmmss')); New-Item $backup -ItemType Directory -Force | Out-Null
        if (Test-Path '.env') { Copy-Item '.env' $backup }
        if ($job.type -eq 'database') { docker compose up -d mysql redis minio minio-init app; docker compose exec -T app pnpm db:migrate }
        else { $env:NEXO_UPDATE_REF=$job.requestedVersion; bash scripts/update-docker.sh }
        docker compose ps | Out-String | ForEach-Object { [void]$log.Append($_) }
        Send-Callback $job.id 'succeeded' 'Execução concluída pelo agente local.' $log.ToString()
      } catch { [void]$log.Append($_.Exception.Message); Send-Callback $job.id 'failed' 'Execução falhou; verifique o resumo sem segredos.' $log.ToString() } finally { Pop-Location }
    } else { Start-Sleep -Seconds 15 }
  } catch { Write-Warning ("Agente: " + $_.Exception.Message); Start-Sleep -Seconds 30 }
}
