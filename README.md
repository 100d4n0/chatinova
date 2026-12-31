# Chatinova

> Mensageria em React, Express, tRPC, Drizzle e MySQL, com chamadas de áudio/vídeo via LiveKit e armazenamento S3 compatível.

## Instalação do zero no Windows com Docker Desktop

Este procedimento instala a stack local de teste no Windows 10/11 com WSL 2. O aplicativo, MySQL, Redis, MinIO, LiveKit, Caddy e gateway SMS usam Docker Compose. O banco recebe as migrations automaticamente antes de o app iniciar.

### Requisitos

- Windows 10/11 x64, virtualização habilitada e WSL 2 atualizado.
- Git para Windows.
- Docker Desktop iniciado e engine em execução.
- IPv4 da máquina acessível pelos aparelhos da rede, se for abrir o app em outro dispositivo.

Se o WSL ainda não estiver instalado, abra PowerShell como administrador, execute e reinicie o Windows se solicitado:

```powershell
wsl --install
wsl --update
```

Instale o Docker Desktop pelo guia oficial, abra-o e espere iniciar. Confira no PowerShell:

```powershell
docker info
docker compose version
git --version
```

### Baixar e instalar

Abra PowerShell na pasta onde deseja guardar o projeto e execute:

```powershell
git clone https://github.com/100d4n0/chatinova.git
Set-Location .\chatinova
```

O script gera `.env`, `deploy/livekit.yaml` e `gateway-sms/.env` com segredos locais; valida os Compose; inicia MySQL, Redis e MinIO; configura e inicia o gateway SMS; compila as imagens; aplica migrations Drizzle; e inicia o aplicativo, Caddy e LiveKit. Não edite nem publique os arquivos privados gerados.

Para uma instalação local de teste, usando o IP da máquina:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-docker-desktop.ps1 -Ip 192.168.1.20
```

Troque `192.168.1.20` pelo IPv4 real do computador. Se omitir `-Ip`, o script tenta detectar o IP e pode perguntar qual interface usar. Por padrão, o endereço local é `http://<IP>:8080`. No navegador da mesma máquina também é possível usar `http://localhost:8080`.

Se quiser indicar agora o telefone da primeira conta administrativa, passe um telefone que você controla em E.164:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-docker-desktop.ps1 -Ip 192.168.1.20 -BootstrapAdminPhone +5511999991234
```

`BOOTSTRAP_ADMIN_PHONE` só promove essa conta a administradora depois de verificar o telefone por OTP e somente se ainda não existir administrador. Se não fornecer o parâmetro, a primeira conta telefônica verificada recebe o papel de administradora. Contas de bot não impedem novos cadastros.

O instalador cria o gateway SMS local e usa `https://<AppDomain>/sms` como URL padrão do backend. Sem domínio público roteado até esta máquina, o gateway continua disponível localmente, mas SMS OTP remoto não poderá ser entregue. O Android gateway precisa ser configurado com a URL/túnel público e `GATEWAY_DEVICE_TOKEN` do arquivo privado `gateway-sms/.env`.

### Confirmar a instalação

```powershell
docker compose ps
docker compose logs --tail=100 migrate app caddy livekit
Invoke-WebRequest http://localhost:8080/api/health -UseBasicParsing
Invoke-WebRequest http://localhost:8080/sms/health -UseBasicParsing
```

A migration deve terminar com código zero, o serviço `app` deve aparecer saudável e `/api/health` deve retornar `200`. O gateway local `/sms/health` também deve responder `200` através do Caddy.

Para verificar as tabelas e migrations sem acessar ou mostrar dados pessoais:

```powershell
$envFile = Get-Content .env
$mysqlUser = (($envFile | Where-Object { $_ -match '^MYSQL_USER=' } | Select-Object -First 1) -replace '^MYSQL_USER=','')
$mysqlPassword = (($envFile | Where-Object { $_ -match '^MYSQL_PASSWORD=' } | Select-Object -First 1) -replace '^MYSQL_PASSWORD=','')
$mysqlDatabase = (($envFile | Where-Object { $_ -match '^MYSQL_DATABASE=' } | Select-Object -First 1) -replace '^MYSQL_DATABASE=','')
docker compose exec -T mysql mysql -u$mysqlUser -p$mysqlPassword $mysqlDatabase -e 'SELECT COUNT(*) AS migrations_applied FROM __drizzle_migrations;'
```

Não compartilhe a saída de comandos que imprimam credenciais ou telefones.

## Publicar com domínio público

Uma instalação Docker Desktop no computador pessoal não ganha DNS público automaticamente. Para disponibilizar o serviço fora da LAN, configure domínios e um túnel/proxy público que encaminhe ao Caddy deste computador. HTTPS público para o chat e gateway é necessário para uso remoto; chamadas também precisam de DNS e encaminhamento das portas de mídia.

- Configure um hostname HTTPS para o chat, por exemplo `chat.seudominio.com`, encaminhado pelo túnel para `http://127.0.0.1:8080`.
- O gateway SMS já pode ser roteado por `https://chat.seudominio.com/sms`; o hostname externo `sms.seudominio.com` é opcional se seu proxy tiver um destino próprio.
- Configure um hostname separado para LiveKit, por exemplo `rtc.seudominio.com`, encaminhado ao serviço LiveKit conforme a configuração do seu túnel/proxy. O hostname deve resolver publicamente.
- Para acesso direto de mídia/chamadas, o host e o firewall do roteador/provedor precisam permitir TCP 7881 e UDP 3478, 7882 e 50000-50009. Não publique MySQL, Redis, MinIO ou a porta interna 7880 na Internet.
- Depois de configurar proxy, confira os registros DNS, certificado HTTPS, `/api/health` e `/sms/health` pelo domínio público.

