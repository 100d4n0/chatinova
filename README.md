# NEXO CHAT EVOLUÇAO

## Instalar no Ubuntu Server

Substitua os domínios de exemplo pelos domínios apontados para o seu servidor.

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash install.sh --app-domain chat.seudominio.com --livekit-domain rtc.seudominio.com
```

## Instalar no Windows com Docker Desktop

Abra o Docker Desktop e aguarde aparecer **Running**. Execute no PowerShell:

```powershell
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
powershell -ExecutionPolicy Bypass -File .\scripts\setup-docker-desktop.ps1
```
