[CmdletBinding()]
param(
  [string]$Ip = "",
  [string]$AppDomain = "chat.speacx.shop",
  [string]$SmsGatewayUrl = "",
  [string]$LiveKitDomain = "rtc.speacx.shop",
  [string]$SmsGatewayApiKey = "",
  [string]$BootstrapAdminPhone = "",
  [ValidateRange(1024, 65535)]
  [int]$HttpPort = 8080,
  [ValidateRange(1024, 65535)]
  [int]$HttpsPort = 8443
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$envPath = Join-Path $repoRoot ".env"
$livekitPath = Join-Path $repoRoot "deploy\livekit.yaml"
$gatewayEnvPath = Join-Path $repoRoot "gateway-sms\.env"

if (Test-Path $envPath) {
  throw ".env já existe; não vou sobrescrever segredos ou configuração existente. Faça backup e revise antes de continuar."
}
if (Test-Path $livekitPath) {
  throw "deploy/livekit.yaml já existe; não vou sobrescrever a configuração existente."
}
if (Test-Path $gatewayEnvPath) {
  throw "gateway-sms\.env já existe; não vou sobrescrever as credenciais do gateway SMS."
}
if ($HttpPort -eq $HttpsPort) {
  throw "As portas HTTP e HTTPS publicadas precisam ser diferentes."
}
if ([string]::IsNullOrWhiteSpace($AppDomain) -or $AppDomain -notmatch '^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$') {
  throw "Informe um domínio válido para o aplicativo, por exemplo chat.speacx.shop."
}
if ([string]::IsNullOrWhiteSpace($SmsGatewayUrl)) {
  $SmsGatewayUrl = "https://$AppDomain/sms"
}
if ($SmsGatewayUrl -notmatch '^https://') {
  throw "SmsGatewayUrl precisa ser uma URL HTTPS, por exemplo https://chat.seudominio.com/sms."
}
if ([string]::IsNullOrWhiteSpace($LiveKitDomain) -or $LiveKitDomain -notmatch '^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$') {
  throw "Informe um domínio válido para o LiveKit, por exemplo rtc.speacx.shop."
}
if ($BootstrapAdminPhone -and $BootstrapAdminPhone -notmatch '^\+[1-9]\d{7,14}$') {
  throw "BootstrapAdminPhone deve estar em formato E.164, por exemplo +5511999991234."
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker não foi encontrado. Instale e abra o Docker Desktop antes de executar este script."
}

& docker info *> $null
if ($LASTEXITCODE -ne 0) {
  throw "O Docker Desktop não está pronto. Abra o Docker Desktop e aguarde o estado 'Running'."
}
& docker compose version *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker Compose v2 não está disponível nesta instalação do Docker Desktop."
}

if ([string]::IsNullOrWhiteSpace($Ip)) {
  $candidates = @()
  if (Get-Command Get-NetIPAddress -ErrorAction SilentlyContinue) {
    $candidates = @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
      Sort-Object InterfaceAlias, IPAddress)
  }
  if ($candidates.Count -eq 1) {
    $Ip = $candidates[0].IPAddress
    Write-Host "IP local detectado: $Ip"
  } elseif ($candidates.Count -gt 1) {
    Write-Host "IPs encontrados na máquina:"
    $candidates | ForEach-Object { Write-Host ("  {0,-24} {1}" -f $_.InterfaceAlias, $_.IPAddress) }
    $Ip = Read-Host "Digite o IP que os dispositivos da sua rede devem usar"
  } else {
    $Ip = Read-Host "Digite o IPv4 da máquina que executa o Docker Desktop"
  }
}

$parsedIp = $null
if (-not [System.Net.IPAddress]::TryParse($Ip, [ref]$parsedIp) -or
    $parsedIp.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
  throw "Informe um endereço IPv4 válido, por exemplo 192.168.1.20."
}

