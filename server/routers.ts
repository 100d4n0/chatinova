import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { users } from "../drizzle/schema";
import { adminListChannels, adminListUsers, adminMetrics, adminSetRole } from "./chat/admin";
import { acceptCall, addCallSignal, finishCall, getActiveCall, getCallState, startCall, touchCall } from "./chat/calls";
import { endGroupCall, getActiveGroupCall, joinGroupCall, startGroupCall } from "./chat/group-calls";
import { suggestReplies, summarizeConversation } from "./chat/assistant";
import { clearTyping, formatLastSeen, isOnline, markTyping } from "./chat/presence";
import { seedDemoData } from "./chat/seed";
import {
  addMembers,
  createChannel,
  createGroup,
  deleteMessage,
  editMessage,
  forwardMessage,
  getConversationHeader,
  getMembers,
  getMessages,
  getTyping,
  invitePreview,
  joinByInvite,
  leaveConversation,
  listConversations,
  listNotifications,
  markNotificationsRead,
  markRead,
  removeMember,
  searchUsers,
  sendMessage,
  setConversationFlags,
  setMemberRole,
  setPinned,
  startDirect,
  toggleReaction,
  totalUnread,
  updateConversation,
} from "./chat/service";
import { avatarKey, chatAttachmentKey, isAllowedMime, MAX_ATTACHMENT_BYTES, MAX_AVATAR_BYTES, presignUpload, publicAvatarUrl } from "./chat/storage";
import { clearSessionCookie, createSession, revokeAllSessions, revokeSession, setSessionCookie } from "./auth/session";
import {
  generateRecoveryCode,
  hashPassword,
  hashRecoveryCode,
  passwordProblem,
  verifyPassword,
} from "./auth/password";
import { clearAttempts, registerAttempt } from "./auth/rate-limit";
import { getRequestToken } from "./auth/session";
import { isPhoneColumnMissing, normalizePhone } from "./auth/phone";
import { getDb, withMySqlAdvisoryLock } from "./db";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";
import type { User } from "../drizzle/schema";

type AccountFields = Pick<User, "id" | "name" | "username" | "email" | "avatarUrl" | "bio" | "role" | "lastSeenAt" | "createdAt">;

const accountFields = {
  id: users.id,
  name: users.name,
  username: users.username,
  email: users.email,
  avatarUrl: users.avatarUrl,
  bio: users.bio,
  role: users.role,
  lastSeenAt: users.lastSeenAt,
  createdAt: users.createdAt,
};

function account(user: AccountFields) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    role: user.role,
    online: isOnline(user.lastSeenAt),
    lastSeenLabel: formatLastSeen(user.lastSeenAt),
    createdAt: user.createdAt,
  };
}

function fail(message: string, code: "BAD_REQUEST" | "CONFLICT" | "FORBIDDEN" | "NOT_FOUND" | "UNAUTHORIZED" = "BAD_REQUEST"): never {
  throw new TRPCError({ code, message });
}

function clientKey(req: { headers: Record<string, unknown>; ip?: string }, email: string) {
  const forwarded = typeof req.headers["x-forwarded-for"] === "string" ? req.headers["x-forwarded-for"].split(",")[0] : "";
  return `${email.toLowerCase()}|${req.ip ?? forwarded ?? "local"}`;
}

const emailSchema = z.string().trim().toLowerCase().email("E-mail inválido").max(320);
const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "O nome de usuário precisa ter pelo menos 3 caracteres")
  .max(24, "O nome de usuário pode ter até 24 caracteres")
  .regex(/^[a-z0-9._]+$/, "Use apenas letras, números, ponto ou sublinhado");

