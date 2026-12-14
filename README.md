# Nexo Chat — Mensageria para SaaS

Aplicação de mensagens em React, Express, tRPC, Drizzle e MySQL, com chamadas diretas 1:1 e chamadas em grupo via LiveKit auto-hospedado.

## Instalação em Ubuntu

Recomendado: Ubuntu Server 22.04 ou 24.04, acesso `sudo`, pelo menos dois nomes DNS apontados para o IP público do servidor (um para o chat e outro para o LiveKit), e portas TCP 80/443, TCP 7881 e UDP 3478/7882 permitidas no firewall do provedor. O instalador configura o UFW local, mas o firewall do provedor precisa ser liberado separadamente.

O Caddy desta stack usa as portas TCP 80/443. Se já houver Nginx, Caddy, Traefik ou outro serviço ocupando essas portas, integre os domínios ao proxy existente antes de instalar; não execute dois proxies tentando publicar as mesmas portas.

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash install.sh --app-domain chat.seudominio.com --livekit-domain rtc.seudominio.com
```

O `install.sh` é o instalador único: instala e configura Docker/Compose, atualizações automáticas do Ubuntu, firewall UFW, MySQL, Redis, MinIO/S3, LiveKit e Caddy. Também configura o Docker para usar UDP multiplexado em uma única porta (`7882`), constrói o app, aplica as migrations e inicia a stack. Esse modo é ideal para teste e poucos usuários. Ele não remove pacotes conflitantes nem sobrescreve arquivos de configuração existentes. Se já houver `/etc/docker/daemon.json`, uma cópia é preservada em `/etc/docker/daemon.json.chatinova.backup` antes da alteração.

Para uma máquina somente na rede local, use dois nomes diferentes apontando para o mesmo IP e acrescente `--local-http`. Esse modo não tenta emitir certificado público: o chat fica em HTTP e o LiveKit em WS. Exemplo para `192.168.1.15`:

```bash
sudo bash install.sh \
  --app-domain chat.192.168.1.15.nip.io \
  --livekit-domain rtc.192.168.1.15.nip.io \
  --local-http
```

Acesse `http://chat.192.168.1.15.nip.io` a partir de um dispositivo na mesma rede. Câmera e microfone podem continuar bloqueados por navegadores em HTTP; para chamadas completas, use HTTPS local ou um domínio público.

Para testar sem `.nip.io`, use o LiveKit diretamente na porta 7880, com o mesmo IP local:

```bash
sudo bash install.sh \
  --app-domain 192.168.1.15 \
  --livekit-domain 192.168.1.15 \
  --local-http \
  --direct-livekit
```

Nesse modo, use `http://192.168.1.15` para o chat e `ws://192.168.1.15:7880` para o LiveKit. Libere TCP 7880 na rede local. Esse modo é apenas para teste; chamadas WebRTC podem exigir HTTPS em navegadores móveis.

Ao concluir, o instalador habilita `chatinova-update.timer`, que verifica o GitHub e atualiza a aplicação e as imagens Docker diariamente por volta de 04:00, preservando `.env`, `deploy/livekit.yaml` e os volumes Docker. O Ubuntu também fica com `unattended-upgrades` habilitado para atualizações automáticas de pacotes. Para consultar:

```bash
sudo systemctl status chatinova-update.timer
sudo systemctl status apt-daily-upgrade.timer
sudo journalctl -u chatinova-update.service -n 100 --no-pager
```

O UFW libera SSH, HTTP, HTTPS e as portas do LiveKit. O firewall da empresa provedora da VPS é externo e ainda precisa permitir as mesmas portas.

Para atualizar uma instalação existente sem apagar banco, arquivos ou certificados:

```bash
cd /caminho/para/chatinova
sudo bash scripts/update-docker.sh
```

O script agora atualiza para a **tag de release mais recente** (não para `main`), confere o healthcheck e volta automaticamente para a versão anterior se a nova não subir. Para fixar uma versão específica, use `NEXO_UPDATE_REF=v0.4.0`; para exigir tags assinadas, use `REQUIRE_SIGNED_TAGS=1`.

## Backup e restauração

```bash
sudo bash scripts/backup.sh                  # executa agora
sudo bash scripts/backup.sh --install-timer  # backup diário às 03:15 via systemd
```

