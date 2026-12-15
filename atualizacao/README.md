# Entrega de atualizações

Use esta pasta para entregar alterações feitas em outra conta antes de publicá-las neste repositório. Cada entrega deve ficar em uma subpasta própria, com data e descrição curta, por exemplo `2026-12-14-correcao-audio/`.

Inclua em cada subpasta:

- `resumo.md`: o que mudou, quais arquivos foram alterados, a branch e o commit-base usado, e quais testes foram executados.
- `alteracoes.patch`: o patch das mudanças, para que possa ser revisado e aplicado à branch autorizada.

Para alterações ainda não commitadas, gere o patch a partir da raiz do repositório com `git diff --binary > caminho/da/entrega/alteracoes.patch`. Para commits já feitos, use `git format-patch --stdout <commit-base>..HEAD > caminho/da/entrega/alteracoes.patch`. Registre em `resumo.md` o hash do commit-base usado.

Não inclua `.env`, senhas, tokens, chaves, bancos de dados, `node_modules`, APKs ou outros arquivos gerados. Não publique o patch diretamente na branch principal do produto: a entrega será revisada, testada e publicada diretamente na branch autorizada, sem criar PR.
