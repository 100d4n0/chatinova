import { createHmac } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { groupCallSessions, users, type ConversationMember } from "../../drizzle/schema";
import { getDb } from "../db";
import { getMembership, isAdminRole, type MemberRole } from "./permissions";
import { hasPhoneFallbackName, HIDDEN_PHONE_DISPLAY_NAME } from "./privacy";

export type GroupCallMode = "audio" | "video";

export const GROUP_CALL_MAX_PARTICIPANTS = 32;
export const GROUP_CALL_TOKEN_TTL_SECONDS = 300;
const EMPTY_ROOM_GRACE_SECONDS = 45;

type LiveKitConfig = {
  serverUrl: string;
  serviceUrl: string;
  apiKey: string;
  apiSecret: string;
};

type RoomPresence = {
  exists: boolean;
  participants: Awaited<ReturnType<RoomServiceClient["listParticipants"]>>;
};

function readLiveKitConfig(): LiveKitConfig | null {
  const rawUrl = process.env.LIVEKIT_URL?.trim();
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!rawUrl || !apiKey || !apiSecret) return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const isSecure = parsed.protocol === "wss:";
  const isLocal = parsed.protocol === "ws:" && process.env.NODE_ENV !== "production";
  if ((!isSecure && !isLocal) || !parsed.host || parsed.username || parsed.password) return null;
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) return null;

  return {
    serverUrl: parsed.origin,
    serviceUrl: `${isSecure ? "https" : "http"}://${parsed.host}`,
    apiKey,
    apiSecret,
  };
}

function requireLiveKitConfig(): LiveKitConfig {
  const config = readLiveKitConfig();
  if (!config) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Chamadas em grupo não estão configuradas. Defina LIVEKIT_URL, LIVEKIT_API_KEY e LIVEKIT_API_SECRET no servidor.",
    });
  }
  return config;
}

function roomService(config: LiveKitConfig): RoomServiceClient {
  return new RoomServiceClient(config.serviceUrl, config.apiKey, config.apiSecret);
}

export function participantIdentityForUser(userId: number, apiSecret: string): string {
  const opaque = createHmac("sha256", apiSecret).update(`nexochat-participant:${userId}`).digest("hex").slice(0, 32);
  return `p_${opaque}`;
}

export function canEndGroupCall(userId: number, startedBy: number, role: MemberRole): boolean {
  return userId === startedBy || isAdminRole(role);
}

export async function createParticipantToken(
  config: Pick<LiveKitConfig, "apiKey" | "apiSecret">,
  args: { userId: number; roomName: string; displayName: string }
): Promise<string> {
  const token = new AccessToken(config.apiKey, config.apiSecret, {
    identity: participantIdentityForUser(args.userId, config.apiSecret),
    name: args.displayName.slice(0, 80),
    ttl: GROUP_CALL_TOKEN_TTL_SECONDS,
  });
  token.addGrant({
    room: args.roomName,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });
  return token.toJwt();
}

async function db() {
  const instance = await getDb();
  if (!instance) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Banco de dados indisponível" });
  return instance;
}

async function requireGroupMembership(conversationId: number, userId: number) {
  const membership = await getMembership(conversationId, userId);
  if (!membership) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Você não tem acesso a este grupo." });
  }
  if (membership.conversation.kind !== "group") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Chamadas em grupo só estão disponíveis em grupos." });
  }
  return membership;
}

async function getDisplayName(userId: number): Promise<string> {
  const d = await db();
  const rows = await d
    .select({ name: users.name, username: users.username, phone: users.phone, hidePhoneFromNonContacts: users.hidePhoneFromNonContacts })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const user = rows[0];
  if (user?.hidePhoneFromNonContacts && hasPhoneFallbackName({ name: user.name, username: user.username, phone: user.phone })) {
    return HIDDEN_PHONE_DISPLAY_NAME;
  }
  return user?.name?.trim() || user?.username || `Participante ${userId}`;
}