const authRouter = router({
  me: publicProcedure.query(opts => (opts.ctx.user ? account(opts.ctx.user) : null)),

  register: publicProcedure
    .input(
      z.object({
        name: z.string().trim().min(2, "Informe seu nome").max(80),
        email: emailSchema,
        username: usernameSchema,
        phone: z.string().trim().min(8).max(24).regex(/^[+0-9() .-]+$/).optional(),
        password: z.string().min(8).max(128),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const limit = await registerAttempt(clientKey(ctx.req, input.email));
      if (!limit.allowed) fail(`Muitas tentativas. Tente novamente em ${limit.retryAfterSec}s.`, "FORBIDDEN");
      const problem = passwordProblem(input.password);
      if (problem) fail(problem);
      const phone = input.phone ? normalizePhone(input.phone) : null;
      if (input.phone && !phone) fail("Informe um telefone com 8 a 15 dígitos");

      const d = await getDb();
      if (!d) fail("Banco de dados indisponível");
      if (phone) {
        let existingPhone;
        try {
          existingPhone = await d.select({ id: users.id }).from(users).where(eq(users.phone, phone)).limit(1);
        } catch (error) {
          if (isPhoneColumnMissing(error)) fail("Cadastro por telefone estará disponível após aplicar a migration do banco");
          throw error;
        }
        if (existingPhone[0]) fail("Este telefone já está cadastrado", "CONFLICT");
      }
      const existingEmail = await d.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1);
      if (existingEmail[0]) fail("Este e-mail já está cadastrado", "CONFLICT");
      const existingUsername = await d
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, input.username))
        .limit(1);
      if (existingUsername[0]) fail("Este nome de usuário já está em uso", "CONFLICT");

      const recoveryCode = generateRecoveryCode();
      const userId = await withMySqlAdvisoryLock("chatinova:first-admin", async () => {
        const [{ count }] = await d.select({ count: sql<number>`count(*)` }).from(users);
        const role = Number(count) === 0 ? "admin" : "user";
        const [inserted] = await d.insert(users).values({
          openId: `usr_${nanoid(18)}`,
          name: input.name,
          email: input.email,
          username: input.username,
          ...(phone ? { phone } : {}),
          passwordHash: hashPassword(input.password),
          recoveryCodeHash: hashRecoveryCode(recoveryCode),
          role,
          lastSeenAt: new Date(),
          lastSignedIn: new Date(),
        });
        return Number(inserted.insertId);
      });
      const token = await createSession(userId);
      setSessionCookie(ctx.res, token);
      await clearAttempts(clientKey(ctx.req, input.email));

      const [created] = await d.select(accountFields).from(users).where(eq(users.id, userId)).limit(1);
      return { user: account(created), recoveryCode, token };
    }),

  login: publicProcedure
    .input(z.object({ email: emailSchema, password: z.string().min(1).max(128) }))
    .mutation(async ({ input, ctx }) => {
      const limit = await registerAttempt(clientKey(ctx.req, input.email));
      if (!limit.allowed) fail(`Muitas tentativas. Tente novamente em ${limit.retryAfterSec}s.`, "FORBIDDEN");
      const d = await getDb();
      if (!d) fail("Banco de dados indisponível");
      const [user] = await d
        .select({ ...accountFields, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);
      if (!user || !verifyPassword(input.password, user.passwordHash)) {
        fail("E-mail ou senha incorretos", "UNAUTHORIZED");
      }
      const token = await createSession(user.id);
      setSessionCookie(ctx.res, token);
      await d.update(users).set({ lastSeenAt: new Date(), lastSignedIn: new Date() }).where(eq(users.id, user.id));
      await clearAttempts(clientKey(ctx.req, input.email));
      return { user: account({ ...user, lastSeenAt: new Date() }), token };
    }),

  logout: publicProcedure.mutation(async ({ ctx }) => {
    const token = getRequestToken(ctx.req);
    if (token) await revokeSession(token);
    clearSessionCookie(ctx.res);
    return { success: true } as const;
  }),

  updateProfile: protectedProcedure
    .input(
      z.object({
        name: z.string().trim().min(2).max(80).optional(),
        username: usernameSchema.optional(),
        bio: z.string().trim().max(160).nullable().optional(),
        avatarUrl: z.string().trim().max(500).nullable().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const d = await getDb();
      if (!d) fail("Banco de dados indisponível");
      if (input.username && input.username !== ctx.user.username) {
        const existing = await d
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, input.username))
          .limit(1);
        if (existing[0]) fail("Este nome de usuário já está em uso", "CONFLICT");
      }
      if (input.avatarUrl && !input.avatarUrl.startsWith(`https://${process.env.APP_DOMAIN}/`)) {
        fail("Endereço de foto inválido");
      }
      await d
        .update(users)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.username !== undefined ? { username: input.username } : {}),
          ...(input.bio !== undefined ? { bio: input.bio } : {}),
          ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
        })
        .where(eq(users.id, ctx.user.id));
      const [updated] = await d.select(accountFields).from(users).where(eq(users.id, ctx.user.id)).limit(1);
      return account(updated);
    }),

  changePassword: protectedProcedure
    .input(z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(128) }))
    .mutation(async ({ input, ctx }) => {
      if (!verifyPassword(input.currentPassword, ctx.user.passwordHash)) fail("Senha atual incorreta", "FORBIDDEN");
      const problem = passwordProblem(input.newPassword);
      if (problem) fail(problem);
      const d = await getDb();
      if (!d) fail("Banco de dados indisponível");
      await d.update(users).set({ passwordHash: hashPassword(input.newPassword) }).where(eq(users.id, ctx.user.id));
      await revokeAllSessions(ctx.user.id, getRequestToken(ctx.req));
      return { ok: true as const };
    }),

  recover: publicProcedure
    .input(z.object({ email: emailSchema, recoveryCode: z.string().min(4), newPassword: z.string().min(8).max(128) }))
    .mutation(async ({ input, ctx }) => {
      const limit = await registerAttempt(`recover:${clientKey(ctx.req, input.email)}`);
      if (!limit.allowed) fail(`Muitas tentativas. Tente novamente em ${limit.retryAfterSec}s.`, "FORBIDDEN");
      const problem = passwordProblem(input.newPassword);
      if (problem) fail(problem);
      const d = await getDb();
      if (!d) fail("Banco de dados indisponível");
      const [user] = await d
        .select({ id: users.id, recoveryCodeHash: users.recoveryCodeHash })
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);
      if (!user || !user.recoveryCodeHash || user.recoveryCodeHash !== hashRecoveryCode(input.recoveryCode)) {
        fail("E-mail ou código de recuperação inválidos", "UNAUTHORIZED");
      }
      const newCode = generateRecoveryCode();
      await d
        .update(users)
        .set({ passwordHash: hashPassword(input.newPassword), recoveryCodeHash: hashRecoveryCode(newCode) })
        .where(eq(users.id, user.id));
      await revokeAllSessions(user.id);
      await clearAttempts(`recover:${clientKey(ctx.req, input.email)}`);
      return { recoveryCode: newCode };
    }),

  presignAvatar: protectedProcedure
    .input(z.object({ fileName: z.string().max(200), mimeType: z.string().max(120), size: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      if (!input.mimeType.startsWith("image/")) fail("Envie uma imagem");
      if (input.size > MAX_AVATAR_BYTES) fail("A foto pode ter até 4 MB");
      const key = avatarKey(ctx.user.id, input.fileName, input.mimeType);
      const upload = await presignUpload(key, input.mimeType, MAX_AVATAR_BYTES);
      return { uploadUrl: upload.url, uploadFields: upload.fields, publicUrl: publicAvatarUrl(key) };
    }),
});

