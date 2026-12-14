import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { eq } from "drizzle-orm";
import { messages } from "../../drizzle/schema";
import { verifyFileToken } from "../auth/file-token";
import { findUserById, getUserFromRequest } from "../auth/session";
import { getMembership } from "../chat/permissions";
import { presignDownload } from "../chat/storage";
import { getDb } from "../db";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { csrfGuard, securityHeaders } from "./security";
import { serveStatic, setupVite } from "./vite";

async function startServer() {
  const app = express();
  const server = createServer(app);
  app.disable("x-powered-by");
  app.use(securityHeaders);
  // Attachments go straight to object storage with presigned URLs, so the JSON
  // body only carries text and metadata.
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ limit: "1mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/platform/config.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript());
  });

  // Private attachments: only conversation members receive a short-lived URL.
  app.get("/api/files/:id", async (req, res) => {
    try {
      const messageId = Number(req.params.id);
      if (!Number.isInteger(messageId) || messageId <= 0) {
        res.status(400).json({ error: "Arquivo inválido" });
        return;
      }
      // Preferred path: short-lived file token issued per viewer. Header or
      // cookie sessions still work for first-party direct navigation.
      const fileToken = typeof req.query.ft === "string" ? req.query.ft : undefined;
      const fromToken = verifyFileToken(fileToken, messageId);
      const user = fromToken ? await findUserById(fromToken.userId) : await getUserFromRequest(req);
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
    csrfGuard,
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
