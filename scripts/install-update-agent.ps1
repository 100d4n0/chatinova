# Registra o agente do Chatinova para iniciar automaticamente no logon do Windows.
$ErrorActionPreference = 'Stop'
$RootValue = if ($env:CHATINOVA_ROOT_DIR) { $env:CHATINOVA_ROOT_DIR } else { Split-Path $PSScriptRoot -Parent }
$Root = [System.IO.Path]::GetFullPath($RootValue)
$Agent = Join-Path $Root 'scripts\update-agent.ps1'
if (-not (Test-Path $Agent)) { throw "Agente não encontrado: $Agent" }
$TaskName = 'Chatinova Update Agent'
$PowerShell = Join-Path $PSHOME 'powershell.exe'
$Action = New-ScheduledTaskAction -Execute $PowerShell -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$Agent`""
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$Principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$Settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Days 3650) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Principal $Principal -Settings $Settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "Agente instalado e iniciado automaticamente: $TaskName" -ForegroundColor Green
Write-Host "Logs: $(Join-Path $Root 'logs\update-agent.log')"
