# Chatinova

> Mensageria em React, Express, tRPC, Drizzle e MySQL, com chamadas de áudio e vídeo via LiveKit auto-hospedado.

## Instalação

Escolha o método adequado para sua máquina. O instalador configura a stack e gera os segredos localmente.

### Ubuntu Server

Recomendado: Ubuntu 22.04 ou 24.04, acesso `sudo` e dois domínios apontados para o IP público do servidor: um para o chat e outro para o LiveKit.

Libere no firewall do provedor as portas TCP `80`, `443` e `7881`, e UDP `3478` e `7882`. O Caddy usa as portas `80` e `443`; se outro proxy já estiver ocupando essas portas, ajuste-o antes de instalar.

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash install.sh \
  --app-domain chat.seudominio.com \
  --livekit-domain rtc.seudominio.com
```

O instalador prepara Docker, MySQL, Redis, MinIO, LiveKit e Caddy, aplica as migrations existentes e inicia os serviços. Para acompanhar a instalação:

```bash
sudo docker compose ps
sudo docker compose logs -f app livekit caddy
```

### Docker Desktop no Windows

Abra o Docker Desktop e aguarde o estado **Running**. Em seguida, execute no PowerShell:

```powershell
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
powershell -ExecutionPolicy Bypass -File .\scripts\setup-docker-desktop.ps1
```

O instalador cria segredos locais e informa o endereço para abrir no navegador. Esse modo usa HTTP na rede local; não exponha o serviço à Internet. Câmera, microfone e chamadas podem exigir HTTPS e configuração adicional de rede.

### Docker Engine já instalado

Em um servidor com Docker Engine e Compose v2 ativos, use:

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash scripts/setup-docker.sh \
  --app-domain chat.seudominio.com \
  --livekit-domain rtc.seudominio.com
```

## Atualização

Em uma instalação Ubuntu, o instalador configura atualizações automáticas da aplicação. Consulte o timer e os registros com:

```bash
sudo systemctl status chatinova-update.timer
sudo journalctl -u chatinova-update.service -n 100 --no-pager
```

Para atualizar manualmente sem remover banco, arquivos ou certificados:

```bash
cd /caminho/para/chatinova
sudo bash scripts/update-docker.sh
```

## Aplicativo Android

O diretório `mobile/` contém o app Android Expo/React Native. Cadastro, login e conversas básicas continuam em telas nativas. Na lista de conversas, **Versão Web** abre a interface web em uma WebView opcional, sem substituir o modo nativo.

Configure `EXPO_PUBLIC_API_URL` em `mobile/.env` com o endereço HTTPS do backend, por exemplo `https://chat.seudominio.com/api/trpc`. A interface WebView usa a origem dessa URL por padrão; defina `EXPO_PUBLIC_WEB_UI_URL` se ela estiver em outro endereço HTTPS. Em um emulador Android, use `10.0.2.2` para acessar o computador host. Não coloque senhas ou chaves em variáveis `EXPO_PUBLIC_*`.

Administradores também podem definir a URL tRPC global dos celulares em **Painel da empresa → Configuração do aplicativo e SMS**. Um app instalado consulta essa URL ao abrir, usando o servidor que já conhece; uma instalação nova ainda precisa de uma URL de bootstrap no build ou informada uma vez na tela Servidor. Se a origem mudar, o app encerra a sessão anterior antes de conectar ao novo host. Para gravar a chave do gateway SMS pelo painel, use HTTPS e mantenha estável `ADMIN_SETTINGS_ENCRYPTION_KEY` (ou `SESSION_SECRET`/`MANUS_JWT_SECRET` como fallback); a chave é cifrada no servidor, nunca retornada à interface. As variáveis legadas `SMS_GATEWAY_URL` e `SMS_GATEWAY_API_KEY` continuam como fallback. A migration `0022_admin_mobile_gateway_settings.sql` deve ser aplicada ao banco antes de usar essas opções.

Atualizações da interface web publicada no servidor aparecem na WebView ao reabri-la. Alterações nas telas nativas, permissões ou dependências exigem uma nova compilação e instalação do app Android.

```bash
cp mobile/.env.example mobile/.env
pnpm --dir mobile install
pnpm --dir mobile check
pnpm --dir mobile start
```

## Desenvolvimento

```bash
pnpm dev                 # servidor de desenvolvimento
pnpm check               # verificação de tipos
pnpm test                # testes
pnpm build               # build de produção
pnpm start               # iniciar o build
pnpm db:migrate          # aplicar migrations existentes
```

## Segurança e dados

- A primeira conta cadastrada recebe o papel de administrador. O cadastro permanece aberto. Em instalações via Compose, `BOOTSTRAP_ADMIN_PHONE` pode indicar o telefone E.164 do admin de bootstrap enquanto ainda não há administradores.
- O banco, o Redis, os arquivos e os dados do Caddy usam volumes persistentes do Docker.
- Não publique `.env`, `deploy/livekit.yaml`, senhas ou chaves. Use `.env.example` como referência; os instaladores criam os arquivos privados localmente.
- Não exponha MySQL, Redis nem a porta de sinalização `7880` diretamente à Internet.
