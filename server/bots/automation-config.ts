import { and, desc, eq, isNull } from "drizzle-orm";
import { botAccounts, botModerationEvents, botModerationPolicies, botSchedules } from "../../drizzle/schema";
import { getDb } from "../db";

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

async function assertBot(ownerId: number, botId: number) {
  const d = await db();
  const [bot] = await d.select({ id: botAccounts.id }).from(botAccounts).where(and(eq(botAccounts.id, botId), eq(botAccounts.ownerId, ownerId))).limit(1);
  if (!bot) throw new Error("Bot não encontrado");
  return d;
}

function time(value: string | undefined, fallback: string) {
  const result = value?.trim() || fallback;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(result)) throw new Error("Horário inválido; use HH:mm");
  return result;
}

export async function setBotSchedule(ownerId: number, botId: number, input: { timezone?: string; days?: number[]; startTime?: string; endTime?: string; awayText?: string | null; enabled?: boolean }) {
  const d = await assertBot(ownerId, botId);
  const days = [...new Set((input.days ?? [1, 2, 3, 4, 5]).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))];
  if (!days.length) throw new Error("Informe ao menos um dia de atendimento");
  const values = { botId, timezone: input.timezone?.trim() || "America/Sao_Paulo", daysJson: JSON.stringify(days), startTime: time(input.startTime, "08:00"), endTime: time(input.endTime, "18:00"), awayText: input.awayText?.trim() || null, enabled: input.enabled ?? true };
  await d.delete(botSchedules).where(eq(botSchedules.botId, botId));
  const [created] = await d.insert(botSchedules).values(values);
  const [row] = await d.select().from(botSchedules).where(eq(botSchedules.id, Number(created.insertId))).limit(1);
  return row;
}

export async function getBotSchedule(ownerId: number, botId: number) {
  const d = await assertBot(ownerId, botId);
  const [row] = await d.select().from(botSchedules).where(eq(botSchedules.botId, botId)).limit(1);
  return row ? { ...row, days: JSON.parse(row.daysJson) as number[] } : null;
}

export async function setBotModerationPolicy(ownerId: number, botId: number, input: { conversationId?: number | null; antiLink?: boolean; maxMessages?: number; windowSeconds?: number; bannedWords?: string[]; autoBan?: boolean; enabled?: boolean }) {
  const d = await assertBot(ownerId, botId);
  const conversationId = input.conversationId ?? null;
  const maxMessages = Math.max(1, Math.min(100, Math.floor(input.maxMessages ?? 8)));
  const windowSeconds = Math.max(5, Math.min(3600, Math.floor(input.windowSeconds ?? 10)));
  const bannedWords = [...new Set((input.bannedWords ?? []).map(word => word.trim().toLowerCase()).filter(Boolean))].slice(0, 200);
  await d.delete(botModerationPolicies).where(and(eq(botModerationPolicies.botId, botId), conversationId === null ? isNull(botModerationPolicies.conversationId) : eq(botModerationPolicies.conversationId, conversationId)));
  const [created] = await d.insert(botModerationPolicies).values({ botId, conversationId, antiLink: input.antiLink ?? false, maxMessages, windowSeconds, bannedWordsJson: JSON.stringify(bannedWords), autoBan: input.autoBan ?? false, enabled: input.enabled ?? true });
  const [row] = await d.select().from(botModerationPolicies).where(eq(botModerationPolicies.id, Number(created.insertId))).limit(1);
  return row ? { ...row, bannedWords } : row;
}

export async function listBotModerationPolicies(ownerId: number, botId: number) {
  const d = await assertBot(ownerId, botId);
  const rows = await d.select().from(botModerationPolicies).where(eq(botModerationPolicies.botId, botId));
  return rows.map(row => ({ ...row, bannedWords: JSON.parse(row.bannedWordsJson) as string[] }));
}

export async function listBotModerationEvents(ownerId: number, botId: number, limit = 100) {
  const d = await assertBot(ownerId, botId);
  return d.select().from(botModerationEvents).where(eq(botModerationEvents.botId, botId)).orderBy(desc(botModerationEvents.createdAt)).limit(Math.max(1, Math.min(200, limit)));
}
