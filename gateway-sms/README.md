# Nexo SMS Gateway (separado do Nexo Chat)

Este diretório é um projeto independente. Ele não usa o `compose.yaml`, banco, rede Docker ou instalador do Nexo Chat. O servidor mantém uma fila local em volume Docker e o aplicativo Android consulta essa fila por HTTPS (ou HTTP apenas para teste na rede local). O SMS é enviado pelo `SmsManager` usando o chip do aparelho.

## Instalação Ubuntu/Docker

Copie somente esta pasta para a VPS, entre nela e execute:

```bash
sudo bash install.sh
```

O instalador cria um `.env` com chaves aleatórias, monta apenas o serviço `gateway` deste diretório e verifica `/health`. Para atualizar depois de receber novas versões:

```bash
sudo bash update.sh
```

Comandos úteis:

```bash
docker compose ps
docker compose logs -f gateway
curl http://127.0.0.1:8787/health
```

Por padrão a porta fica ligada somente em `127.0.0.1`, para ser publicada pelo Cloudflare Tunnel. Para testar diretamente na rede local, edite `GATEWAY_BIND=0.0.0.0` no `.env` e rode `sudo bash update.sh`. Não exponha a porta com as chaves padrão.

## Testar envio pela API

Leia `GATEWAY_API_KEY` no `.env` e execute:

```bash
curl -X POST http://127.0.0.1:8787/api/v1/messages \
  -H "X-API-Key: COLE_Gateway_API_KEY_AQUI" \
  -H 'Content-Type: application/json' \
  -d '{"to":"+5511999999999","text":"Teste do gateway próprio"}'
```

A resposta `202` significa que a mensagem entrou na fila. O Android consulta `/api/v1/device/next` a cada cinco segundos, envia pelo chip e confirma em `/status`.

## APK nativo

Abra `android/` no Android Studio. O projeto é Kotlin nativo, sem WebView. Gere o APK em **Build > Build APK(s)**. Instale o arquivo em um Android com chip, habilite a permissão de SMS e preencha:

- URL: `https://sms.seudominio.com` quando usar Tunnel; para teste local, `http://192.168.1.15:8787`.
- Token: valor de `GATEWAY_DEVICE_TOKEN` no `.env`.
- Identificador: nome único para o aparelho.

Toque em **Salvar e iniciar gateway**. O app consulta a fila e exibe o último resultado. A confirmação `sent` indica que o Android aceitou a solicitação para o modem; ela não substitui a confirmação de entrega da operadora.

## Cloudflare Tunnel

Na VPS, instale `cloudflared`, crie um Tunnel no painel da Cloudflare e configure o hostname, por exemplo `sms.speacx.shop`, para o serviço:

```text
http://127.0.0.1:8787
```

Depois instale o token do Tunnel como serviço:

```bash
sudo cloudflared service install SEU_TUNNEL_TOKEN
sudo systemctl enable --now cloudflared
```

No Android, use `https://sms.speacx.shop`. O Tunnel é separado do gateway: ele apenas encaminha HTTPS para a porta local e não envia SMS por conta própria.

## Limitações e segurança

Esta primeira versão foi feita para um aparelho e uma fila pequena. Ela não depende de Twilio, Zenvia, TextBee ou outro provedor de SMS, mas depende da operadora do chip para a entrega. Troque as duas chaves antes do uso, mantenha o `.env` fora do Git e prefira HTTPS via Tunnel. O arquivo de fila fica no volume `gateway_data`; faça backup desse volume se precisar preservar o histórico.
