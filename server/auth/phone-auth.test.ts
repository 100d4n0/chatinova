import { describe, expect, it } from "vitest";
import {
  isUnverifiedPhoneAccountCandidate,
  isVerifiedPhoneAccount,
  newPhoneAccountRole,
} from "./phone-auth";

const verifiedAt = new Date("2026-01-01T00:00:00.000Z");

describe("phone account verification rules", () => {
  it("allows only accounts with a non-empty phone and an existing verification timestamp", () => {
    expect(
      isVerifiedPhoneAccount({
        phone: "+5511999991234",
        phoneVerifiedAt: verifiedAt,
      })
    ).toBe(true);
    expect(
      isVerifiedPhoneAccount({ phone: "+5511999991234", phoneVerifiedAt: null })
    ).toBe(false);
    expect(
      isVerifiedPhoneAccount({ phone: null, phoneVerifiedAt: verifiedAt })
    ).toBe(false);
    expect(
      isVerifiedPhoneAccount({ phone: "   ", phoneVerifiedAt: verifiedAt })
    ).toBe(false);
  });

  it("marks null verification, null phone, or blank phone as a signup blocker candidate", () => {
    expect(
      isUnverifiedPhoneAccountCandidate({
        phone: "+5511999991234",
        phoneVerifiedAt: null,
      })
    ).toBe(true);
    expect(
      isUnverifiedPhoneAccountCandidate({
        phone: null,
        phoneVerifiedAt: verifiedAt,
      })
    ).toBe(true);
    expect(
      isUnverifiedPhoneAccountCandidate({
        phone: "",
        phoneVerifiedAt: verifiedAt,
      })
    ).toBe(true);
    expect(
      isUnverifiedPhoneAccountCandidate({
        phone: "  ",
        phoneVerifiedAt: verifiedAt,
      })
    ).toBe(true);
    expect(
      isUnverifiedPhoneAccountCandidate({
        phone: "+5511999991234",
        phoneVerifiedAt: verifiedAt,
      })
    ).toBe(false);
    expect(isUnverifiedPhoneAccountCandidate(undefined)).toBe(false);
  });
});

describe("new account administrator role", () => {
  it("preserves first-account administrator behavior", () => {
    expect(
      newPhoneAccountRole({
        totalUsers: 0,
        administratorCount: 0,
        isBootstrapPhone: false,
      })
    ).toBe("admin");
  });

  it("promotes the configured bootstrap phone if no admin exists, even with existing accounts", () => {
    expect(
      newPhoneAccountRole({
        totalUsers: 3,
        administratorCount: 0,
        isBootstrapPhone: true,
      })
    ).toBe("admin");
  });

  it("does not promote a bootstrap phone when an administrator already exists", () => {
    expect(
      newPhoneAccountRole({
        totalUsers: 3,
        administratorCount: 1,
        isBootstrapPhone: true,
      })
    ).toBe("user");
  });

  it("keeps ordinary later signups as users", () => {
    expect(
      newPhoneAccountRole({
        totalUsers: 3,
        administratorCount: 0,
        isBootstrapPhone: false,
      })
    ).toBe("user");
  });
});
