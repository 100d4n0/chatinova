# Agente local do Chatinova/Nexo Chat. Instalado como tarefa automatica no Windows.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Root = if ($env:CHATINOVA_ROOT_DIR) { $env:CHATINOVA_ROOT_DIR } else { Split-Path $PSScriptRoot -Parent }
$Root = [System.IO.Path]::GetFullPath($Root)
$env:CHATINOVA_ROOT_DIR = $Root
$LogDir = Join-Path $Root 'logs'
$LogFile = Join-Path $LogDir 'update-agent.log'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-AgentLog([string]$Message) {
  $line = "$(Get-Date -Format o) $Message"
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

function Load-DotEnv([string]$Path) {
  if (-not (Test-Path $Path)) { return }
  foreach ($line in Get-Content $Path) {
    if ($line -match '^\s*#' -or $line -notmatch '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') { continue }
    $name = $Matches[1]
    $value = $Matches[2].Trim()
    if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) { $value = $value.Substring(1, $value.Length - 2) }
    if (-not [Environment]::GetEnvironmentVariable($name)) { [Environment]::SetEnvironmentVariable($name, $value, 'Process') }
  }
}

Load-DotEnv (Join-Path $Root '.env')
if (-not $env:UPDATE_AGENT_URL) { throw 'Defina UPDATE_AGENT_URL no .env' }
if (-not $env:UPDATE_AGENT_TOKEN -or $env:UPDATE_AGENT_TOKEN.Length -lt 32) { throw 'Defina UPDATE_AGENT_TOKEN no .env com pelo menos 32 caracteres' }
$dockerCommand = Get-Command docker.exe -ErrorAction SilentlyContinue
if ($dockerCommand) {
  $dockerDir = Split-Path -Parent $dockerCommand.Source
  $env:Path = "$dockerDir;$env:Path"
  $env:DOCKER_CLI_EXE = 'docker.exe'
} else {
  $dockerDefault = Join-Path ${env:ProgramFiles} 'Docker\Docker\resources\bin\docker.exe'
  if (Test-Path $dockerDefault) {
    $env:Path = "$(Split-Path -Parent $dockerDefault);$env:Path"
    $env:DOCKER_CLI_EXE = 'docker.exe'
  }
}
$dockerRunner = if ($env:DOCKER_CLI_EXE) { $env:DOCKER_CLI_EXE } else { 'docker' }
$Api = "$($env:UPDATE_AGENT_URL.TrimEnd('/'))/api/trpc"
$Headers = @{ 'x-update-agent-token' = $env:UPDATE_AGENT_TOKEN }
$hostSource = if ($env:CADDY_APP_ADDRESS -and $env:CADDY_APP_ADDRESS.Trim() -notmatch '^:') { $env:CADDY_APP_ADDRESS } else { $env:APP_DOMAIN }
$agentHost = if ($hostSource) { $hostSource.Trim() -replace '^https?://', '' -replace '/.*$', '' } else { '' }
$agentUrlIsLocal = $env:UPDATE_AGENT_URL -match '^(?i)https?://(127\.0\.0\.1|localhost|::1)(:\d+)?(/|$)'
if ($agentHost -and $agentUrlIsLocal) { $Headers['Host'] = $agentHost }
Set-Location $Root
Write-AgentLog "Agente iniciado. Root=$Root Api=$Api HostOverride=$([bool]$Headers.ContainsKey('Host')) Docker=$($env:DOCKER_CLI_EXE)"

function Get-Job {
  (Invoke-RestMethod -Uri "$Api/admin.agentPoll?input=%7B%7D" -Headers $Headers -Method Get -TimeoutSec 10).result.data.json
}
function Send-Heartbeat {
  try {
    Invoke-RestMethod -Uri "$Api/admin.agentHeartbeat?input=%7B%7D" -Headers $Headers -Method Get -TimeoutSec 10 | Out-Null
    return $true
  } catch {
    Write-AgentLog "Falha no heartbeat: $($_.Exception.Message)"
    return $false
  }
}
function Send-Callback($id, $status, $summary, $logs) {
  $safeLogs = if ($logs) { $logs.Substring(0, [Math]::Min(8000, $logs.Length)) } else { '' }
  $body = @{ json = @{ jobId=$id; status=$status; summary=$summary; logs=$safeLogs } } | ConvertTo-Json -Depth 5
  Invoke-RestMethod -Uri "$Api/admin.agentCallback" -Headers ($Headers + @{ 'Content-Type'='application/json' }) -Method Post -Body $body -TimeoutSec 15 | Out-Null
}
function Send-Progress($id, [int]$percent, [string]$message, [System.Text.StringBuilder]$log) {
  $summary = ('{0} percent - {1}' -f [Math]::Min(99, [Math]::Max(1, $percent)), $message)
  try { Send-Callback $id 'running' $summary $log.ToString() } catch { Write-AgentLog "Falha ao enviar progresso: $($_.Exception.Message)" }
}

