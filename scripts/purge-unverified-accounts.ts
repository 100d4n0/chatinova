import "dotenv/config";
import mysql from "mysql2/promise";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { loadPurgeSnapshot, applyPurgePlanToConnection } from "../server/maintenance/unverified-purge-db.js";
import { buildUnverifiedPurgePlan, summarizeUnverifiedPurgePlan, type PurgeTargetIdentity } from "../server/maintenance/unverified-purge-plan.js";
import { PURGE_CONFIRMATION_FLAG, parsePurgeArgs, validatePurgeOptions } from "../server/maintenance/purge-guards.js";

const HELP = `Manual cleanup of unverified accounts. Preview is the default and is read-only.

Usage:
  pnpm maintenance:purge-unverified
  pnpm maintenance:purge-unverified -- --apply --expected-plan-hash <sha256> --backup-ref <reference> ${PURGE_CONFIRMATION_FLAG}
`;

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Configuração obrigatória ausente");
  return value;
}

function makeS3Client() {
  return new S3Client({
    endpoint: process.env.S3_INTERNAL_ENDPOINT?.trim() || requiredEnv("S3_ENDPOINT"),
    region: requiredEnv("S3_REGION"),
    forcePathStyle: true,
    credentials: { accessKeyId: requiredEnv("S3_ACCESS_KEY_ID"), secretAccessKey: requiredEnv("S3_SECRET_ACCESS_KEY") },
  });
}

function makeTargetIdentity(databaseUrl: string, bucketName: string): PurgeTargetIdentity {
  const database = new URL(databaseUrl);
  const databaseName = decodeURIComponent(database.pathname.split("/").filter(Boolean).at(-1) ?? "");
  if (!database.hostname || !databaseName) throw new Error("Configuração obrigatória ausente");
  const rawEndpoint = process.env.S3_INTERNAL_ENDPOINT?.trim() || process.env.S3_ENDPOINT?.trim() || "";
  let s3Endpoint = "";
  if (rawEndpoint) {
    try {
      const endpoint = new URL(rawEndpoint);
      s3Endpoint = `${endpoint.protocol}//${endpoint.host}${endpoint.pathname.replace(/\/+$/, "")}`;
    } catch {
      s3Endpoint = rawEndpoint.split(/[?#]/, 1)[0];
    }
  }
  return {
    databaseHost: database.hostname.toLowerCase(),
    databasePort: database.port || "3306",
    databaseName,
    s3Endpoint,
    s3Region: process.env.S3_REGION?.trim() ?? "",
    s3Bucket: bucketName,
  };
}

async function main() {
  const options = parsePurgeArgs(process.argv.slice(2));
  if (options.help) { process.stdout.write(HELP); return; }
  validatePurgeOptions(options);
  const bucketName = requiredEnv("S3_BUCKET");
  const databaseUrl = requiredEnv("DATABASE_URL");
  const targetIdentity = makeTargetIdentity(databaseUrl, bucketName);
  const connection = await mysql.createConnection(databaseUrl);
  try {
    if (!options.apply) {
      await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await connection.query("SET TRANSACTION READ ONLY");
      await connection.beginTransaction();
      try {
        const plan = buildUnverifiedPurgePlan(await loadPurgeSnapshot(connection), bucketName, targetIdentity);
        process.stdout.write(`${JSON.stringify({ mode: "preview", ...summarizeUnverifiedPurgePlan(plan) }, null, 2)}\n`);
      } finally {
        await connection.rollback();
      }
      return;
    }

    // Serializable transaction plus locking reads freezes the exact column-only
    // scope while the plan is re-created and applied. Stop the app as directed.
    await connection.query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE");
    await connection.beginTransaction();
    let plan;
    let s3Client: S3Client | null = null;
    try {
      const fresh = await loadPurgeSnapshot(connection, true);
      plan = buildUnverifiedPurgePlan(fresh, bucketName, targetIdentity);
      if (plan.planHash !== options.expectedHash!.toLowerCase()) {
        await connection.rollback();
        throw new Error("O plano mudou desde a prévia; nenhuma alteração foi aplicada. Gere nova prévia e obtenha nova confirmação.");
      }
      // Validate local S3 configuration before any MySQL write is committed.
      if (plan.objects.length) s3Client = makeS3Client();
      await applyPurgePlanToConnection(connection, plan);
      await connection.commit();
    } catch (error) {
      try { await connection.rollback(); } catch { /* transaction may already be closed */ }
      s3Client?.destroy();
      throw error;
    }

    let objectsDeleted = 0;
    if (plan.objects.length) {
      try {
        for (const object of plan.objects) {
          await s3Client!.send(new DeleteObjectCommand({ Bucket: bucketName, Key: object.key }));
          objectsDeleted++;
        }
      } catch {
        // Never print the SDK exception, which can include an endpoint/key.
        throw new Error(`MySQL foi confirmado, mas houve falha na remoção S3 após ${objectsDeleted} objetos. Não repita o comando; mantenha app/workers parados e restaure MySQL e S3 do backup correspondente antes de reativar.`);
      } finally {
        s3Client!.destroy();
      }
    }
    process.stdout.write(`${JSON.stringify({ mode: "applied", ...summarizeUnverifiedPurgePlan(plan), objectsDeleted }, null, 2)}\n`);
  } finally {
    await connection.end();
  }
}

main().catch(error => {
  const supplied = error instanceof Error ? error.message : "";
  const safeExact = new Set([
    "Parâmetro obrigatório ausente", "Argumento desconhecido", "As opções de execução exigem --apply",
    "Aplicação exige --expected-plan-hash, --backup-ref e a confirmação literal",
    "Configuração obrigatória ausente", "O plano mudou desde a prévia; nenhuma alteração foi aplicada. Gere nova prévia e obtenha nova confirmação.",
    "Plano contém operação não permitida", "Escopo de atualização mudou", "Escopo de exclusão mudou",
  ]);
  const message = safeExact.has(supplied) || supplied.startsWith("MySQL foi confirmado, mas houve falha na remoção S3 após ")
    ? supplied
    : "Falha operacional; detalhes internos foram omitidos para evitar exposição de dados.";
  process.stderr.write(`purge-unverified-accounts: ${message}\n`);
  process.exitCode = 1;
});