O script gera `mysqldump` comprimido e espelha o bucket de anexos para `/var/backups/chatinova`, com retenção de 30 dias (`BACKUP_RETENTION_DAYS`) e checksum SHA-256. Copie essa pasta para fora do servidor e **teste o restore** de tempos em tempos — as instruções estão no topo do próprio script.

## Variáveis de segurança

| Variável | Padrão | Função |
| --- | --- | --- |
| `SESSION_SECRET` | gerada pelo instalador | Assina os tokens curtos de download de anexos. Trocar invalida apenas links abertos. |
| `COOKIE_SAME_SITE` | `lax` | Use `none` somente em previews incorporados cross-site. |
| `BOOTSTRAP_ADMIN_EMAIL` | vazio | Só este e-mail vira administrador no cadastro. Vazio = primeiro cadastro vira admin. |
| `FRAME_ANCESTORS` | `'self'` | Origens autorizadas a incorporar o app em iframe (CSP). |
| `CSP_CONNECT_SRC` | `'self' https: wss:` | Origens permitidas em `connect-src` (REST, SSE e LiveKit). |
| `NEXO_UPDATE_REF` | última tag | Versão usada pelo atualizador automático. |
| `REQUIRE_SIGNED_TAGS` | `0` | `1` exige assinatura GPG válida na tag antes de atualizar. |

O servidor envia `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy: no-referrer` e uma CSP restritiva em produção. Downloads usam `/api/files/:id?ft=<token>` com validade de 10 minutos, por isso o token de sessão nunca aparece em URLs, histórico ou logs.

Para trocar uma instalação local para domínios reais, confirme que `chat.seu-dominio` e `rtc.seu-dominio` apontam para o IP do servidor e execute o setup novamente sem `--local-http` nem `--direct-livekit`. O setup atualiza os endereços, restaura a rota do LiveKit no Caddy e preserva os volumes.

## Instalação com Docker já instalado

Em Ubuntu, Debian ou outro host com Docker Engine, Compose v2 e daemon ativos:

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash scripts/setup-docker.sh --app-domain chat.seudominio.com --livekit-domain rtc.seudominio.com
```

A stack inclui Nexo Chat, MySQL, Redis, storage S3 compatível, LiveKit e Caddy com certificados TLS automáticos. O padrão usa `pgsty/minio` (fork compatível mantido pela comunidade) e `pgsty/mc`, porque as imagens antigas `minio/minio` e `minio/mc` deixaram de ser distribuídas no Docker Hub. Banco, Redis, objetos e Caddy ficam em volumes Docker persistentes. O storage não publica sua porta à Internet; o Caddy encaminha o caminho do bucket pelo domínio HTTPS do chat. Para acompanhar o estado e os logs:

```bash
sudo docker compose ps
sudo docker compose logs -f app livekit caddy
```

Acesse `https://chat.seudominio.com`. O domínio `rtc.seudominio.com` atende sinalização WSS; o tráfego de mídia WebRTC exige as portas UDP configuradas acima. Se a instalação Docker publicar portas diretamente, observe que regras `ufw`/`firewalld` podem não se aplicar como esperado; confira também o firewall do provedor e as regras Docker (`DOCKER-USER`). Não exponha MySQL, Redis nem a porta de sinalização 7880 diretamente à Internet.

A primeira conta cadastrada recebe papel de administrador. O cadastro permanece aberto no código atual: publique o domínio somente se aceitar novos cadastros ou proteja o acesso por uma política externa adequada.

## Aplicativo Android nativo (MVP inicial)

O diretório `mobile/` contém um cliente Expo/React Native com componentes nativos — sem WebView. A primeira etapa inclui cadastro/login, lista de conversas, leitura e envio de mensagens de texto. Chamadas nativas, anexos no app, notificações e recursos avançados ainda não estão implementados; chamadas e anexos continuam disponíveis apenas nos fluxos web existentes.

Configure um backend Nexo Chat acessível pelo dispositivo, copiando `mobile/.env.example` para `mobile/.env` e ajustando `EXPO_PUBLIC_API_URL` para a URL HTTPS do endpoint tRPC (por exemplo, `https://chat.seudominio.com/api/trpc`). Em emulador Android com backend no computador, use `10.0.2.2` em vez de `localhost`; em aparelho físico, o host deve ser alcançável pela rede. Não coloque senhas, tokens ou chaves em variáveis `EXPO_PUBLIC_*`.

