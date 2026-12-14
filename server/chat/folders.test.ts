import { describe, expect, it } from "vitest";
import { FOLDER_NAME_MAX, normalizeFolderName } from "./folders";

describe("normalizeFolderName", () => {
  it("trims and collapses inner whitespace", () => {
    expect(normalizeFolderName("  Time   de   Produto ")).toBe("Time de Produto");
  });

  it("keeps accents and punctuation", () => {
    expect(normalizeFolderName("Clientes – SP")).toBe("Clientes – SP");
  });

  it("rejects an empty name", () => {
    expect(() => normalizeFolderName("   ")).toThrow("Dê um nome para a pasta");
  });

  it("rejects names above the limit", () => {
    expect(() => normalizeFolderName("a".repeat(FOLDER_NAME_MAX + 1))).toThrow(
      `O nome da pasta pode ter até ${FOLDER_NAME_MAX} caracteres`
    );
    expect(normalizeFolderName("a".repeat(FOLDER_NAME_MAX))).toHaveLength(
      FOLDER_NAME_MAX
    );
  });
});
