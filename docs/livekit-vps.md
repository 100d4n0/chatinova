# LiveKit no mesmo VPS do Nexo Chat

Este guia prepara o LiveKit Server auto-hospedado para chamadas em grupo. A integração do Nexo Chat agora emite tokens temporários no backend e oferece chamadas de grupo sem substituir as chamadas 1:1 existentes. O servidor LiveKit e o fluxo real de mídia ainda precisam ser configurados/testados no VPS.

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

## Configurar o Nexo Chat para usar o LiveKit

Depois de instalar o LiveKit, configure estas variáveis no ambiente do processo Node do Nexo (não no React):

```dotenv
LIVEKIT_URL=wss://rtc.seudominio.com
LIVEKIT_API_KEY=<chave gerada pelo LiveKit>
LIVEKIT_API_SECRET=<segredo gerado pelo LiveKit>
```

No Docker Compose, use `environment:` ligado a secrets/variáveis protegidas do host ou um `.env` local fora do Git. No Webdev, cadastre os três valores como secrets do projeto. Nunca coloque `LIVEKIT_API_SECRET` em `VITE_*`, no bundle do navegador, no `livekit.yaml` do repositório, em logs ou no GitHub. O navegador recebe apenas a URL WSS e um JWT de participante com validade de 5 minutos.

O backend confere que o usuário pertence a um grupo (canais e conversas diretas não são aceitos), cria uma sala com nome aleatório e limite de 32 participantes, e restringe o fim da sala ao iniciador ou a um admin/dono do grupo. O prefab React do LiveKit inclui controles de microfone, câmera, compartilhamento de tela e chat temporário. Se as variáveis não estiverem configuradas, o endpoint retorna erro explícito em vez de usar credenciais de desenvolvimento.

Após configurar as variáveis e reiniciar o app, teste com dois ou mais dispositivos em redes distintas. A integração de código e os tokens podem ser verificados localmente, mas o teste anterior nesta máquina não cobriu mídia WebRTC real, permissões de navegador, TURN/firewall nem chamada ponta a ponta.

## Referências oficiais

- [LiveKit — Virtual machines (Docker Compose, Caddy, DNS e firewall)](https://docs.livekit.io/transport/self-hosting/vm/)
- [LiveKit — Ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/)
- [LiveKit — Deploying LiveKit](https://docs.livekit.io/transport/self-hosting/deployment/)
- [LiveKit — Running locally](https://docs.livekit.io/transport/self-hosting/local/)
- [LiveKit — configuração de exemplo](https://github.com/livekit/livekit/blob/master/config-sample.yaml)
