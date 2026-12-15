# Chatinova — handoff entre tarefas

| Campo | Valor |
|---|---|
| Repositório | `100d4n0/chatinova` |
| Branch de trabalho | `fix/security-and-upload-limits` |
| Base do PR | `main` |
| PR draft | [#2 — revisão e sincronização](https://github.com/100d4n0/chatinova/pull/2) |
| Registro geral | [`projeto.md`](../projeto.md) |

## Contrato de colaboração

O alinhamento de escopos foi registrado no [comentário de coordenação do PR #2](https://github.com/100d4n0/chatinova/pull/2#issuecomment-7683779267). Nesta continuação, o proprietário autorizou integrar as atualizações recentes de outras branches e resolver seus conflitos. A integração preserva a separação do PR: publicar apenas em `fix/security-and-upload-limits` e não mesclar o PR #2.

O PR está em modo draft e reúne os commits do branch desde `main`, incluindo trabalho-base e as opções 1–5. Não fazer merge sem autorização explícita do proprietário.

## Situação do projeto

As opções 1–4 foram concluídas antes deste trabalho. A opção 5, localização ao vivo, foi implementada e testada: `e899496` acrescenta serviço, endpoints, schema/migration e controles Android; `38e229c` inclui o painel web. A migration `db/0017_live_location_sessions.sql` foi aplicada ao Preview após backup reversível, que permaneceu local e não foi versionado. A localização é opt-in, só em conversa direta, foreground, dura no máximo uma hora, permite parada manual, oculta pontos sem heartbeat recente e não cria histórico como mensagens. Pastas pessoais (opção 6), tópicos (opção 7) e descoberta de contatos web/Android estão integrados localmente no branch aprovado.

`b5f3a0b` corrige o seletor Android de Stories para fotos e vídeos, preserva o MIME no upload e acrescenta player `expo-video`; typecheck e export Android passaram. **Isso não resolve nem confirma o relato separado de foto cross-account escura.**

## Opção 8 — velocidade de reprodução de áudio

A funcionalidade já existia no branch, com origem no commit `f4e57b7`: o web em `client/src/components/chat/MessageBubble.tsx` ajusta `HTMLAudioElement.playbackRate`; o Android em `mobile/src/components/AudioMessage.tsx` usa `expo-audio` e `setPlaybackRate`. Ambos alternam entre 1×, 1,5× e 2×, sem transcrição. Validação em 2026-12-13: typechecks web/Android, 52 testes aprovados (2 integrações ignoradas), build web e export Android passaram. Isso valida tipos e bundles, mas não substitui reprodução interativa de áudio real em navegador/aparelho, que não foi feita.

## Story de foto escura

Relato: outro usuário abre um Story de foto e o visualizador fica escuro, sem mostrar a imagem. O proprietário confirmou a mensagem de Etapa 2: a API entregou um endereço, mas o navegador não abriu a imagem. Um GET de leitura para a URL assinada do método atual, usando chave de objeto fictícia (sem upload e sem expor a URL), retornou `200 text/html`, não uma imagem. O endpoint S3 do Preview usa o host do app; o Preview não executa o Caddy que, no deployment normal, encaminha `/<bucket>/...` ao MinIO. O fallback SPA do servidor de desenvolvimento explica a resposta HTML. Não foi possível validar Network do navegador autenticado; My Browser continua desligado conforme pedido do proprietário.

Fluxo: cliente → `files.presignStory` / `chat.storyMedia` → `storyUpload` e `storyMediaUrl` → S3/MinIO. O fallback de desenvolvimento/Preview foi implementado: arquivo local temporário, upload por rota autenticada com owner-prefix, MIME e limite de 25 MB; GET refaz a autorização de Story ativo e de conversa direta antes de ler. No web, a mídia é baixada com header da sessão para blob URL temporária; no Android, `x-nexo-token` acompanha a fonte de imagem/vídeo. Fora de `NODE_ENV=development`, upload e download continuam no fluxo S3/MinIO/Caddy. O armazenamento local do Preview é efêmero; Stories existentes sem bytes no Preview precisam ser publicados novamente.

## Teste de reprodução

Com contas A e B que compartilham conversa direta, após o fallback: A publica uma foto nova; B abre o Story no Preview. Confirmar GET de imagem (não HTML), autorização para B e negação para usuário sem conversa direta. Stories criados antes do fallback podem não ter objeto local; usar Story novo na validação. Não colocar no PR URL assinada, token, cookie, telefone ou dado pessoal.

## Verificações registradas

- Opção 5: typechecks web/Android, 48 testes passaram e 2 testes de integração foram ignorados; build web, export Android, `drizzle-kit check` e smoke tests de autorização, bloqueio, heartbeat, expiração e remoção passaram. Preview/health responderam HTTP 200 e fixtures foram removidas.
- Stories Android (`b5f3a0b`): `pnpm --dir mobile check` e `expo export --platform android` passaram. Isso valida tipos e bundle, não interação em dispositivo nem imagem cross-account.
- A implementação passou em `pnpm check`, `pnpm --dir mobile check`, `pnpm test` (52 aprovados; 2 testes de integração ignorados), `pnpm build` e `pnpm --dir mobile export:android`; testes novos cobrem round-trip privado, MIME/tamanho/chave e fluxo S3 de produção. Revisão estática independente não encontrou bloqueadores. Preview health respondeu 200 e GET/POST de mídia sem sessão responderam 401; nenhuma migration ou gravação no banco foi feita nesta correção. O teste visual com duas contas e upload novo ainda depende do proprietário no Preview, pois My Browser permaneceu desligado conforme pedido.

## Restrições aprovadas

Seguir a ordem 1 → 12; manter enquetes; atualizar web e Android quando aplicável. Fazer backup reversível antes de cada nova migration no Preview. Não usar Codespaces, não gerar APK e não retomar OTA. Não versionar backups, credenciais ou dados pessoais. A opção 12 (E2E) é projeto separado; sem criptografia caseira.

## Integrações em `fix/security-and-upload-limits`

O branch `origin/manus/onda-1-seguranca` já havia sido integrado com segurança, pastas (opção 6) e tópicos (opção 7), migrations `0018`–`0020`. O merge local de `origin/manus/contacts-discovery` acrescentou descoberta de contatos no web e Android, sem seleção automática de conversa. `origin/manus/audio-speed` acrescenta visualizações e bloqueio recíproco de Stories; a migration equivalente foi regenerada, sem renumerar nem sobrescrever `0018`–`0020`, como `db/0021_story_views.sql`, com snapshot e journal Drizzle correspondentes. Nenhuma migration desta etapa foi aplicada ao Preview.

Correções locais adicionais: o web não escolhe uma conversa automaticamente; o Android consome/deduplica a resposta de notificação; a duração do áudio Android é calculada após `recorder.stop()`; API e serviço recusam duração ausente ou inferior a 1 segundo; localização, mensagens temporárias e agendamento ficam no menu de ações do web e Android. No Android, o menu integrado recebe foto/GIF; envio de documentos e vídeos não está presente neste fluxo.

Validação pós-integração de contatos e Stories: `pnpm check`, `pnpm --dir mobile check`, `pnpm test` (94 passaram, 6 ignorados em 3 arquivos de integração), `pnpm build`, `pnpm --dir mobile export:android` (bundle, não APK), `pnpm exec drizzle-kit check` e `git diff --check` passaram. A migration 0021 cria somente `story_views` e seus índices únicos/consultas; foi gerada e verificada, mas não aplicada. O build web emitiu os avisos existentes de script sem `type="module"` e chunks acima de 500 kB. **Visualização única para mídia segue não implementada**, e exige consumo/autorização por destinatário e expiração no servidor antes de ser anunciada.

Os merges de contatos (`cc5dd26`) e Stories (`d7dba19`) foram commitados e enviados ao branch aprovado; local e remoto estão sincronizados. O PR #2 permanece aberto e não deve ser mesclado sem autorização explícita. A checagem do Preview retornou HTTP 502: não havia listener local na porta 3000 e os processos de desenvolvimento existentes não tinham `DATABASE_URL`/`MYSQL_URL`; não reiniciei um backend incompleto. Nenhuma migration foi aplicada. Antes de restaurar o Preview, disponibilizar a configuração já autorizada do backend/banco; antes de aplicar qualquer migration, obter backup reversível local e não versioná-lo.
