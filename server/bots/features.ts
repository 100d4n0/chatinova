import { createHmac } from "node:crypto";
import { and, asc, eq, lte, or, isNull } from "drizzle-orm";
import {
  botAccounts,
  botCallbacks,
  botCommands,
  botFlowSteps,
  botFlows,
  botMenuButtons,
  botMenus,
  botTemplates,
  botWebhookDeliveries,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { sendMessage } from "../chat/service";

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

async function ownedBot(ownerId: number, botId: number) {
  const d = await db();
  const [bot] = await d.select().from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!bot) throw new Error("Bot não encontrado");
  return { d, bot };
}

function commandName(value: string) {
  const command = value.trim().replace(/^\//, "").toLowerCase();
  if (!/^[a-z0-9_]{1,32}$/.test(command)) throw new Error("Comando inválido");
  return command;
}

export async function createBotCommand(ownerId: number, botId: number, input: { command: string; description: string; responseText?: string | null }) {
  const { d } = await ownedBot(ownerId, botId);
  const description = input.description.trim();
  if (!description || description.length > 160) throw new Error("Descrição do comando inválida");
  const responseText = input.responseText?.trim() || null;
  if (responseText && responseText.length > 4000) throw new Error("Resposta do comando muito longa");
  const [created] = await d.insert(botCommands).values({ botId, command: commandName(input.command), description, responseText });
  const [row] = await d.select().from(botCommands).where(eq(botCommands.id, Number(created.insertId))).limit(1);
  return row;
}

export async function listBotCommands(ownerId: number, botId: number) {
  const { d } = await ownedBot(ownerId, botId);
  return d.select().from(botCommands).where(eq(botCommands.botId, botId)).orderBy(asc(botCommands.command));
}

export async function deleteBotCommand(ownerId: number, commandId: number) {
  const instance = await db();
  const [row] = await instance.select({ botId: botCommands.botId }).from(botCommands).where(eq(botCommands.id, commandId)).limit(1);
  if (!row) throw new Error("Comando não encontrado");
  const { d } = await ownedBot(ownerId, row.botId);
  await d.delete(botCommands).where(eq(botCommands.id, commandId));
  return { ok: true as const };
}

export type BotButtonInput = { label: string; actionType: "callback" | "url" | "reply" | "phone" | "location"; actionValue: string; position?: number };

export async function createBotMenu(ownerId: number, botId: number, input: { title: string; body?: string | null; buttons?: BotButtonInput[] }) {
  const { d } = await ownedBot(ownerId, botId);
  const title = input.title.trim();
  if (!title || title.length > 120) throw new Error("Título do menu inválido");
  const buttons = input.buttons ?? [];
  if (buttons.length > 20) throw new Error("Um menu pode ter no máximo 20 botões");
  const [created] = await d.insert(botMenus).values({ botId, title, body: input.body?.trim() || null });
  const menuId = Number(created.insertId);
  for (const [index, button] of buttons.entries()) {
    const label = button.label.trim();
    const value = button.actionValue.trim();
    if (!label || label.length > 80 || !value || value.length > 2048) throw new Error("Botão inválido");
    if (button.actionType === "url" && !/^https:\/\//i.test(value)) throw new Error("URLs de botões precisam usar HTTPS");
    await d.insert(botMenuButtons).values({ menuId, label, actionType: button.actionType, actionValue: value, position: button.position ?? index });
  }
  return getBotMenu(ownerId, botId, menuId);
}

export async function getBotMenu(ownerId: number, botId: number, menuId: number) {
  const { d } = await ownedBot(ownerId, botId);
  const [menu] = await d.select().from(botMenus).where(and(eq(botMenus.id, menuId), eq(botMenus.botId, botId))).limit(1);
  if (!menu) throw new Error("Menu não encontrado");
  const buttons = await d.select().from(botMenuButtons).where(eq(botMenuButtons.menuId, menuId)).orderBy(asc(botMenuButtons.position));
  return { ...menu, buttons };
}

export async function listBotMenus(ownerId: number, botId: number) {
  const { d } = await ownedBot(ownerId, botId);
  const menus = await d.select().from(botMenus).where(eq(botMenus.botId, botId)).orderBy(asc(botMenus.id));
  return Promise.all(menus.map(menu => getBotMenu(ownerId, botId, menu.id)));
}

export async function createBotFlow(ownerId: number, botId: number, input: { name: string; triggerType: "command" | "keyword" | "contains" | "any" | "callback"; triggerText?: string | null; steps?: Array<{ kind: "message" | "condition" | "delay" | "handoff" | "end"; payload: unknown }> }) {
  const { d } = await ownedBot(ownerId, botId);
  const name = input.name.trim();
  if (!name || name.length > 120) throw new Error("Nome do fluxo inválido");
  const triggerText = input.triggerType === "any" ? null : input.triggerText?.trim().toLowerCase() || null;
  if (input.triggerType !== "any" && !triggerText) throw new Error("Informe o gatilho do fluxo");
  const steps = input.steps ?? [];
  if (steps.length > 50) throw new Error("Um fluxo pode ter no máximo 50 etapas");
  const [created] = await d.insert(botFlows).values({ botId, name, triggerType: input.triggerType, triggerText });
  const flowId = Number(created.insertId);
  for (const [position, step] of steps.entries()) {
    await d.insert(botFlowSteps).values({ flowId, position, kind: step.kind, payloadJson: JSON.stringify(step.payload ?? {}) });
  }
  return getBotFlow(ownerId, botId, flowId);
}

export async function getBotFlow(ownerId: number, botId: number, flowId: number) {
  const { d } = await ownedBot(ownerId, botId);
  const [flow] = await d.select().from(botFlows).where(and(eq(botFlows.id, flowId), eq(botFlows.botId, botId))).limit(1);
  if (!flow) throw new Error("Fluxo não encontrado");
  const steps = await d.select().from(botFlowSteps).where(eq(botFlowSteps.flowId, flowId)).orderBy(asc(botFlowSteps.position));
  return { ...flow, steps: steps.map(step => ({ ...step, payload: JSON.parse(step.payloadJson) as unknown })) };
}

export async function listBotFlows(ownerId: number, botId: number) {
  const { d } = await ownedBot(ownerId, botId);
  const flows = await d.select().from(botFlows).where(eq(botFlows.botId, botId)).orderBy(asc(botFlows.id));
  return Promise.all(flows.map(flow => getBotFlow(ownerId, botId, flow.id)));
}

export async function createBotTemplate(ownerId: number, botId: number, input: { name: string; category?: "authentication" | "utility" | "marketing" | "custom"; language?: string; body: string; variables?: string[] }) {
  const { d } = await ownedBot(ownerId, botId);
  const name = input.name.trim();
  const body = input.body.trim();
  if (!name || !body || body.length > 4000) throw new Error("Template inválido");
  const language = input.language?.trim() || "pt_BR";
  if (!/^[a-z]{2}_[A-Z]{2}$/.test(language)) throw new Error("Idioma inválido");
  const [created] = await d.insert(botTemplates).values({ botId, name, category: input.category ?? "custom", language, body, variablesJson: JSON.stringify(input.variables ?? []) });
  const [row] = await d.select().from(botTemplates).where(eq(botTemplates.id, Number(created.insertId))).limit(1);
  return row;
}

export async function listBotTemplates(ownerId: number, botId: number) {
  const { d } = await ownedBot(ownerId, botId);
  const rows = await d.select().from(botTemplates).where(eq(botTemplates.botId, botId)).orderBy(asc(botTemplates.name));
  return rows.map(row => ({ ...row, variables: row.variablesJson ? JSON.parse(row.variablesJson) as string[] : [] }));
}

export async function sendBotMenu(ownerId: number, botId: number, conversationId: number, menuId: number, userId?: number) {
  const menu = await getBotMenu(ownerId, botId, menuId);
  const body = menu.body ? `${menu.title}\n\n${menu.body}` : menu.title;
  const sent = await sendMessage(menu.botId, { conversationId, body, kind: "text" });
  if (userId) {
    const d = await db();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    for (const button of menu.buttons.filter(item => item.actionType === "callback")) {
      await d.insert(botCallbacks).values({ botId, messageId: sent.id, userId, data: button.actionValue, expiresAt });
    }
  }
  return { ...sent, menuId, buttons: menu.buttons };
}

export async function consumeBotCallback(botId: number, callbackId: number, userId: number) {
  const d = await db();
  const [callback] = await d.select().from(botCallbacks).where(and(eq(botCallbacks.id, callbackId), eq(botCallbacks.botId, botId), eq(botCallbacks.userId, userId), isNull(botCallbacks.usedAt))).limit(1);
  if (!callback || callback.expiresAt.getTime() <= Date.now()) throw new Error("Callback expirado ou inválido");
  await d.update(botCallbacks).set({ usedAt: new Date() }).where(eq(botCallbacks.id, callbackId));
  return callback;
}

export async function queueBotWebhook(botId: number, event: string, payload: unknown) {
  const d = await db();
  const [created] = await d.insert(botWebhookDeliveries).values({ botId, event, payloadJson: JSON.stringify(payload), nextAttemptAt: new Date() });
  void deliverBotWebhook(Number(created.insertId));
}

export async function deliverBotWebhook(deliveryId: number) {
  const d = await db();
  const [delivery] = await d.select({ delivery: botWebhookDeliveries, bot: botAccounts }).from(botWebhookDeliveries).innerJoin(botAccounts, eq(botAccounts.id, botWebhookDeliveries.botId)).where(eq(botWebhookDeliveries.id, deliveryId)).limit(1);
  if (!delivery?.bot.webhookUrl) return;
  const signature = createHmac("sha256", delivery.bot.tokenHash).update(delivery.delivery.payloadJson).digest("hex");
  try {
    const response = await fetch(delivery.bot.webhookUrl, { method: "POST", headers: { "content-type": "application/json", "user-agent": "Chatinova-Bot/1.0", "x-chatinova-event": delivery.delivery.event, "x-chatinova-signature": `sha256=${signature}`, "x-chatinova-delivery": String(deliveryId) }, body: delivery.delivery.payloadJson });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await d.update(botWebhookDeliveries).set({ status: "delivered", attempts: delivery.delivery.attempts + 1, deliveredAt: new Date(), lastError: null }).where(eq(botWebhookDeliveries.id, deliveryId));
  } catch (error) {
    const attempts = delivery.delivery.attempts + 1;
    await d.update(botWebhookDeliveries).set({ status: attempts >= 8 ? "failed" : "pending", attempts, lastError: error instanceof Error ? error.message.slice(0, 500) : "Falha no webhook", nextAttemptAt: new Date(Date.now() + Math.min(3_600_000, 2 ** attempts * 1000)) }).where(eq(botWebhookDeliveries.id, deliveryId));
  }
}

export async function retryPendingBotWebhooks(limit = 25) {
  const d = await db();
  const rows = await d.select({ id: botWebhookDeliveries.id }).from(botWebhookDeliveries).where(and(eq(botWebhookDeliveries.status, "pending"), or(isNull(botWebhookDeliveries.nextAttemptAt), lte(botWebhookDeliveries.nextAttemptAt, new Date())))).limit(limit);
  await Promise.all(rows.map(row => deliverBotWebhook(row.id)));
  return rows.length;
}
