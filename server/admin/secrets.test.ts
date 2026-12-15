import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./secrets";

describe("encrypted admin secrets", () => {
  it("encrypts with a fresh nonce and decrypts only with the same master secret", () => {
    const plaintext = "test-only-sms-api-key";
    const master = "unit-test-master-secret";
    const first = encryptSecret(plaintext, master);
    const second = encryptSecret(plaintext, master);
    expect(first).not.toBe(second);
    expect(first).not.toContain(plaintext);
    expect(first.split(".")).toHaveLength(4);
    expect(decryptSecret(first, master)).toBe(plaintext);
  });

  it("fails closed when the ciphertext or master secret is changed", () => {
    const encoded = encryptSecret("test-only-sms-api-key", "unit-test-master-secret");
    const parts = encoded.split(".");
    parts[3] = `${parts[3]}AA`;
    expect(() => decryptSecret(parts.join("."), "unit-test-master-secret")).toThrow(/não foi possível decifrar/i);
    expect(() => decryptSecret(encoded, "a-different-master-secret")).toThrow(/não foi possível decifrar/i);
  });

  it("rejects empty plaintext and missing server encryption material", () => {
    expect(() => encryptSecret("", "unit-test-master-secret")).toThrow(/chave de API válida/i);
    expect(() => encryptSecret("test-only-key", "")).toThrow(/chave de criptografia vazia/i);
  });
});
