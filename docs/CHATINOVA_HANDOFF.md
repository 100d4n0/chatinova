# Chatinova — handoff entre tarefas

| Campo | Valor |
|---|---|
| Repositório | `100d4n0/chatinova` |
| Branch desta implementação | `manus/onda-1-seguranca` |
| PR desta implementação | [#1 — Onda 1: segurança, operação e CI](https://github.com/100d4n0/chatinova/pull/1), base `fix/security-and-upload-limits` |
| PR da base | [#2 — melhorias incrementais](https://github.com/100d4n0/chatinova/pull/2), base `main` |
| PR da opção 9 | [#4 — figurinhas e GIFs](https://github.com/100d4n0/chatinova/pull/4), base `fix/security-and-upload-limits` |
| Registro geral | [`projeto.md`](../projeto.md) |

## Estado e coordenação

O proprietário pediu para resolver a opção 7 e delegou escolher o caminho mais seguro. A opção 7 já está implementada e testada neste branch, junto com a opção 6 e as mudanças de segurança/operação. O PR #1 está aberto. O head do PR #2 (`05f0f4d`, correção de mídia de Stories no Preview) foi incorporado ao PR #1 pelo merge commit `c783b69`, publicado em `manus/onda-1-seguranca`. O workspace passou typecheck, testes unitários, build web e export Android; a CI manual também passou em qualidade/build, integração MySQL e Docker. Ainda não houve merge à `main`.

Atenção: a API do GitHub continua reportando o PR #1 como `dirty` e não mostra checks no PR, embora o commit-base `05f0f4d` seja ancestral do head e `git merge-tree` local tenha retornado uma árvore sem conflitos. A execução manual de CI (`49193336174`) terminou verde, mas não substitui o status/mergeabilidade do PR. Investigar essa inconsistência antes de considerar o PR mergeável.

A opção 8 (velocidade de áudio) está no histórico-base do PR #2, commit `f4e57b7`, em web e Android. Revisão cruzada, typechecks, testes automatizados, build web e export Android passaram; falta reprodução real em navegador/dispositivo.

A opção 9 (figurinhas/GIFs como arquivos) está implementada em web e Android no PR #4 (`e8820d4`), aberto e não mergeado. A outra tarefa reportou seus checks; revisão cruzada e sincronização da base ainda estão pendentes. Opções 10 (exportação JSON da própria conta, sem anexos) e 11 (controles administrativos reversíveis) continuam pendentes. Opção 12 (E2E) é projeto separado.

Nenhuma dessas opções está integrada à `main` enquanto os PRs não forem mergeados. Não mergear PR sem autorização explícita do proprietário; preservar branches de backup.

## Correção de Stories no Preview

Causa identificada: um GET assinado para uma chave fictícia retornou `200 text/html`, porque o Preview usa o host da aplicação e não executa o Caddy que, no deployment normal, encaminha `/<bucket>/...` ao MinIO. O fallback SPA de desenvolvimento devolvia HTML em vez de mídia.

A correção está no PR #2, commit `05f0f4d`: upload e leitura local autenticados somente em `NODE_ENV=development`, com prefixo de proprietário, validações de MIME/tamanho e revalidação da autorização do Story e da conversa direta no GET. Web usa blob temporário após download com sessão; Android envia `x-nexo-token`. Fora de development, o fluxo S3/MinIO/Caddy permanece. O armazenamento de Preview é efêmero; Stories antigos sem bytes locais podem precisar de novo upload.

Ainda falta a validação visual do proprietário no Preview com duas contas: A publica uma foto nova, B abre o Story e confirma que recebe imagem, não HTML, enquanto usuários sem conversa direta recebem negação. Não compartilhar URLs assinadas, tokens, cookies ou dados pessoais. O teste autenticado de Network do navegador ainda não foi realizado.

## Verificações registradas

- Opções 6 e 7: a validação anterior com MySQL 8 local (74 testes) e smoke do servidor (health 200, endpoints sem sessão 401, CSRF 403 e JSON >1 MB 413) passou; no workspace sincronizado, `pnpm check`, `pnpm test` (72 passaram, 6 integrações ignoradas por não haver banco configurado), `pnpm build`, `pnpm --dir mobile check` e `pnpm --dir mobile export:android` passaram. A CI manual [49193336174](https://github.com/100d4n0/chatinova/actions/runs/49193336174) também passou nos jobs de qualidade/build, MySQL (migrations e testes) e Docker.
- Opção 8: no commit `f4e57b7`, `pnpm check`, `pnpm test` (48 passaram, 2 integrações ignoradas), `pnpm build`, `pnpm --dir mobile check` e `pnpm --dir mobile export:android` passaram em revisão cruzada. Isso valida tipos/bundles, não a interação real do player.
- Opção 9: a outra tarefa reportou `pnpm check`, `pnpm test` (48 passaram, 2 integrações ignoradas), `pnpm build`, check e export Android no PR #4; não houve teste manual em aparelho físico. Revisão independente ainda pendente.
- Correção de Stories (`05f0f4d`): foram reportados typechecks web/Android, `pnpm test` (52 passaram, 2 integrações ignoradas), build e export Android; testes cobrem rotas privadas e storage. A validação visual com duas contas continua pendente.

## Restrições

Seguir a ordem 1 → 12; manter enquetes; atualizar web e Android quando aplicável. Fazer backup reversível antes de aplicar migration ao Preview. Não usar Codespaces, não gerar APK, não retomar OTA. Não versionar backups, credenciais ou dados pessoais. A opção 12 (E2E) é projeto separado; não implementar criptografia caseira.