async function readRoomPresence(service: RoomServiceClient, roomName: string): Promise<RoomPresence> {
  try {
    const rooms = await service.listRooms([roomName]);
    if (rooms.length === 0) return { exists: false, participants: [] };
    return { exists: true, participants: await service.listParticipants(roomName) };
  } catch {
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Não foi possível consultar o servidor LiveKit. Tente novamente." });
  }
}

function callAgeSeconds(startedAt: Date | string | null): number {
  if (!startedAt) return Number.POSITIVE_INFINITY;
  return Math.max(0, (Date.now() - new Date(startedAt).getTime()) / 1000);
}

async function markSessionEnded(
  conversationId: number,
  callId: string,
  roomName: string | null,
  service?: RoomServiceClient
) {
  if (service && roomName) {
    try {
      const rooms = await service.listRooms([roomName]);
      if (rooms.length > 0) await service.deleteRoom(roomName);
    } catch {
      // The DB state must still expire; an empty room is also removed by LiveKit's timeout.
    }
  }
  const d = await db();
  await d
    .update(groupCallSessions)
    .set({ status: "ended" })
    .where(and(eq(groupCallSessions.conversationId, conversationId), eq(groupCallSessions.callId, callId), eq(groupCallSessions.status, "active")));
}

async function loadActiveCall(userId: number, conversationId: number) {
  const membership = await requireGroupMembership(conversationId, userId);
  const config = readLiveKitConfig();
  if (!config) return { membership, config: null, session: null, call: null };

  const d = await db();
  const rows = await d
    .select()
    .from(groupCallSessions)
    .where(eq(groupCallSessions.conversationId, conversationId))
    .limit(1);
  const session = rows[0];
  if (!session || session.status !== "active" || !session.callId || !session.roomName) {
    return { membership, config, session: null, call: null };
  }

  const service = roomService(config);
  const presence = await readRoomPresence(service, session.roomName);
  const participants = presence.participants;
  if (participants.length === 0 && callAgeSeconds(session.startedAt) >= EMPTY_ROOM_GRACE_SECONDS) {
    await markSessionEnded(conversationId, session.callId, session.roomName, service);
    return { membership, config, session: null, call: null };
  }

  return {
    membership,
    config,
    session,
    call: {
      callId: session.callId,
      mode: session.mode,
      startedBy: session.startedBy ?? 0,
      participantCount: participants.length,
      joinedByMe: participants.some(participant => participant.identity === participantIdentityForUser(userId, config.apiSecret)),
      startedAt: session.startedAt ? new Date(session.startedAt).toISOString() : null,
    },
  };
}

export async function getActiveGroupCall(userId: number, conversationId: number) {
  const result = await loadActiveCall(userId, conversationId);
  return { configured: Boolean(result.config), call: result.call };
}

