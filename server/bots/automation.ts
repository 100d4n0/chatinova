import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import {
  botAccounts,
  botAutomationStates,
  botFlowSteps,
  botFlows,
  botModerationEvents,
  botModerationPolicies,
  botSchedules,
  conversationMembers,
  messages,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { deleteMessage, sendMessage } from "../chat/service";

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function interpolate(template: string, vars: Record<string, unknown>, text: string) {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key: string) => {
    if (key === "text") return text;
    if (key === "user_id") return String(vars.user_id ?? "");
    if (key === "conversation_id") return String(vars.conversation_id ?? "");
    return String(vars[key] ?? "");
  }).slice(0, 4000);
}

function withinSchedule(schedule: typeof botSchedules.$inferSelect | undefined, now = new Date()) {
  if (!schedule || !schedule.enabled) return true;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: schedule.timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const weekday = parts.find(part => part.type === "weekday")?.value;
  const day = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>)[weekday ?? "Sun"];
  const days = JSON.parse(schedule.daysJson) as number[];
  if (!days.includes(day)) return false;
  const current = `${parts.find(part => part.type === "hour")?.value ?? "00"}:${parts.find(part => part.type === "minute")?.value ?? "00"}`;
  return current >= schedule.startTime && current <= schedule.endTime;
}

function triggerMatches(flow: typeof botFlows.$inferSelect, body: string) {
  const value = body.trim().toLowerCase();
  const trigger = flow.triggerText?.toLowerCase() ?? "";
  if (flow.triggerType === "any") return true;
  if (flow.triggerType === "command") return value === `/${trigger}` || value.startsWith(`/${trigger} `);
  if (flow.triggerType === "keyword") return value === trigger;
  if (flow.triggerType === "contains") return value.includes(trigger);
  return value === trigger;
}

async function executeFlow(botId: number, conversationId: number, senderId: number, flow: typeof botFlows.$inferSelect, body: string, existing?: typeof botAutomationStates.$inferSelect) {
  const d = await db();
  const steps = await d.select().from(botFlowSteps).where(eq(botFlowSteps.flowId, flow.id)).orderBy(asc(botFlowSteps.position));
  const variables: Record<string, unknown> = { ...asRecord(existing?.variablesJson ? JSON.parse(existing.variablesJson) : {}), text: body, user_id: senderId, conversation_id: conversationId };
  let position = existing?.stepPosition ?? 0;
  if (existing?.status === "waiting" && existing.nextAttemptAt && existing.nextAttemptAt.getTime() <= Date.now()) position += 1;
  let status: "active" | "waiting" | "handoff" | "closed" = "active";
  let nextAttemptAt: Date | null = null;
  let guard = 0;
  while (position < steps.length && guard++ < 20) {
    const step = steps[position];
    const payload = asRecord(JSON.parse(step.payloadJson));
    if (step.kind === "message") {
      const text = interpolate(String(payload.text ?? payload.body ?? ""), variables, body);
      if (text) await sendMessage((await d.select({ userId: botAccounts.userId }).from(botAccounts).where(eq(botAccounts.id, botId)).limit(1))[0].userId, { conversationId, body: text, kind: "text" });
      position += 1;
    } else if (step.kind === "condition") {
      const key = String(payload.variable ?? "text");
      const actual = String(variables[key] ?? body);
      const expected = String(payload.equals ?? payload.value ?? "");
      const operator = String(payload.operator ?? (payload.contains === true ? "contains" : "equals"));
      const matches = operator === "contains" ? actual.toLowerCase().includes(expected.toLowerCase()) : operator === "startsWith" ? actual.toLowerCase().startsWith(expected.toLowerCase()) : actual === expected;
      position = Number(matches ? payload.thenPosition ?? position + 1 : payload.elsePosition ?? position + 1);
    } else if (step.kind === "delay") {
      const seconds = Math.max(1, Math.min(86_400, Number(payload.seconds ?? 1)));
      nextAttemptAt = new Date(Date.now() + seconds * 1000); status = "waiting"; break;
    } else if (step.kind === "handoff") {
      const text = interpolate(String(payload.text ?? payload.message ?? "Vou transferir você para um atendente."), variables, body);
      await sendMessage((await d.select({ userId: botAccounts.userId }).from(botAccounts).where(eq(botAccounts.id, botId)).limit(1))[0].userId, { conversationId, body: text, kind: "text" });
      status = "handoff"; break;
    } else {
      status = "closed"; position = steps.length; break;
    }
  }
  if (position >= steps.length && status === "active") status = "closed";
  const values = { botId, conversationId, userId: senderId, flowId: flow.id, stepPosition: position, variablesJson: JSON.stringify(variables), attemptCount: (existing?.attemptCount ?? 0) + 1, status, nextAttemptAt, lastInteractionAt: new Date() };
  if (existing) await d.update(botAutomationStates).set(values).where(eq(botAutomationStates.id, existing.id));
  else await d.insert(botAutomationStates).values(values);
  return { flowId: flow.id, status, stepPosition: position };
}

