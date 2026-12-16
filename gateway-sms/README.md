# Nexo SMS Gateway (separado do Chatinova)

Este diretório instala um serviço Docker independente do Compose principal do Chatinova. O servidor mantém uma fila no volume `gateway_data`. O app Android consulta a API e envia SMS pelo chip do aparelho. HTTPS é o modo recomendado; HTTP em IPv4 privado da LAN exige confirmação no app e deixa o token visível para quem puder monitorar essa rede.

## Instalação Ubuntu/Docker

Copie somente esta pasta para a VPS, entre nela e execute:

```bash
sudo bash install.sh
```

O instalador cria um `.env` privado com duas chaves aleatórias de 256 bits. Se o arquivo já existir, valida as chaves e corrige as permissões para `600`. Ele inicia apenas o serviço `gateway` deste diretório e verifica `/health`. Para atualizar depois de receber novas versões:

```bash
sudo bash update.sh
```

Comandos úteis:

```bash
docker compose ps
docker compose logs -f gateway
curl http://127.0.0.1:8787/health
```

Por padrão a porta fica ligada somente em `127.0.0.1`, para ser publicada por um proxy HTTPS, como Cloudflare Tunnel. Para um teste temporário na LAN, defina `GATEWAY_BIND` como o IPv4 privado do servidor, por exemplo `192.168.1.20`, e rode `sudo bash update.sh`. O app exibirá um aviso antes de aceitar `http://192.168.1.20:8787`. Use essa opção apenas em uma rede confiável; o token pode ser interceptado. Nunca use `0.0.0.0` nem um endereço público.

## Testes do servidor

O servidor usa apenas módulos nativos do Node.js. Com Node.js 22 instalado, execute:

```bash
cd server
npm test
```

Os testes cobrem autenticação, enfileiramento, limites, confirmação de envio, reivindicação expirada e rollback quando a gravação falha.

## Testar envio pela API

Leia `GATEWAY_API_KEY` no `.env` e execute:

```bash
curl -X POST http://127.0.0.1:8787/api/v1/messages \
  -H "X-API-Key: COLE_Gateway_API_KEY_AQUI" \
  -H 'Content-Type: application/json' \
  -d '{"to":"+5511999999999","text":"Teste do gateway próprio"}'
```

A resposta `202` significa que a mensagem entrou na fila. O Android consulta `/api/v1/device/next` a cada cinco segundos, envia pelo chip e confirma `/status` usando um token temporário da reivindicação. O servidor aceita até 60 mensagens por minuto e mantém até 1.000 mensagens aguardando envio por padrão. Esses limites podem ser alterados no `.env`.

## APK nativo

Abra `android/` no Android Studio. O projeto é Kotlin nativo, sem WebView. Gere o APK em **Build > Build APK(s)**. Instale o arquivo em um Android com chip e habilite a permissão de SMS. O app precisa permanecer aberto em primeiro plano; esta versão não tem um serviço Android de execução contínua. O app foi atualizado para a versão `0.2.0`: gere e instale esse APK para usar a confirmação segura por `claimToken`.

- URL: a URL HTTPS do hostname configurado no proxy, por exemplo `https://sms.seudominio.com`. Para teste temporário na LAN, use `http://192.168.1.20:8787` e confirme o aviso exibido pelo app.
- Token: valor de `GATEWAY_DEVICE_TOKEN` no `.env`.
- Identificador: nome único para o aparelho.

Toque em **Salvar e iniciar gateway**. Se escolher HTTP em um IP privado, o app pede confirmação porque o token trafega sem criptografia. Mantenha o app em primeiro plano e evite que o Android suspenda o aparelho. A tela informa se a solicitação SMS foi aceita e se o servidor gravou a confirmação. Nenhuma dessas etapas confirma a entrega pela operadora.

## Cloudflare Tunnel

Na VPS, instale `cloudflared`, crie um Tunnel no painel da Cloudflare e configure o hostname HTTPS escolhido para o serviço:

```text
http://127.0.0.1:8787
```

Se `GATEWAY_BIND` foi definido como um IP privado para a LAN, use esse IP como destino do Tunnel, por exemplo `http://192.168.1.20:8787`.

Depois instale o token do Tunnel como serviço:

```bash
sudo cloudflared service install SEU_TUNNEL_TOKEN
sudo systemctl enable --now cloudflared
```

No Android e no painel administrativo do Chatinova, use `https://sms.seudominio.com`. O Chatinova exige HTTPS para gateways remotos. Configure a chave `GATEWAY_API_KEY` no painel do Chatinova. O token `GATEWAY_DEVICE_TOKEN` fica somente no app Android. O Tunnel apenas encaminha HTTPS para a porta interna `8787`; ele não envia SMS.

## Limitações e segurança

Esta versão foi projetada para um aparelho. O app precisa ficar aberto em primeiro plano, com permissão de SMS, sinal e saldo/plano da operadora. O servidor aplica limite global de 60 mensagens por minuto, fila padrão de 1.000 mensagens e histórico padrão de 5.000 registros concluídos. O limite de taxa é mantido em memória e reinicia junto com o container. A porta interna permanece fixa em `8787`; `GATEWAY_PORT` altera somente a porta do host.

Se o aparelho enviar um SMS e não conseguir confirmar o estado ao servidor, a mensagem volta a ficar disponível após dois minutos. Isso pode causar um envio duplicado. A confirmação `sent` significa que o Android aceitou o pedido; a operadora pode não entregar a mensagem. Mantenha o `.env` fora do Git e faça backup do volume `gateway_data` se precisar preservar o histórico.
