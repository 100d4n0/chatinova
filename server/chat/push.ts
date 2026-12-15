import { and, eq, inArray, ne } from "drizzle-orm";
import { conversationMembers, conversations, pushDevices, users } from "../../drizzle/schema";
import { getDb } from "../db";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_ACCESS_TOKEN = process.env.EXPO_ACCESS_TOKEN;

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

export async function registerPushDevice(
  userId: number,
  token: string,
  platform: "android" | "ios",
  deviceId?: string | null
) {
  const d = await db();
  await d.insert(pushDevices).values({ userId, token, platform, deviceId: deviceId ?? null })
    .onDuplicateKeyUpdate({ set: { userId, platform, deviceId: deviceId ?? null, updatedAt: new Date() } });
  return { registered: true as const };
}

export async function unregisterPushDevice(userId: number, token: string) {
  const d = await db();
  await d.delete(pushDevices).where(and(eq(pushDevices.userId, userId), eq(pushDevices.token, token)));
  return { unregistered: true as const };
}

export async function notifyMessageRecipients(input: {
  conversationId: number;
  senderId: number;
  senderName?: string | null;
  messageId: number;
  body?: string | null;
  kind: string;
}) {
  const d = await db();
  const recipients = await d.select({ userId: conversationMembers.userId, title: conversations.title, kind: conversations.kind })
    .from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(and(
      eq(conversationMembers.conversationId, input.conversationId),
      ne(conversationMembers.userId, input.senderId),
      eq(conversationMembers.muted, false),
    ));
  if (!recipients.length) return;

  const ids = recipients.map(row => row.userId);
  const devices = await d.select({ id: pushDevices.id, userId: pushDevices.userId, token: pushDevices.token })
    .from(pushDevices).where(inArray(pushDevices.userId, ids));
  if (!devices.length) return;

  const body = input.kind === "text" ? input.body?.trim() || "Nova mensagem" :
    input.kind === "audio" ? "Mensagem de voz" :
    input.kind === "image" ? "Foto" :
    input.kind === "video" ? "Vídeo" :
    input.kind === "file" ? "Arquivo" : "Nova mensagem";
  const snippet = body.length > 180 ? `${body.slice(0, 177)}…` : body;
  const tokenRows = new Map(devices.map(device => [device.token, device.id]));
  const tickets = [...tokenRows.keys()].map(token => {
    const recipient = recipients.find(row => devices.find(device => device.token === token)?.userId === row.userId);
    const direct = recipient?.kind === "direct";
    return {
      to: token,
      title: direct ? input.senderName || "Nova mensagem" : recipient?.title || "Chatinova",
      body: snippet,
      sound: "default",
      channelId: "messages",
      priority: "high",
      data: { conversationId: input.conversationId, messageId: input.messageId },
    };
  });

  for (let start = 0; start < tickets.length; start += 100) {
    const batch = tickets.slice(start, start + 100);
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${EXPO_ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify(batch),
      });
      if (!response.ok) {
        console.error("[Push] Expo Push API rejected batch:", response.status, await response.text());
        continue;
      }
      const result = await response.json() as { data?: Array<{ status?: string; details?: { error?: string } }> };
      const invalid = (result.data ?? []).flatMap((ticket, index) =>
        ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered"
          ? [tokenRows.get(batch[index]?.to ?? "")]
          : []
      ).filter((id): id is number => typeof id === "number");
      if (invalid.length) await d.delete(pushDevices).where(inArray(pushDevices.id, invalid));
    } catch (error) {
      console.error("[Push] Could not deliver Expo push batch:", error);
    }
  }
}
