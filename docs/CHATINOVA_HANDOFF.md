# Chatinova — handoff entre tarefas

| Campo                 | Valor                                                                       |
| --------------------- | --------------------------------------------------------------------------- |
| Repositório           | `100d4n0/chatinova`                                                         |
| Branch de integração  | `fix/security-and-upload-limits`                                            |
| Branch da opção 6     | `feature/option-6-personal-folders`                                         |
| Base do PR da opção 6 | `fix/security-and-upload-limits`                                            |
| PR draft              | [#2 — revisão e sincronização](https://github.com/100d4n0/chatinova/pull/2) |
| Registro geral        | [`projeto.md`](../projeto.md)                                               |

## Contrato de colaboração

Coordenação respondida no [PR #2](https://github.com/100d4n0/chatinova/pull/2#issuecomment-7683810861): opções 1–5 já feitas/ativas; option6 assumida por esta branch; Stories de foto escura permanecem com a tarefa principal e não foram alteradas. A branch de implementação é isolada; não fazer commits no branch compartilhado.

O PR está em modo draft e reúne os commits do branch desde `main`, incluindo trabalho-base e as opções 1–5. Não fazer merge sem autorização explícita do proprietário.

## Situação do projeto

As opções 1–4 foram concluídas antes deste trabalho. A opção 5, localização ao vivo, foi implementada e testada: `e899496` acrescenta serviço, endpoints, schema/migration e controles Android; `38e229c` inclui o painel web. A migration `db/0017_live_location_sessions.sql` foi aplicada ao Preview após backup reversível, que permaneceu local e não foi versionado. A localização é opt-in, só em conversa direta, foreground, dura no máximo uma hora, permite parada manual, oculta pontos sem heartbeat recente e não cria histórico como mensagens.

### Opção 6 — pastas pessoais

Implementada no branch `feature/option-6-personal-folders`, sem alterar o branch compartilhado. Cada pasta pertence ao usuário autenticado; os vínculos de conversa também são privados por `userId`, e índice único no banco impõe no máximo uma pasta por conversa por usuário. O servidor valida que a pessoa participa da conversa e é dona da pasta antes de atribuir; apagar uma pasta remove somente os vínculos do proprietário e deixa as conversas sem pasta. Inclui criar, renomear, excluir, filtrar e mover/remover conversas nas interfaces web e Android. Enquetes e comportamentos anteriores permanecem intactos.

Arquivos principais: `drizzle/schema.ts`; `db/0019_personal_chat_folders.sql`, `db/meta/0019_snapshot.json` e `db/meta/_journal.json`; `server/chat/folders.ts`, `server/chat/folders.test.ts`, `server/chat/service.ts`, `server/routers.ts`; `client/src/components/chat/ConversationList.tsx`; `mobile/src/app/conversations.tsx`; `projeto.md`.

A migration `0019` foi gerada e validada localmente, mas **não foi aplicada ao Preview**. `DATABASE_URL` e sessão autenticada não estavam disponíveis no sandbox. Não houve escrita no banco e, portanto, nenhum backup Preview foi criado; criar um backup reversível local antes da futura aplicação. Smoke test autenticado de dois usuários, autorização e persistência permanece pendente; não iniciar opção 7 até realizar esse teste e atualizar o handoff.

`b5f3a0b` corrige o seletor Android de Stories para fotos e vídeos, preserva o MIME no upload e acrescenta player `expo-video`; typecheck e export Android passaram. **Isso não resolve nem confirma o relato separado de foto cross-account escura.**

## Pendência de Stories

Relato: outro usuário abre um Story de foto e o visualizador fica escuro, sem mostrar a imagem. A causa não foi confirmada. O Preview abriu na tela de login durante esta revisão, portanto não há captura autenticada nem resultado de Network; também falta confirmar se o caso ocorre no web, no Android ou nos dois.

Fluxo a examinar: cliente (`client/src/components/chat/StoriesTray.tsx` / `mobile/src/components/StoriesTray.tsx`) → `files.presignStory` / `chat.storyMedia` em `server/routers.ts` → `storyUpload`, `createStory`, `listStories` e `storyMediaUrl` em `server/chat/stories.ts` → `presignDownload` em `server/chat/storage.ts`. `storyMediaUrl` verifica expiração, key e conversa direta e devolve uma URL assinada; o cliente web a usa em `<img>`, o Android em `<Image>`. Anexos comuns entram por `/api/files/:id`. Uma URL S3/MinIO ou assinatura incorreta é hipótese a investigar, não causa comprovada.

## Teste de reprodução

Com contas A e B que compartilham conversa direta: A publica JPEG pequeno; B abre o Story; registrar cliente, status/erro de `chat.storyMedia` e status, host e `Content-Type` do GET final. Comparar com um anexo de imagem compartilhado por `/api/files/:id`. Não colocar no PR URL assinada, token, cookie, telefone ou dado pessoal. Um erro 403 pede conferir a conversa; 404 pede conferir expiração/exclusão/key; URL recebida com GET falhando aponta para assinatura/endpoint/storage; GET 200 com imagem pede examinar renderização. Remover dados de teste quando possível.

## Verificações registradas

- Opção 5: typechecks web/Android, 48 testes passaram e 2 testes de integração foram ignorados; build web, export Android, `drizzle-kit check` e smoke tests de autorização, bloqueio, heartbeat, expiração e remoção passaram. Preview/health responderam HTTP 200 e fixtures foram removidas.
- Opção 6 (validação local): `pnpm check` passou; `pnpm --dir mobile check` passou; `pnpm test` passou com **51 testes aprovados e 2 testes de integração ignorados** (12 arquivos; Vitest 2.1.9); `pnpm build` passou (Vite alertou sobre o script `/api/platform/config.js` não bundleável sem `type=module` e chunks acima de 500 kB, sem falha); `pnpm --dir mobile export:android` passou (bundle Hermes gerado; nenhum APK); `DATABASE_URL=mysql://local:local@127.0.0.1:3306/chatinova pnpm exec drizzle-kit check` passou sem conectar a banco. `pnpm exec vitest run server/chat/folders.test.ts`: 3 testes passaram, cobrindo trim/limites e os índices únicos no DDL.
- Opção 6 não testada em dispositivo Android real nem no Preview autenticado; o typecheck e export validam compilação/bundle, não interação física nem persistência em serviço remoto. Não foi aplicada migration; backup remoto e smoke test devem anteceder essa aplicação.
- Stories Android (`b5f3a0b`): `pnpm --dir mobile check` e `expo export --platform android` passaram. Isso valida tipos e bundle, não interação em dispositivo nem imagem cross-account.
- O teste autenticado com duas contas descrito acima permanece pendente.

## Restrições aprovadas

Seguir a ordem 1 → 12; manter enquetes; atualizar web e Android quando aplicável. Fazer backup reversível antes de cada nova migration no Preview. Não usar Codespaces, não gerar APK e não retomar OTA. Não versionar backups, credenciais ou dados pessoais. A opção 12 (E2E) é projeto separado; sem criptografia caseira.
