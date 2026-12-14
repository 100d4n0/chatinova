import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { getUserFromRequest, type SessionUser } from "../auth/session";
import { touchPresence } from "../chat/presence";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: SessionUser | null;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: SessionUser | null = null;

  try {
    user = await getUserFromRequest(opts.req);
  } catch (error) {
    // Authentication is optional for public procedures.
    user = null;
  }

  if (user) await touchPresence(user.id);

  return {
    req: opts.req,
    res: opts.res,
    user,
  };
}
