import { createHash } from "node:crypto";
import { createClient } from "redis";

type Bucket = { count: number; resetAt: number };
type RedisClient = ReturnType<typeof createClient>;

const buckets = new Map<string, Bucket>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const REDIS_SCRIPT = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  local ttl = redis.call('TTL', KEYS[1])
  return { count, ttl }
`;

let redisClient: RedisClient | null = null;
let redisConnectPromise: Promise<void> | null = null;

function getRedisClient(): RedisClient | null {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  if (!redisClient) {
    redisClient = createClient({ url });
    redisClient.on("error", error => console.error("[AuthRateLimit] Redis error:", error));
  }
  return redisClient;
}

async function connectRedis(client: RedisClient): Promise<void> {
  if (client.isOpen) return;
  redisConnectPromise ??= client.connect().then(() => undefined).catch(error => {
    redisConnectPromise = null;
    throw error;
  });
  await redisConnectPromise;
}

function prune(now: number) {
  if (buckets.size < 5000) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

function redisKey(key: string): string {
  const digest = createHash("sha256").update(key).digest("hex");
  return `auth:rate-limit:${digest}`;
}

/**
 * Records a request for any key and reports whether the caller is still
 * allowed. Uses shared Redis state when REDIS_URL is configured (so limits
 * survive restarts and work across instances) and falls back to memory.
 */
export async function consume(
  key: string,
  max: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const client = getRedisClient();
  if (client) {
    await connectRedis(client);
    const result = (await client.eval(REDIS_SCRIPT, {
      keys: [redisKey(key)],
      arguments: [String(Math.max(1, Math.ceil(windowMs / 1000)))],
    })) as [number | string, number | string];
    const count = Number(result[0]);
    const ttl = Number(result[1]);
    return count > max
      ? { allowed: false, retryAfterSec: Math.max(1, ttl) }
      : { allowed: true, retryAfterSec: 0 };
  }

  const now = Date.now();
  prune(now);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  if (bucket.count > max) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

/** Login/registration/recovery attempts: 8 per 10 minutes per key. */
export async function registerAttempt(key: string): Promise<{ allowed: boolean; retryAfterSec: number }> {
  return consume(key, MAX_ATTEMPTS, WINDOW_MS);
}

export async function clearAttempts(key: string): Promise<void> {
  buckets.delete(key);
  const client = getRedisClient();
  if (!client) return;
  await connectRedis(client);
  await client.del(redisKey(key));
}
