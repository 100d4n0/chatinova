# Chatinova — estado do projeto

**Status: em andamento; as 12 opções ainda não foram concluídas.** Este arquivo acompanha o trabalho incremental para que o progresso e as decisões continuem claros entre sessões.

## Projeto

Chatinova é um aplicativo de mensagens para web e Android. O repositório principal é `100d4n0/chatinova`. Esta implementação está no branch `manus/onda-1-seguranca` ([PR #1](https://github.com/100d4n0/chatinova/pull/1)); a outra tarefa usa `fix/security-and-upload-limits` ([PR draft #2](https://github.com/100d4n0/chatinova/pull/2)). O Preview atual é [abrir Chatinova Preview](https://3000-iufd0v20nzl93srsjl0cf-2866da14.us5.manus.computer/).

Tecnologias observadas no repositório: React/Vite no cliente web, Express e tRPC no servidor, Drizzle ORM com MySQL e aplicativo Android feito em React Native/Expo. Há infraestrutura opcional relacionada a Redis, MinIO e LiveKit. O código web e Android deve ser atualizado quando a função se aplicar aos dois clientes.

## Regras de trabalho

- Implementar e testar na ordem aprovada: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12. Não pular etapas.
- Fazer um commit por etapa no branch/PR correspondente, conforme `docs/CHATINOVA_HANDOFF.md`; não alterar os branches de backup.
- Regra de ouro do proprietário: testar cada alteração; após cada mudança funcional, executar os testes direcionados antes de avançar e registrar resultados antes de considerar a etapa concluída.
- Testar no Preview e executar verificações web, Android e migrations pertinentes.
- Antes de aplicar cada migration ao Preview, gerar backup reversível do banco. Não publicar backups nem credenciais no GitHub.
- Não usar Codespaces. Não gerar APK. A configuração OTA foi dispensada e não será retomada.
- Nunca incluir senhas, chaves, tokens SMS ou dados pessoais de usuários neste arquivo.

## Status das 12 opções

| Nº | Função | Estado |
|---:|---|---|
| 1 | Stories com duração de 24 horas, visíveis a quem já tem conversa direta existente | Implementada em web e Android; commits `d269847` e `b5f3a0b`. Causa do Preview identificada: GET assinado fictício retornava `200 text/html` porque não há Caddy encaminhando ao MinIO; fallback autenticado só em development foi implementado em `05f0f4d` no PR #2. Falta validação visual cross-account no Preview. |
| 2 | Mensagens temporárias por conversa (24 h, 7 dias ou 90 dias), apenas para novas mensagens | Concluída; commit `2b614fa`. Leituras, buscas, notificações, anexos e ações respeitam a expiração; cópias e backups podem sobreviver. |
| 3 | Enquetes em grupos e canais, voto único identificado; criador/admin pode encerrar | Já existia, foi preservada e retestada; sem commit novo. |
| 4 | Agendamento de mensagens de texto, cancelável, até 30 dias | Concluída; commit `5dcc465`. Worker persistente com trava transacional, recuperação no reinício, revalidação de permissões/bloqueios e TTL da conversa. |
| 5 | Localização ao vivo em conversa direta, máximo de 1 hora, somente em primeiro plano, encerrável manualmente | Implementada e testada; migration `0017_live_location_sessions.sql` aplicada ao Preview após backup. Commits `e899496` e `38e229c`; está no PR #2 aberto, ainda não na `main`. |
| 6 | Pastas pessoais; cada conversa pode estar em no máximo uma pasta por pessoa | Implementada e testada em web, servidor e Android; commits `950d132` e `2822ed2`; migration `0019_happy_mephistopheles.sql`; PR #1 aberto, ainda não na `main`. |
| 7 | Tópicos somente em grupos; histórico antigo fica em “Geral” | Implementada e testada em web, servidor e Android; commits `1e57fd0` e `2822ed2`; migration `0020_first_wasp.sql`; PR #1 aberto, ainda não na `main`. |
| 8 | Reprodução de áudio em 1×, 1,5× e 2× | Implementada em web e Android; commit `f4e57b7` é ancestral do head `05f0f4d` do PR #2. Checks passaram; falta teste funcional de reprodução em navegador/dispositivo. Transcrição fica para depois, sem provedor externo. PR #2 ainda não foi mergeado na `main`. |
| 9 | Figurinhas e GIFs enviados como arquivos | Implementada em web e Android no PR #4 (`e8820d4`), aberto contra `fix/security-and-upload-limits`; checks foram reportados como aprovados, revisão cruzada e integração ainda pendentes. Sem catálogo ou serviço de terceiros. |
| 10 | Exportação JSON solicitada pela própria pessoa, sem anexos | Pendente; atribuída à outra tarefa/conta pelo PR #2. Aguardar commits para revisão cruzada. É exportação pontual, não backup automático nem mecanismo de restauração de conta. |
| 11 | Controles administrativos adicionais, reversíveis | Pendente; atribuída à outra tarefa/conta pelo PR #2. Aguardar commits para revisão cruzada. Não incluir exportação de conversas de usuários. |
| 12 | Criptografia ponta a ponta (E2E) | Projeto separado. Não implementar criptografia caseira nem alegar proteção antes de protocolo auditado, gestão de chaves e compatibilidade; o histórico atual não fica protegido retroativamente. |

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
- Opções 6 e 7 (PR #1, branch `manus/onda-1-seguranca`): a validação anterior com MySQL 8 local (74 testes) e smoke do servidor passou; após sincronizar o head `05f0f4d` no merge commit `c783b69`, este workspace passou `pnpm check`, `pnpm test` (72 aprovados, 6 integrações ignoradas por ausência de banco configurado), `pnpm build`, `pnpm --dir mobile check` e `pnpm --dir mobile export:android`. A CI manual no commit `c783b69` passou em qualidade/build, integração MySQL e Docker (execução [49193336174](https://github.com/100d4n0/chatinova/actions/runs/49193336174)). Apesar de a base ser ancestral do head e `git merge-tree` local não indicar conflitos, a API do GitHub ainda informa o PR como `dirty` e não mostra checks ligados ao PR; verificar essa inconsistência antes de chamá-lo mergeável.
- Opção 8 (commit `f4e57b7`, incluído no branch-base do PR #2): revisão isolada passou em `pnpm check`, `pnpm test` (48 passaram, 2 integrações ignoradas), `pnpm build`, `pnpm --dir mobile check` e `pnpm --dir mobile export:android`. Isso valida tipos e bundles, não a reprodução real em navegador/dispositivo.
- Opção 9 (PR #4): a outra tarefa reportou `pnpm check`, `pnpm test` (48 passaram, 2 integrações ignoradas), `pnpm build`, check e export Android; não houve teste manual em aparelho físico. Revisão cruzada pendente.
- Correção de Stories no Preview (`05f0f4d`, PR #2): checks web/Android, 52 testes e builds foram reportados como aprovados; falta o teste visual do proprietário com duas contas e Story novo. O armazenamento local do Preview é efêmero.
- Correção de Stories Android (`b5f3a0b`): `pnpm --dir mobile check` e export Android passaram após permitir seleção de imagens/vídeos e acrescentar reprodução com `expo-video`. Ainda falta validar a exibição de fotos por outra conta; o Preview abriu sem sessão autenticada nesta rodada.

## Migrations e backups locais

- Opção 4: migration `db/0016_white_skreet.sql`; backup pré-migration: `/tmp/chatinova_preview_before_scheduled_20261214-000525.sql`.
- Opção 5: migration `db/0017_live_location_sessions.sql`; backup pré-migration: `/tmp/chatinova_preview_before_live_location_20261214-001611.sql` (arquivo local protegido; não versionar).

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

1. Investigar/atualizar o estado do PR #1: head `c783b69`, CI manual verde, mas API do GitHub ainda reporta `dirty` embora a base `05f0f4d` seja ancestral e a simulação local esteja limpa. Não fazer merge até a mergeabilidade ser confirmada; não mesclar à `main` sem autorização explícita.
2. Fazer revisão cruzada da opção 9 no PR #4 quando a base estiver sincronizada; opções 10 e 11 continuam pendentes.
3. Pedir ao proprietário validação visual de Stories com duas contas e mídia nova no Preview; sem URL assinada, credenciais ou dados pessoais nos comentários.
4. Distinguir sempre `implementada em PR` de `integrada na main`; nenhum PR deve ser mergeado sem autorização explícita do proprietário.
