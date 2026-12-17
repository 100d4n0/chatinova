import type { Request, Response } from "express";
import { getUserFromRequest } from "../auth/session";
import { consume } from "../auth/rate-limit";
import { authenticateBotToken, addBotRule, addBotToConversation, createBot, deleteBotRule, listBotConversations, listBotRules, listBots, rotateBotToken, sendAsBot, updateBot } from "./service";

function jsonBody(req: Request): Record<string, unknown> { return req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {}; }
function id(value: string): number { const parsed = Number(value); if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error("ID inválido"); return parsed; }
function text(value: unknown): string | undefined { return typeof value === "string" ? value : undefined; }
async function sessionUser(req: Request, res: Response) { const user = await getUserFromRequest(req); if (!user) { res.status(401).json({ error: "Faça login para gerenciar bots" }); return null; } return user; }
async function botFromBearer(req: Request, res: Response) { const header = req.headers.authorization; const token = header?.startsWith("Bearer ") ? header.slice(7) : ""; const bot = token ? await authenticateBotToken(token) : null; if (!bot) { res.status(401).json({ error: "Bearer token de bot inválido" }); return null; } return bot; }
function fail(res: Response, error: unknown) { res.status(400).json({ error: error instanceof Error ? error.message : "Solicitação inválida" }); }

export async function handleBotsApi(req: Request, res: Response) {
  try {
    const path = req.path.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
    if (path.length === 0) return res.json({ name: "Chatinova Bot API", version: "v1" });
    if (req.method === "POST" && path.length === 1 && path[0] === "bots") {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req);
      return res.status(201).json(await createBot(user.id, { name: text(input.name) ?? "", username: text(input.username) ?? "", webhookUrl: text(input.webhookUrl) ?? null }));
    }
    if (req.method === "GET" && path.length === 1 && path[0] === "bots") {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ bots: await listBots(user.id) });
    }
    if (req.method === "GET" && path.length === 2 && path[0] === "bots" && path[1] === "me") {
      const bot = await botFromBearer(req, res); if (!bot) return;
      return res.json({ id: bot.id, userId: bot.userId, name: bot.name, tokenPrefix: bot.tokenPrefix });
    }
    if (req.method === "GET" && path.length === 3 && path[0] === "bots" && path[2] === "conversations") {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== id(path[1])) return res.status(403).json({ error: "O token não pertence a este bot" });
      return res.json({ conversations: await listBotConversations(bot.id) });
    }
    if (path[0] !== "bots" || !path[1]) return res.status(404).json({ error: "Endpoint não encontrado" });
    const botId = id(path[1]);
    if (req.method === "PATCH" && path.length === 2) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); return res.json({ bot: await updateBot(user.id, botId, { name: text(input.name), webhookUrl: input.webhookUrl === null ? null : text(input.webhookUrl), enabled: typeof input.enabled === "boolean" ? input.enabled : undefined }) });
    }
    if (req.method === "POST" && path[2] === "rotate-token" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json(await rotateBotToken(user.id, botId));
    }
    if (req.method === "GET" && path[2] === "rules" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ rules: await listBotRules(user.id, botId) });
    }
    if (req.method === "POST" && path[2] === "rules" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); const triggerType = input.triggerType === "keyword" || input.triggerType === "contains" || input.triggerType === "any" ? input.triggerType : "keyword";
      return res.status(201).json({ rule: await addBotRule(user.id, botId, { triggerType, triggerText: text(input.triggerText), responseText: text(input.responseText) ?? "", priority: typeof input.priority === "number" ? input.priority : 100 }) });
    }
    if (req.method === "POST" && path[2] === "conversations" && path[3] && path.length === 4) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.status(201).json(await addBotToConversation(user.id, botId, id(path[3])));
    }
    if (req.method === "DELETE" && path[2] === "rules" && path[3] && path.length === 4) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json(await deleteBotRule(user.id, id(path[3])));
    }
    if (req.method === "POST" && (path[2] === "messages" || path[2] === "send") && path.length === 3) {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== botId) return res.status(403).json({ error: "O token não pertence a este bot" });
      const limit = await consume(`bot:send:${bot.id}`, 120, 60_000); if (!limit.allowed) { res.set("Retry-After", String(limit.retryAfterSec)); return res.status(429).json({ error: "Limite de mensagens excedido" }); }
      const input = jsonBody(req); const conversationId = Number(input.conversationId); const body = text(input.text)?.trim() ?? "";
      if (!Number.isSafeInteger(conversationId) || conversationId <= 0 || !body || body.length > 4000) return res.status(400).json({ error: "conversationId e text são obrigatórios" });
      return res.status(201).json(await sendAsBot(bot.id, conversationId, body));
    }
    return res.status(404).json({ error: "Endpoint não encontrado" });
  } catch (error) { fail(res, error); }
}
