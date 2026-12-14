import { describe, expect, it } from "vitest";
import {
  generateRecoveryCode,
  hashPassword,
  hashRecoveryCode,
  normalizeRecoveryCode,
  passwordProblem,
  sha256,
  verifyPassword,
} from "../auth/password";
import { registerAttempt, clearAttempts } from "../auth/rate-limit";
import { isPhoneColumnMissing, normalizePhone, normalizePhoneSearch, normalizeUsernameSearch } from "../auth/phone";
import { canManageConversation, canModerateMessages, canPost, directKeyFor } from "./permissions";
import { messagePreview, searchUsers } from "./service";

describe("password", () => {
  it("hashes and verifies without storing the plain text", async () => {
    const hash = await hashPassword("Nexo12345");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash).not.toContain("Nexo12345");
    await expect(verifyPassword("Nexo12345", hash)).resolves.toBe(true);
    await expect(verifyPassword("errada", hash)).resolves.toBe(false);
  });

  it("rejects malformed stored hashes", async () => {
    await expect(verifyPassword("x", "plain-text")).resolves.toBe(false);
    await expect(verifyPassword("x", "")).resolves.toBe(false);
  });

  it("enforces the password policy", () => {
    expect(passwordProblem("curta")).toMatch(/8 caracteres/);
    expect(passwordProblem("somenteletras")).toMatch(/letra e um número/);
    expect(passwordProblem("Nexo12345")).toBeNull();
  });
});

describe("recovery code", () => {
  it("normalizes separators and case", () => {
    expect(normalizeRecoveryCode("ab12-cd34-ef56")).toBe("AB12CD34EF56");
    expect(hashRecoveryCode("ab12-cd34-ef56")).toBe(hashRecoveryCode("AB12 CD34 EF56"));
  });

  it("generates a readable unique code", () => {
    const code = generateRecoveryCode();
    expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(generateRecoveryCode()).not.toBe(code);
  });
});

describe("session tokens", () => {
  it("hashes tokens deterministically without collisions in practice", () => {
    expect(sha256("token")).toBe(sha256("token"));
    expect(sha256("token")).not.toBe(sha256("token2"));
  });
});

describe("conversation permissions", () => {
  it("lets only admins publish in channels", () => {
    expect(canPost("channel", "member")).toBe(false);
    expect(canPost("channel", "admin")).toBe(true);
    expect(canPost("channel", "owner")).toBe(true);
  });

  it("lets every member post in groups and direct chats", () => {
    expect(canPost("group", "member")).toBe(true);
    expect(canPost("direct", "member")).toBe(true);
  });

  it("restricts moderation to group and channel admins", () => {
    expect(canModerateMessages("group", "member")).toBe(false);
    expect(canModerateMessages("group", "admin")).toBe(true);
    expect(canModerateMessages("direct", "owner")).toBe(false);
    expect(canManageConversation("member")).toBe(false);
    expect(canManageConversation("owner")).toBe(true);
  });
});

describe("direct conversations", () => {
  it("builds the same key regardless of who starts", () => {
    expect(directKeyFor(7, 3)).toBe("3:7");
    expect(directKeyFor(3, 7)).toBe(directKeyFor(7, 3));
  });
});

describe("message previews", () => {
  it("describes attachments and deleted messages", () => {
    expect(messagePreview({ kind: "image", body: null, attachmentName: null, deletedAt: null })).toBe("Foto");
    expect(messagePreview({ kind: "audio", body: null, attachmentName: null, deletedAt: null })).toBe("Mensagem de áudio");
    expect(
      messagePreview({ kind: "file", body: null, attachmentName: "relatorio.pdf", deletedAt: null })
    ).toBe("Arquivo: relatorio.pdf");
    expect(messagePreview({ kind: "text", body: "oi", attachmentName: null, deletedAt: new Date() })).toBe(
      "Mensagem apagada"
    );
  });
});

describe("user discovery privacy", () => {
  it("returns no users for an empty query without requiring database access", async () => {
    await expect(searchUsers(1, "   ")).resolves.toEqual([]);
  });

  it("normalizes phone numbers and rejects incomplete or overlong values", () => {
    expect(normalizePhone("+55 (11) 99999-1234")).toBe("+5511999991234");
    expect(normalizePhoneSearch("+55 (11) 99999-1234")).toBe("5511999991234");
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("1234567890123456")).toBeNull();
  });

  it("accepts only a username-shaped search term", () => {
    expect(normalizeUsernameSearch("@Breno.suporte")).toBe("breno.suporte");
    expect(normalizeUsernameSearch("@+5511999991234")).toBe("+5511999991234");
    expect(normalizeUsernameSearch("@+551199")).toBeNull();
    expect(normalizeUsernameSearch("%%%" )).toBeNull();
    expect(normalizeUsernameSearch("ab")).toBeNull();
  });

  it("recognizes an unapplied phone column migration", () => {
    expect(isPhoneColumnMissing({ code: "ER_BAD_FIELD_ERROR", message: "Unknown column 'users.phone' in where clause" })).toBe(true);
    expect(isPhoneColumnMissing({ code: "ER_BAD_FIELD_ERROR", message: "Unknown column 'users.email'" })).toBe(false);
  });
});

describe("login rate limit", () => {
  it("blocks after too many attempts and resets on success", async () => {
    const key = `test-${Date.now()}`;
    for (let i = 0; i < 8; i++) {
      expect((await registerAttempt(key)).allowed).toBe(true);
    }
    const blocked = await registerAttempt(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    await clearAttempts(key);
    expect((await registerAttempt(key)).allowed).toBe(true);
    await clearAttempts(key);
  });
});
