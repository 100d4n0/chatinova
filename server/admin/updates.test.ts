import { describe, expect, it } from "vitest";
import { safeTokenEquals, validateUpdateRef } from "./updates";

describe("admin update safety", () => {
  it("accepts only semver release refs or main", () => {
    expect(validateUpdateRef("v1.2.3")).toBe("v1.2.3");
    expect(validateUpdateRef("1.2.3-rc.1")).toBe("1.2.3-rc.1");
    expect(validateUpdateRef("atualiza-v0.8.76")).toBe("atualiza-v0.8.76");
    expect(validateUpdateRef("main")).toBe("main");
    for (const value of ["; rm -rf /", "origin/main;id", "v1", "v1.2.3/evil", ""])
      expect(() => validateUpdateRef(value)).toThrow();
  });

  it("compares callback tokens without accepting a wrong length/value", () => {
    expect(safeTokenEquals("a".repeat(32), "a".repeat(32))).toBe(true);
    expect(safeTokenEquals("b".repeat(32), "a".repeat(32))).toBe(false);
    expect(safeTokenEquals("a".repeat(31), "a".repeat(32))).toBe(false);
  });
});
