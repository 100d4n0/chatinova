import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { botAccounts, botRules, botWebhookDeliveries, conversationMembers, conversations, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { createPoll, deleteMessage, editMessage, forwardMessage, sendMessage, toggleReaction } from "../chat/service";
import { queueBotWebhook } from "./features";
import { botCommands } from "../../drizzle/schema";
import { moderateBotMessage, processBotAutomation } from "./automation";

const TOKEN_PREFIX = "nexo_bot_";

export const BOT_API_SCOPES = ["bot:read", "messages:read", "messages:write", "groups:manage", "webhooks:write"] as const;
export type BotApiScope = typeof BOT_API_SCOPES[number];

function parseScopes(value: string | null | undefined): BotApiScope[] {
  try {
    const parsed = JSON.parse(value ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is BotApiScope => typeof item === "string" && (BOT_API_SCOPES as readonly string[]).includes(item));
  } catch {
    return [];
  }
}

let scopesColumnReady: Promise<void> | null = null;

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  if (!scopesColumnReady) {
    scopesColumnReady = (async () => {
      const [existing] = await instance.execute(sql`SELECT 1 AS present FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'bot_accounts' AND column_name = 'apiScopesJson' LIMIT 1`);
      if (!existing) await instance.execute(sql`ALTER TABLE bot_accounts ADD COLUMN apiScopesJson TEXT NOT NULL DEFAULT '["bot:read","messages:read","messages:write","groups:manage","webhooks:write"]'`);
    })().catch(error => { scopesColumnReady = null; throw error; });
  }
  await scopesColumnReady;
  return instance;
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function newToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

function safeBot(row: typeof botAccounts.$inferSelect, username?: string | null) {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    username: username ?? null,
    tokenPrefix: row.tokenPrefix,
    scopes: parseScopes(row.apiScopesJson),
    webhookUrl: row.webhookUrl,
    enabled: row.enabled,
    groupPrivacy: row.groupPrivacy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function authenticateBotToken(token: string) {
  const value = token.trim();
  if (!value.startsWith(TOKEN_PREFIX)) return null;
  const d = await db();
  const [row] = await d.select().from(botAccounts).where(and(eq(botAccounts.tokenHash, tokenHash(value)), eq(botAccounts.enabled, true))).limit(1);
  return row ?? null;
}

export async function getBotApiScopes(ownerId: number, botId: number) {
  const d = await db();
  const [row] = await d.select({ apiScopesJson: botAccounts.apiScopesJson }).from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!row) throw new Error("Bot não encontrado");
  return parseScopes(row.apiScopesJson);
}

export async function updateBotApiScopes(ownerId: number, botId: number, scopes: string[]) {
  const d = await db();
  const [row] = await d.select({ id: botAccounts.id }).from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!row) throw new Error("Bot não encontrado");
  const normalized = [...new Set(scopes)].filter((scope): scope is BotApiScope => (BOT_API_SCOPES as readonly string[]).includes(scope));
  if (!normalized.includes("bot:read")) normalized.unshift("bot:read");
  await d.update(botAccounts).set({ apiScopesJson: JSON.stringify(normalized) }).where(eq(botAccounts.id, botId));
  return { scopes: normalized };
}

export async function createBot(ownerId: number, input: { name: string; username: string; webhookUrl?: string | null }) {
  const name = input.name.trim();
  const username = input.username.trim().toLowerCase().replace(/^@/, "");
  if (name.length < 2 || name.length > 80) throw new Error("O nome do bot deve ter entre 2 e 80 caracteres");
  if (!/^[a-z0-9._]{3,24}$/.test(username)) throw new Error("Usuário do bot inválido");
  const webhookUrl = input.webhookUrl?.trim() || null;
  if (webhookUrl) {
    const parsed = new URL(webhookUrl);
    if (parsed.protocol !== "https:") throw new Error("O webhook do bot precisa usar HTTPS");
  }
  const d = await db();
  const [existing] = await d.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1);
  if (existing) throw new Error("Esse usuário já está em uso");
  const [createdUser] = await d.insert(users).values({
    openId: `bot:${randomBytes(16).toString("hex")}`,
    username,
    name,
    loginMethod: "bot",
    phone: null,
    phoneVerifiedAt: null,
  });
  const userId = Number(createdUser.insertId);
  const token = newToken();
  const [created] = await d.insert(botAccounts).values({
    ownerId,
    userId,
    name,
    tokenHash: tokenHash(token),
    tokenPrefix: token.slice(0, 18),
    webhookUrl,
  });
  const [row] = await d.select().from(botAccounts).where(eq(botAccounts.id, Number(created.insertId))).limit(1);
  return { bot: safeBot(row!, username), token };
}

