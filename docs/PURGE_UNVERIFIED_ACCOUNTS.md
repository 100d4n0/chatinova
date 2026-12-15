# Limpeza manual de contas sem telefone verificado

Esta ferramenta é uma rotina **standalone e explicitamente manual**. Ela não faz parte de migration, `pnpm db:migrate`, startup, atualização do Compose ou `scripts/update-docker.sh`. Nenhuma aplicação deve ser feita em Preview/produção sem backup reversível, prévia revisada e confirmação final do responsável.

## Preparação obrigatória

1. Agende uma janela de manutenção e **pare todas as instâncias da aplicação e workers** antes da aplicação, para que não haja gravações durante o escopo/remoção.
2. Faça backup consistente de **MySQL e S3**, incluindo retenção/restauração dos objetos que possam ser excluídos. Verifique que ambos são restauráveis e registre a referência do backup.
3. Confirme que a configuração (`DATABASE_URL` e, se houver objetos elegíveis, credenciais/endpoints S3) aponta para o ambiente aprovado. O hash vincula host/porta/schema MySQL, região/bucket/endpoint S3; mesmo assim, a rotina não valida a referência do backup nem determina se o destino está aprovado para Preview/produção.
4. Gere a prévia (somente leitura por padrão):

   ```sh
   pnpm maintenance:purge-unverified
   ```

   Em Docker, execute a mesma CLI manualmente no container de manutenção, por exemplo `docker compose run --rm --no-deps app pnpm maintenance:purge-unverified`; não altere o comando de atualização para chamá-la.

5. Revise as contagens por tabela, conversa e objetos e o `planHash`. O hash inclui a identidade lógica do destino, mas o relatório não revela host, schema, bucket, IDs, telefones, nomes, chaves S3 nem conteúdo de mensagens. Guarde o hash junto ao registro operacional aprovado.
6. Obtenha uma **confirmação final explícita** do proprietário/responsável após revisar o escopo e a disponibilidade dos backups. A aplicação exige os quatro elementos: `--apply`, o hash da prévia, uma referência não vazia do backup MySQL+S3 e a confirmação literal:

   ```sh
   pnpm maintenance:purge-unverified -- --apply \
     --expected-plan-hash '<HASH_DA_PREVIA>' \
     --backup-ref '<REFERENCIA_DO_BACKUP_MYSQL_E_S3>' \
     --confirm-delete-unverified-accounts
   ```

   Não reutilize hash após alteração do banco. Se o hash divergir, nenhuma escrita é feita: gere nova prévia e obtenha nova confirmação.

## Escopo e comportamento

Candidatas são contas com `phoneVerifiedAt IS NULL OR phone IS NULL OR TRIM(phone)=''`. A ferramenta exclui dados pessoais e referências listadas no schema (sessões, associações, bloqueios, denúncias, dispositivos, conteúdo e dependências, notificações, pastas, auditoria e estado de chamadas/localização). Não há leitura de `messages.body` nem de corpos de relatórios. Desafios OTP vinculados a telefones das contas também são limpos.

Mensagens/anexos de candidatas são removidos. Mensagens de usuários sobreviventes permanecem, inclusive em conversas compartilhadas; referências de reply/forward, `lastReadMessageId` e notificações para mensagens removidas são limpas. Conversas sem membro sobrevivente com telefone verificado são excluídas com seus dados dependentes. Se a proprietária candidata tiver sobreviventes, a propriedade passa deterministicamente ao membro sobrevivente verificado de menor ID; papéis `owner` anteriores são normalizados e os demais papéis não relacionados são preservados.

Objetos S3 de mensagens, stories e avatares só são removidos quando todas as referências correspondentes encontradas no snapshot pertencem a registros incluídos na exclusão. Se existir referência sobrevivente, o objeto é mantido. As chaves nunca aparecem no relatório. A rotina não lista objetos S3 sem referência no banco.

A prévia e a execução constroem o plano a partir de colunas explicitamente permitidas. Na aplicação, uma transação `SERIALIZABLE` faz leituras com bloqueio das tabelas relevantes, recalcula o plano e compara o SHA-256 do escopo exato antes de escrever. Isso detecta inclusões, exclusões ou mudanças de escopo entre prévia e execução; bloqueios mantêm o escopo estável durante a transação. A exclusão MySQL é transacional. Exclusões S3 ocorrem somente após o commit MySQL; em caso de falha S3, a mensagem informa apenas contagens, nunca chaves. Restaure MySQL **e** os objetos S3 do backup aprovado se precisar reverter.

## Recuperação de falha S3

Se a CLI informar que MySQL foi confirmado, mas a remoção S3 falhou, a limpeza não oferece retomada automática por manifesto. **Não repita a aplicação nem reative o app/workers.** Restaure juntos o banco MySQL e o conjunto S3 do mesmo backup reversível aprovado; confira a restauração e só então reative o serviço. Se não for possível validar a restauração, mantenha a janela de manutenção aberta e escale ao responsável operacional. O diagnóstico não deve imprimir nem anexar chaves de objeto.

## Testes

Testes unitários não acessam banco. O teste de integração fica desativado por padrão e só é habilitado com `NEXO_PURGE_INTEGRATION=1`; ele recusa schemas cujo nome não pareça `_test` ou `integration`, usa rollback e nunca chama S3. Execute-o somente contra banco descartável já provisionado com o schema atual:

```sh
NEXO_PURGE_INTEGRATION=1 DATABASE_URL='mysql://…/nexochat_test' pnpm test unverified-purge.integration.test.ts
```