function New-RandomHex([int]$ByteCount) {
  $bytes = New-Object byte[] $ByteCount
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $generator.GetBytes($bytes)
  } finally {
    $generator.Dispose()
  }
  return ([BitConverter]::ToString($bytes) -replace "-", "").ToLowerInvariant()
}

$mysqlPassword = New-RandomHex 24
$mysqlRootPassword = New-RandomHex 32
$redisPassword = New-RandomHex 32
$livekitApiKey = "NX$(New-RandomHex 12)"
$livekitApiSecret = New-RandomHex 32
$minioRootUser = "nxroot$(New-RandomHex 8)"
$minioRootPassword = New-RandomHex 32
$s3AccessKeyId = "nxapp$(New-RandomHex 10)"
$s3SecretAccessKey = New-RandomHex 32
$updateAgentToken = New-RandomHex 32
$gatewayApiKey = if ([string]::IsNullOrWhiteSpace($SmsGatewayApiKey)) { New-RandomHex 32 } else { $SmsGatewayApiKey }
$gatewayDeviceToken = New-RandomHex 32
$otpCodeSecret = New-RandomHex 32
$appOrigin = "http://$($parsedIp.ToString()):$HttpPort"
$liveKitUrl = "ws://$($parsedIp.ToString()):7880"

$envContent = @"
APP_DOMAIN=$AppDomain
LIVEKIT_DOMAIN=$LiveKitDomain
# O Cloudflare Tunnel chega ao Caddy por HTTP; o Compose publica :80 em 8080.
CADDY_APP_ADDRESS=:80
CADDY_LIVEKIT_ADDRESS=:80
CADDYFILE_PATH=./deploy/Caddyfile.desktop
HTTP_PUBLISH_PORT=$HttpPort
HTTPS_PUBLISH_PORT=$HttpsPort
APP_ORIGIN=$appOrigin
S3_ENDPOINT=$appOrigin
# O agente roda dentro do Compose; o Caddy é o endereço interno do gateway.
UPDATE_AGENT_URL=http://caddy
UPDATE_AGENT_TOKEN=$updateAgentToken
UPDATE_AGENT_POLL_SECONDS=15
DOCKER_SOCKET=/var/run/docker.sock
ALLOW_INSECURE_LOCAL_HTTP=true
LIVEKIT_URL=$liveKitUrl
LIVEKIT_INTERNAL_URL=http://livekit:7880
LIVEKIT_SIGNALING_BIND=0.0.0.0
LIVEKIT_UDP_MUX_PORT=7882
LIVEKIT_UDP_PORT_START=50000
LIVEKIT_UDP_PORT_END=50009
MYSQL_DATABASE=nexochat
MYSQL_USER=nexochat
BOOTSTRAP_ADMIN_PHONE=
MYSQL_PASSWORD=$mysqlPassword
MYSQL_ROOT_PASSWORD=$mysqlRootPassword
REDIS_PASSWORD=$redisPassword
LIVEKIT_API_KEY=$livekitApiKey
LIVEKIT_API_SECRET=$livekitApiSecret
S3_BUCKET=nexochat-files
S3_REGION=us-east-1
BOOTSTRAP_ADMIN_PHONE=$BootstrapAdminPhone
MINIO_ROOT_USER=$minioRootUser
MINIO_ROOT_PASSWORD=$minioRootPassword
S3_ACCESS_KEY_ID=$s3AccessKeyId
S3_SECRET_ACCESS_KEY=$s3SecretAccessKey
OBJECT_STORE_IMAGE=pgsty/minio:latest
MANUS_API_URL=
MANUS_API_KEY=
# Configure estes valores apenas no .env privado, com seu gateway autohospedado.
SMS_GATEWAY_URL=$SmsGatewayUrl
SMS_GATEWAY_API_KEY=$gatewayApiKey
OTP_CODE_SECRET=$otpCodeSecret
"@

$gatewayEnvContent = @"
GATEWAY_BIND=127.0.0.1
GATEWAY_PORT=8787
GATEWAY_API_KEY=$gatewayApiKey
GATEWAY_DEVICE_TOKEN=$gatewayDeviceToken
MAX_QUEUE_SIZE=1000
MAX_HISTORY_SIZE=5000
MESSAGE_RATE_LIMIT_PER_MINUTE=60
"@

