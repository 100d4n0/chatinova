# Banco de dados do NexoChat

Esta pasta contém o histórico completo e versionado da estrutura do banco MySQL: as migrations SQL (`0000` a `0004`), snapshots do Drizzle e o journal de execução. O Drizzle usa esta pasta como destino (`out: "./db"` em `drizzle.config.ts`).

O esquema TypeScript que é a fonte única das tabelas e colunas permanece em [`drizzle/schema.ts`](../drizzle/schema.ts); as consultas da aplicação usam esse esquema.

## Aplicar alterações

Configure `DATABASE_URL` para o banco de destino e execute, a partir da raiz do projeto:

```bash
pnpm db:migrate
```

O comando aplica somente as migrations ainda pendentes. A migration `0004_safe_runaways.sql` adiciona telefone opcional e unicidade. A `0005_phone_only_auth.sql` torna opcionais as colunas de e-mail e senha legadas, sem remover ou reescrever os dados existentes, e adiciona `phoneVerifiedAt`. A `0006_otp_challenges.sql` cria armazenamento de desafios OTP com hash, expiração, tentativas e consumo único.

## Dados e privacidade

O GitHub contém **a estrutura e o histórico de alterações**, não os registros reais de usuários, conversas, mensagens, sessões ou anexos. Backups de produção podem conter dados pessoais e devem ser armazenados em local privado e protegido — não commitados neste repositório. Nenhuma cópia de dados do banco foi criada ou enviada ao GitHub nesta tarefa.
