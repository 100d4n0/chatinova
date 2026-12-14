# Chatinova — handoff entre tarefas

| Campo | Valor |
|---|---|
| Repositório | `100d4n0/chatinova` |
| Branch de trabalho | `manus/audio-speed` |
| Base do PR | `fix/security-and-upload-limits` |
| PR | [#4 — opções 8–10](https://github.com/100d4n0/chatinova/pull/4), aberto para revisão |
| Registro geral | [`projeto.md`](../projeto.md) |

## Contrato de colaboração

Antes de começar outra implantação no Chatinova, responda ao [comentário de coordenação do PR #2](https://github.com/100d4n0/chatinova/pull/2#issuecomment-7683745295) com: (1) números das opções já feitas/ativas; (2) o que foi testado e em qual plataforma; (3) implementações que faltam; (4) se você já está cuidando do Story de foto escura; e (5) qual escopo deve ficar com esta tarefa. A tarefa atual pausou novas mudanças no visualizador de Stories até esse alinhamento, para evitar duas implementações da mesma função.

O PR #4 reúne esta etapa desde `fix/security-and-upload-limits`; não fazer merge sem autorização explícita do proprietário. O PR draft #2 permanece como registro histórico da coordenação anterior.

## Situação do projeto

As opções 1–4 foram concluídas antes deste trabalho. A opção 5, localização ao vivo, foi implementada e testada: `e899496` acrescenta serviço, endpoints, schema/migration e controles Android; `38e229c` inclui o painel web. A migration `db/0017_live_location_sessions.sql` foi aplicada ao Preview após backup reversível, que permaneceu local e não foi versionado. A localização é opt-in, só em conversa direta, foreground, dura no máximo uma hora, permite parada manual, oculta pontos sem heartbeat recente e não cria histórico como mensagens. As opções 6 e 7 seguem em trabalho/PR separado; não duplicar suas alterações nesta branch.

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

## Opções 8–10 na branch atual

As opções 8 e 9 foram validadas e registradas em `projeto.md`; a opção 10 agora oferece exportação JSON iniciada pela própria pessoa no web e Android. O endpoint é protegido por sessão, limita a frequência e não persiste o arquivo. Inclui perfil próprio e conversas em que a pessoa ainda participa; mensagens ocultas por ela, apagadas, expiradas e eventos de sistema não entram. O JSON não contém anexos, bytes, chaves/URLs, nomes de arquivo, MIME, IDs internos de conversas/mensagens nem listas identificadas de votantes. Reações e votos aparecem apenas em totais agregados; a escolha própria em enquetes pode aparecer pelo rótulo.

Verificações da opção 10: `pnpm check`, `pnpm test` (55 passaram, 2 integrações ignoradas), `pnpm build`, `pnpm --dir mobile check`, `pnpm --dir mobile export:android` e `git diff --check` passaram. Não houve migration, smoke test autenticado no Preview ou teste manual em dispositivo Android. Não fazer merge sem autorização explícita.

## Ajuste de validade das Stories

A Stories deixou de fixar 24 horas: web e Android oferecem 1 hora, 6 horas, 12 horas, 1 dia, 7 dias ou 30 dias; o servidor aceita qualquer inteiro de 1 a 720 horas e usa 24 horas quando o cliente antigo não envia a duração. O visualizador mostra o tempo restante calculado a partir de `expiresAt`. A publicação continua restrita a quem já tem conversa direta com a pessoa.

O sweeper existente agora também remove Stories expirados ou excluídos depois de uma janela de 5 minutos para URLs já emitidas. Ele apaga a mídia privada antes da linha; se a exclusão do objeto falhar, mantém a linha para nova tentativa. O ajuste de duração não exigiu migration; a contagem de visualizações usa a migration 0018 descrita abaixo. `pnpm check`, `pnpm test` (59 passaram, 2 integrações ignoradas), `pnpm build`, `pnpm --dir mobile check`, `pnpm --dir mobile export:android` e `git diff --check` passaram. Falta validar publicação real de 30 dias e remoção da mídia no Preview.

### Visualizações e bloqueio

Cada abertura de um Story de outra pessoa registra uma visualização única por conta em `story_views`; reabrir não aumenta a contagem. O autor vê “X pessoas visualizaram” no visualizador web/Android; outros participantes não recebem a contagem. O autor não conta a própria visualização. O endpoint `chat.viewStory` revalida expiração, exclusão, conversa direta e bloqueio antes de gravar.

O bloqueio existente agora vale para Stories nas duas direções: ao listar, ao pedir a mídia e ao registrar a visualização. O visualizador oferece “Bloquear”/“Desbloquear” diretamente para o autor de outra conta. Bloquear também remove a pessoa da lista de Stories; desbloquear recarrega a lista, mas só reaparece se ainda existir conversa direta.

A migration `db/0018_lying_nocturne.sql` cria a tabela e os índices. Ela foi gerada e validada com `drizzle-kit check`, mas **não foi aplicada** porque o ambiente não tem `DATABASE_URL`. Antes de usar a contagem no Preview, fazer backup reversível e aplicar a migration. `pnpm check`, `pnpm test` (64 passaram, 2 integrações ignoradas), builds web/Android e `git diff --check` passaram; a validação autenticada de contagem/bloqueio no Preview continua pendente.
