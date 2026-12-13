import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { eq } from "drizzle-orm";
import { messages } from "../../drizzle/schema";
import { getUserFromRequest } from "../auth/session";
import { getMembership } from "../chat/permissions";
import {
  MAX_ATTACHMENT_BYTES,
  avatarKey,
  chatAttachmentKey,
  isAllowedMime,
  presignDownload,
  presignUpload,
  publicAvatarUrl,
} from "../chat/storage";
import { getDb } from "../db";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/platform/config.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript());
  });

  const maxAvatarBytes = 4 * 1024 * 1024;
  app.put(
    "/api/profile/avatar",
    express.raw({ type: "image/*", limit: `${maxAvatarBytes}b` }),
    async (req, res) => {
      try {
        const user = await getUserFromRequest(req);
        if (!user) {
          res.status(401).json({ error: "Faça login para trocar a foto" });
          return;
        }
        const rawName = req.headers["x-nexo-filename"];
        const rawMime = req.headers["content-type"];
        const fileName = typeof rawName === "string" ? decodeURIComponent(rawName).trim() : "";
        const mime = typeof rawMime === "string" ? rawMime.split(";", 1)[0].trim().toLowerCase() : "";
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body ?? "");
        if (!fileName || fileName.length > 200 || /[\r\n]/.test(fileName)) {
          res.status(400).json({ error: "Nome de arquivo inválido" });
          return;
        }
        if (!mime.startsWith("image/")) {
          res.status(415).json({ error: "A foto precisa ser uma imagem" });
          return;
        }
        if (!body.length || body.length > maxAvatarBytes) {
          res.status(413).json({ error: "A foto pode ter até 4 MB" });
          return;
        }
        const key = avatarKey(user.id, fileName, mime);
        const uploadUrl = await presignUpload(key, mime);
        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": mime },
          body,
        });
        if (!uploadResponse.ok) {
          console.error("[Profile] managed storage avatar upload failed:", uploadResponse.status);
          res.status(502).json({ error: "Não foi possível salvar a foto" });
          return;
        }
        res.json({ publicUrl: publicAvatarUrl(key) });
      } catch (error) {
        console.error("[Profile] avatar upload failed:", error);
        res.status(502).json({ error: "Não foi possível enviar a foto" });
      }
    }
  );

  // Receive private attachments on the trusted server first. Direct browser
  // PUTs to the managed S3 URL are cross-origin and can be blocked by CORS.
  app.put(
    "/api/chat/upload",
    express.raw({ type: "*/*", limit: `${MAX_ATTACHMENT_BYTES}b` }),
    async (req, res) => {
      try {
        const user = await getUserFromRequest(req);
        if (!user) {
          res.status(401).json({ error: "Faça login para enviar arquivos" });
          return;
        }
        const conversationId = Number(req.headers["x-nexo-conversation"]);
        const rawName = req.headers["x-nexo-filename"];
        const rawMime = req.headers["content-type"];
        const fileName = typeof rawName === "string" ? decodeURIComponent(rawName).trim() : "";
        const mime = typeof rawMime === "string" ? rawMime.split(";", 1)[0].trim().toLowerCase() : "";
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body ?? "");
        if (!Number.isInteger(conversationId) || conversationId <= 0) {
          res.status(400).json({ error: "Conversa inválida" });
          return;
        }
        if (!fileName || fileName.length > 200 || /[\r\n]/.test(fileName)) {
          res.status(400).json({ error: "Nome de arquivo inválido" });
          return;
        }
        if (!body.length || body.length > MAX_ATTACHMENT_BYTES) {
          res.status(413).json({ error: "O arquivo pode ter até 25 MB" });
          return;
        }
        if (!isAllowedMime(mime)) {
          res.status(415).json({ error: "Tipo de arquivo não suportado" });
          return;
        }
        const membership = await getMembership(conversationId, user.id);
        if (!membership) {
          res.status(403).json({ error: "Você não participa desta conversa" });
          return;
        }
        const key = chatAttachmentKey(conversationId, fileName, mime);
        const uploadUrl = await presignUpload(key, mime);
        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": mime },
          body,
        });
        if (!uploadResponse.ok) {
          console.error("[Files] managed storage upload failed:", uploadResponse.status);
          res.status(502).json({ error: "Não foi possível salvar o arquivo" });
          return;
        }
        res.json({ key, name: fileName, mime, size: body.length });
      } catch (error) {
        console.error("[Files] upload failed:", error);
        res.status(502).json({ error: "Não foi possível enviar o arquivo" });
      }
    }
  );

  // Private attachments: only conversation members receive a short-lived URL.
  app.get("/api/files/:id", async (req, res) => {
    try {
      const user = await getUserFromRequest(req);
      if (!user) {
        res.status(401).json({ error: "Faça login para baixar o arquivo" });
        return;
      }
      const messageId = Number(req.params.id);
      if (!Number.isInteger(messageId) || messageId <= 0) {
        res.status(400).json({ error: "Arquivo inválido" });
        return;
      }
      const db = await getDb();
      if (!db) {
        res.status(503).json({ error: "Armazenamento indisponível" });
        return;
      }
      const [message] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
      if (!message || message.deletedAt || !message.attachmentKey) {
        res.status(404).json({ error: "Arquivo não encontrado" });
        return;
      }
      const membership = await getMembership(message.conversationId, user.id);
      if (!membership) {
        res.status(403).json({ error: "Sem acesso a este arquivo" });
        return;
      }
      const url = await presignDownload(message.attachmentKey, 300);
      res.set("Cache-Control", "no-store");
      res.redirect(302, url);
    } catch (error) {
      console.error("[Files] download failed:", error);
      res.status(502).json({ error: "Não foi possível abrir o arquivo" });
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
