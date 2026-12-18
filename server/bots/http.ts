import type { Request, Response } from "express";
import { getUserFromRequest } from "../auth/session";
import { consume } from "../auth/rate-limit";
import { authenticateBotToken, addBotRule, addBotToConversation, createBot, createPollAsBot, createPollAsBotOwner, deleteAsBot, deleteAsBotOwner, deleteBotRule, editAsBot, editAsBotOwner, forwardAsBot, forwardAsBotOwner, getBotApiScopes, listBotConversations, listBotRules, listBots, listOwnedBotConversations, listOwnedBotWebhookDeliveries, reactAsBot, reactAsBotOwner, removeBotFromConversation, revokeBotToken, rotateBotToken, sendRichAsBot, sendRichAsBotOwner, setBotConversationRole, setBotGroupPrivacy, updateBot, updateBotApiScopes } from "./service";
import { consumeBotCallback, createBotCommand, createBotFlow, createBotMenu, createBotTemplate, deleteBotCommand, listBotCommands, listBotFlows, listBotMenus, listBotTemplates, sendBotMenu, type BotButtonInput } from "./features";
import { getBotSchedule, listBotModerationEvents, listBotModerationPolicies, setBotModerationPolicy, setBotSchedule } from "./automation-config";

function jsonBody(req: Request): Record<string, unknown> { return req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {}; }
function id(value: string): number { const parsed = Number(value); if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error("ID inválido"); return parsed; }
function text(value: unknown): string | undefined { return typeof value === "string" ? value : undefined; }
async function sessionUser(req: Request, res: Response) { const user = await getUserFromRequest(req); if (!user) { res.status(401).json({ error: "Faça login para gerenciar bots" }); return null; } return user; }
async function botFromBearer(req: Request, res: Response) { const header = req.headers.authorization; const token = header?.startsWith("Bearer ") ? header.slice(7) : ""; const bot = token ? await authenticateBotToken(token) : null; if (!bot) { res.status(401).json({ error: "Bearer token de bot inválido" }); return null; } return bot; }
function fail(res: Response, error: unknown) { res.status(400).json({ error: error instanceof Error ? error.message : "Solicitação inválida" }); }
function requireScope(bot: Awaited<ReturnType<typeof authenticateBotToken>>, scope: string, res: Response): boolean {
  if (!bot) return false;
  let scopes: unknown[] = [];
  try { scopes = JSON.parse(bot.apiScopesJson ?? "[]") as unknown[]; } catch { /* token antigo sem escopos */ }
  if (scopes.includes(scope) || (scope === "bot:read" && scopes.length === 0)) return true;
  res.status(403).json({ error: `Escopo ausente: ${scope}` });
  return false;
}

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
      if (!requireScope(bot, "bot:read", res)) return;
      return res.json({ id: bot.id, userId: bot.userId, name: bot.name, tokenPrefix: bot.tokenPrefix });
    }
    if (req.method === "GET" && path.length === 3 && path[0] === "bots" && path[2] === "conversations") {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== id(path[1])) return res.status(403).json({ error: "O token não pertence a este bot" });
      if (!requireScope(bot, "messages:read", res)) return;
      return res.json({ conversations: await listBotConversations(bot.id) });
    }
    if (path[0] !== "bots" || !path[1]) return res.status(404).json({ error: "Endpoint não encontrado" });
    const botId = id(path[1]);
    if (req.method === "PATCH" && path.length === 2) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); return res.json({ bot: await updateBot(user.id, botId, { name: text(input.name), username: text(input.username), avatarUrl: input.avatarUrl === null ? null : text(input.avatarUrl), bio: input.bio === null ? null : text(input.bio), groupPrivacy: typeof input.groupPrivacy === "boolean" ? input.groupPrivacy : undefined, webhookUrl: input.webhookUrl === null ? null : text(input.webhookUrl), enabled: typeof input.enabled === "boolean" ? input.enabled : undefined }) });
    }
    if (req.method === "GET" && path[2] === "scopes" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ scopes: await getBotApiScopes(user.id, botId) });
    }
    if (req.method === "PATCH" && path[2] === "scopes" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req);
      if (!Array.isArray(input.scopes) || input.scopes.some(scope => typeof scope !== "string")) return res.status(400).json({ error: "scopes deve ser uma lista de textos" });
      return res.json(await updateBotApiScopes(user.id, botId, input.scopes as string[]));
    }
    if (req.method === "GET" && path[2] === "conversations" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ conversations: await listOwnedBotConversations(user.id, botId) });
    }
    if (req.method === "GET" && path[2] === "webhooks" && path[3] === "deliveries" && path.length === 4) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ deliveries: await listOwnedBotWebhookDeliveries(user.id, botId) });
    }
    if (req.method === "POST" && path[2] === "rotate-token" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json(await rotateBotToken(user.id, botId));
    }
    if (req.method === "POST" && path[2] === "revoke-token" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json(await revokeBotToken(user.id, botId));
    }
    if (req.method === "PATCH" && path[2] === "privacy" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); if (typeof input.groupPrivacy !== "boolean") return res.status(400).json({ error: "groupPrivacy deve ser boolean" });
      return res.json(await setBotGroupPrivacy(user.id, botId, input.groupPrivacy));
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
    if (req.method === "PATCH" && path[2] === "conversations" && path[3] && path[4] === "permissions" && path.length === 5) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req);
      if (input.role !== "admin" && input.role !== "member") return res.status(400).json({ error: "role deve ser admin ou member" });
      return res.json(await setBotConversationRole(user.id, botId, id(path[3]), input.role));
    }
    if (req.method === "DELETE" && path[2] === "conversations" && path[3] && path.length === 4) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json(await removeBotFromConversation(user.id, botId, id(path[3])));
    }
    if (req.method === "DELETE" && path[2] === "rules" && path[3] && path.length === 4) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json(await deleteBotRule(user.id, id(path[3])));
    }
    if (req.method === "POST" && (path[2] === "messages" || path[2] === "send") && path.length === 3) {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== botId) return res.status(403).json({ error: "O token não pertence a este bot" });
      if (!requireScope(bot, "messages:write", res)) return;
      const limit = await consume(`bot:send:${bot.id}`, 120, 60_000); if (!limit.allowed) { res.set("Retry-After", String(limit.retryAfterSec)); return res.status(429).json({ error: "Limite de mensagens excedido" }); }
      const input = jsonBody(req); const conversationId = Number(input.conversationId); const body = text(input.text)?.trim() || null;
      const kind = input.kind === "image" || input.kind === "video" || input.kind === "file" || input.kind === "audio" || input.kind === "voice" || input.kind === "sticker" || input.kind === "animation" || input.kind === "location" || input.kind === "contact" ? input.kind : "text";
      if (!Number.isSafeInteger(conversationId) || conversationId <= 0 || (!body && !text(input.attachmentKey))) return res.status(400).json({ error: "conversationId e text ou attachmentKey são obrigatórios" });
      if (body && body.length > 4000) return res.status(400).json({ error: "text muito longo" });
      return res.status(201).json(await sendRichAsBot(bot.id, conversationId, { body, kind, attachmentKey: text(input.attachmentKey), attachmentName: text(input.attachmentName), attachmentMime: text(input.attachmentMime), attachmentSize: typeof input.attachmentSize === "number" ? input.attachmentSize : null, durationSec: typeof input.durationSec === "number" ? input.durationSec : null, topicId: typeof input.topicId === "number" ? input.topicId : null, replyToId: typeof input.replyToId === "number" ? input.replyToId : null }));
    }
    if (req.method === "POST" && path[2] === "test-message" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); const conversationId = Number(input.conversationId); const body = text(input.text)?.trim() || null;
      const allowedKinds = ["text", "image", "video", "file", "audio", "voice", "sticker", "animation", "location", "contact"] as const;
      const kind = allowedKinds.includes(input.kind as typeof allowedKinds[number]) ? input.kind as typeof allowedKinds[number] : "text";
      if (!Number.isSafeInteger(conversationId) || conversationId <= 0) return res.status(400).json({ error: "conversationId inválido" });
      if (!body && !text(input.attachmentKey)) return res.status(400).json({ error: "Informe texto ou attachmentKey" });
      return res.status(201).json(await sendRichAsBotOwner(user.id, botId, conversationId, { body, kind, attachmentKey: text(input.attachmentKey), attachmentName: text(input.attachmentName), attachmentMime: text(input.attachmentMime), attachmentSize: typeof input.attachmentSize === "number" ? input.attachmentSize : null, durationSec: typeof input.durationSec === "number" ? input.durationSec : null, topicId: typeof input.topicId === "number" ? input.topicId : null, replyToId: typeof input.replyToId === "number" ? input.replyToId : null }));
    }
    if (req.method === "POST" && path[2] === "test-poll" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); const conversationId = Number(input.conversationId); const options = Array.isArray(input.options) ? input.options.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map(value => value.trim()) : [];
      if (!Number.isSafeInteger(conversationId) || conversationId <= 0 || options.length < 2) return res.status(400).json({ error: "Informe conversa válida e pelo menos duas opções" });
      return res.status(201).json(await createPollAsBotOwner(user.id, botId, { conversationId, question: text(input.question) ?? "", options }));
    }
    if (req.method === "POST" && path[2] === "test-reaction" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); return res.json(await reactAsBotOwner(user.id, botId, id(String(input.messageId)), text(input.emoji) ?? ""));
    }
    if (req.method === "PATCH" && path[2] === "test-message" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); return res.json(await editAsBotOwner(user.id, botId, id(String(input.messageId)), text(input.text) ?? ""));
    }
    if (req.method === "DELETE" && path[2] === "test-message" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json(await deleteAsBotOwner(user.id, botId, id(String(jsonBody(req).messageId))));
    }
    if (req.method === "POST" && path[2] === "test-forward" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); const conversationIds = Array.isArray(input.conversationIds) ? input.conversationIds.map(Number).filter(value => Number.isSafeInteger(value) && value > 0) : [];
      return res.json(await forwardAsBotOwner(user.id, botId, id(String(input.messageId)), conversationIds));
    }
    if (req.method === "POST" && path[2] === "polls" && path.length === 3) {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== botId) return res.status(403).json({ error: "O token não pertence a este bot" });
      if (!requireScope(bot, "messages:write", res)) return;
      const input = jsonBody(req); const conversationId = Number(input.conversationId); const options = Array.isArray(input.options) ? input.options.filter((item): item is string => typeof item === "string") : [];
      return res.status(201).json(await createPollAsBot(bot.id, { conversationId, question: text(input.question) ?? "", options }));
    }
    if (req.method === "POST" && path[2] === "messages" && path[3] && path[4] === "reaction" && path.length === 5) {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== botId) return res.status(403).json({ error: "O token não pertence a este bot" });
      if (!requireScope(bot, "messages:write", res)) return;
      const input = jsonBody(req); return res.json(await reactAsBot(bot.id, id(path[3]), text(input.emoji) ?? ""));
    }
    if (req.method === "PATCH" && path[2] === "messages" && path[3] && path.length === 4) {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== botId) return res.status(403).json({ error: "O token não pertence a este bot" });
      if (!requireScope(bot, "messages:write", res)) return;
      const input = jsonBody(req); return res.json(await editAsBot(bot.id, id(path[3]), text(input.text) ?? ""));
    }
    if (req.method === "DELETE" && path[2] === "messages" && path[3] && path.length === 4) {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== botId) return res.status(403).json({ error: "O token não pertence a este bot" });
      if (!requireScope(bot, "messages:write", res)) return;
      return res.json(await deleteAsBot(bot.id, id(path[3])));
    }
    if (req.method === "POST" && path[2] === "messages" && path[3] && path[4] === "forward" && path.length === 5) {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== botId) return res.status(403).json({ error: "O token não pertence a este bot" });
      if (!requireScope(bot, "messages:write", res)) return;
      const input = jsonBody(req); const conversationIds = Array.isArray(input.conversationIds) ? input.conversationIds.map(Number).filter(value => Number.isSafeInteger(value) && value > 0) : [];
      return res.json(await forwardAsBot(bot.id, id(path[3]), conversationIds));
    }
    if (req.method === "GET" && path[2] === "commands" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ commands: await listBotCommands(user.id, botId) });
    }
    if (req.method === "POST" && path[2] === "commands" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req);
      return res.status(201).json({ command: await createBotCommand(user.id, botId, { command: text(input.command) ?? "", description: text(input.description) ?? "", responseText: input.responseText === null ? null : text(input.responseText) }) });
    }
    if (req.method === "DELETE" && path[2] === "commands" && path[3] && path.length === 4) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json(await deleteBotCommand(user.id, id(path[3])));
    }
    if (req.method === "GET" && path[2] === "menus" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ menus: await listBotMenus(user.id, botId) });
    }
    if (req.method === "POST" && path[2] === "menus" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req);
      const rawButtons = Array.isArray(input.buttons) ? input.buttons : [];
      const buttons: BotButtonInput[] = rawButtons.map(button => {
        const item = button && typeof button === "object" ? button as Record<string, unknown> : {};
        const actionType = item.actionType;
        return { label: text(item.label) ?? "", actionType: actionType === "callback" || actionType === "url" || actionType === "reply" || actionType === "phone" || actionType === "location" ? actionType : "callback", actionValue: text(item.actionValue) ?? "", position: typeof item.position === "number" ? item.position : undefined };
      });
      return res.status(201).json({ menu: await createBotMenu(user.id, botId, { title: text(input.title) ?? "", body: input.body === null ? null : text(input.body), buttons }) });
    }
    if (req.method === "POST" && path[2] === "menus" && path[3] && path[4] === "send" && path.length === 5) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); const conversationId = Number(input.conversationId); const userId = typeof input.userId === "number" ? input.userId : undefined;
      if (!Number.isSafeInteger(conversationId) || conversationId <= 0) return res.status(400).json({ error: "conversationId é obrigatório" });
      return res.status(201).json(await sendBotMenu(user.id, botId, conversationId, id(path[3]), userId));
    }
    if (req.method === "GET" && path[2] === "flows" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ flows: await listBotFlows(user.id, botId) });
    }
    if (req.method === "POST" && path[2] === "flows" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); const triggerType = input.triggerType;
      if (triggerType !== "command" && triggerType !== "keyword" && triggerType !== "contains" && triggerType !== "any" && triggerType !== "callback") return res.status(400).json({ error: "triggerType inválido" });
      const steps: Array<{ kind: "message" | "condition" | "delay" | "handoff" | "end"; payload: unknown }> = Array.isArray(input.steps) ? input.steps.map(step => { const item = step && typeof step === "object" ? step as Record<string, unknown> : {}; const kind = item.kind; return { kind: kind === "message" || kind === "condition" || kind === "delay" || kind === "handoff" || kind === "end" ? kind : "message", payload: item.payload ?? {} }; }) : [];
      return res.status(201).json({ flow: await createBotFlow(user.id, botId, { name: text(input.name) ?? "", triggerType, triggerText: text(input.triggerText), steps }) });
    }
    if (req.method === "GET" && path[2] === "templates" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ templates: await listBotTemplates(user.id, botId) });
    }
    if (req.method === "POST" && path[2] === "templates" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req); const category = input.category;
      if (category !== undefined && category !== "authentication" && category !== "utility" && category !== "marketing" && category !== "custom") return res.status(400).json({ error: "category inválida" });
      return res.status(201).json({ template: await createBotTemplate(user.id, botId, { name: text(input.name) ?? "", category, language: text(input.language), body: text(input.body) ?? "", variables: Array.isArray(input.variables) ? input.variables.filter((item): item is string => typeof item === "string") : [] }) });
    }
    if (req.method === "GET" && path[2] === "schedule" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ schedule: await getBotSchedule(user.id, botId) });
    }
    if (req.method === "PUT" && path[2] === "schedule" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req);
      return res.json({ schedule: await setBotSchedule(user.id, botId, { timezone: text(input.timezone), days: Array.isArray(input.days) ? input.days.map(Number) : undefined, startTime: text(input.startTime), endTime: text(input.endTime), awayText: input.awayText === null ? null : text(input.awayText), enabled: typeof input.enabled === "boolean" ? input.enabled : undefined }) });
    }
    if (req.method === "GET" && path[2] === "moderation" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ policies: await listBotModerationPolicies(user.id, botId) });
    }
    if (req.method === "GET" && path[2] === "moderation" && path[3] === "events" && path.length === 4) {
      const user = await sessionUser(req, res); if (!user) return;
      return res.json({ events: await listBotModerationEvents(user.id, botId) });
    }
    if (req.method === "POST" && path[2] === "moderation" && path.length === 3) {
      const user = await sessionUser(req, res); if (!user) return;
      const input = jsonBody(req);
      return res.status(201).json({ policy: await setBotModerationPolicy(user.id, botId, { conversationId: input.conversationId === null ? null : typeof input.conversationId === "number" ? input.conversationId : undefined, antiLink: typeof input.antiLink === "boolean" ? input.antiLink : undefined, maxMessages: typeof input.maxMessages === "number" ? input.maxMessages : undefined, windowSeconds: typeof input.windowSeconds === "number" ? input.windowSeconds : undefined, bannedWords: Array.isArray(input.bannedWords) ? input.bannedWords.filter((item): item is string => typeof item === "string") : undefined, autoBan: typeof input.autoBan === "boolean" ? input.autoBan : undefined, enabled: typeof input.enabled === "boolean" ? input.enabled : undefined }) });
    }
    if (req.method === "POST" && path[2] === "callbacks" && path[3] && path.length === 4) {
      const bot = await botFromBearer(req, res); if (!bot) return;
      if (bot.id !== botId) return res.status(403).json({ error: "O token não pertence a este bot" });
      if (!requireScope(bot, "messages:write", res)) return;
      const input = jsonBody(req); const userId = Number(input.userId);
      if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).json({ error: "userId é obrigatório" });
      return res.json(await consumeBotCallback(bot.id, id(path[3]), userId));
    }
    return res.status(404).json({ error: "Endpoint não encontrado" });
  } catch (error) { fail(res, error); }
}
