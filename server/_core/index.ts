import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { eq } from "drizzle-orm";
import { messages } from "../../drizzle/schema";
import { getUserFromRequest } from "../auth/session";
import { getMembership } from "../chat/permissions";
import { avatarKey, chatAttachmentKey, getAttachmentObject, isAllowedMime, publicAvatarUrl, putAttachmentObject } from "../chat/storage";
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

    app.put("/api/files/upload/:conversationId", express.raw({ type: "*/*", limit: "25mb" }), async (req, res) => {
    try {
      const user = await getUserFromRequest(req);
      if (!user) {
        res.status(401).json({ error: "Faça login para enviar o arquivo" });
        return;
      }
      const conversationId = Number(req.params.conversationId);
      const mimeType = String(req.headers["content-type"] ?? "application/octet-stream").split(";", 1)[0].trim().toLowerCase();
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
      if (!Number.isInteger(conversationId) || conversationId <= 0 || !isAllowedMime(mimeType)) {
        res.status(400).json({ error: "Arquivo ou conversa inválidos" });
        return;
      }
      if (body.length === 0 || body.length > 25 * 1024 * 1024) {
        res.status(413).json({ error: "O arquivo deve ter entre 1 byte e 25 MB" });
        return;
      }
      const membership = await getMembership(conversationId, user.id);
      if (!membership) {
        res.status(403).json({ error: "Sem acesso a esta conversa" });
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
      console.error("[Files] upload failed:", error);
      res.status(502).json({ error: "Não foi possível enviar o arquivo" });
    }
    });

    app.put("/api/profile/avatar", express.raw({ type: "image/*", limit: "4mb" }), async (req, res) => {
      try {
        const user = await getUserFromRequest(req);
        if (!user) {
          res.status(401).json({ error: "Faça login para enviar a foto" });
          return;
        }
        const mimeType = String(req.headers["content-type"] ?? "").split(";", 1)[0].trim().toLowerCase();
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
        if (!mimeType.startsWith("image/") || body.length === 0 || body.length > 4 * 1024 * 1024) {
          res.status(400).json({ error: "A foto deve ser uma imagem de até 4 MB" });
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
      await putAttachmentObject(key, body, mimeType);
      res.status(201).json({ key, publicUrl: publicAvatarUrl(key) });
    } catch (error) {
      console.error("[Profile] avatar upload failed:", error);
      res.status(502).json({ error: "Não foi possível enviar a foto" });
    }
    });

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
      const object = await getAttachmentObject(message.attachmentKey, req.headers.range);
      res.set({
        "Cache-Control": "private, no-store",
        "Accept-Ranges": "bytes",
        "Content-Type": message.attachmentMime || object.ContentType || "application/octet-stream",
        "Content-Disposition": "inline",
      });
      if (object.ContentLength !== undefined) res.set("Content-Length", String(object.ContentLength));
      if (object.ContentRange) res.status(206).set("Content-Range", object.ContentRange);
      const body = object.Body as { pipe?: (destination: typeof res) => void; transformToByteArray?: () => Promise<Uint8Array> } | undefined;
      if (!body) {
        res.status(404).end();
        return;
      }
      if (typeof body.pipe === "function") {
        body.pipe(res);
      } else if (typeof body.transformToByteArray === "function") {
        res.end(Buffer.from(await body.transformToByteArray()));
      } else {
        res.status(502).end();
      }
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
