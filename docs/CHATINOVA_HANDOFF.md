# Chatinova — handoff entre tarefas

| Campo | Valor |
|---|---|
| Repositório | `100d4n0/chatinova` |
| Branch de trabalho | `fix/security-and-upload-limits` |
| Base do PR | `main` |
| PR draft | [#2 — revisão e sincronização](https://github.com/100d4n0/chatinova/pull/2) |
| Registro geral | [`projeto.md`](../projeto.md) |

## Contrato de colaboração

O alinhamento de escopos foi registrado no [comentário de coordenação do PR #2](https://github.com/100d4n0/chatinova/pull/2#issuecomment-7683779267). Esta tarefa corrigiu o defeito de Story escuro e, por pedido explícito posterior do proprietário, verificou também a opção 8, já presente no branch. A opção 6 continua delegada à [tarefa isolada de pastas pessoais](https://manus.im/app/BYrWA4g5bjhuZSfwHogbA4): trabalhar somente a opção 6 em branch/PR separados; não alterar Stories nem iniciar a opção 7 antes de testar e documentar a opção 6.

O PR está em modo draft e reúne os commits do branch desde `main`, incluindo trabalho-base e as opções 1–5. Não fazer merge sem autorização explícita do proprietário.

## Situação do projeto

As opções 1–4 foram concluídas antes deste trabalho. A opção 5, localização ao vivo, foi implementada e testada: `e899496` acrescenta serviço, endpoints, schema/migration e controles Android; `38e229c` inclui o painel web. A migration `db/0017_live_location_sessions.sql` foi aplicada ao Preview após backup reversível, que permaneceu local e não foi versionado. A localização é opt-in, só em conversa direta, foreground, dura no máximo uma hora, permite parada manual, oculta pontos sem heartbeat recente e não cria histórico como mensagens. A opção 6 está em andamento na tarefa isolada indicada acima; não duplicar nem avançar para 7 antes da entrega testada.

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

O branch `origin/manus/onda-1-seguranca` foi integrado localmente com as correções de segurança, pastas (opção 6) e tópicos (opção 7), migrations `0018`–`0020`. A integração de `origin/manus/audio-speed` reúne stickers/GIFs, exportação JSON e validade configurável de Stories (1 hora a 30 dias, mantendo 24 horas como padrão legado). A suíte combinada passou; as migrations foram revisadas, mas **não aplicadas ao Preview**.

Correções locais adicionais: o web não escolhe uma conversa automaticamente; o Android consome/deduplica a resposta de notificação; a duração do áudio Android é calculada após `recorder.stop()`; API e serviço recusam duração ausente ou inferior a 1 segundo; localização, mensagens temporárias e agendamento ficam no menu de ações do web e Android. No Android, o menu integrado recebe foto/GIF; envio de documentos e vídeos não está presente neste fluxo.

Validação do branch combinado: `pnpm check` e `pnpm --dir mobile check` passaram; `pnpm test` passou com 89 testes aprovados e 6 ignorados (3 arquivos de integração); `pnpm build`, `pnpm --dir mobile export:android` (bundle, não APK), `pnpm exec drizzle-kit check` e `git diff --check` passaram. O build web emitiu os avisos existentes de script sem `type="module"` e chunks acima de 500 kB. **Visualização única para mídia segue não implementada**, e exige consumo/autorização por destinatário e expiração no servidor antes de ser anunciada.

O merge local foi validado; commit de merge/push e atualização do Preview ainda não ocorreram. O PR #2 permanece aberto e não deve ser mesclado sem autorização explícita. Antes de qualquer migration no Preview, obter backup reversível local e não versioná-lo.
