$ErrorActionPreference = 'Stop'
$rootInput = if ($env:CHATINOVA_ROOT_DIR) { $env:CHATINOVA_ROOT_DIR } else { Split-Path $PSScriptRoot -Parent }
$Root = [System.IO.Path]::GetFullPath($rootInput)
Set-Location $Root

$docker = Get-Command docker.exe -ErrorAction SilentlyContinue
if (-not $docker) {
  $candidate = Join-Path ${env:ProgramFiles} 'Docker\Docker\resources\bin\docker.exe'
  if (Test-Path $candidate) { $docker = Get-Item $candidate }
}
if (-not $docker) { throw 'docker.exe não foi encontrado no Windows.' }
$DockerPath = $docker.Source
$NativeOutputFile = Join-Path $env:TEMP ('chatinova-native-' + [guid]::NewGuid().ToString('N') + '.out')
$NativeErrorFile = Join-Path $env:TEMP ('chatinova-native-' + [guid]::NewGuid().ToString('N') + '.err')

function Invoke-Native([string]$Executable, [string[]]$Arguments, [switch]$Quiet) {
  Remove-Item $NativeOutputFile,$NativeErrorFile -Force -ErrorAction SilentlyContinue
  $process = Start-Process -FilePath $Executable -ArgumentList $Arguments -Wait -PassThru -NoNewWindow -RedirectStandardOutput $NativeOutputFile -RedirectStandardError $NativeErrorFile
  $exitCode = $process.ExitCode
  if (-not $Quiet -and (Test-Path $NativeOutputFile)) { Get-Content $NativeOutputFile | ForEach-Object { Write-Output $_ } }
  $errorRaw = if (Test-Path $NativeErrorFile) { Get-Content $NativeErrorFile -Raw } else { '' }
  $errorText = if ($null -eq $errorRaw) { '' } else { [string]$errorRaw.Trim() }
  Remove-Item $NativeOutputFile,$NativeErrorFile -Force -ErrorAction SilentlyContinue
  if ($exitCode -ne 0) {
    $detail = if ($errorText) { " - $errorText" } else { '' }
    throw "$Executable terminou com código ${exitCode}: $($Arguments -join ' ')$detail"
  }
}

function Invoke-Docker([string[]]$Arguments) {
  Invoke-Native $DockerPath $Arguments
}

Invoke-Native $DockerPath @('info') -Quiet
Invoke-Native 'git.exe' @('--version') -Quiet

$target = $env:NEXO_UPDATE_REF
if (-not $target) { throw 'NEXO_UPDATE_REF não definido.' }
if ($target -notmatch '^main$|^atualiza-v\d+\.\d+\.\d+([+-][A-Za-z0-9.-]+)?$|^v?\d+\.\d+\.\d+([+-][A-Za-z0-9.-]+)?$') { throw 'Referência de atualização rejeitada.' }

$backup = Join-Path $Root ('backups/agent-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $backup | Out-Null
if (Test-Path '.env') { Copy-Item '.env' $backup -Force }
if (Test-Path 'deploy/livekit.yaml') { Copy-Item 'deploy/livekit.yaml' $backup -Force }
Write-Output "Backup salvo em $backup"

Invoke-Native 'git.exe' @('fetch','origin','--prune','--tags')
Invoke-Native 'git.exe' @('checkout','--force',$target)

function Set-EnvValue([string]$Name, [string]$Value) {
  $path = Join-Path $Root '.env'
  $text = if (Test-Path $path) { Get-Content $path -Raw } else { '' }
  if ($text -match "(?m)^$Name=") {
    $text = [regex]::Replace($text, "(?m)^$Name=.*$", "$Name=$Value")
  } else { $text += "`r`n$Name=$Value`r`n" }
  Set-Content $path $text -Encoding UTF8
}
Set-EnvValue 'APP_VERSION' $target
Set-EnvValue 'LATEST_UPDATE_TAG' $target

Invoke-Docker @('compose','config','--quiet')
Invoke-Docker @('compose','pull')
Invoke-Docker @('compose','up','--build','-d')

Invoke-Docker @('compose','ps')
Write-Output 'Atualização Windows concluída.'
