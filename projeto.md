# Chatinova — estado do projeto

**Status: em andamento; as 12 opções ainda não foram concluídas.** Este arquivo acompanha o trabalho incremental para que o progresso e as decisões continuem claros entre sessões.

## Projeto

Chatinova é um aplicativo de mensagens para web e Android. O repositório principal é `100d4n0/chatinova`; para a opção 6, o branch isolado é `feature/option-6-personal-folders`, baseado em `fix/security-and-upload-limits`, com PR destinado a esse branch. O [PR draft #2](https://github.com/100d4n0/chatinova/pull/2) continua como handoff de revisão.

Tecnologias observadas no repositório: React/Vite no cliente web, Express e tRPC no servidor, Drizzle ORM com MySQL e aplicativo Android feito em React Native/Expo. Há infraestrutura opcional relacionada a Redis, MinIO e LiveKit. O código web e Android deve ser atualizado quando a função se aplicar aos dois clientes.

## Regras de trabalho

- Implementar e testar na ordem aprovada: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12. Não pular etapas.
- Fazer um commit por etapa em branch próprio e direcionar PR ao branch de integração indicado; não commitar no branch compartilhado nem alterar branches de backup.
- Testar no Preview e executar verificações web, Android e migrations pertinentes.
- Antes de aplicar cada migration ao Preview, gerar backup reversível do banco. Não publicar backups nem credenciais no GitHub.
- Não usar Codespaces. Não gerar APK. A configuração OTA foi dispensada e não será retomada.
- Nunca incluir senhas, chaves, tokens SMS ou dados pessoais de usuários neste arquivo.

## Status das 12 opções

|  Nº | Função                                                                                                      | Estado                                                                                                                                                                                                                                                                                               |
| --: | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Stories com duração de 24 horas, visíveis a quem já tem conversa direta existente                           | Implementada em web e Android; commit `d269847`. Correção do seletor e player Android em `b5f3a0b`; falha de foto escura para outra conta ainda precisa de diagnóstico autenticado. Handoff: `docs/CHATINOVA_HANDOFF.md`.                                                                            |
|   2 | Mensagens temporárias por conversa (24 h, 7 dias ou 90 dias), apenas para novas mensagens                   | Concluída; commit `2b614fa`. Leituras, buscas, notificações, anexos e ações respeitam a expiração; cópias e backups podem sobreviver.                                                                                                                                                                |
|   3 | Enquetes em grupos e canais, voto único identificado; criador/admin pode encerrar                           | Já existia, foi preservada e retestada; sem commit novo.                                                                                                                                                                                                                                             |
|   4 | Agendamento de mensagens de texto, cancelável, até 30 dias                                                  | Concluída; commit `5dcc465`. Worker persistente com trava transacional, recuperação no reinício, revalidação de permissões/bloqueios e TTL da conversa.                                                                                                                                              |
|   5 | Localização ao vivo em conversa direta, máximo de 1 hora, somente em primeiro plano, encerrável manualmente | Implementada e testada; serviço, endpoints, painéis web/Android e migration `0017_live_location_sessions.sql` aplicados ao Preview após backup. Commits `e899496` e `38e229c` enviados; PR draft #2 aberto para revisão/handoff.                                                                     |
|   6 | Pastas pessoais; cada conversa pode estar em no máximo uma pasta por pessoa                                 | Implementação nesta branch; servidor, web e Android concluídos localmente, migration `0019_personal_chat_folders.sql` gerada, suíte/typechecks/builds locais passaram. Pendente aplicar no Preview após backup reversível e executar smoke test autenticado; não iniciar opção 7 até essa validação. |
|   7 | Tópicos somente em grupos; histórico antigo fica em “Geral”                                                 | Pendente.                                                                                                                                                                                                                                                                                            |
|   8 | Reprodução de áudio em 1×, 1,5× e 2×                                                                        | Pendente. Transcrição fica para depois, sem escolher provedor externo nesta etapa.                                                                                                                                                                                                                   |
|   9 | Figurinhas e GIFs enviados como arquivos                                                                    | Pendente. Não adicionar catálogo ou serviço de terceiros nesta etapa.                                                                                                                                                                                                                                |
|  10 | Exportação JSON solicitada pela própria pessoa, sem anexos                                                  | Pendente. É exportação pontual, não backup automático nem mecanismo de restauração de conta.                                                                                                                                                                                                         |
|  11 | Controles administrativos adicionais, reversíveis                                                           | Pendente. Não incluir exportação de conversas de usuários.                                                                                                                                                                                                                                           |
|  12 | Criptografia ponta a ponta (E2E)                                                                            | Projeto separado. Não implementar criptografia caseira nem alegar proteção antes de protocolo auditado, gestão de chaves e compatibilidade; o histórico atual não fica protegido retroativamente.                                                                                                    |

## Especificação da opção 5

- Compartilhar localização é opt-in e só em conversa direta; não há permissão nem rastreamento em segundo plano.
- A sessão expira em até 60 minutos, tem botão manual para parar e só permanece visível enquanto recebe atualizações recentes do app/aba aberta.
- Sem atualização por cerca de 45 segundos, a localização deixa de ser mostrada; a limpeza física remove sessões paradas ou expiradas em seguida.
- A localização exata é visível somente para participantes da conversa direta ativa. O servidor revalida participação e bloqueios.
- O Android pede somente permissão de localização durante o uso. O navegador usa geolocalização foreground e deixa de enviar heartbeats quando a aba está oculta.
- O ponto abre em mapa OpenStreetMap; nenhum histórico de posições é criado como mensagens.

## Testes e entregas concluídos

- Opção 2: `pnpm check`, `pnpm --dir mobile check`, `pnpm test` (48 passaram, 2 de integração ignorados), `pnpm build:static`, `pnpm build`, export Android e `drizzle-kit check` passaram. Testes temporários de banco foram removidos e fixtures conferidas.
- Opção 3: smoke test no banco passou para grupos e canais; fixtures removidas.
- Opção 4: typechecks web/Android, 48 testes automatizados (2 integração ignorados), `build`, export Android e `drizzle-kit check` passaram. Smoke test confirmou privacidade, prazo de 30 dias, cancelamento, entrega única, TTL, notificações e worker real. Preview/health HTTP 200.
- Opção 5: typechecks web/Android, 48 testes automatizados (2 de integração ignorados), builds web, export Android, `drizzle-kit check` e smoke tests de autorização, bloqueio, heartbeat, expiração e remoção passaram. Preview e health responderam HTTP 200; fixtures foram removidas.
- Correção de Stories Android (`b5f3a0b`): `pnpm --dir mobile check` e export Android passaram após permitir seleção de imagens/vídeos e acrescentar reprodução com `expo-video`. Ainda falta validar a exibição de fotos por outra conta; o Preview abriu sem sessão autenticada nesta rodada.
- Opção 6 (branch `feature/option-6-personal-folders`): `pnpm check`, `pnpm --dir mobile check`, `pnpm test` (51 passaram, 2 integrações ignoradas), `pnpm build`, `pnpm --dir mobile export:android` e `drizzle-kit check` passaram. O teste novo cobre normalização/limites de nomes e a unicidade do vínculo `(userId, conversationId)`. Android foi validado por typecheck/export, sem execução em dispositivo. Preview/banco não foram modificados porque `DATABASE_URL` e sessão autenticada não estavam disponíveis; aplicação após backup reversível e smoke test autenticado continuam pendentes.

## Migrations e backups locais

- Opção 4: migration `db/0016_white_skreet.sql`; backup pré-migration: `/tmp/chatinova_preview_before_scheduled_20261214-000525.sql`.
- Opção 5: migration `db/0017_live_location_sessions.sql`; backup pré-migration: `/tmp/chatinova_preview_before_live_location_20261214-001611.sql` (arquivo local protegido; não versionar).
- Opção 6: migration local `db/0019_personal_chat_folders.sql` e snapshot `db/meta/0019_snapshot.json`; não aplicada ao Preview. Nenhum backup foi criado nesta etapa porque não houve alteração no banco remoto; fazer backup novo antes da aplicação.

Os backups pertencem ao ambiente de trabalho e não são anexados a commits. Manter um backup novo antes de cada migration futura aplicada ao Preview.

## Arquivos principais

- `drizzle/schema.ts`: schema de banco.
- `db/00xx_*.sql` e `db/meta/`: migrations e snapshots Drizzle.
- `server/chat/`: serviços de domínio; nesta etapa, `scheduled.ts` e `live-location.ts`.
- `server/routers.ts`: endpoints tRPC.
- `server/_core/index.ts`: inicialização dos workers e rotas HTTP.
- `client/src/pages/Chat.tsx` e `client/src/components/chat/`: cliente web.
- `mobile/src/app/chat/[id].tsx` e `mobile/src/components/`: cliente Android.

## Próximas ações imediatas

1. Obter acesso autenticado ao banco/Preview, criar backup reversível local e aplicar `db/0019_personal_chat_folders.sql`; não publicar backup.
2. Fazer smoke test autenticado de isolamento entre duas pessoas, criação/renomeação/exclusão de pastas, mover/remover conversa e limite de uma pasta por conversa; remover fixtures.
3. Atualizar o PR com resultado da migration e smoke test. Só então marcar a opção 6 concluída e iniciar a opção 7.
4. A falha de Stories continua fora do escopo desta branch e pertence à tarefa principal; não alterar clientes/fluxos de Stories.