while ($true) {
  try {
    [void](Send-Heartbeat)
    $job = Get-Job
    if ($job -and $job.id) {
      Write-AgentLog "Job recebido: id=$($job.id) type=$($job.type) ref=$($job.requestedVersion)"
      $log = [System.Text.StringBuilder]::new()
      try {
        if ($job.requestedVersion -notmatch '^main$|^atualiza-v\d+\.\d+\.\d+([+-][A-Za-z0-9.-]+)?$|^v?\d+\.\d+\.\d+([+-][A-Za-z0-9.-]+)?$') { throw 'ref rejeitada' }
        if ($job.type -notin @('database','web','full')) { throw 'tipo rejeitado' }
        Send-Progress $job.id 5 'Preparando a atualizacao' $log
        $backup = Join-Path $Root ("backups/agent-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
        New-Item $backup -ItemType Directory -Force | Out-Null
        if (Test-Path '.env') { Copy-Item '.env' $backup }
        [void]$log.AppendLine("Backup salvo em $backup")
        Send-Progress $job.id 15 'Backup da configuracao concluido' $log
        if ($job.type -eq 'database') {
          Send-Progress $job.id 30 'Iniciando servicos do banco' $log
          & $dockerRunner compose up -d mysql redis minio app 2>&1 | ForEach-Object { [void]$log.AppendLine($_) }
          if ($LASTEXITCODE -ne 0) { throw "docker compose up terminou com codigo $LASTEXITCODE" }
          Send-Progress $job.id 65 'Aplicando migrations do banco' $log
          & $dockerRunner compose exec -T app pnpm db:migrate 2>&1 | ForEach-Object { [void]$log.AppendLine($_) }
          if ($LASTEXITCODE -ne 0) { throw "migrations terminaram com codigo $LASTEXITCODE" }
        } else {
          Send-Progress $job.id 30 'Baixando e preparando a versao solicitada' $log
          $env:NEXO_UPDATE_REF=$job.requestedVersion
          if ($env:DOCKER_CLI_EXE -eq 'docker.exe') {
            $windowsUpdater = Join-Path $env:TEMP 'chatinova-update-docker-windows.ps1'
            Copy-Item (Join-Path $Root 'scripts/update-docker-windows.ps1') $windowsUpdater -Force
            powershell.exe -NoProfile -ExecutionPolicy Bypass -File $windowsUpdater 2>&1 | ForEach-Object { [void]$log.AppendLine($_) }
            if ($LASTEXITCODE -ne 0) { throw "update-docker-windows.ps1 terminou com codigo $LASTEXITCODE" }
          } else {
            bash scripts/update-docker.sh 2>&1 | ForEach-Object { [void]$log.AppendLine($_) }
            if ($LASTEXITCODE -ne 0) { throw "update-docker.sh terminou com codigo $LASTEXITCODE" }
          }
        }
        Send-Progress $job.id 90 'Validando os servicos atualizados' $log
        & $dockerRunner compose ps 2>&1 | ForEach-Object { [void]$log.AppendLine($_) }
        Send-Callback $job.id 'succeeded' '100 percent - Execucao concluida pelo agente local.' $log.ToString()
        Write-AgentLog "Job concluido: $($job.id)"
      } catch {
        [void]$log.AppendLine($_.Exception.Message)
        try { Send-Callback $job.id 'failed' 'Execucao falhou; consulte os logs resumidos.' $log.ToString() } catch { Write-AgentLog "Falha ao enviar callback: $($_.Exception.Message)" }
        Write-AgentLog "Job falhou: $($job.id) - $($_.Exception.Message)"
      }
    } else {
      Start-Sleep -Seconds 15
    }
  } catch {
    Write-AgentLog "Erro de comunicacao: $($_.Exception.Message)"
    Start-Sleep -Seconds 30
  }
}