export async function listBots(ownerId: number) {
  const d = await db();
  const rows = await d.select({ bot: botAccounts, username: users.username }).from(botAccounts).innerJoin(users, eq(users.id, botAccounts.userId)).where(eq(botAccounts.ownerId, ownerId)).orderBy(desc(botAccounts.id));
  return rows.map(row => safeBot(row.bot, row.username));
}

export async function updateBot(ownerId: number, botId: number, input: { webhookUrl?: string | null; enabled?: boolean; name?: string; username?: string; avatarUrl?: string | null; bio?: string | null; groupPrivacy?: boolean }) {
  const d = await db();
  const [row] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!row) throw new Error("Bot não encontrado");
  const patch: Partial<typeof botAccounts.$inferInsert> = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 80) throw new Error("Nome de bot inválido");
    patch.name = name;
  }
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (input.webhookUrl !== undefined) {
    const webhookUrl = input.webhookUrl?.trim() || null;
    if (webhookUrl && new URL(webhookUrl).protocol !== "https:") throw new Error("O webhook do bot precisa usar HTTPS");
    patch.webhookUrl = webhookUrl;
  }
  if (input.groupPrivacy !== undefined) patch.groupPrivacy = input.groupPrivacy;
  if (Object.keys(patch).length) await d.update(botAccounts).set(patch).where(eq(botAccounts.id, botId));
  const userPatch: Partial<typeof users.$inferInsert> = {};
  if (input.name !== undefined) userPatch.name = input.name.trim();
  if (input.username !== undefined) {
    const username = input.username.trim().toLowerCase().replace(/^@/, "");
    if (!/^[a-z0-9._]{3,32}$/.test(username)) throw new Error("Usuário do bot inválido");
    const [taken] = await d.select({ id: users.id }).from(users).where(and(eq(users.username, username), ne(users.id, row.userId))).limit(1);
    if (taken) throw new Error("Esse usuário já está em uso");
    userPatch.username = username;
  }
  if (input.avatarUrl !== undefined) userPatch.avatarUrl = input.avatarUrl?.trim() || null;
  if (input.bio !== undefined) {
    const bio = input.bio?.trim() || null;
    if (bio && bio.length > 160) throw new Error("A descrição deve ter no máximo 160 caracteres");
    userPatch.bio = bio;
  }
  if (Object.keys(userPatch).length) await d.update(users).set(userPatch).where(eq(users.id, row.userId));
  const [updated] = await d.select({ bot: botAccounts, username: users.username }).from(botAccounts).innerJoin(users, eq(users.id, botAccounts.userId)).where(eq(botAccounts.id, botId)).limit(1);
  return safeBot(updated!.bot, updated!.username);
}

export async function revokeBotToken(ownerId: number, botId: number) {
  const d = await db();
  const [row] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!row) throw new Error("Bot não encontrado");
  await d.update(botAccounts).set({ tokenHash: tokenHash(`${TOKEN_PREFIX}${randomBytes(48).toString("hex")}`), tokenPrefix: "revoked" }).where(eq(botAccounts.id, botId));
  return { ok: true as const, revoked: true as const };
}

export async function rotateBotToken(ownerId: number, botId: number) {
  const d = await db();
  const [row] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!row) throw new Error("Bot não encontrado");
  const token = newToken();
  await d.update(botAccounts).set({ tokenHash: tokenHash(token), tokenPrefix: token.slice(0, 18) }).where(eq(botAccounts.id, botId));
  return { token, tokenPrefix: token.slice(0, 18) };
}

