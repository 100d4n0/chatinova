@echo off
setlocal
cd /d "%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-update-agent.ps1"
if errorlevel 1 (
  echo.
  echo Falha ao instalar o agente. Consulte a mensagem acima.
  pause
  exit /b 1
)
echo.
echo Agente instalado e iniciado. Esta janela pode ser fechada.
timeout /t 5 /nobreak >nul
