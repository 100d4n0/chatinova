import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({ getDb: vi.fn().mockResolvedValue(null) }));
vi.mock("./updates", () => ({ getUpdateStatus: vi.fn().mockRejectedValue(new Error("db unavailable")) }));

import { getAdminHealth, healthInternals } from "./health";

describe("admin health", () => {
  beforeEach(() => {
    for (const key of ["DATABASE_URL", "REDIS_URL", "S3_ENDPOINT", "S3_INTERNAL_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "SMS_GATEWAY_URL", "UPDATE_AGENT_URL", "UPDATE_AGENT_TOKEN", "BACKUP_DIR"]) delete process.env[key];
  });

  it("times out a pending operation", async () => {
    await expect(healthInternals.withTimeout(new Promise(() => undefined), 5)).rejects.toThrow("timeout");
  });

  it("does not expose raw errors as service messages", () => {
    expect(healthInternals.messageFor(new Error("DATABASE_URL=secret PASSWORD=secret"))).toBe("Falha ao consultar o serviço");
  });

  it("returns sanitized unavailable states when optional services are not configured", async () => {
    const health = await getAdminHealth();
    expect(health.services.map(service => service.state)).toEqual(["online", "unavailable", "unavailable", "unavailable", "unavailable", "unavailable"]);
    expect(health.updateAgent.state).toBe("unavailable");
    expect(health.lastBackup.available).toBe(false);
    expect(JSON.stringify(health)).not.toContain("SECRET");
  });
});
