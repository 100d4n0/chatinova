import { describe, expect, it } from "vitest";
import { appRouter } from "../routers";
import type { TrpcContext } from "../_core/context";

function callerAs(role: "user" | "admin" | null) {
  const context = {
    req: { headers: {} },
    res: {},
    user: role ? { id: 42, role } : null,
  } as unknown as TrpcContext;
  return appRouter.createCaller(context);
}

describe("admin settings access control", () => {
  it("denies anonymous and regular users before reading settings", async () => {
    await expect(callerAs(null).admin.settings()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(callerAs("user").admin.settings()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("denies regular users before changing configuration", async () => {
    await expect(callerAs("user").admin.updateSettings({
      mobileApiUrl: "https://chat.example.test/api/trpc",
    })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("denies regular users access to session controls, moderation and service diagnostics", async () => {
    const caller = callerAs("user");
    await expect(caller.admin.userSessions({ userId: 99 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.revokeUserSessions({ userId: 99 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.setSuspension({ userId: 99, hours: 24, reason: "teste" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.testStoryStorage()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.testSms({ phone: "+5511999999999", confirmed: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
