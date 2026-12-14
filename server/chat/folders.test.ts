import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  MAX_PERSONAL_FOLDER_NAME_LENGTH,
  normalizePersonalFolderName,
} from "./folders";

describe("personal folder names", () => {
  it("trims whitespace and preserves an ordinary name", () => {
    expect(normalizePersonalFolderName("  Trabalho  ")).toBe("Trabalho");
  });

  it("rejects empty and overlong names", () => {
    expect(() => normalizePersonalFolderName("   ")).toThrow("Informe um nome");
    expect(() =>
      normalizePersonalFolderName(
        "a".repeat(MAX_PERSONAL_FOLDER_NAME_LENGTH + 1)
      )
    ).toThrow("até 48 caracteres");
  });

  it("keeps folder names private and limits a conversation to one folder per owner", () => {
    const migration = readFileSync("db/0019_personal_chat_folders.sql", "utf8");
    expect(migration).toContain("UNIQUE(`userId`,`name`)");
    expect(migration).toContain("UNIQUE(`userId`,`conversationId`)");
  });
});
