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
});
