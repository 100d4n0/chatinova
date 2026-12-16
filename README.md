# Chatinova

> Mensageria em React, Express, tRPC, Drizzle e MySQL, com chamadas de áudio e vídeo via LiveKit auto-hospedado.

## Instalação

Escolha o método adequado para sua máquina. O instalador configura a stack e gera os segredos localmente.

### Ubuntu Server com domínio público

Use Ubuntu Server 22.04 ou 24.04, acesso `sudo` e dois nomes DNS apontados para o IP público do servidor. O domínio do chat e o do LiveKit precisam ser diferentes. As portas `80/tcp`, `443/tcp`, `7881/tcp`, `3478/udp` e `7882/udp` devem estar liberadas também no firewall do provedor.

Se `docker` ainda não estiver instalado, o instalador instala Docker Engine, Buildx e Compose v2 pelo repositório oficial do Docker. Se Docker já existir, ele exige Compose v2. O instalador também cria os segredos locais, configura o UFW e ativa atualizações automáticas do Ubuntu e do Chatinova. Revise as regras existentes do servidor antes de executá-lo.

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash install.sh \
  --app-domain chat.seudominio.com \
  --livekit-domain rtc.seudominio.com
```

Troque os dois domínios de exemplo pelos nomes DNS reais. O Caddy usa as portas `80` e `443`; resolva qualquer conflito com outro proxy antes da instalação. Para verificar os serviços e acompanhar os logs:

```bash
sudo docker compose ps
sudo docker compose logs -f app livekit caddy
```

### Ubuntu em rede local, sem domínio

Para uma instalação de teste em uma rede privada, use o IPv4 do computador Ubuntu no lugar de `192.168.1.20`:

```bash
sudo bash install.sh \
  --app-domain 192.168.1.20 \
  --livekit-domain 192.168.1.20 \
  --local-http \
  --direct-livekit
```

Abra `http://192.168.1.20` no computador ou em outro aparelho da mesma rede. Esse modo usa HTTP e não deve ser publicado na Internet. O instalador também configura UFW e ativa atualizações automáticas.

### Docker Desktop no Windows

Use Windows 10/11 compatível com [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/), WSL 2 atualizado e virtualização de hardware ativada. Se o WSL ainda não estiver instalado, abra PowerShell como administrador, execute os comandos abaixo e reinicie o computador quando solicitado:

```powershell
wsl --install
wsl --update
```

No PowerShell, baixe e instale o instalador oficial para o usuário atual. O arquivo vai para a pasta temporária, então o comando não depende de um download manual nem do nome do arquivo em `Downloads`:

```powershell
$installer = Join-Path $env:TEMP 'Docker Desktop Installer.exe'
curl.exe --fail --location --retry 3 --retry-delay 2 --silent --show-error 'https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe' -o $installer
if ($LASTEXITCODE -ne 0) { throw 'Falha ao baixar o instalador oficial do Docker Desktop.' }
if (-not (Test-Path -LiteralPath $installer)) { throw 'O instalador não foi encontrado após o download.' }
$process = Start-Process -FilePath $installer -Wait -PassThru -ArgumentList 'install', '--user'
if ($process.ExitCode -ne 0) { throw "O instalador do Docker Desktop retornou o código $($process.ExitCode)." }
```

O comando usa o instalador x64 publicado pelo Docker. Para Windows com processador Arm, escolha a versão Arm no [guia oficial do Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/).

Abra Docker Desktop pelo menu Iniciar e espere ele indicar que está em execução. Confira Docker e Compose v2 no PowerShell:

```powershell
docker version
docker compose version
```

Com Git instalado, clone o projeto e rode o instalador local:

```powershell
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-docker-desktop.ps1
```

O script gera segredos, inicia os contêineres e mostra o endereço HTTP. Por padrão, a porta é `8080`; se ele perguntar o IP, informe o IPv4 do computador na rede local. Se o IP for detectado incorretamente, passe-o explicitamente, por exemplo:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-docker-desktop.ps1 -Ip 192.168.1.20
```

Esse modo HTTP serve apenas para teste em rede privada. Não exponha o serviço à Internet. Câmera, microfone e chamadas podem exigir HTTPS e configuração adicional de rede.

### Ubuntu com Docker Engine já instalado

Se Docker Engine e Compose v2 já estiverem ativos, use o instalador da stack:

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash scripts/setup-docker.sh \
  --app-domain chat.seudominio.com \
  --livekit-domain rtc.seudominio.com
```

Para instalar Docker Engine manualmente, siga as instruções oficiais para [Ubuntu](https://docs.docker.com/engine/install/ubuntu/) e confirme que `docker compose version` mostra Compose v2 antes de rodar o comando acima. O instalador Ubuntu `install.sh` faz essa preparação automaticamente quando necessário.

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

## Gateway SMS com chip Android

O diretório [`gateway-sms/`](gateway-sms/README.md) contém um serviço Docker independente e um app Android nativo que envia SMS pelo chip do aparelho. Ele não é iniciado pelo Compose principal do Chatinova. Siga o README do gateway para instalar o serviço e publicar sua API por HTTPS.

No painel **Configuração do aplicativo e SMS**, informe a URL HTTPS do gateway e `GATEWAY_API_KEY`. O token `GATEWAY_DEVICE_TOKEN` fica apenas no app Android. O aparelho precisa ter SIM, permissão de SMS e o app aberto em primeiro plano. Para teste temporário, o app aceita HTTP em IP privado da LAN após mostrar um aviso; a conexão do Chatinova com gateways remotos continua exigindo HTTPS.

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
