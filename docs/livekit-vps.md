# LiveKit no mesmo VPS do Nexo Chat

Este guia prepara o LiveKit Server auto-hospedado para chamadas em grupo. Ele pode compartilhar o VPS com o Nexo Chat, mas o servidor de mídia e o aplicativo ainda não estão integrados: o Nexo Chat atual continua usando chamadas 1:1 WebRTC e ainda não emite tokens LiveKit nem inicia salas de grupo.

## Teste feito nesta máquina

O ambiente de desenvolvimento não tinha Docker. Para validar o servidor sem alterar o projeto, baixei o binário oficial LiveKit Server `v1.14.0` para Linux ARM64, validei o SHA-256 publicado pelo projeto LiveKit e executei em modo de desenvolvimento preso a `127.0.0.1`. O servidor respondeu HTTP 200 e a API autenticada `RoomService.CreateRoom` criou uma sala.

Esse é um teste do processo e da API de controle, **não** um teste de imagem Docker, câmera/microfone, tráfego WebRTC entre dois dispositivos, firewall ou desempenho. A chave `devkey`/segredo `secret` do modo de desenvolvimento serve apenas para esse teste local; nunca use esse par em produção.

## Caminho recomendado para o VPS

Recomendação inicial: Ubuntu Server 24.04 LTS, domínio próprio apontado para o IP público do VPS e Docker Compose. A documentação oficial do LiveKit também menciona que o instalador foi testado em Ubuntu e Amazon Linux; Debian pode funcionar, mas o guia oficial de VM não declara o mesmo nível de teste para Debian.

O instalador oficial de VM gera a configuração de LiveKit, Caddy (TLS) e Redis. No VPS, reserve nomes DNS para o endpoint de mídia, por exemplo `rtc.seudominio.com`, e para TURN, por exemplo `turn.seudominio.com`, ambos apontando para o IP público do servidor. Não compartilhe nem versione o `livekit.yaml`: ele contém os pares de chave/segredo que autenticam o servidor.

### 1. Gerar os arquivos oficiais

Com Docker disponível, execute no computador de preparação ou no VPS, dentro de uma pasta vazia:

```bash
mkdir -p ~/nexo-livekit-config
cd ~/nexo-livekit-config
docker pull livekit/generate
docker run --rm -it -v "$PWD:/output" livekit/generate
```

Siga o assistente, informando os domínios e as opções do servidor. O gerador cria uma pasta com `docker-compose.yaml`, `livekit.yaml`, `caddy.yaml`, `redis.conf` e um `init_script.sh` ou arquivo `cloud_init`.

### 2. Instalar no Ubuntu do VPS

Copie o diretório gerado para o VPS e revise os arquivos, principalmente os domínios, portas e chaves. O script oficial de inicialização instala Docker/Compose, coloca a configuração em `/opt/livekit` e registra o serviço `livekit-docker` no systemd. A própria documentação LiveKit indica rodar o `init_script.sh` com `sudo` em VMs compatíveis:

```bash
cd ~/nexo-livekit-config/SEU-DIRETORIO-GERADO
sudo chmod 600 livekit.yaml
sudo ./init_script.sh
sudo systemctl status livekit-docker
cd /opt/livekit
sudo docker compose ps
sudo docker compose logs --tail=100
```

O script de instalação altera o sistema operacional e instala serviços; leia-o antes de executá-lo. Depois da instalação, mantenha o `livekit.yaml` legível somente pelo administrador. Faça backup seguro dessa configuração: perder o segredo invalida a autenticação do servidor e da aplicação.

### 3. Abrir DNS e firewall

Abra as portas abaixo no firewall do provedor e no firewall do VPS, conforme a configuração gerada:

| Porta | Protocolo | Uso |
|---|---|---|
| 80 | TCP | Emissão/renovação de certificado TLS |
| 443 | TCP | HTTPS/WSS e, quando configurado, TURN/TLS |
| 7881 | TCP | ICE/WebRTC por TCP quando UDP não funciona |
| 3478 | UDP | TURN/UDP opcional |
| 50000–60000 | UDP | Mídia ICE/WebRTC por UDP |

A API/WebSocket na porta 7880 normalmente fica atrás do proxy TLS e não deve ser exposta diretamente à internet. Confirme a configuração final com as portas que o gerador colocou no `livekit.yaml` e no Compose. A rede UDP é essencial: abrir apenas 80/443 não basta para a melhor conectividade de áudio/vídeo.

### 4. Compartilhar o VPS com o Nexo Chat

Os dois serviços podem rodar no mesmo VPS: o Nexo atende HTTP na porta interna 3000 e o LiveKit sinaliza na 7880, além das portas de mídia. Em uma instalação consolidada, o Compose terá os serviços de chat, banco e LiveKit, e um único proxy TLS encaminhará o domínio do chat ao Nexo e o domínio de mídia ao LiveKit.

**Não inicie dois proxies tentando ocupar as portas 80/443.** O gerador LiveKit instala Caddy; se o VPS já tiver Caddy, Nginx, Traefik ou painel usando essas portas, é necessário integrar as rotas num proxy compartilhado antes de subir os dois conjuntos. O suporte TURN/TLS também depende da configuração gerada; não substitua essa configuração por um `reverse_proxy` genérico sem validar o transporte TURN.

Há ainda uma etapa de portabilidade do aplicativo: atualmente uploads de anexos e o assistente de IA usam `MANUS_API_URL`/`MANUS_API_KEY`, enquanto os dados do chat usam MySQL (`DATABASE_URL`). Para o chat ser totalmente independente e instalado em um único `docker compose up`, será preciso escolher/manter um provedor para esses recursos ou migrar anexos para armazenamento compatível com S3 (por exemplo, MinIO) e substituir/configurar a integração de IA. O Compose final deverá incluir esse requisito explicitamente; este guia não afirma que os recursos Manus foram migrados.

## Integração futura com chamadas em grupo

Quando o LiveKit estiver instalado, a integração do Nexo deve manter `LIVEKIT_URL`, `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` somente no ambiente do servidor. O backend autenticará o usuário, verificará se ele pertence à conversa/grupo, criará nomes de sala opacos e emitirá tokens temporários com permissões mínimas. O segredo da API nunca vai para o código React, variáveis `VITE_*`, imagem pública ou GitHub. O navegador recebe somente a URL pública WSS e o token temporário do participante.

## Referências oficiais

- [LiveKit — Virtual machines (Docker Compose, Caddy, DNS e firewall)](https://docs.livekit.io/transport/self-hosting/vm/)
- [LiveKit — Ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/)
- [LiveKit — Deploying LiveKit](https://docs.livekit.io/transport/self-hosting/deployment/)
- [LiveKit — Running locally](https://docs.livekit.io/transport/self-hosting/local/)
- [LiveKit — configuração de exemplo](https://github.com/livekit/livekit/blob/master/config-sample.yaml)