O script de Docker Desktop não altera DNS, roteador, firewall do provedor, Cloudflare Tunnel nem configura certificados externos. Sem esses passos a instalação é somente local/LAN; câmera e microfone podem exigir HTTPS.

Depois de criar o túnel HTTPS do chat e o hostname de LiveKit, atualize as origens públicas no `.env` privado. Substitua os domínios pelos seus e mantenha o domínio do LiveKit distinto:

```dotenv
APP_DOMAIN=chat.seudominio.com
LIVEKIT_DOMAIN=rtc.seudominio.com
APP_ORIGIN=https://chat.seudominio.com
S3_ENDPOINT=https://chat.seudominio.com
LIVEKIT_URL=wss://rtc.seudominio.com
SMS_GATEWAY_URL=https://chat.seudominio.com/sms
```

No Cloudflare Tunnel, encaminhe `chat.seudominio.com` para `http://127.0.0.1:8080` e `rtc.seudominio.com` para `http://127.0.0.1:7880`. Mantenha o mapeamento direto das portas UDP de mídia do LiveKit; o túnel HTTP não encaminha UDP. Depois de alterar o `.env`, recrie o app e o Caddy:

```powershell
docker compose up -d --force-recreate app caddy
docker compose ps
docker compose logs --tail=100 app caddy livekit
```

As regras externas de DNS, Cloudflare, roteador e firewall ainda precisam apontar para a máquina/rede correta. Verifique os hostnames publicamente antes de testar login, uploads e chamadas.

## Atualizar depois de baixar mudanças do GitHub

No PowerShell, dentro de `C:\chatinova`:

```powershell
git pull --ff-only origin main
docker compose up --pull always --build -d
Set-Location .\gateway-sms
docker compose up --pull always --build -d
Set-Location ..
docker compose ps
docker compose logs --tail=100 migrate app
```

O serviço `app` espera a migration terminar com sucesso. Não remova volumes: MySQL, Redis, MinIO, certificados Caddy e fila SMS persistem neles.

Para recriar apenas o app após mudar código, sem recriar dependências:

```powershell
docker compose build app
docker compose up --no-deps -d app
```

## Comandos úteis

```powershell
# Status da stack principal
docker compose ps

# Logs do app, migrations, Caddy e LiveKit
docker compose logs -f app migrate caddy livekit

# Status e logs do gateway SMS (na pasta gateway-sms)
docker compose ps
docker compose logs -f gateway

# Parar sem apagar dados (na pasta principal)
docker compose down

# Parar o gateway sem apagar fila SMS (na pasta gateway-sms)
docker compose down
```

Não use `docker compose down -v` para uma parada comum: `-v` remove volumes e pode apagar banco, arquivos e fila SMS.

## Gateway SMS no Android

O gateway é um serviço separado do Compose principal e envia pelo chip do aparelho Android. No app nativo do gateway informe:

- URL HTTPS pública terminando em `/sms`, ou a URL HTTPS própria configurada no proxy.
- `GATEWAY_DEVICE_TOKEN` do arquivo privado `gateway-sms/.env`.
- Um identificador único do aparelho.

Mantenha o app Android aberto em primeiro plano, com SIM, sinal e permissão de SMS. A API aceitar a mensagem não confirma que a operadora a entregou. Não coloque o token do aparelho no Chatinova nem publique `.env`.

No painel administrativo **Configuração do aplicativo e SMS**, configure a URL HTTPS do gateway e `GATEWAY_API_KEY`; essa chave é diferente de `GATEWAY_DEVICE_TOKEN`. A configuração do painel prevalece sobre as variáveis de ambiente quando salva como par completo.

## Administrador inicial

A primeira conta cadastrada com telefone verificado vira administradora. Para escolher o telefone inicial, defina `BOOTSTRAP_ADMIN_PHONE` no `.env` privado em formato E.164 antes do cadastro. Ele só recebe administrador após OTP válido e se ainda não existir administrador. Não promova uma conta sem confirmar que pertence ao operador.

## Aplicativo Android Chatinova

O diretório `mobile/` contém o aplicativo Chatinova Expo/React Native. Configure `EXPO_PUBLIC_API_URL` em `mobile/.env` com `https://chat.seudominio.com/api/trpc`. Não coloque senhas, chaves de API ou tokens em variáveis `EXPO_PUBLIC_*`.

```powershell
Copy-Item mobile/.env.example mobile/.env
pnpm --dir mobile install
pnpm --dir mobile check
pnpm --dir mobile start
```

Alterações nativas exigem nova compilação/instalação do app; mudanças da interface web aparecem quando a WebView é reaberta.

## Desenvolvimento

```powershell
pnpm install --frozen-lockfile
pnpm dev
pnpm check
pnpm test
pnpm build
pnpm db:migrate
```

## Segurança e dados

- Segredos locais ficam em `.env`, `gateway-sms/.env` e `deploy/livekit.yaml`; nunca os envie ao GitHub.
- MySQL, Redis, MinIO e a porta de sinalização LiveKit 7880 não devem ser expostos diretamente à Internet.
- O HTTP local em `8080` é apenas teste em rede privada. Use HTTPS público via proxy/túnel para acesso remoto.
- Os volumes Docker mantêm banco, arquivos, certificados e fila do gateway após recriar contêineres. Faça backups antes de manutenção destrutiva.
