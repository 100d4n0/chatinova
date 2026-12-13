import { TRPCError } from "@trpc/server";

export function fail(
  message: string,
  code:
    | "BAD_REQUEST"
    | "CONFLICT"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "UNAUTHORIZED"
    | "INTERNAL_SERVER_ERROR" = "BAD_REQUEST"
): never {
  throw new TRPCError({ code, message });
}
