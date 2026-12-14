# Chatinova — estado do projeto

**Status: em andamento; as 12 opções ainda não foram concluídas.** Este arquivo acompanha o trabalho incremental para que o progresso e as decisões continuem claros entre sessões.

## Projeto

Chatinova é um aplicativo de mensagens para web e Android. O repositório principal é `100d4n0/chatinova`, no branch de trabalho `fix/security-and-upload-limits`. O Preview atual é [abrir Chatinova Preview](https://3000-iufd0v20nzl93srsjl0cf-2866da14.us5.manus.computer/); o [PR draft #2](https://github.com/100d4n0/chatinova/pull/2) serve como handoff de revisão.

Tecnologias observadas no repositório: React/Vite no cliente web, Express e tRPC no servidor, Drizzle ORM com MySQL e aplicativo Android feito em React Native/Expo. Há infraestrutura opcional relacionada a Redis, MinIO e LiveKit. O código web e Android deve ser atualizado quando a função se aplicar aos dois clientes.

## Regras de trabalho

- Implementar e testar na ordem aprovada: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12, salvo pedido posterior explícito do proprietário. Por solicitação explícita, a opção 8 foi verificada antes de concluir 6 e 7; elas continuam pendentes.
- Fazer um commit por etapa e enviar ao branch `fix/security-and-upload-limits`; não alterar os branches de backup.
- Regra de ouro do proprietário: testar cada alteração; após cada mudança funcional, executar os testes direcionados antes de avançar e registrar resultados antes de considerar a etapa concluída.
- Testar no Preview e executar verificações web, Android e migrations pertinentes.
- Antes de aplicar cada migration ao Preview, gerar backup reversível do banco. Não publicar backups nem credenciais no GitHub.
- Não usar Codespaces. Não gerar APK. A configuração OTA foi dispensada e não será retomada.
- Nunca incluir senhas, chaves, tokens SMS ou dados pessoais de usuários neste arquivo.

## Status das 12 opções

| Nº | Função | Estado |
|---:|---|---|
| 1 | Stories com validade escolhida entre 1 hora e 30 dias, visíveis a quem já tem conversa direta existente | Implementada em web e Android; padrão de 24 horas preservado para clientes antigos. Stories respeitam bloqueios em qualquer direção, e visualizações só são registradas por destinatário autorizado; a contagem aparece apenas ao autor. Migration 0021 gerada, ainda não aplicada ao Preview. Inclui limpeza física da mídia após expiração. Fallback autenticado local somente em desenvolvimento; produção mantém S3/Caddy. Falta validação visual cross-account no Preview. |
| 2 | Mensagens temporárias por conversa (24 h, 7 dias ou 90 dias), apenas para novas mensagens | Concluída; commit `2b614fa`. Leituras, buscas, notificações, anexos e ações respeitam a expiração; cópias e backups podem sobreviver. |
| 3 | Enquetes em grupos e canais, voto único identificado; criador/admin pode encerrar | Já existia, foi preservada e retestada; sem commit novo. |
| 4 | Agendamento de mensagens de texto, cancelável, até 30 dias | Concluída; commit `5dcc465`. Worker persistente com trava transacional, recuperação no reinício, revalidação de permissões/bloqueios e TTL da conversa. |
| 5 | Localização ao vivo em conversa direta, máximo de 1 hora, somente em primeiro plano, encerrável manualmente | Implementada e testada; serviço, endpoints, painéis web/Android e migration `0017_live_location_sessions.sql` aplicados ao Preview após backup. Commits `e899496` e `38e229c` enviados; PR draft #2 aberto para revisão/handoff. |
| 6 | Pastas pessoais; cada conversa pode estar em no máximo uma pasta por pessoa | Integrada de `origin/manus/onda-1-seguranca`; typecheck e suíte combinada passaram. |
| 7 | Tópicos somente em grupos; histórico antigo fica em “Geral” | Integrada de `origin/manus/onda-1-seguranca`; mensagens antigas ficam em “Geral”; suíte combinada passou. |
| 8 | Reprodução de áudio em 1×, 1,5× e 2× | Implementada em web e Android no commit existente `f4e57b7`; confirmados seletor cíclico 1× → 1,5× → 2× e ausência de transcrição. Typechecks, testes e builds passaram nesta validação; reprodução interativa em aparelho ainda não foi verificada. |
| 9 | Figurinhas e GIFs enviados como arquivos | Integrada de `origin/manus/audio-speed`: seleção de arquivo local, envio privado e GIF animado no Android. Sem catálogo/serviço externo. Typecheck, testes e export Android passaram; Android ainda não oferece envio de documentos nem vídeos neste fluxo. |
| 10 | Exportação JSON solicitada pela própria pessoa, sem anexos | Integrada de `origin/manus/audio-speed` para web e Android; pontual, sem anexos e não restaurável. Typecheck e testes passaram. |
| 11 | Controles administrativos adicionais, reversíveis | Pendente. Não incluir exportação de conversas de usuários. |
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
- Correção de Stories Android (`b5f3a0b`): `pnpm --dir mobile check` e export Android passaram após permitir seleção de imagens/vídeos e acrescentar reprodução com `expo-video`. Ainda falta validar a exibição de fotos por outra conta; o Preview abriu sem sessão autenticada nesta rodada.
- Diagnóstico/correção de Stories: `pnpm check`, `pnpm --dir mobile check`, `pnpm build`, export Android e `pnpm test` (52 passaram, 2 testes de integração ignorados) passaram. Testes novos cobrem round-trip local, limites MIME/tamanho/chave e a preservação de S3 em produção. Preview health respondeu HTTP 200; GET de mídia e POST de upload sem sessão responderam 401, sem dados gravados no banco. O GET assinado fictício anterior retornou `200 text/html`, confirmando o fallback SPA. Não houve conexão de navegador nem teste visual com duas contas; o armazenamento do Preview é temporário e Stories antigos talvez precisem ser publicados novamente.
- Opção 8: inspeção confirmou controles nos componentes web `MessageBubble.tsx` e Android `AudioMessage.tsx`; `pnpm check`, `pnpm --dir mobile check`, `pnpm test` (52 aprovados, 2 testes de integração ignorados), `pnpm build` e `pnpm --dir mobile export:android` passaram. O build web mantém os avisos preexistentes de script sem `type="module"` e bundle acima de 500 KB. Não houve teste interativo com mensagem de áudio real em navegador/aparelho.
- Integração publicada e validada: branches `manus/contacts-discovery` e `manus/audio-speed` integradas ao trabalho já existente de segurança, pastas e tópicos nos merges `cc5dd26` e `d7dba19`; conflitos de telas foram resolvidos preservando pastas, mídia autenticada e a lista de conversas como tela padrão. `pnpm check`, `pnpm --dir mobile check`, `pnpm test` (94 passaram, 6 ignorados; 20 arquivos passaram, 3 integrações ignoradas), `pnpm build`, export Android, `drizzle-kit check` e `git diff --check` passaram. Build web mantém avisos de script sem `type="module"` e chunk >500 kB. Export Android gera bundle, não APK. A migration `0021_story_views.sql` foi gerada após `0020` com snapshot/journal, mas nenhuma migration desta integração foi aplicada ao Preview. O branch remoto está sincronizado em `d7dba19`. Preview respondeu HTTP 502: não havia listener na porta local 3000 e os processos disponíveis estavam sem `DATABASE_URL`/`MYSQL_URL`; o backend não foi reiniciado sem configuração de banco.
- Visualização única para foto/vídeo não foi implementada; segue pendente e exige controles server-side de consumo/autorização por destinatário, expiração/retensão e teste. Não apresentar a funcionalidade como disponível.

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

1. Restaurar o Preview quando a configuração autorizada do backend/banco estiver disponível; o branch `fix/security-and-upload-limits` já está sincronizado. Não mesclar PR #2.
2. Não aplicar migrations `0018`–`0021` ao Preview sem backup reversível local. A 0021 cria a tabela de visualizações de Stories; as 0018–0020 incluem audit log, pastas/conversa e tópicos, além de índice/coluna. Foram apenas revisadas/geradas nesta integração.
3. Teste visual de Story com duas contas ainda depende do proprietário no Preview; armazenamento local é efêmero. Não expor URL assinada, credenciais ou dados pessoais.
4. A visualização única permanece pendente; continuar seguindo a ordem aprovada e registrar resultados de cada alteração.