export async function processBotAutomation(botId: number, conversationId: number, senderId: number, body: string) {
  const d = await db();
  const [schedule] = await d.select().from(botSchedules).where(and(eq(botSchedules.botId, botId), eq(botSchedules.enabled, true))).limit(1);
  if (!withinSchedule(schedule)) {
    const [state] = await d.select().from(botAutomationStates).where(and(eq(botAutomationStates.botId, botId), eq(botAutomationStates.conversationId, conversationId), eq(botAutomationStates.userId, senderId))).limit(1);
    if (!state || !state.lastInteractionAt || Date.now() - state.lastInteractionAt.getTime() > 3_600_000) {
      const [bot] = await d.select({ userId: botAccounts.userId }).from(botAccounts).where(eq(botAccounts.id, botId)).limit(1);
      if (bot && schedule?.awayText) await sendMessage(bot.userId, { conversationId, body: schedule.awayText, kind: "text" });
    }
    return { handled: true, reason: "outside_schedule" };
  }
  const [state] = await d.select().from(botAutomationStates).where(and(eq(botAutomationStates.botId, botId), eq(botAutomationStates.conversationId, conversationId), eq(botAutomationStates.userId, senderId), sql`${botAutomationStates.status} in ('active','waiting')`)).limit(1);
  if (state?.status === "waiting" && state.nextAttemptAt && state.nextAttemptAt.getTime() > Date.now()) return { handled: true, reason: "waiting" };
  const candidates = state?.flowId
    ? await d.select().from(botFlows).where(and(eq(botFlows.id, state.flowId), eq(botFlows.enabled, true))).limit(1)
    : await d.select().from(botFlows).where(and(eq(botFlows.botId, botId), eq(botFlows.enabled, true))).orderBy(desc(botFlows.id)).limit(20);
  const selected = state?.flowId ? candidates[0] : candidates.find(flow => triggerMatches(flow, body));
  if (!selected) return { handled: false };
  await executeFlow(botId, conversationId, senderId, selected, body, state);
  return { handled: true, flowId: selected.id };
}

export async function moderateBotMessage(botId: number, conversationId: number, senderId: number, messageId: number, body: string) {
  const d = await db();
  const [policy] = await d.select().from(botModerationPolicies).where(and(eq(botModerationPolicies.botId, botId), sql`(${botModerationPolicies.conversationId} is null or ${botModerationPolicies.conversationId} = ${conversationId})`, eq(botModerationPolicies.enabled, true))).orderBy(desc(botModerationPolicies.conversationId)).limit(1);
  if (!policy) return { blocked: false };
  const words = JSON.parse(policy.bannedWordsJson) as string[];
  const link = policy.antiLink && /(https?:\/\/|www\.|t\.me\/|chat\.whatsapp)/i.test(body);
  const banned = words.some(word => word && body.toLowerCase().includes(word.toLowerCase()));
  const since = new Date(Date.now() - policy.windowSeconds * 1000);
  const [rate] = await d.select({ count: sql<number>`count(*)` }).from(messages).where(and(eq(messages.conversationId, conversationId), eq(messages.senderId, senderId), gte(messages.createdAt, since)));
  const spam = Number(rate?.count ?? 0) > policy.maxMessages;
  if (!link && !banned && !spam) return { blocked: false };
  const reason = link ? "anti_link" : banned ? "banned_word" : "anti_spam";
  const action = policy.autoBan ? "ban" : "delete";
  const [botMember] = await d.select({ role: conversationMembers.role }).from(conversationMembers)
    .innerJoin(botAccounts, eq(botAccounts.userId, conversationMembers.userId))
    .where(and(eq(botAccounts.id, botId), eq(conversationMembers.conversationId, conversationId))).limit(1);
  if (!botMember || botMember.role !== "admin" && botMember.role !== "owner") {
    await d.insert(botModerationEvents).values({ botId, conversationId, userId: senderId, messageId, reason, action: "permission_denied" });
    return { blocked: false, reason, action: "permission_denied" as const };
  }
  await d.insert(botModerationEvents).values({ botId, conversationId, userId: senderId, messageId, reason, action });
  try { await deleteMessage(messageId, (await d.select({ userId: botAccounts.userId }).from(botAccounts).where(eq(botAccounts.id, botId)).limit(1))[0].userId); } catch { /* bot may not have delete permission */ }
  if (policy.autoBan) await d.delete(conversationMembers).where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, senderId)));
  return { blocked: true, reason, action };
}
