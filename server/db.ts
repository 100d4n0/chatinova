import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";

// The managed database closes a connection after about 340 seconds without
// traffic, and TCP keep-alive does not prevent it. Keep this pool when changing
// the file: it closes idle connections first, so a request after a quiet period
// does not pick up a connection the server already dropped.
const IDLE_TIMEOUT_MS = 240_000;
const CONNECTION_LOST_CODES = new Set(["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "EPIPE"]);
let _pool: ReturnType<typeof mysql.createPool> | null = null;

function isConnectionLost(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_LOST_CODES.has(code);
}

function isReadStatement(query: unknown): boolean {
  const sql = typeof query === "string" ? query : (query as { sql?: unknown } | null)?.sql;
  return typeof sql === "string" && /^\s*(select|show)\b/i.test(sql);
}

function createDb(uri: string) {
  const pool = mysql.createPool({
    uri,
    connectionLimit: 10,
    // mysql2 closes idle connections only when maxIdle is below connectionLimit.
    maxIdle: 5,
    idleTimeout: IDLE_TIMEOUT_MS,
  });
  _pool = pool;

  // Retry a read once on another connection when its connection was lost.
  // Writes are not retried: a lost connection cannot tell whether they applied.
  for (const method of ["query", "execute"] as const) {
    const run = pool[method].bind(pool) as (...args: unknown[]) => Promise<unknown>;
    const runWithRetry = async (...args: unknown[]) => {
      try {
        return await run(...args);
      } catch (error) {
        if (!isReadStatement(args[0]) || !isConnectionLost(error)) throw error;
        return run(...args);
      }
    };
    Object.assign(pool, { [method]: runWithRetry });
  }

  return drizzle(pool);
}

let _db: ReturnType<typeof createDb> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = createDb(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

/** Runs an operation while holding a connection-scoped MySQL advisory lock. */
export async function withMySqlAdvisoryLock<T>(name: string, operation: () => Promise<T>): Promise<T> {
  await getDb();
  if (!_pool) throw new Error("Banco de dados não configurado");
  const connection = await _pool.getConnection();
  let acquired = false;
  try {
    const [rows] = await connection.query("SELECT GET_LOCK(?, 10) AS acquired", [name]);
    acquired = Number((rows as Array<{ acquired: number | null }>)[0]?.acquired) === 1;
    if (!acquired) throw new Error("Não foi possível bloquear a criação do primeiro administrador");
    return await operation();
  } finally {
    try {
      if (acquired) await connection.query("SELECT RELEASE_LOCK(?)", [name]);
    } finally {
      connection.release();
    }
  }
}