export async function addBotRule(ownerId: number, botId: number, input: { triggerType: "keyword" | "contains" | "any"; triggerText?: string; responseText: string; priority?: number }) {
  const d = await db();
  const [bot] = await d.select({ id: botAccounts.id }).from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!bot) throw new Error("Bot não encontrado");
  const responseText = input.responseText.trim();
  if (!responseText || responseText.length > 4000) throw new Error("Resposta inválida");
  const triggerText = input.triggerType === "any" ? null : input.triggerText?.trim().toLowerCase();
  if (input.triggerType !== "any" && !triggerText) throw new Error("Informe a palavra-chave da regra");
  const [created] = await d.insert(botRules).values({ botId, triggerType: input.triggerType, triggerText, responseText, priority: Math.max(0, Math.min(10000, input.priority ?? 100)) });
  const [rule] = await d.select().from(botRules).where(eq(botRules.id, Number(created.insertId))).limit(1);
  return rule;
}

export async function listBotRules(ownerId: number, botId: number) {
  const d = await db();
  const [bot] = await d.select({ id: botAccounts.id }).from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!bot) throw new Error("Bot não encontrado");
  return d.select().from(botRules).where(eq(botRules.botId, botId)).orderBy(asc(botRules.priority), asc(botRules.id));
}

export async function deleteBotRule(ownerId: number, ruleId: number) {
  const d = await db();
  const rows = await d.select({ ruleId: botRules.id }).from(botRules).innerJoin(botAccounts, eq(botAccounts.id, botRules.botId)).where(and(eq(botRules.id, ruleId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!rows[0]) throw new Error("Regra não encontrada");
  await d.delete(botRules).where(eq(botRules.id, ruleId));
  return { ok: true as const };
}

export async function sendAsBot(botId: number, conversationId: number, body: string) {
  return sendRichAsBot(botId, conversationId, { body, kind: "text" });
}

export async function sendRichAsBot(botId: number, conversationId: number, input: {
  body?: string | null;
  kind?: "text" | "image" | "video" | "file" | "audio" | "voice" | "sticker" | "animation" | "location" | "contact";
  attachmentKey?: string | null;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentSize?: number | null;
  durationSec?: number | null;
  topicId?: number | null;
  replyToId?: number | null;
}) {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.enabled, true))).limit(1);
  if (!bot) throw new Error("Bot não encontrado ou desativado");
  return sendMessage(bot.userId, { conversationId, ...input });
}

export async function sendRichAsBotOwner(ownerId: number, botId: number, conversationId: number, input: Parameters<typeof sendRichAsBot>[2]) {
  const d = await db();
  const [bot] = await d.select({ id: botAccounts.id }).from(botAccounts)
    .where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId), eq(botAccounts.enabled, true))).limit(1);
  if (!bot) throw new Error("Bot não encontrado ou desativado");
  return sendRichAsBot(botId, conversationId, input);
}

async function assertOwnedBot(ownerId: number, botId: number) {
  const d = await db();
  const [bot] = await d.select({ id: botAccounts.id }).from(botAccounts)
    .where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId), eq(botAccounts.enabled, true))).limit(1);
  if (!bot) throw new Error("Bot não encontrado ou desativado");
}

export async function createPollAsBotOwner(ownerId: number, botId: number, input: { conversationId: number; question: string; options: string[] }) {
  await assertOwnedBot(ownerId, botId);
  return createPollAsBot(botId, input);
}
export async function reactAsBotOwner(ownerId: number, botId: number, messageId: number, emoji: string) {
  await assertOwnedBot(ownerId, botId);
  return reactAsBot(botId, messageId, emoji);
}
export async function editAsBotOwner(ownerId: number, botId: number, messageId: number, body: string) {
  await assertOwnedBot(ownerId, botId);
  return editAsBot(botId, messageId, body);
}
export async function deleteAsBotOwner(ownerId: number, botId: number, messageId: number) {
  await assertOwnedBot(ownerId, botId);
  return deleteAsBot(botId, messageId);
}
export async function forwardAsBotOwner(ownerId: number, botId: number, messageId: number, conversationIds: number[]) {
  await assertOwnedBot(ownerId, botId);
  return forwardAsBot(botId, messageId, conversationIds);
}