$livekitContent = @"
port: 7880
log_level: info
redis:
  address: redis:6379
  password: "$redisPassword"
keys:
  "$livekitApiKey": "$livekitApiSecret"
rtc:
  tcp_port: 7881
  udp_port: 7882
  port_range_start: 50000
  port_range_end: 50009
  use_external_ip: true
turn:
  enabled: true
  udp_port: 3478
"@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($envPath, $envContent.Trim() + "`n", $utf8NoBom)
New-Item -ItemType Directory -Force -Path (Split-Path $livekitPath) | Out-Null
[System.IO.File]::WriteAllText($livekitPath, $livekitContent.Trim() + "`n", $utf8NoBom)
New-Item -ItemType Directory -Force -Path (Split-Path $gatewayEnvPath) | Out-Null
[System.IO.File]::WriteAllText($gatewayEnvPath, $gatewayEnvContent.Trim() + "`n", $utf8NoBom)

Push-Location $repoRoot
try {
  & docker compose config --quiet
  if ($LASTEXITCODE -ne 0) {
    throw "A configuração do Compose não passou na validação. Os arquivos .env e deploy/livekit.yaml foram preservados para revisão."
  }

  # Create Compose's shared network and wait for durable dependencies before
  # the standalone SMS Compose project joins that external network.
  & docker compose up -d --wait --wait-timeout 180 mysql redis minio
  if ($LASTEXITCODE -ne 0) {
    throw "MySQL, Redis ou MinIO não ficaram saudáveis. Confira docker compose logs mysql redis minio."
  }

  Push-Location (Join-Path $repoRoot "gateway-sms")
  try {
    & docker compose config --quiet
    if ($LASTEXITCODE -ne 0) {
      throw "A configuração do gateway SMS não passou na validação. gateway-sms/.env foi preservado para revisão."
    }
    & docker compose up --build -d --wait --wait-timeout 120
    if ($LASTEXITCODE -ne 0) {
      Write-Host "Falha na inicialização do gateway SMS. Logs do gateway:"
      & docker compose logs --tail=200 gateway
      throw "O gateway SMS não ficou saudável. gateway-sms/.env e os dados foram preservados para diagnóstico."
    }
  } finally {
    Pop-Location
  }

  # Start the main stack in the same installation phase. The gateway is
  # started just above so a migration failure cannot prevent SMS from starting.
  & docker compose up --build -d
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Falha na inicialização ou nas migrations do NexoChat. Logs da migration:"
    & docker compose logs --tail=200 migrate
    Write-Host "Logs do app:"
    & docker compose logs --tail=200 app
    throw "O NexoChat não ficou saudável. O arquivo .env e os dados foram preservados para diagnóstico."
  }

  & docker compose up -d --wait --wait-timeout 180
  if ($LASTEXITCODE -ne 0) {
    Write-Host "O gateway iniciou, mas as migrations ou o NexoChat não ficaram saudáveis. Logs da migration:"
    & docker compose logs --tail=200 migrate
    Write-Host "Logs do app:"
    & docker compose logs --tail=200 app
    throw "O NexoChat não ficou saudável. O arquivo .env e os dados foram preservados para diagnóstico."
  }

  & docker compose ps
  Push-Location (Join-Path $repoRoot "gateway-sms")
  try { & docker compose ps } finally { Pop-Location }
  Write-Host ""
  Write-Host "Chatinova e agente Docker iniciados. Abra: $appOrigin"
  Write-Warning "O Docker Desktop publica HTTP local; o domínio HTTPS precisa apontar para um túnel/proxy que encaminhe para a porta $HttpPort. O gateway SMS precisa estar publicado em $SmsGatewayUrl."
  Write-Host "Para parar sem apagar dados: docker compose down"
} finally {
  Pop-Location
}
