import { and, eq, isNull, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { users } from "../../drizzle/schema";
import { getDb, withMySqlAdvisoryLock } from "../db";
import { formatLastSeen, isOnline } from "../chat/presence";
import { exportAccountData } from "../chat/data-export";
import {
  avatarKey,
  MAX_AVATAR_BYTES,
  presignUpload,
  publicAvatarUrl,
} from "../chat/storage";
import {
  clearSessionCookie,
  createSession,
  getRequestToken,
  revokeAllSessions,
  revokeSession,
  setSessionCookie,
} from "./session";
import { consume, registerAttempt } from "./rate-limit";
import { normalizePhone } from "./phone";
import { issueOtp, OtpAlreadyActiveError, verifyOtp as verifyOtpCode } from "./otp";
import { SmsGatewayOperationalError } from "./sms-gateway";
import { resolveLoginDisplayName } from "./display-name";
import {
  isVerifiedPhoneAccount,
  isUnverifiedPhoneAccountCandidate,
  newPhoneAccountRole,
} from "./phone-auth";
import { fail } from "../_core/errors";
import { getAppOrigin } from "../_core/appOrigin";
import { normalizeClientPlatform, recordOperationMetric } from "../admin/operation-metrics";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { AccountSuspendedError } from "./session";
import type { User } from "../../drizzle/schema";

type AccountFields = Pick<
  User,
  | "id"
  | "name"
  | "username"
  | "phone"
  | "phoneVerifiedAt"
  | "avatarUrl"
  | "bio"
  | "hidePhoneFromNonContacts"
  | "role"
  | "lastSeenAt"
  | "createdAt"
>;

const accountFields = {
  id: users.id,
  name: users.name,
  username: users.username,
  phone: users.phone,
  phoneVerifiedAt: users.phoneVerifiedAt,
  avatarUrl: users.avatarUrl,
  bio: users.bio,
  hidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
  role: users.role,
  lastSeenAt: users.lastSeenAt,
  createdAt: users.createdAt,
};

function account(user: AccountFields) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    phone: user.phone,
    phoneVerifiedAt: user.phoneVerifiedAt,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    hidePhoneFromNonContacts: user.hidePhoneFromNonContacts,
    role: user.role,
    online: isOnline(user.lastSeenAt),
    lastSeenLabel: formatLastSeen(user.lastSeenAt),
    createdAt: user.createdAt,
  };
}

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "O nome de usuário precisa ter pelo menos 3 caracteres")
  .max(24, "O nome de usuário pode ter até 24 caracteres")
  .refine(
    value => /^[a-z0-9._]+$/.test(value) || normalizePhone(value) === value,
    "Use letras, números, ponto, sublinhado ou seu telefone E.164"
  );