async function activeBotUser(botId: number) {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.enabled, true))).limit(1);
  if (!bot) throw new Error("Bot não encontrado ou desativado");
  return bot.userId;
}

export async function createPollAsBot(botId: number, input: { conversationId: number; question: string; options: string[] }) {
  return createPoll(await activeBotUser(botId), input);
}

export async function reactAsBot(botId: number, messageId: number, emoji: string) {
  return toggleReaction(messageId, await activeBotUser(botId), emoji);
}

export async function editAsBot(botId: number, messageId: number, body: string) {
  return editMessage(messageId, await activeBotUser(botId), body);
}

export async function deleteAsBot(botId: number, messageId: number) {
  return deleteMessage(messageId, await activeBotUser(botId));
}

export async function forwardAsBot(botId: number, messageId: number, conversationIds: number[]) {
  return forwardMessage(messageId, await activeBotUser(botId), conversationIds);
}

export async function addBotToConversation(ownerId: number, botId: number, conversationId: number) {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId), eq(botAccounts.enabled, true))).limit(1);
  if (!bot) throw new Error("Bot não encontrado ou desativado");
  const [ownerMembership] = await d.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, ownerId))).limit(1);
  if (!ownerMembership || (ownerMembership.role !== "owner" && ownerMembership.role !== "admin")) throw new Error("Apenas proprietários e administradores podem adicionar bots");
  const [existing] = await d.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, bot.userId))).limit(1);
  if (!existing) await d.insert(conversationMembers).values({ conversationId, userId: bot.userId, role: "admin" });
  return { ok: true as const, conversationId, botId };
}

export async function setBotConversationRole(ownerId: number, botId: number, conversationId: number, role: "admin" | "member") {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!bot) throw new Error("Bot não encontrado");
  const [actor] = await d.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, ownerId))).limit(1);
  if (!actor || (actor.role !== "owner" && actor.role !== "admin")) throw new Error("Apenas proprietários e administradores podem alterar permissões");
  const [member] = await d.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, bot.userId))).limit(1);
  if (!member) throw new Error("O bot não está nesta conversa");
  await d.update(conversationMembers).set({ role }).where(eq(conversationMembers.id, member.id));
  return { ok: true as const, conversationId, botId, role };
}

export async function removeBotFromConversation(ownerId: number, botId: number, conversationId: number) {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!bot) throw new Error("Bot não encontrado");
  await d.delete(conversationMembers).where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, bot.userId)));
  return { ok: true as const, conversationId, botId };
}

export async function setBotGroupPrivacy(ownerId: number, botId: number, groupPrivacy: boolean) {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!bot) throw new Error("Bot não encontrado");
  await d.update(botAccounts).set({ groupPrivacy }).where(eq(botAccounts.id, botId));
  return { botId, groupPrivacy };
}

export async function listBotConversations(botId: number) {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.enabled, true))).limit(1);
  if (!bot) throw new Error("Bot não encontrado ou desativado");
  const rows = await d.select({ conversation: conversations }).from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(eq(conversationMembers.userId, bot.userId));
  return rows.map(({ conversation }) => ({ id: conversation.id, type: conversation.kind, title: conversation.title }));
}

export async function listOwnedBotConversations(ownerId: number, botId: number) {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId), eq(botAccounts.enabled, true))).limit(1);
  if (!bot) throw new Error("Bot não encontrado ou desativado");
  const rows = await d.select({ conversation: conversations, member: conversationMembers }).from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(eq(conversationMembers.userId, bot.userId));
  return rows.map(({ conversation, member }) => ({ id: conversation.id, type: conversation.kind, title: conversation.title, botRole: member.role }));
}

export async function listOwnedBotWebhookDeliveries(ownerId: number, botId: number, limit = 100) {
  const d = await db();
  const [bot] = await d.select({ id: botAccounts.id }).from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!bot) throw new Error("Bot não encontrado");
  return d.select().from(botWebhookDeliveries).where(eq(botWebhookDeliveries.botId, botId)).orderBy(desc(botWebhookDeliveries.id)).limit(Math.max(1, Math.min(200, limit)));
}

