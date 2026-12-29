import { describe, expect, it } from "vitest";
import { mysqlAffectedRows, otpRetryAfterSeconds, OTP_TTL_MS } from "./otp";

describe("OTP expiration", () => {
  it("keeps a challenge valid for five minutes", () => {
    const createdAt = new Date("2026-12-28T00:00:00.000Z");
    const expiresAt = new Date(createdAt.getTime() + OTP_TTL_MS);
    expect(otpRetryAfterSeconds(expiresAt, createdAt)).toBe(300);
  });

  it("never returns zero seconds while an active challenge remains", () => {
    const now = new Date("2026-12-28T00:04:59.500Z");
    const expiresAt = new Date("2026-12-28T00:05:00.000Z");
    expect(otpRetryAfterSeconds(expiresAt, now)).toBe(1);
  });
});

describe("MySQL update metadata", () => {
  it("reads affectedRows from the mysql2 result tuple", () => {
    expect(mysqlAffectedRows([{ affectedRows: 1 }, []])).toBe(1);
  });

  it("accepts direct driver metadata and safely rejects unknown shapes", () => {
    expect(mysqlAffectedRows({ affectedRows: 0 })).toBe(0);
    expect(mysqlAffectedRows({ rowsAffected: 2 })).toBe(2);
    expect(mysqlAffectedRows(null)).toBe(0);
  });
});