```bash
pnpm --dir mobile install
pnpm --dir mobile check
pnpm --dir mobile start
```

`pnpm --dir mobile android` tenta abrir um emulador Android já instalado. `pnpm --dir mobile export:android` exporta o bundle JavaScript; isso **não** compila nem entrega um APK/AAB. A geração/assinatura do instalador e publicação na Play Store ficam para uma etapa própria.

## O que está e não está incluído

As conversas e contas usam o MySQL da stack, e as chamadas em grupo usam o LiveKit local com chaves geradas pelo instalador. O script de configuração de mídia não foi testado ponta a ponta em um VPS público; áudio/vídeo reais dependem de DNS, TLS, permissões de microfone/câmera e firewall WebRTC. A captura enviada durante o teste visual mostrou uma chamada 1:1 em estado “Em chamada”, com controles de microfone, som e encerramento visíveis. Isso confirma a renderização dos controles, não a transmissão de áudio: a tentativa feita no navegador do Sandbox encontrou “Requested device not found”.

**Anexos e avatares são armazenados no MinIO auto-hospedado.** Anexos ficam privados e só são baixados por URLs curtas emitidas pelo handler autenticado após verificar associação à conversa; apenas `public/avatars/` permite leitura anônima. O instalador gera credenciais locais, provisiona o bucket e persiste objetos em volume Docker. A porta MinIO 9000 não é publicada no host. O assistente de IA ainda pode depender de `MANUS_API_URL` e `MANUS_API_KEY`; esta alteração não migra os recursos de IA. Não versione `.env` nem `deploy/livekit.yaml`, que contêm segredos. Para editar a configuração, preserve cópias de segurança privadas e rode `sudo docker compose up -d` após a mudança.

Chamadas diretas 1:1 continuam sendo chamadas entre navegadores e precisam de HTTPS e conectividade de mídia entre os pares. O LiveKit desta stack habilita UDP de mídia e TURN/UDP; redes muito restritivas que bloqueiam UDP podem exigir uma configuração adicional de TURN/TLS.

## Desenvolvimento

- `pnpm dev`: servidor de desenvolvimento (porta padrão 3000).
- `pnpm build` / `pnpm start`: compilar e servir `dist/index.js` e `dist/public/`.
- `pnpm db:migrate`: aplicar migrations existentes. `pnpm db:push`: gerar e aplicar alterações de schema.
- `pnpm check` / `pnpm test`: verificação de tipos e testes.
- `docker compose up --build -d`: reconstruir e iniciar a instalação já configurada.
- `sudo bash scripts/update-docker.sh`: atualizar o código e as imagens preservando os volumes, `.env` e `deploy/livekit.yaml`.
- `docker compose down`: parar a stack sem apagar volumes. **Não use `docker compose down -v`** se quiser preservar banco e dados.

## Referências de implantação

- [Guia VPS/LiveKit](docs/livekit-vps.md)
- [Instalação oficial do Docker Engine no Ubuntu](https://docs.docker.com/engine/install/ubuntu/)
- [Implantação auto-hospedada do LiveKit](https://docs.livekit.io/transport/self-hosting/deployment/)
- [Portas e firewall do LiveKit](https://docs.livekit.io/transport/self-hosting/ports-firewall/)
- [Configuração de ambiente no Caddyfile](https://caddyserver.com/docs/caddyfile/concepts#environment-variables)

## Autenticação por telefone (OTP)

A autenticação usa OTP local de 6 dígitos com validade de 5 minutos. Configure no ambiente **somente do servidor** `SMS_GATEWAY_URL`, `SMS_GATEWAY_API_KEY` e `OTP_CODE_SECRET` (segredo aleatório com pelo menos 32 caracteres). O gateway recebe `POST /api/v1/messages`; HTTP 202 significa apenas que a mensagem foi enfileirada, não que foi entregue. Sem gateway/segredo configurado, a operação falha sem simular sucesso nem expor o código. Os limites separados de solicitação e verificação são por IP e telefone e usam Redis compartilhado quando `REDIS_URL` está configurado.