# Agente de atualização dentro do Docker

O Chatinova possui um serviço separado chamado `update-agent`. Ele sobe junto com o restante do `docker compose` e não depende de tarefa agendada do Windows.

## Inicialização

Na pasta do projeto:

```powershell
cd C:\chatinova
git pull origin main
docker compose up -d --build
docker compose ps
```

O serviço deve aparecer como `chatinova-update-agent-1` ou com o nome equivalente definido pelo Compose.

Para acompanhar o agente:

```powershell
docker compose logs -f --tail=100 update-agent
```

## Variáveis obrigatórias

No `.env`, mantenha um token aleatório com pelo menos 32 caracteres:

```env
UPDATE_AGENT_TOKEN=token-privado-com-no-minimo-32-caracteres
UPDATE_AGENT_URL=http://caddy
UPDATE_AGENT_POLL_SECONDS=15
DOCKER_SOCKET=/var/run/docker.sock
```

Em uma instalação cujo backend esteja fora desta stack, `UPDATE_AGENT_URL` pode ser o endereço HTTPS público do Chatinova. O token do agente precisa ser igual ao `UPDATE_AGENT_TOKEN` usado pelo backend.

No instalador do Docker Desktop, `http://caddy` é usado porque o agente e o gateway estão na mesma rede interna do Compose. `127.0.0.1` não deve ser usado para alcançar outro serviço a partir do container do agente.

## Segurança

O Docker Socket é montado somente no serviço `update-agent`, nunca no container `app`. Esse socket concede ao agente controle equivalente ao Docker Engine; por isso, o agente aceita apenas jobs `database`, `web` e `full`, valida a referência de versão, cria backup e envia logs sanitizados ao backend. Não envie comandos arbitrários pelo painel.

O atualizador de aplicação não recria o serviço `update-agent` durante o próprio job, para que ele consiga enviar o callback final. Para atualizar a imagem do agente depois de uma alteração nele, execute manualmente:

```powershell
docker compose build update-agent
docker compose up -d update-agent
```

Não use `docker compose down -v`, porque isso remove volumes do banco, arquivos e certificados.
