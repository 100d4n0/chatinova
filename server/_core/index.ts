import "dotenv/config";
import { CreateBucketCommand, HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import express from "express";
import { createServer } from "http";
import { Readable } from "node:stream";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { eq } from "drizzle-orm";
import { messages } from "../../drizzle/schema";
import { getUserFromRequest } from "../auth/session";
import { adminReportMedia } from "../chat/admin-moderation";
import { verifyFileToken } from "../auth/file-token";
import { consume } from "../auth/rate-limit";
import { getMembership } from "../chat/permissions";
import { purgeExpiredMessages } from "../chat/expiry";
import { purgeExpiredStories } from "../chat/stories";
import { purgeExpiredOtps } from "../auth/otp";
import { startScheduledMessageWorker } from "../chat/scheduled";
import { startLiveLocationCleanup } from "../chat/live-location";
import { getStoryMediaForUser } from "../chat/stories";
import {
  avatarKey,
  chatAttachmentKey,
  getAttachmentObject,
  getStoryMediaObject,
  getPublicAvatarObject,
  isAllowedMime,
  looksLikeImageBuffer,
  MAX_ATTACHMENT_BYTES,
  MAX_AVATAR_BYTES,
  presignDownload,
  publicAvatarUrl,
  putAttachmentObject,
  putStoryMediaObject,
  putPublicAvatarObject,
  safeExtension,
} from "../chat/storage";
import { getDb } from "../db";
import { corsHeaders, csrfGuard, securityHeaders } from "./security";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { isSupportedStoryMediaMimeType, normalizeStoryMediaMimeType } from "../../shared/story-media";
import { normalizeClientPlatform, recordOperationMetric } from "../admin/operation-metrics";
import { handleBotsApi } from "../bots/http";

async function ensureObjectStorageBucket() {
  const endpoint = process.env.S3_INTERNAL_ENDPOINT?.trim();
  const bucket = process.env.S3_BUCKET?.trim();
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return;
  const client = new S3Client({ endpoint, region: process.env.S3_REGION?.trim() || "us-east-1", forcePathStyle: true, credentials: { accessKeyId, secretAccessKey } });
  try {
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      try {
        await client.send(new HeadBucketCommand({ Bucket: bucket }));
        console.info(`[Storage] Bucket ${bucket} pronto.`);
        return;
      } catch {
        try {
          await client.send(new CreateBucketCommand({ Bucket: bucket }));
          console.info(`[Storage] Bucket ${bucket} criado.`);
          return;
        } catch (error) {
          if (attempt === 10) throw error;
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
      }
    }
  } finally {
    client.destroy();
  }
}

async function startServer() {
  await ensureObjectStorageBucket();
  const app = express();
  // Only the Docker deployment with a single Caddy hop opts in. In every
  // other environment Express keeps its secure default: do not trust proxies.
  if (process.env.TRUSTED_PROXY_HOPS === "1") app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(corsHeaders);
  app.use(csrfGuard);
  const server = createServer(app);
  let expirySweepRunning = false;
  const sweepExpiredMessages = async () => {
    if (expirySweepRunning) return;
    expirySweepRunning = true;
    try {
      const purged = await purgeExpiredMessages();
      if (purged > 0) console.info(`[Expiry] Purged ${purged} expired message(s)`);
    } catch (error) {
      console.error("[Expiry] Message cleanup failed:", error);
    }
    try {
      const purgedStories = await purgeExpiredStories();
      if (purgedStories > 0) console.info(`[Expiry] Purged ${purgedStories} expired Story(ies)`);
    } catch (error) {
      console.error("[Expiry] Story cleanup failed:", error);
    }
    try {
      const purgedOtps = await purgeExpiredOtps();
      if (purgedOtps > 0) console.info(`[Expiry] Purged ${purgedOtps} expired/used OTP challenge(s)`);
    } catch (error) {
      console.error("[Expiry] OTP cleanup failed:", error);
    } finally {
      expirySweepRunning = false;
    }
  };
  void sweepExpiredMessages();
  const expirySweepTimer = setInterval(() => void sweepExpiredMessages(), 60_000);
  expirySweepTimer.unref();
  startScheduledMessageWorker();
  startLiveLocationCleanup();
  // Uploads go straight to object storage; JSON bodies stay small on purpose.
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ limit: "1mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/platform/config.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript());
  });
  app.use("/api/v1", handleBotsApi);

  // Retain main's authenticated raw upload contract; the parser and storage
  // both enforce the 25 MB ceiling before accepting an attachment.
  app.put(
    "/api/files/upload/:conversationId",
    express.raw({ type: "*/*", limit: MAX_ATTACHMENT_BYTES }),
    async (req, res) => {
      try {
        const user = await getUserFromRequest(req);
        if (!user) {
          res.status(401).json({ error: "Faça login para enviar o arquivo" });
          return;
        }
        const conversationId = Number(req.params.conversationId);
        const mimeType = String(req.headers["content-type"] ?? "application/octet-stream")
          .split(";", 1)[0].trim().toLowerCase();
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
        if (!Number.isSafeInteger(conversationId) || conversationId <= 0 || !isAllowedMime(mimeType)) {
          res.status(400).json({ error: "Arquivo ou conversa inválidos" });
          return;
        }
        if (body.length === 0 || body.length > MAX_ATTACHMENT_BYTES) {
          res.status(413).json({ error: "O arquivo deve ter entre 1 byte e 25 MB" });
          return;
        }
        const membership = await getMembership(conversationId, user.id);
        if (!membership) {
          res.status(403).json({ error: "Sem acesso a esta conversa" });
          return;
        }
        const limit = await consume(`files:upload:${user.id}`, 15, 60_000);
        if (!limit.allowed) {
          res.set("Retry-After", String(limit.retryAfterSec));
          res.status(429).json({ error: `Muitos envios. Tente novamente em ${limit.retryAfterSec}s.` });
          return;
        }
        const encodedFileName = String(req.headers["x-file-name"] ?? "upload");
        let fileName = "upload";
        try {
          fileName = decodeURIComponent(encodedFileName).slice(0, 160) || "upload";
        } catch {
          fileName = "upload";
        }
        const key = chatAttachmentKey(conversationId, fileName, mimeType);
        await putAttachmentObject(key, body, mimeType);
        res.status(201).json({ key });
      } catch (error) {
        const status = (error as { type?: string })?.type === "entity.too.large" ? 413 : 502;
        console.error("[Files] upload failed:", error);
        res.status(status).json({ error: status === 413 ? "O arquivo pode ter até 25 MB" : "Não foi possível enviar o arquivo" });
      }
    },
  );

  // Preserve the original PUT avatar path as an alias alongside the hardened
  // POST /api/avatars/upload route below.
  app.put("/api/profile/avatar", express.raw({ type: "image/*", limit: MAX_AVATAR_BYTES }), async (req, res) => {
    try {
      const user = await getUserFromRequest(req);
      if (!user) {
        res.status(401).json({ error: "Faça login para enviar a foto" });
        return;
      }
      const mimeType = String(req.headers["content-type"] ?? "").split(";", 1)[0].trim().toLowerCase();
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
      if (!Buffer.isBuffer(req.body) || body.length === 0) {
        res.status(400).json({ error: "A foto deve ser uma imagem de até 4 MB" });
        return;
      }
      if (body.length > MAX_AVATAR_BYTES) {
        res.status(413).json({ error: "A foto deve ser uma imagem de até 4 MB" });
        return;
      }
      if (!isAllowedMime(mimeType) || !mimeType.startsWith("image/") || mimeType === "image/svg+xml" || !looksLikeImageBuffer(body, mimeType)) {
        res.status(415).json({ error: "O arquivo não é uma imagem válida" });
        return;
      }
      const limit = await consume(`avatars:upload:${user.id}`, 10, 60_000);
      if (!limit.allowed) {
        res.set("Retry-After", String(limit.retryAfterSec));
        res.status(429).json({ error: `Muitos envios. Tente novamente em ${limit.retryAfterSec}s.` });
        return;
      }
      const encodedFileName = String(req.headers["x-file-name"] ?? "avatar");
      let fileName = "avatar";
      try {
        fileName = decodeURIComponent(encodedFileName).slice(0, 160) || "avatar";
      } catch {
        fileName = "avatar";
      }
      const key = avatarKey(user.id, fileName, mimeType);
      await putPublicAvatarObject(key, body, mimeType);
      res.status(201).json({ key, publicUrl: publicAvatarUrl(key) });
    } catch (error) {
      console.error("[Profile] avatar upload failed:", error);
      res.status(502).json({ error: "Não foi possível enviar a foto" });
    }
  });

  const avatarMimeTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"];
  app.post(
    "/api/avatars/upload",
    express.raw({ type: avatarMimeTypes, limit: MAX_AVATAR_BYTES }),
    async (req, res) => {
      try {
        const user = await getUserFromRequest(req);
        if (!user) {
          res.status(401).json({ error: "Faça login para enviar a foto" });
          return;
        }
        const incomingMime = (req.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
        if (!avatarMimeTypes.includes(incomingMime)) {
          res.status(415).json({ error: "Formato de foto não suportado" });
          return;
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: "O arquivo da foto está vazio" });
          return;
        }
        if (req.body.length > MAX_AVATAR_BYTES) {
          res.status(413).json({ error: "A foto pode ter até 4 MB" });
          return;
        }

        const limit = await consume(`avatars:upload:${user.id}`, 10, 60_000);
        if (!limit.allowed) {
          res.set("Retry-After", String(limit.retryAfterSec));
          res.status(429).json({ error: `Muitos envios. Tente novamente em ${limit.retryAfterSec}s.` });
          return;
        }
        const mimeType = incomingMime === "image/jpg" ? "image/jpeg" : incomingMime;
        if (!looksLikeImageBuffer(req.body, mimeType)) {
          res.status(415).json({ error: "O arquivo não é uma imagem válida" });
          return;
        }
        const key = avatarKey(user.id, `avatar.${safeExtension("avatar", mimeType)}`, mimeType);
        await putPublicAvatarObject(key, req.body, mimeType);
        res.status(201).json({ publicUrl: publicAvatarUrl(key) });
      } catch (error) {
        console.error("[Avatar] upload failed:", error);
        res.status(502).json({ error: "Não foi possível enviar a foto. Tente novamente." });
      }
    },
  );

  // Avatar URLs already stored in profiles use /<bucket>/public/avatars/<key>.
  // Serve those objects before the Vite/SPA fallback can return index.html.
  app.use(async (req, res, next) => {
    if (req.method !== "GET") return next();
    const bucket = process.env.S3_BUCKET?.trim();
    let segments: string[];
    try {
      segments = req.path.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      return next();
    }
    if (
      !bucket ||
      segments.length !== 4 ||
      segments[0] !== bucket ||
      segments[1] !== "public" ||
      segments[2] !== "avatars"
    ) return next();
    const key = segments.slice(1).join("/");
    if (!key.startsWith("public/avatars/")) {
      res.status(404).send("Not Found");
      return;
    }

    try {
      const object = await getPublicAvatarObject(key);
      const body = object.Body as Readable | undefined;
      if (
        !body ||
        typeof body.pipe !== "function" ||
        !object.ContentType?.startsWith("image/") ||
        object.ContentType.toLowerCase() === "image/svg+xml"
      ) {
        res.status(404).send("Not Found");
        return;
      }
      res.set("Content-Type", object.ContentType);
      res.set("Cache-Control", "public, max-age=300");
      res.set("X-Content-Type-Options", "nosniff");
      if (object.ContentLength !== undefined) res.set("Content-Length", String(object.ContentLength));
      body.once("error", (error) => {
        console.error("[Avatar] stream failed:", error);
        if (!res.headersSent) res.status(502);
        res.end();
      });
      body.pipe(res);
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      if (status === 404 || (error as { name?: string })?.name === "NoSuchKey") {
        res.status(404).send("Not Found");
        return;
      }
      console.error("[Avatar] public read failed:", error);
      res.status(502).send("Não foi possível abrir a foto");
    }
  });

  const parseStoryBody = express.raw({ type: ["image/*", "video/*"], limit: MAX_ATTACHMENT_BYTES });
  app.post("/api/stories/upload", async (req, res) => {
    const platform = normalizeClientPlatform(req.headers["x-client-platform"]);
    try {
      const user = await getUserFromRequest(req);
      if (!user) {
        await recordOperationMetric({ operation: "story.upload", platform, outcome: "failure", reason: "validation" });
        res.status(401).json({ error: "Faça login para enviar a mídia do Story" });
        return;
      }
      const key = req.get("x-story-key") ?? "";
      const keyMatch = /^private\/stories\/(\d+)\/\d+-[a-f0-9]{16}\.[a-z0-9][a-z0-9._-]{0,31}$/i.exec(key);
      if (!keyMatch || Number(keyMatch[1]) !== user.id) {
        await recordOperationMetric({ operation: "story.upload", platform, outcome: "failure", reason: "validation" });
        res.status(403).json({ error: "Chave de Story inválida" });
        return;
      }
      const incomingMime = (req.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      const normalizedMime = normalizeStoryMediaMimeType(incomingMime);
      if (!isSupportedStoryMediaMimeType(normalizedMime)) {
        await recordOperationMetric({ operation: "story.upload", platform, outcome: "failure", reason: "validation" });
        res.status(415).json({ error: "Formato não suportado. Use JPG, PNG, WebP, GIF, MP4 ou WebM." });
        return;
      }
      const limit = await consume(`files:story-upload:${user.id}`, 15, 60_000);
      if (!limit.allowed) {
        await recordOperationMetric({ operation: "story.upload", platform, outcome: "rate_limited", reason: "rate_limit" });
        res.set("Retry-After", String(limit.retryAfterSec));
        res.status(429).json({ error: `Muitos envios. Tente novamente em ${limit.retryAfterSec}s.` });
        return;
      }
      parseStoryBody(req, res, async (parseError) => {
        if (parseError) {
          const tooLarge = (parseError as { type?: string }).type === "entity.too.large";
          await recordOperationMetric({ operation: "story.upload", platform, outcome: "failure", reason: tooLarge ? "validation" : "internal" });
          res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? "Story pode ter até 25 MB" : "Arquivo inválido" });
          return;
        }
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
        if (body.length === 0 || body.length > MAX_ATTACHMENT_BYTES) {
          await recordOperationMetric({ operation: "story.upload", platform, outcome: "failure", reason: "validation" });
          res.status(body.length > MAX_ATTACHMENT_BYTES ? 413 : 400).json({ error: "Mídia de Story vazia ou maior que 25 MB" });
          return;
        }
        void putStoryMediaObject(key, body, normalizedMime).then(() => {
          void recordOperationMetric({ operation: "story.upload", platform, outcome: "success", reason: "accepted" });
          res.status(201).json({ uploaded: true });
        }).catch((error) => {
          void recordOperationMetric({ operation: "story.upload", platform, outcome: "failure", reason: "storage" });
          console.error("[Stories] upload failed:", error);
          if (!res.headersSent) res.status(500).json({ error: "Não foi possível salvar a mídia do Story" });
        });
      });
    } catch (error) {
      await recordOperationMetric({ operation: "story.upload", platform, outcome: "failure", reason: "internal" });
      console.error("[Stories] upload request failed:", error);
      if (!res.headersSent) res.status(500).json({ error: "Não foi possível enviar a mídia do Story" });
    }
  });

  app.get("/api/stories/:id/media", async (req, res) => {
    const platform = normalizeClientPlatform(req.headers["x-client-platform"]);
    try {
      const user = await getUserFromRequest(req);
      if (!user) {
        await recordOperationMetric({ operation: "story.read", platform, outcome: "failure", reason: "validation" });
        res.status(401).json({ error: "Faça login para abrir a mídia do Story" });
        return;
      }
      const storyId = Number(req.params.id);
      if (!Number.isSafeInteger(storyId) || storyId <= 0) {
        await recordOperationMetric({ operation: "story.read", platform, outcome: "failure", reason: "validation" });
        res.status(400).json({ error: "Story inválido" });
        return;
      }
      const media = await getStoryMediaForUser(user.id, storyId);
      const object = await getStoryMediaObject(media.key, media.mimeType ?? undefined);
      const body = object.Body as Readable | undefined;
      const contentType = normalizeStoryMediaMimeType(media.mimeType || object.ContentType || "");
      if (!body || typeof body.pipe !== "function") {
        await recordOperationMetric({ operation: "story.read", platform, outcome: "failure", reason: "storage" });
        res.status(404).send("Story não encontrado");
        return;
      }
      if (!isSupportedStoryMediaMimeType(contentType)) {
        await recordOperationMetric({ operation: "story.read", platform, outcome: "failure", reason: "validation" });
        body.destroy();
        res.status(415).send("Formato de Story não suportado");
        return;
      }
      res.set("Content-Type", contentType);
      res.set("Cache-Control", "private, no-store");
      res.set("X-Content-Type-Options", "nosniff");
      if (object.ContentLength !== undefined) res.set("Content-Length", String(object.ContentLength));
      let metricRecorded = false;
      const recordFailure = () => {
        if (metricRecorded) return;
        metricRecorded = true;
        void recordOperationMetric({ operation: "story.read", platform, outcome: "failure", reason: "storage" });
      };
      body.once("end", () => {
        metricRecorded = true;
        void recordOperationMetric({ operation: "story.read", platform, outcome: "success", reason: "accepted" });
      });
      body.once("error", () => {
        recordFailure();
        if (!res.headersSent) res.status(502);
        res.end();
      });
      res.once("close", () => { if (!res.writableFinished) recordFailure(); });
      body.pipe(res);
    } catch (error) {
      await recordOperationMetric({ operation: "story.read", platform, outcome: "failure", reason: "storage" });
      const code = (error as { code?: string })?.code;
      const status = code === "FORBIDDEN" ? 403 : code === "NOT_FOUND" || (error as { name?: string })?.name === "NoSuchKey" ? 404 : 502;
      res.status(status).json({ error: status === 403 ? "Sem acesso a este Story" : status === 404 ? "Story não encontrado" : "Não foi possível abrir a mídia do Story" });
    }
  });

  app.get("/api/admin/reports/:id/media", async (req, res) => {
    try {
      const user = await getUserFromRequest(req);
      if (!user) { res.status(401).json({ error: "Faça login para abrir a mídia da denúncia" }); return; }
      if (user.role !== "admin") { res.status(403).json({ error: "Acesso restrito a administradores" }); return; }
      const reportId = Number(req.params.id);
      if (!Number.isSafeInteger(reportId) || reportId <= 0) { res.status(400).json({ error: "Denúncia inválida" }); return; }
      const media = await adminReportMedia(reportId);
      if (!media) { res.status(404).json({ error: "Mídia não encontrada ou já removida" }); return; }
      const object = media.type === "story" ? await getStoryMediaObject(media.key, media.mimeType) : await getAttachmentObject(media.key, req.headers.range);
      const body = object.Body as Readable | undefined;
      if (!body || typeof body.pipe !== "function") { res.status(404).json({ error: "Mídia não encontrada" }); return; }
      res.set({ "Cache-Control": "private, no-store", "Accept-Ranges": media.type === "message" ? "bytes" : "none", "Content-Type": media.mimeType || object.ContentType || "application/octet-stream", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff" });
      if (object.ContentLength !== undefined) res.set("Content-Length", String(object.ContentLength));
      const contentRange = (object as { ContentRange?: string }).ContentRange;
      if (media.type === "message" && contentRange) res.status(206).set("Content-Range", contentRange);
      body.once("error", error => { console.error("[AdminReportMedia] stream failed:", error); if (!res.headersSent) res.status(502); res.end(); });
      body.pipe(res);
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      console.error("[AdminReportMedia] read failed:", error);
      res.status(status === 404 ? 404 : 502).json({ error: status === 404 ? "Mídia não encontrada" : "Não foi possível abrir a mídia da denúncia" });
    }
  });

  // Private attachments stream directly (including Range requests) after
  // current-session authentication or verification of a short-lived file token.
  app.get("/api/files/:id", async (req, res) => {
    try {
      const messageId = Number(req.params.id);
      if (!Number.isSafeInteger(messageId) || messageId <= 0) {
        res.status(400).json({ error: "Arquivo inválido" });
        return;
      }
      const fileToken = typeof req.query.ft === "string" ? req.query.ft : undefined;
      const tokenPayload = fileToken ? verifyFileToken(fileToken, messageId) : null;
      const user = tokenPayload ? { id: tokenPayload.userId } : await getUserFromRequest(req);
      if (!user) {
        res.status(401).json({ error: "Faça login para baixar o arquivo" });
        return;
      }
      const db = await getDb();
      if (!db) {
        res.status(503).json({ error: "Armazenamento indisponível" });
        return;
      }
      const [message] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
      if (!message || message.deletedAt || !message.attachmentKey || (message.expiresAt && message.expiresAt <= new Date())) {
        res.status(404).json({ error: "Arquivo não encontrado" });
        return;
      }
      const membership = await getMembership(message.conversationId, user.id);
      if (!membership) {
        res.status(403).json({ error: "Sem acesso a este arquivo" });
        return;
      }
      const remainingSeconds = message.expiresAt
        ? Math.floor((message.expiresAt.getTime() - Date.now()) / 1000)
        : 300;
      if (remainingSeconds < 1) {
        res.status(404).json({ error: "Arquivo expirado" });
        return;
      }
      if (req.query.url === "1") {
        if (process.env.NODE_ENV === "development") {
          const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim();
          const origin = `${forwardedProto || req.protocol}://${req.get("host")}`;
          const tokenQuery = fileToken ? `?ft=${encodeURIComponent(fileToken)}` : "";
          res.set("Cache-Control", "no-store").json({ url: `${origin}/api/files/${messageId}${tokenQuery}` });
          return;
        }
        const url = await presignDownload(message.attachmentKey, Math.min(300, remainingSeconds));
        res.set("Cache-Control", "no-store").json({ url });
        return;
      }
      const object = await getAttachmentObject(message.attachmentKey, req.headers.range);
      res.set({
        "Cache-Control": "private, no-store",
        "Accept-Ranges": "bytes",
        "Content-Type": message.attachmentMime || object.ContentType || "application/octet-stream",
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
      });
      if (object.ContentLength !== undefined) res.set("Content-Length", String(object.ContentLength));
      if (object.ContentRange) res.status(206).set("Content-Range", object.ContentRange);
      const body = object.Body as { pipe?: (destination: typeof res) => void; once?: (event: string, listener: (error: unknown) => void) => unknown; transformToByteArray?: () => Promise<Uint8Array> } | undefined;
      if (!body) {
        res.status(404).end();
        return;
      }
      if (typeof body.pipe === "function") {
        body.once?.("error", (error: unknown) => {
          console.error("[Files] stream failed:", error);
          if (!res.headersSent) res.status(502);
          res.end();
        });
        body.pipe(res);
      } else if (typeof body.transformToByteArray === "function") {
        res.end(Buffer.from(await body.transformToByteArray()));
      } else {
        res.status(502).end();
      }
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      console.error("[Files] download failed:", error);
      if (status === 416) {
        res.status(416).end();
        return;
      }
      res.status(status === 404 ? 404 : 502).json({ error: status === 404 ? "Arquivo não encontrado" : "Não foi possível abrir o arquivo" });
    }
  });

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  server.on("error", error => { console.error("Server failed:", error.message); process.exit(1); });
  server.listen(port, "0.0.0.0", () => console.log(`Server listening on port ${port}`));
}

startServer().catch(error => { console.error(error); process.exit(1); });