export const authRouter = router({
  me: publicProcedure.query(opts =>
    opts.ctx.user ? account(opts.ctx.user) : null
  ),
  requestOtp: publicProcedure
    .input(z.object({ phone: z.string().trim().min(1).max(32) }))
    .mutation(async ({ input, ctx }) => {
      const platform = normalizeClientPlatform(ctx.req.headers["x-client-platform"]);
      const phone = normalizePhone(input.phone);
      if (!phone) fail("Informe um telefone válido em formato E.164");
      const ip =
        ctx.req.ip ||
        (typeof ctx.req.headers["x-forwarded-for"] === "string"
          ? ctx.req.headers["x-forwarded-for"].split(",")[0].trim()
          : "unknown");
      const [ipLimit, phoneLimit] = await Promise.all([
        registerAttempt(`phone-otp:request:ip:${ip}`),
        registerAttempt(`phone-otp:request:phone:${phone}`),
      ]);
      if (!ipLimit.allowed || !phoneLimit.allowed) {
        await recordOperationMetric({ operation: "otp.request", platform, outcome: "rate_limited", reason: "rate_limit" });
        fail(
          `Muitas solicitações. Tente novamente em ${Math.max(ipLimit.retryAfterSec, phoneLimit.retryAfterSec)}s.`,
          "FORBIDDEN"
        );
      }
      const database = await getDb();
      if (database) {
        const [account] = await database.select({ suspendedUntil: users.suspendedUntil }).from(users).where(eq(users.phone, phone)).limit(1);
        if (account?.suspendedUntil && account.suspendedUntil.getTime() > Date.now()) {
          await recordOperationMetric({ operation: "otp.request", platform, outcome: "failure", reason: "suspended" });
          fail("Esta conta está temporariamente suspensa.", "FORBIDDEN");
        }
      }
      try {
        const result = await issueOtp(phone);
        await recordOperationMetric({ operation: "otp.request", platform, outcome: "success", reason: "accepted" });
        return result;
      } catch (error) {
        await recordOperationMetric({ operation: "otp.request", platform, outcome: "failure", reason: error instanceof OtpAlreadyActiveError ? "rate_limit" : error instanceof SmsGatewayOperationalError ? "gateway" : "internal" });
        console.error("[AuthOTP] OTP request failed (operational error).");
        fail(
          error instanceof OtpAlreadyActiveError || error instanceof SmsGatewayOperationalError
            ? error.message
            : "Não foi possível solicitar o código OTP; verifique a configuração operacional do servidor.",
          error instanceof OtpAlreadyActiveError ? "FORBIDDEN" : "INTERNAL_SERVER_ERROR"
        );
      }
    }),
  verifyOtp: publicProcedure
    .input(
      z.object({
        phone: z.string().trim().min(1).max(32),
        code: z
          .string()
          .trim()
          .regex(/^\d{6}$/),
        name: z.string().trim().min(2).max(80).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const platform = normalizeClientPlatform(ctx.req.headers["x-client-platform"]);
      const phone = normalizePhone(input.phone);
      if (!phone) fail("Informe um telefone válido em formato E.164");
      const ip =
        ctx.req.ip ||
        (typeof ctx.req.headers["x-forwarded-for"] === "string"
          ? ctx.req.headers["x-forwarded-for"].split(",")[0].trim()
          : "unknown");
      const [ipLimit, phoneLimit] = await Promise.all([
        registerAttempt(`phone-otp:verify:ip:${ip}`),
        registerAttempt(`phone-otp:verify:phone:${phone}`),
      ]);
      if (!ipLimit.allowed || !phoneLimit.allowed) {
        await recordOperationMetric({ operation: "otp.verify", platform, outcome: "rate_limited", reason: "rate_limit" });
        fail(
          `Muitas tentativas. Tente novamente em ${Math.max(ipLimit.retryAfterSec, phoneLimit.retryAfterSec)}s.`,
          "FORBIDDEN"
        );
      }
      if (!(await verifyOtpCode(phone, input.code))) {
        await recordOperationMetric({ operation: "otp.verify", platform, outcome: "failure", reason: "invalid" });
        fail("Código inválido ou expirado", "UNAUTHORIZED");
      }
      const d = await getDb();
      if (!d) fail("Banco de dados indisponível", "INTERNAL_SERVER_ERROR");
      const requestedName = input.name?.trim() || undefined;
      const identity = await withMySqlAdvisoryLock(
        "chatinova:first-admin",
        async () => {
          const [found] = await d
            .select({
              id: users.id,
              name: users.name,
              username: users.username,
              phone: users.phone,
              phoneVerifiedAt: users.phoneVerifiedAt,
              suspendedUntil: users.suspendedUntil,
            })
            .from(users)
            .where(eq(users.phone, phone))
            .limit(1);
          if (found) {
            if (found.suspendedUntil && found.suspendedUntil.getTime() > Date.now()) {
              await recordOperationMetric({ operation: "otp.verify", platform, outcome: "failure", reason: "suspended" });
              fail(`Esta conta está suspensa até ${found.suspendedUntil.toLocaleString("pt-BR")}.`, "FORBIDDEN");
            }
            if (!isVerifiedPhoneAccount(found))
              fail(
                "Esta conta ainda não tem telefone verificado. Entre em contato com o suporte para regularizar o acesso.",
                "FORBIDDEN"
              );
            const display = resolveLoginDisplayName({
              currentName: found.name,
              username: found.username,
              phone,
              requestedName,
            });
            await d
              .update(users)
              .set({
                name: display.name,
                loginMethod: "phone",
                lastSeenAt: new Date(),
                lastSignedIn: new Date(),
              })
              .where(eq(users.id, found.id));
            // An operator can nominate the first administrator by phone so a
            // fresh install is not left without anyone able to open /admin.
            const bootstrapPhone = normalizePhone(
              process.env.BOOTSTRAP_ADMIN_PHONE ?? ""
            );
            if (bootstrapPhone && bootstrapPhone === phone) {
              const [{ count: admins }] = await d
                .select({ count: sql<number>`count(*)` })
                .from(users)
                .where(eq(users.role, "admin"));
              if (Number(admins) === 0)
                await d
                  .update(users)
                  .set({ role: "admin" })
                  .where(eq(users.id, found.id));
            }
            return { userId: found.id, needsName: display.needsName };
          }
          const [legacyCandidate] = await d
            .select({
              phone: users.phone,
              phoneVerifiedAt: users.phoneVerifiedAt,
            })
            .from(users)
            .where(
              and(
                sql`COALESCE(${users.loginMethod}, '') <> 'bot'`,
                or(
                  isNull(users.phoneVerifiedAt),
                  isNull(users.phone),
                  eq(users.phone, ""),
                  sql`TRIM(${users.phone}) = ''`
                )
              )
            )
            .limit(1);
          if (isUnverifiedPhoneAccountCandidate(legacyCandidate))
            fail(
              "O cadastro está temporariamente bloqueado enquanto houver contas sem telefone verificado. Tente novamente após a limpeza das contas pendentes.",
              "FORBIDDEN"
            );
          const handle = `u${nanoid(18)
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "x")}`;
          const display = resolveLoginDisplayName({
            currentName: null,
            username: handle,
            phone,
            requestedName,
          });
          const [{ count }] = await d
            .select({ count: sql<number>`count(*)` })
            .from(users);
          const bootstrapPhone = normalizePhone(
            process.env.BOOTSTRAP_ADMIN_PHONE ?? ""
          );
          const isBootstrapPhone = Boolean(
            bootstrapPhone && bootstrapPhone === phone
          );
          let adminCount = 0;
          if (isBootstrapPhone && Number(count) > 0) {
            const [{ count: admins }] = await d
              .select({ count: sql<number>`count(*)` })
              .from(users)
              .where(eq(users.role, "admin"));
            adminCount = Number(admins);
          }
          const [created] = await d.insert(users).values({
            openId: `usr_${nanoid(18)}`,
            username: handle,
            name: display.name,
            phone,
            phoneVerifiedAt: new Date(),
            loginMethod: "phone",
            role: newPhoneAccountRole({
              totalUsers: Number(count),
              administratorCount: adminCount,
              isBootstrapPhone,
            }),
            lastSeenAt: new Date(),
            lastSignedIn: new Date(),
          });
          return {
            userId: Number(created.insertId),
            needsName: display.needsName,
          };
        }
      );
      let token: string;
      try {
        token = await createSession(identity.userId);
      } catch (error) {
        await recordOperationMetric({ operation: "otp.verify", platform, outcome: "failure", reason: error instanceof AccountSuspendedError ? "suspended" : "internal" });
        if (error instanceof AccountSuspendedError) fail(error.message, "FORBIDDEN");
        throw error;
      }
      setSessionCookie(ctx.res, token);
      await recordOperationMetric({ operation: "otp.verify", platform, outcome: "success", reason: "accepted" });
      return { token, needsName: identity.needsName };
    }),
  updateProfile: protectedProcedure
    .input(
      z.object({
        name: z.string().trim().min(2).max(80).optional(),
        username: usernameSchema.optional(),
        bio: z.string().trim().max(160).nullable().optional(),
        avatarUrl: z.string().trim().max(500).nullable().optional(),
        hidePhoneFromNonContacts: z.boolean().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const d = await getDb();
      if (!d) fail("Banco de dados indisponível", "INTERNAL_SERVER_ERROR");
      if (input.username?.startsWith("+") && input.username !== ctx.user.phone)
        fail("Como @telefone, use apenas seu próprio telefone verificado");
      if (input.username && input.username !== ctx.user.username) {
        const [existing] = await d
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, input.username))
          .limit(1);
        if (existing) fail("Este nome de usuário já está em uso", "CONFLICT");
      }
      if (input.avatarUrl) {
        let avatarOrigin: string;
        try {
          avatarOrigin = new URL(input.avatarUrl).origin;
        } catch {
          fail("Endereço de foto inválido");
        }
        if (avatarOrigin !== getAppOrigin()) fail("Endereço de foto inválido");
      }
      await d
        .update(users)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.username !== undefined ? { username: input.username } : {}),
          ...(input.bio !== undefined ? { bio: input.bio } : {}),
          ...(input.avatarUrl !== undefined
            ? { avatarUrl: input.avatarUrl }
            : {}),
          ...(input.hidePhoneFromNonContacts !== undefined
            ? { hidePhoneFromNonContacts: input.hidePhoneFromNonContacts }
            : {}),
        })
        .where(eq(users.id, ctx.user.id));
      const [updated] = await d
        .select(accountFields)
        .from(users)
        .where(eq(users.id, ctx.user.id))
        .limit(1);
      return account(updated);
    }),
  exportData: protectedProcedure.mutation(async ({ ctx }) => {
    const limit = await registerAttempt(`data-export:user:${ctx.user.id}`);
    if (!limit.allowed)
      fail(
        `Muitas exportações. Tente novamente em ${limit.retryAfterSec}s.`,
        "FORBIDDEN"
      );
    ctx.res.setHeader("Cache-Control", "private, no-store, max-age=0");
    ctx.res.setHeader("Pragma", "no-cache");
    return exportAccountData(ctx.user.id);
  }),
  presignAvatar: protectedProcedure
    .input(
      z.object({
        fileName: z.string().max(200),
        mimeType: z.string().max(120),
        size: z.number().int().positive(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const limit = await consume(`auth:presign-avatar:${ctx.user.id}`, 10, 60_000);
      if (!limit.allowed)
        fail(`Muitos pedidos. Tente novamente em ${limit.retryAfterSec}s.`, "FORBIDDEN");
      if (!input.mimeType.startsWith("image/")) fail("Envie uma imagem");
      if (input.size > MAX_AVATAR_BYTES) fail("A foto pode ter até 4 MB");
      const key = avatarKey(ctx.user.id, input.fileName, input.mimeType);
      const upload = await presignUpload(key, input.mimeType, MAX_AVATAR_BYTES);
      return {
        uploadUrl: upload.url,
        uploadFields: upload.fields,
        publicUrl: publicAvatarUrl(key),
      };
    }),
  logout: publicProcedure.mutation(async ({ ctx }) => {
    const token = getRequestToken(ctx.req);
    if (token) await revokeSession(token);
    clearSessionCookie(ctx.res);
    return { success: true } as const;
  }),
  logoutOtherSessions: protectedProcedure.mutation(async ({ ctx }) => {
    const token = getRequestToken(ctx.req);
    if (!token) fail("Sessão atual não encontrada", "UNAUTHORIZED");
    await revokeAllSessions(ctx.user.id, token);
    return { success: true } as const;
  }),
});
