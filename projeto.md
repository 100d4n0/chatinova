# Chatinova — estado do projeto

**Status: em andamento; as 12 opções ainda não foram concluídas.** Este arquivo acompanha o trabalho incremental para que o progresso e as decisões continuem claros entre sessões.

## Projeto

Chatinova é um aplicativo de mensagens para web e Android. O repositório principal é `100d4n0/chatinova`. Esta implementação está no branch `manus/onda-1-seguranca` ([PR #1](https://github.com/100d4n0/chatinova/pull/1)); a outra tarefa usa `fix/security-and-upload-limits` ([PR draft #2](https://github.com/100d4n0/chatinova/pull/2)). O Preview atual é [abrir Chatinova Preview](https://3000-iufd0v20nzl93srsjl0cf-2866da14.us5.manus.computer/).

Tecnologias observadas no repositório: React/Vite no cliente web, Express e tRPC no servidor, Drizzle ORM com MySQL e aplicativo Android feito em React Native/Expo. Há infraestrutura opcional relacionada a Redis, MinIO e LiveKit. O código web e Android deve ser atualizado quando a função se aplicar aos dois clientes.

## Regras de trabalho

- Implementar e testar na ordem aprovada: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12. Não pular etapas.
- Fazer um commit por etapa no branch/PR correspondente, conforme `docs/CHATINOVA_HANDOFF.md`; não alterar os branches de backup.
- Testar no Preview e executar verificações web, Android e migrations pertinentes.
- Antes de aplicar cada migration ao Preview, gerar backup reversível do banco. Não publicar backups nem credenciais no GitHub.
- Não usar Codespaces. Não gerar APK. A configuração OTA foi dispensada e não será retomada.
- Nunca incluir senhas, chaves, tokens SMS ou dados pessoais de usuários neste arquivo.

## Status das 12 opções

| Nº | Função | Estado |
|---:|---|---|
| 1 | Stories com duração de 24 horas, visíveis a quem já tem conversa direta existente | Implementada em web e Android; commit `d269847`. Correção do seletor e player Android em `b5f3a0b`; falha de foto escura para outra conta ainda precisa de diagnóstico autenticado. Handoff: `docs/CHATINOVA_HANDOFF.md`. |
| 2 | Mensagens temporárias por conversa (24 h, 7 dias ou 90 dias), apenas para novas mensagens | Concluída; commit `2b614fa`. Leituras, buscas, notificações, anexos e ações respeitam a expiração; cópias e backups podem sobreviver. |
| 3 | Enquetes em grupos e canais, voto único identificado; criador/admin pode encerrar | Já existia, foi preservada e retestada; sem commit novo. |
| 4 | Agendamento de mensagens de texto, cancelável, até 30 dias | Concluída; commit `5dcc465`. Worker persistente com trava transacional, recuperação no reinício, revalidação de permissões/bloqueios e TTL da conversa. |
| 5 | Localização ao vivo em conversa direta, máximo de 1 hora, somente em primeiro plano, encerrável manualmente | Implementada e testada; serviço, endpoints, painéis web/Android e migration `0017_live_location_sessions.sql` aplicados ao Preview após backup. Commits `e899496` e `38e229c` enviados; PR draft #2 aberto para revisão/handoff. |
| 6 | Pastas pessoais; cada conversa pode estar em no máximo uma pasta por pessoa | Concluída em web, servidor e Android; commits `950d132` e `2822ed2`; migration `0019_happy_mephistopheles.sql`. |
| 7 | Tópicos somente em grupos; histórico antigo fica em “Geral” | Concluída em web, servidor e Android; commits `1e57fd0` e `2822ed2`; migration `0020_first_wasp.sql`. |
| 8 | Reprodução de áudio em 1×, 1,5× e 2× | Concluída em web e Android; commit `f4e57b7` é ancestral do head `3fd743b` do PR #2. Revisão cruzada passou; falta teste funcional de reprodução em navegador/dispositivo. Transcrição fica para depois, sem provedor externo nesta etapa. |
| 9 | Figurinhas e GIFs enviados como arquivos | Pendente; atribuída à outra tarefa/conta pelo PR #2. Aguardar commits para revisão cruzada. Não adicionar catálogo ou serviço de terceiros nesta etapa. |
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
- Opções 6 e 7 (tarefa `manus/onda-1-seguranca`): `pnpm check`, `pnpm build`, check e export Android; suíte com MySQL 8 local (74 testes); smoke no servidor compilado (health 200; `topics.list` e `folders.list` 401 sem sessão; CSRF 403; JSON acima de 1 MB 413) passaram. A CI do GitHub para `0d620be` também ficou verde.
- Opção 8 (commit `f4e57b7`, incluído no branch-base do PR #2): revisão isolada passou em `pnpm check`, `pnpm test` (48 passaram, 2 integrações ignoradas), `pnpm build`, `pnpm --dir mobile check` e `pnpm --dir mobile export:android`. Isso valida tipos e bundles, não a reprodução real em navegador/dispositivo.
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

1. A opção 8 está concluída no branch-base do PR #2; não fazer cherry-pick nem duplicar a implementação.
2. A outra tarefa informou que seguirá com as opções 9–11; acompanhar os commits e fazer revisão cruzada antes de aprovar integração.
3. A foto escura em Story continua sem causa confirmada e está separada/sem alteração nesta rodada; diagnóstico autenticado deve registrar `chat.storyMedia`, GET final e comparação com anexo, sem URLs assinadas ou credenciais.
4. Seguir a ordem aprovada até a opção 12, manter este arquivo atualizado e não fazer merge de PR sem autorização explícita.