export async function processBotMessage(input: { conversationId: number; senderId: number; messageId: number; body: string }) {
  const d = await db();
  const [nexo] = await d.select().from(users).where(eq(users.username, "botnexo")).limit(1);
  if (nexo && input.senderId !== nexo.id) {
    const [nexoMember] = await d.select({ id: conversationMembers.id }).from(conversationMembers).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, nexo.id))).limit(1);
    if (nexoMember) {
      const command = input.body.trim();
      let reply: string | null = null;
      if (command === "/start" || command === "/help") reply = "Bot Nexo\n\n/newbot nomebot_bot — cria um bot e gera o token\n/mybots — lista seus bots\n/token ID — gera um novo token\n/revoke ID — revoga o token atual\n/setname ID|Nome\n/setusername ID|usuario\n/setdescription ID|Descrição\n/setprivacy ID|on|off\n/removebot ID|CONVERSA_ID\n/id — mostra seu ID e o ID desta conversa";
      else if (command === "/id") reply = `Seu ID: ${input.senderId}\nID desta conversa: ${input.conversationId}`;
      else if (command === "/mybots") {
        const bots = await listBots(input.senderId);
        reply = bots.length ? bots.map(bot => `${bot.id} — ${bot.name} (@${bot.username ?? ""})`).join("\n") : "Você ainda não criou nenhum bot. Use /newbot nomebot_bot";
      } else if (command.startsWith("/token ")) {
        const botId = Number(command.slice(7).trim());
        if (Number.isSafeInteger(botId) && botId > 0) {
          try { const rotated = await rotateBotToken(input.senderId, botId); reply = `Novo token do bot ${botId}:\n${rotated.token}\n\nGuarde este token com segurança.`; } catch { reply = "Não encontrei esse bot na sua conta."; }
        }
      } else if (command.startsWith("/revoke ")) {
        const botId = Number(command.slice(8).trim());
        if (Number.isSafeInteger(botId) && botId > 0) { try { await revokeBotToken(input.senderId, botId); reply = `Token do bot ${botId} revogado.`; } catch { reply = "Não encontrei esse bot na sua conta."; } }
      } else if (command.startsWith("/setname ")) {
        const [idText, ...parts] = command.slice(9).split("|"); const botId = Number(idText?.trim());
        if (Number.isSafeInteger(botId) && botId > 0) { try { await updateBot(input.senderId, botId, { name: parts.join("|").trim() }); reply = "Nome atualizado."; } catch (error) { reply = error instanceof Error ? error.message : "Não foi possível atualizar o nome."; } }
      } else if (command.startsWith("/setusername ")) {
        const [idText, username] = command.slice(13).split("|", 2); const botId = Number(idText?.trim());
        if (Number.isSafeInteger(botId) && botId > 0) { try { await updateBot(input.senderId, botId, { username: username?.trim() }); reply = "Usuário atualizado."; } catch (error) { reply = error instanceof Error ? error.message : "Não foi possível atualizar o usuário."; } }
      } else if (command.startsWith("/setphoto ")) {
        const [idText, avatarUrl] = command.slice(10).split("|", 2); const botId = Number(idText?.trim());
        if (Number.isSafeInteger(botId) && botId > 0 && avatarUrl?.trim()) { try { const parsed = new URL(avatarUrl.trim()); if (parsed.protocol !== "https:") throw new Error("A foto precisa usar HTTPS"); await updateBot(input.senderId, botId, { avatarUrl: parsed.toString() }); reply = "Foto do bot atualizada."; } catch (error) { reply = error instanceof Error ? error.message : "Não foi possível atualizar a foto."; } }
      } else if (command.startsWith("/setdescription ")) {
        const [idText, ...parts] = command.slice(16).split("|"); const botId = Number(idText?.trim());
        if (Number.isSafeInteger(botId) && botId > 0) { try { await updateBot(input.senderId, botId, { bio: parts.join("|").trim() }); reply = "Descrição atualizada."; } catch (error) { reply = error instanceof Error ? error.message : "Não foi possível atualizar a descrição."; } }
      } else if (command.startsWith("/setprivacy ")) {
        const [idText, mode] = command.slice(12).split("|", 2); const botId = Number(idText?.trim());
        if (Number.isSafeInteger(botId) && botId > 0 && (mode === "on" || mode === "off")) { try { await setBotGroupPrivacy(input.senderId, botId, mode === "on"); reply = `Privacidade em grupos: ${mode === "on" ? "ativada" : "desativada"}.`; } catch { reply = "Não encontrei esse bot na sua conta."; } }
      } else if (command.startsWith("/removebot ")) {
        const [botText, conversationText] = command.slice(11).split("|", 2); const botId = Number(botText?.trim()); const conversationId = Number(conversationText?.trim());
        if (Number.isSafeInteger(botId) && botId > 0 && Number.isSafeInteger(conversationId) && conversationId > 0) { try { await removeBotFromConversation(input.senderId, botId, conversationId); reply = "Bot removido da conversa."; } catch { reply = "Não foi possível remover o bot."; } }
      } else if (command.startsWith("/newbot ")) {
        const raw = command.slice(8).trim();
        const [namePart, usernamePart] = raw.split("|", 2).map(value => value?.trim());
        const username = usernamePart || namePart;
        const name = namePart && usernamePart ? namePart : username?.replace(/[_-]+/g, " ").replace(/\bbot\b/i, "Bot").replace(/\b\w/g, letter => letter.toUpperCase());
        if (!name || !username) reply = "Formato: /newbot nomebot_bot";
        else {
          try { const created = await createBot(input.senderId, { name, username }); reply = `Bot criado com sucesso!\nID: ${created.bot.id}\nUsuário: @${created.bot.username}\nToken:\n${created.token}\n\nGuarde o token. Ele não será exibido novamente.`; } catch (error) { reply = error instanceof Error ? error.message : "Não foi possível criar o bot."; }
        }
      }
      if (reply) await sendMessage(nexo.id, { conversationId: input.conversationId, body: reply, kind: "text" });
    }
  }
  const members = await d.select({ userId: conversationMembers.userId }).from(conversationMembers).where(eq(conversationMembers.conversationId, input.conversationId));
  const botUsers = members.length ? await d.select({ bot: botAccounts, user: users }).from(botAccounts).innerJoin(users, eq(users.id, botAccounts.userId)).where(and(inArray(botAccounts.userId, members.map(member => member.userId)), eq(botAccounts.enabled, true))) : [];
  for (const { bot } of botUsers) {
    if (bot.userId === input.senderId) continue;
    const moderation = await moderateBotMessage(bot.id, input.conversationId, input.senderId, input.messageId, input.body);
    if (moderation.blocked) continue;
    const automated = await processBotAutomation(bot.id, input.conversationId, input.senderId, input.body);
    if (automated.handled) continue;
    const command = input.body.trim().match(/^\/([a-z0-9_]{1,32})(?:\s|$)(.*)$/i);
    if (command) {
      const [configured] = await d.select().from(botCommands).where(and(eq(botCommands.botId, bot.id), eq(botCommands.command, command[1].toLowerCase()), eq(botCommands.enabled, true))).limit(1);
      if (configured?.responseText) await sendAsBot(bot.id, input.conversationId, configured.responseText.replace(/\{text\}/g, command[2] ?? ""));
    }
    const rules = await d.select().from(botRules).where(and(eq(botRules.botId, bot.id), eq(botRules.enabled, true))).orderBy(asc(botRules.priority), asc(botRules.id));
    const text = input.body.trim().toLowerCase();
    const rule = rules.find(item => item.triggerType === "any" || (item.triggerType === "keyword" ? text === item.triggerText : text.includes(item.triggerText ?? "")));
    if (rule) await sendAsBot(bot.id, input.conversationId, rule.responseText);
    if (bot.webhookUrl) {
      void queueBotWebhook(bot.id, "message.created", { event: "message.created", botId: bot.id, conversationId: input.conversationId, messageId: input.messageId, senderId: input.senderId, text: input.body });
    }
  }
}
