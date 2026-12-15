import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { eq } from "drizzle-orm";
import { messages } from "../../drizzle/schema";
import { getUserFromRequest } from "../auth/session";
import { getMembership } from "../chat/permissions";
import { getAttachmentObject } from "../chat/storage";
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