export async function startGroupCall(userId: number, conversationId: number, mode: GroupCallMode) {
  const membership = await requireGroupMembership(conversationId, userId);
  const config = requireLiveKitConfig();
  const d = await db();
  const service = roomService(config);
  const displayName = await getDisplayName(userId);

  // Materialize the per-group row first; its primary-key lock serializes concurrent starters.
  await d.insert(groupCallSessions).values({ conversationId }).onDuplicateKeyUpdate({ set: { conversationId } });

  return d.transaction(async tx => {
    const rows = await tx
      .select()
      .from(groupCallSessions)
      .where(eq(groupCallSessions.conversationId, conversationId))
      .for("update");
    const existing = rows[0];
    if (existing?.status === "active" && existing.callId && existing.roomName) {
      const presence = await readRoomPresence(service, existing.roomName);
      if (presence.participants.length > 0 || callAgeSeconds(existing.startedAt) < EMPTY_ROOM_GRACE_SECONDS) {
        throw new TRPCError({ code: "CONFLICT", message: "Este grupo já tem uma chamada em andamento. Entre nela pelo cabeçalho do grupo." });
      }
      try {
        const staleRooms = await service.listRooms([existing.roomName]);
        if (staleRooms.length > 0) await service.deleteRoom(existing.roomName);
      } catch {
        // A new call uses a different opaque room; LiveKit will expire this empty room itself.
      }
      await tx
        .update(groupCallSessions)
        .set({ status: "ended" })
        .where(and(eq(groupCallSessions.conversationId, conversationId), eq(groupCallSessions.callId, existing.callId)));
    }

    const callId = nanoid(24);
    const roomName = `nxg_${nanoid(24)}`;
    const startedAt = new Date();
    const token = await createParticipantToken(config, { userId, roomName, displayName });
    try {
      await service.createRoom({
        name: roomName,
        maxParticipants: GROUP_CALL_MAX_PARTICIPANTS,
        emptyTimeout: EMPTY_ROOM_GRACE_SECONDS,
        departureTimeout: 15,
      });
    } catch {
      throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Não foi possível criar uma sala no LiveKit. Verifique o serviço e tente novamente." });
    }

    await tx
      .update(groupCallSessions)
      .set({ callId, roomName, mode, status: "active", startedBy: userId, startedAt })
      .where(eq(groupCallSessions.conversationId, conversationId));

    return {
      callId,
      token,
      serverUrl: config.serverUrl,
      mode,
      startedBy: userId,
      canEndForAll: canEndGroupCall(userId, userId, membership.member.role),
    };
  });
}

export async function joinGroupCall(userId: number, conversationId: number) {
  const result = await loadActiveCall(userId, conversationId);
  const config = requireLiveKitConfig();
  if (!result.session || !result.call) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Não há uma chamada ativa neste grupo." });
  }

  const service = roomService(config);
  const presence = await readRoomPresence(service, result.session.roomName!);
  const identity = participantIdentityForUser(userId, config.apiSecret);
  const alreadyJoined = presence.participants.some(participant => participant.identity === identity);
  if (!alreadyJoined && presence.participants.length >= GROUP_CALL_MAX_PARTICIPANTS) {
    throw new TRPCError({ code: "CONFLICT", message: "A chamada atingiu o limite de 32 participantes." });
  }

  return {
    callId: result.session.callId!,
    token: await createParticipantToken(config, {
      userId,
      roomName: result.session.roomName!,
      displayName: await getDisplayName(userId),
    }),
    serverUrl: config.serverUrl,
    mode: result.session.mode,
    startedBy: result.session.startedBy ?? 0,
    canEndForAll: canEndGroupCall(userId, result.session.startedBy ?? 0, result.membership.member.role),
  };
}

export async function endGroupCall(userId: number, callId: string) {
  const d = await db();
  const rows = await d
    .select()
    .from(groupCallSessions)
    .where(and(eq(groupCallSessions.callId, callId), eq(groupCallSessions.status, "active")))
    .limit(1);
  const session = rows[0];
  if (!session) return { ended: false as const };

  const membership = await requireGroupMembership(session.conversationId, userId);
  if (!canEndGroupCall(userId, session.startedBy ?? 0, membership.member.role)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Só quem iniciou a chamada ou um admin/dono pode encerrá-la para todos." });
  }

  const config = readLiveKitConfig();
  if (config && session.roomName) {
    const service = roomService(config);
    try {
      const rooms = await service.listRooms([session.roomName]);
      if (rooms.length > 0) await service.deleteRoom(session.roomName);
    } catch {
      throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Não foi possível encerrar a sala LiveKit. Tente novamente." });
    }
  }

  await d
    .update(groupCallSessions)
    .set({ status: "ended" })
    .where(and(eq(groupCallSessions.conversationId, session.conversationId), eq(groupCallSessions.callId, callId), eq(groupCallSessions.status, "active")));
  return { ended: true as const };
}
