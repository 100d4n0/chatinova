# Nexo Chat — Mensageria para SaaS

Aplicação de mensagens em React, Express, tRPC, Drizzle e MySQL, com chamadas diretas 1:1 e chamadas em grupo via LiveKit auto-hospedado.

## Instalação em Ubuntu

Recomendado: Ubuntu Server 22.04 ou 24.04, acesso `sudo`, pelo menos dois nomes DNS apontados para o IP público do servidor (um para o chat e outro para o LiveKit), e portas TCP 80/443, TCP 7881 e UDP 3478/50000–60000 permitidas no firewall do provedor. O instalador não altera as regras do firewall.

O Caddy desta stack usa as portas TCP 80/443. Se já houver Nginx, Caddy, Traefik ou outro serviço ocupando essas portas, integre os domínios ao proxy existente antes de instalar; não execute dois proxies tentando publicar as mesmas portas.

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash scripts/install-ubuntu.sh --app-domain chat.seudominio.com --livekit-domain rtc.seudominio.com
```

O script usa o repositório APT oficial do Docker se o Engine ainda não estiver instalado; depois gera segredos locais, prepara LiveKit/Redis, constrói o app, aplica as migrations e inicia a stack. Ele não remove pacotes conflitantes nem sobrescreve arquivos de configuração existentes.

## Instalação com Docker já instalado

Em Ubuntu, Debian ou outro host com Docker Engine, Compose v2 e daemon ativos:

```bash
git clone https://github.com/100d4n0/chatinova.git
cd chatinova
sudo bash scripts/setup-docker.sh --app-domain chat.seudominio.com --livekit-domain rtc.seudominio.com
```

A stack inclui Nexo Chat, MySQL, Redis, LiveKit e Caddy com certificados TLS automáticos. Os dados do banco, Redis e Caddy ficam em volumes Docker. Para acompanhar o estado e os logs:

```bash
sudo docker compose ps
sudo docker compose logs -f app livekit caddy
```

Acesse `https://chat.seudominio.com`. O domínio `rtc.seudominio.com` atende sinalização WSS; o tráfego de mídia WebRTC exige as portas UDP configuradas acima. Se a instalação Docker publicar portas diretamente, observe que regras `ufw`/`firewalld` podem não se aplicar como esperado; confira também o firewall do provedor e as regras Docker (`DOCKER-USER`). Não exponha MySQL, Redis nem a porta de sinalização 7880 diretamente à Internet.

A primeira conta cadastrada recebe papel de administrador. O cadastro permanece aberto no código atual: publique o domínio somente se aceitar novos cadastros ou proteja o acesso por uma política externa adequada.

## O que está e não está incluído

As conversas e contas usam o MySQL da stack, e as chamadas em grupo usam o LiveKit local com chaves geradas pelo instalador. O script de configuração de mídia não foi testado ponta a ponta em um VPS público; áudio/vídeo reais dependem de DNS, TLS, permissões de microfone/câmera e firewall WebRTC. A captura enviada durante o teste visual mostrou uma chamada 1:1 em estado “Em chamada”, com controles de microfone, som e encerramento visíveis. Isso confirma a renderização dos controles, não a transmissão de áudio: a tentativa feita no navegador do Sandbox encontrou “Requested device not found”.

**Anexos e recursos de IA não são independentes nesta versão.** Upload/download de arquivos e o assistente de IA dependem de `MANUS_API_URL` e `MANUS_API_KEY`. Esses campos ficam vazios por padrão no `.env`; configure-os com credenciais válidas de um serviço compatível antes de usar anexos e IA. Não substitua por chaves de desenvolvimento. Não versione `.env` nem `deploy/livekit.yaml`; ambos contêm segredos. Para editar a configuração, preserve cópias de segurança privadas e rode `sudo docker compose up -d` após a mudança.

Chamadas diretas 1:1 continuam sendo chamadas entre navegadores e precisam de HTTPS e conectividade de mídia entre os pares. O LiveKit desta stack habilita UDP de mídia e TURN/UDP; redes muito restritivas que bloqueiam UDP podem exigir uma configuração adicional de TURN/TLS.

## Desenvolvimento

- `pnpm dev`: servidor de desenvolvimento (porta padrão 3000).
- `pnpm build` / `pnpm start`: compilar e servir `dist/index.js` e `dist/public/`.
- `pnpm db:migrate`: aplicar migrations existentes. `pnpm db:push`: gerar e aplicar alterações de schema.
- `pnpm check` / `pnpm test`: verificação de tipos e testes.
- `docker compose up --build -d`: reconstruir e iniciar a instalação já configurada.
- `docker compose down`: parar a stack sem apagar volumes. **Não use `docker compose down -v`** se quiser preservar banco e dados.

## Referências de implantação

- [Guia VPS/LiveKit](docs/livekit-vps.md)
- [Instalação oficial do Docker Engine no Ubuntu](https://docs.docker.com/engine/install/ubuntu/)
- [Implantação auto-hospedada do LiveKit](https://docs.livekit.io/transport/self-hosting/deployment/)
- [Portas e firewall do LiveKit](https://docs.livekit.io/transport/self-hosting/ports-firewall/)
- [Configuração de ambiente no Caddyfile](https://caddyserver.com/docs/caddyfile/concepts#environment-variables)
