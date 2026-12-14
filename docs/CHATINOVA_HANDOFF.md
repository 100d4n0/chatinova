# Chatinova — handoff entre tarefas

| Campo | Valor |
|---|---|
| Repositório | `100d4n0/chatinova` |
| Branch de trabalho | `fix/security-and-upload-limits` |
| Base do PR | `main` |
| PR de revisão/handoff | [#2 — draft](https://github.com/100d4n0/chatinova/pull/2) |
| Última etapa fechada | Opção 5, localização ao vivo |
| Registro geral | [`projeto.md`](../projeto.md) |

## Objetivo deste handoff

Este documento é o contexto compartilhado para outra tarefa/revisão do Chatinova. Use o PR #2 para revisar, comentar e sincronizar alterações. Não presuma que um relato de erro já teve causa confirmada; distinga evidência de hipótese. Não faça merge do PR sem autorização explícita do proprietário.

## Situação da implementação

As opções aprovadas seguem a ordem 1 → 12. As opções 1–4 foram concluídas antes deste trabalho. A opção 5 foi implementada e testada no web e Android. `e899496` (`feat: add live location sharing`) implementa serviço, endpoints, schema/migration e UI Android; `38e229c` (`fix: include live location panel`) acrescenta o painel web que faltou no primeiro commit. Ambos estão no branch acima. A migration `db/0017_live_location_sessions.sql` foi aplicada ao Preview depois de backup reversível; o backup é local e não deve ser anexado nem versionado.

A localização ao vivo funciona somente em conversas diretas, exige ação explícita e permissão foreground, expira em até 60 minutos, permite encerramento manual, oculta posições sem heartbeat recente e não cria histórico como mensagens. A opção 6 ainda não começou.

O commit `b5f3a0b` (`fix: enable video Stories on Android`) também está no branch. Ele corrige o seletor Android para permitir imagens e vídeos, preserva o MIME de upload e usa `expo-video` para reproduzir Stories de vídeo. Typecheck e export Android passaram. Isso corrige o vídeo desativado no seletor, mas **não confirma nem corrige ainda** o relato da foto escura para outra conta.

## Relato pendente de Stories

Relato do usuário: quando outro usuário abre um Story de foto, a tela do visualizador fica escura e a foto não aparece. A causa ainda não foi confirmada. A sessão de navegador usada para a revisão atual chegou à tela de login do Preview; não foi possível fazer uma reprodução autenticada nem obter status de rede do segundo usuário. O usuário ainda não informou se a falha acontece no Preview web, Android ou nos dois.

## Fluxo a revisar para a foto escura

- Upload e key: `mobile/src/components/StoriesTray.tsx` ou `client/src/components/chat/StoriesTray.tsx` → `files.presignStory` em `server/routers.ts` → `storyUpload` em `server/chat/stories.ts` → `private/stories/<userId>/...` em `server/chat/storage.ts`.
- Registro/listagem: `createStory` grava key e MIME; `listStories` retorna Stories não expirados de quem já tem conversa direta com o visualizador.
- Autorização e entrega: `storyMedia` em `server/routers.ts` chama `storyMediaUrl` (`server/chat/stories.ts`), que valida expiração, conversa direta e prefixo da key, então retorna uma URL pré-assinada via `presignDownload`.
- Renderização atual: o web usa `<img src={media.data.url}>`; o Android busca a URL via tRPC e usa `<Image>` para imagem. Falhas de query/carregamento podem terminar em tela escura ou estado de carregamento sem explicação.
- Anexos de mensagens usam outro caminho de entrada, `/api/files/:id`, que autentica, verifica participação e redireciona à URL de download. Tanto Stories quanto downloads usam `S3_ENDPOINT`; a configuração efetiva do Preview precisa ser observada antes de concluir que o endpoint é a causa.

**Hipótese a testar, não fato:** erro ao emitir/usar a URL pré-assinada ou buscar o objeto privado no storage. O código disponível não prova essa causa. Também é preciso descartar autorização (403), objeto ausente/expirado (404), MIME/objeto incorreto e erro de renderização do cliente.

## Teste mínimo solicitado no PR

Com duas contas de Preview que compartilham uma conversa direta existente:

1. Conta A publica um Story com uma foto JPEG pequena; anotar o ID do Story.
2. Conta B confirma que o Story aparece e o abre.
3. No painel de rede, registrar somente o status e o corpo/erro de `chat.storyMedia`; se houver URL, registrar status, host e `Content-Type` do GET final. **Não copiar a URL assinada para o PR**, pois é uma credencial temporária.
4. Comparar com uma imagem enviada como anexo de mensagem entre as mesmas contas (`/api/files/:id`).
5. Se `storyMedia` falhar: 403 pede conferência da conversa direta; 404 pede conferência de expiração, exclusão e key gravada. Se a query retornar URL mas o GET falhar, conferir endpoint/assinatura/MinIO. Se o GET devolver 200 com conteúdo de imagem, examinar erro de renderização e console.
6. Remover Stories/fixtures de teste quando possível.

Registrar no PR cliente usado (web ou Android), passos, status HTTP e `Content-Type`. Não anexar tokens, cookies, números de telefone ou URLs assinadas.

## Verificações já realizadas

- Opção 5: `pnpm check`, `pnpm test` (48 passaram; 2 testes de integração foram ignorados), `pnpm build`, `pnpm exec drizzle-kit check`, typecheck Android, export Android e smoke tests de autorização, bloqueio, heartbeat, expiração e remoção passaram. Preview e health responderam HTTP 200; fixtures de smoke test foram removidas.
- Correção Android de Stories (`b5f3a0b`): `pnpm --dir mobile check` e export Android passaram. Isso verifica tipos/bundle, não reprodução em aparelho nem foto cross-account.
- O Preview web abriu sem autenticação nesta revisão. A validação cross-account descrita acima ainda está pendente.

## Restrições acordadas

Manter enquetes; atualizar web e Android quando aplicável; seguir opções 1 a 12 sem pular. Antes de cada nova migration aplicada ao Preview, criar backup reversível. Não usar Codespaces, não gerar APK, não retomar configuração OTA. Não adicionar provedores ou catálogos externos para os itens que foram aprovados sem eles. Não versionar backups, tokens, credenciais ou dados pessoais. A opção 12 (E2E) continua projeto separado, sem criptografia caseira.
