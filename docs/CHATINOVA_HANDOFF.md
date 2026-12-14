# Chatinova — handoff entre tarefas

| Campo | Valor |
|---|---|
| Repositório | `100d4n0/chatinova` |
| Branch de trabalho | `fix/security-and-upload-limits` |
| Base do PR | `main` |
| PR draft | [#2 — revisão e sincronização](https://github.com/100d4n0/chatinova/pull/2) |
| Registro geral | [`projeto.md`](../projeto.md) |

## Contrato de colaboração

Antes de começar outra implantação no Chatinova, responda ao [comentário de coordenação do PR #2](https://github.com/100d4n0/chatinova/pull/2#issuecomment-7683745295) com: (1) números das opções já feitas/ativas; (2) o que foi testado e em qual plataforma; (3) implementações que faltam; (4) se você já está cuidando do Story de foto escura; e (5) qual escopo deve ficar com esta tarefa. A tarefa atual pausou novas mudanças no visualizador de Stories até esse alinhamento, para evitar duas implementações da mesma função.

O PR está em modo draft e reúne os commits do branch desde `main`, incluindo trabalho-base e as opções 1–5. Não fazer merge sem autorização explícita do proprietário.

## Situação do projeto

As opções 1–4 foram concluídas antes deste trabalho. A opção 5, localização ao vivo, foi implementada e testada: `e899496` acrescenta serviço, endpoints, schema/migration e controles Android; `38e229c` inclui o painel web. A migration `db/0017_live_location_sessions.sql` foi aplicada ao Preview após backup reversível, que permaneceu local e não foi versionado. A localização é opt-in, só em conversa direta, foreground, dura no máximo uma hora, permite parada manual, oculta pontos sem heartbeat recente e não cria histórico como mensagens. A opção 6 ainda não começou.

`b5f3a0b` corrige o seletor Android de Stories para fotos e vídeos, preserva o MIME no upload e acrescenta player `expo-video`; typecheck e export Android passaram. **Isso não resolve nem confirma o relato separado de foto cross-account escura.**

## Pendência de Stories

Relato: outro usuário abre um Story de foto e o visualizador fica escuro, sem mostrar a imagem. A causa não foi confirmada. O Preview abriu na tela de login durante esta revisão, portanto não há captura autenticada nem resultado de Network; também falta confirmar se o caso ocorre no web, no Android ou nos dois.

Fluxo a examinar: cliente (`client/src/components/chat/StoriesTray.tsx` / `mobile/src/components/StoriesTray.tsx`) → `files.presignStory` / `chat.storyMedia` em `server/routers.ts` → `storyUpload`, `createStory`, `listStories` e `storyMediaUrl` em `server/chat/stories.ts` → `presignDownload` em `server/chat/storage.ts`. `storyMediaUrl` verifica expiração, key e conversa direta e devolve uma URL assinada; o cliente web a usa em `<img>`, o Android em `<Image>`. Anexos comuns entram por `/api/files/:id`. Uma URL S3/MinIO ou assinatura incorreta é hipótese a investigar, não causa comprovada.

## Teste de reprodução

Com contas A e B que compartilham conversa direta: A publica JPEG pequeno; B abre o Story; registrar cliente, status/erro de `chat.storyMedia` e status, host e `Content-Type` do GET final. Comparar com um anexo de imagem compartilhado por `/api/files/:id`. Não colocar no PR URL assinada, token, cookie, telefone ou dado pessoal. Um erro 403 pede conferir a conversa; 404 pede conferir expiração/exclusão/key; URL recebida com GET falhando aponta para assinatura/endpoint/storage; GET 200 com imagem pede examinar renderização. Remover dados de teste quando possível.

## Verificações registradas

- Opção 5: typechecks web/Android, 48 testes passaram e 2 testes de integração foram ignorados; build web, export Android, `drizzle-kit check` e smoke tests de autorização, bloqueio, heartbeat, expiração e remoção passaram. Preview/health responderam HTTP 200 e fixtures foram removidas.
- Stories Android (`b5f3a0b`): `pnpm --dir mobile check` e `expo export --platform android` passaram. Isso valida tipos e bundle, não interação em dispositivo nem imagem cross-account.
- O teste autenticado com duas contas descrito acima permanece pendente.

## Restrições aprovadas

Seguir a ordem 1 → 12; manter enquetes; atualizar web e Android quando aplicável. Fazer backup reversível antes de cada nova migration no Preview. Não usar Codespaces, não gerar APK e não retomar OTA. Não versionar backups, credenciais ou dados pessoais. A opção 12 (E2E) é projeto separado; sem criptografia caseira.