const chatRouter = router({
  callActive: protectedProcedure.query(({ ctx }) => getActiveCall(ctx.user.id)),

  callStart: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), mode: z.enum(["audio", "video"]) }))
    .mutation(({ input, ctx }) => startCall(ctx.user.id, input.conversationId, input.mode)),

  callState: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32), afterSignalId: z.number().int().nonnegative().default(0) }))
    .query(({ input, ctx }) => getCallState(ctx.user.id, input.callId, input.afterSignalId)),

  callAccept: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32) }))
    .mutation(({ input, ctx }) => acceptCall(ctx.user.id, input.callId)),

  callPing: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32) }))
    .mutation(({ input, ctx }) => touchCall(ctx.user.id, input.callId)),

  callFinish: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32), status: z.enum(["declined", "ended"]) }))
    .mutation(({ input, ctx }) => finishCall(ctx.user.id, input.callId, input.status)),

  callSignal: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32), kind: z.enum(["offer", "answer", "ice"]), payload: z.unknown() }))
    .mutation(({ input, ctx }) => addCallSignal(ctx.user.id, input.callId, input.kind, input.payload)),

  groupCallActive: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => getActiveGroupCall(ctx.user.id, input.conversationId)),

  groupCallStart: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), mode: z.enum(["audio", "video"]) }))
    .mutation(({ input, ctx }) => startGroupCall(ctx.user.id, input.conversationId, input.mode)),

  groupCallJoin: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => joinGroupCall(ctx.user.id, input.conversationId)),

  groupCallEnd: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32) }))
    .mutation(({ input, ctx }) => endGroupCall(ctx.user.id, input.callId)),

  conversations: protectedProcedure.query(({ ctx }) => listConversations(ctx.user.id)),

  unreadTotal: protectedProcedure.query(({ ctx }) => totalUnread(ctx.user.id)),

  header: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => getConversationHeader(input.conversationId, ctx.user.id)),

  messages: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        beforeId: z.number().int().positive().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      })
    )
    .query(({ input, ctx }) =>
      getMessages(input.conversationId, ctx.user.id, { beforeId: input.beforeId, limit: input.limit })
    ),

  members: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => getMembers(input.conversationId, ctx.user.id)),

  typing: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => getTyping(input.conversationId, ctx.user.id)),

  ping: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => {
      markTyping(input.conversationId, ctx.user.id);
      return { ok: true as const };
    }),

  send: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        body: z.string().max(4000).optional().nullable(),
        kind: z.enum(["text", "image", "video", "file", "audio"]).optional(),
        attachmentKey: z.string().max(512).optional().nullable(),
        attachmentName: z.string().max(255).optional().nullable(),
        attachmentMime: z.string().max(128).optional().nullable(),
        attachmentSize: z.number().int().nonnegative().optional().nullable(),
        durationSec: z.number().int().nonnegative().max(3600).optional().nullable(),
        replyToId: z.number().int().positive().optional().nullable(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const result = await sendMessage(ctx.user.id, input);
      clearTyping(input.conversationId, ctx.user.id);
      return result;
    }),

  markRead: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => markRead(input.conversationId, ctx.user.id)),

  react: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive(), emoji: z.string().min(1).max(8) }))
    .mutation(({ input, ctx }) => toggleReaction(input.messageId, ctx.user.id, input.emoji)),

  pin: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive(), pinned: z.boolean() }))
    .mutation(({ input, ctx }) => setPinned(input.messageId, ctx.user.id, input.pinned)),

  edit: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive(), body: z.string().max(4000) }))
    .mutation(({ input, ctx }) => editMessage(input.messageId, ctx.user.id, input.body)),

  remove: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => deleteMessage(input.messageId, ctx.user.id)),

  forward: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive(), targetConversationIds: z.array(z.number().int().positive()).min(1).max(10) }))
    .mutation(({ input, ctx }) => forwardMessage(input.messageId, ctx.user.id, input.targetConversationIds)),

  startDirect: protectedProcedure
    .input(z.object({ peerId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => startDirect(ctx.user.id, input.peerId)),

  createGroup: protectedProcedure
    .input(
      z.object({
        title: z.string().trim().min(2).max(120),
        description: z.string().max(500).optional().nullable(),
        memberIds: z.array(z.number().int().positive()).max(200).optional(),
      })
    )
    .mutation(({ input, ctx }) => createGroup(ctx.user.id, input)),

  createChannel: protectedProcedure
    .input(
      z.object({
        title: z.string().trim().min(2).max(120),
        description: z.string().max(500).optional().nullable(),
        memberIds: z.array(z.number().int().positive()).max(200).optional(),
      })
    )
    .mutation(({ input, ctx }) => createChannel(ctx.user.id, input)),

  join: protectedProcedure
    .input(z.object({ code: z.string().min(4).max(32) }))
    .mutation(({ input, ctx }) => joinByInvite(ctx.user.id, input.code)),

  invitePreview: protectedProcedure
    .input(z.object({ code: z.string().min(4).max(32) }))
    .query(({ input }) => invitePreview(input.code)),

  addMembers: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), memberIds: z.array(z.number().int().positive()).min(1).max(200) }))
    .mutation(({ input, ctx }) => addMembers(input.conversationId, ctx.user.id, input.memberIds)),

  removeMember: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), userId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => removeMember(input.conversationId, ctx.user.id, input.userId)),

  setMemberRole: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        userId: z.number().int().positive(),
        role: z.enum(["admin", "member"]),
      })
    )
    .mutation(({ input, ctx }) => setMemberRole(input.conversationId, ctx.user.id, input.userId, input.role)),

  leave: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => leaveConversation(input.conversationId, ctx.user.id)),

  update: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        title: z.string().trim().min(2).max(120).optional(),
        description: z.string().max(500).nullable().optional(),
      })
    )
    .mutation(({ input, ctx }) => updateConversation(input.conversationId, ctx.user.id, input)),

  setFlags: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        archived: z.boolean().optional(),
        muted: z.boolean().optional(),
      })
    )
    .mutation(({ input, ctx }) => setConversationFlags(input.conversationId, ctx.user.id, input)),

  searchUsers: protectedProcedure
    .input(z.object({ query: z.string().max(80).optional() }))
    .query(({ input, ctx }) => searchUsers(ctx.user.id, input.query ?? "")),

  notifications: protectedProcedure.query(({ ctx }) => listNotifications(ctx.user.id)),

  markNotificationsRead: protectedProcedure.mutation(({ ctx }) => markNotificationsRead(ctx.user.id)),
});

