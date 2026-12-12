import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "@shared/const";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;

/**
 * Domain services throw plain Errors with user-facing Portuguese messages.
 * Surface those as 400s, but never leak SQL/internal details to the client.
 */
const mapErrors = t.middleware(async opts => {
  const result = await opts.next();
  if (result.ok) return result;

  const error = result.error;
  if (error.code !== "INTERNAL_SERVER_ERROR") throw error;

  const cause = (error as { cause?: unknown }).cause;
  const message = cause instanceof Error ? cause.message : error.message;
  if (!message || /failed query|database|banco de dados indisponível/i.test(message)) {
    console.error("[API] internal error:", cause ?? error);
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Não foi possível concluir a operação. Tente novamente.",
    });
  }
  throw new TRPCError({ code: "BAD_REQUEST", message });
});

export const publicProcedure = t.procedure.use(mapErrors);

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = publicProcedure.use(requireUser);

export const adminProcedure = protectedProcedure.use(
  t.middleware(async opts => {
    const user = opts.ctx.user;
    if (!user || user.role !== "admin") {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }
    return opts.next({ ctx: { ...opts.ctx, user } });
  })
);