const filesRouter = router({
  presign: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        fileName: z.string().min(1).max(200),
        mimeType: z.string().min(1).max(120),
        size: z.number().int().positive(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.size > MAX_ATTACHMENT_BYTES) fail("O arquivo pode ter até 25 MB");
      if (!isAllowedMime(input.mimeType)) fail("Tipo de arquivo não suportado");
      const membership = await getMembers(input.conversationId, ctx.user.id);
      if (!membership) fail("Você não participa desta conversa", "FORBIDDEN");
      const key = chatAttachmentKey(input.conversationId, input.fileName, input.mimeType);
      const upload = await presignUpload(key, input.mimeType, MAX_ATTACHMENT_BYTES);
      return { key, uploadUrl: upload.url, uploadFields: upload.fields };
    }),
});

const assistantRouter = router({
  summarize: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => summarizeConversation(input.conversationId, ctx.user.id)),

  suggest: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => suggestReplies(input.conversationId, ctx.user.id)),
});

const adminRouter = router({
  metrics: adminProcedure.query(() => adminMetrics()),
  users: adminProcedure.query(() => adminListUsers()),
  setRole: adminProcedure
    .input(z.object({ userId: z.number().int().positive(), role: z.enum(["admin", "user"]) }))
    .mutation(({ input, ctx }) => adminSetRole(ctx.user!.id, input.userId, input.role)),
  channels: adminProcedure.query(() => adminListChannels()),
  seedDemo: adminProcedure.mutation(({ ctx }) => seedDemoData(ctx.user!.id)),
});

export const appRouter = router({
  system: systemRouter,
  auth: authRouter,
  chat: chatRouter,
  files: filesRouter,
  assistant: assistantRouter,
  admin: adminRouter,
});

export type AppRouter = typeof appRouter;
