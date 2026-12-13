import { describe, expect, it } from "vitest";
import { normalizePhone } from "./phone";

describe("phone normalization", () => {
  it("normalizes Brazilian local numbers to E.164 +55", () => {
    expect(normalizePhone("(11) 99999-1234")).toBe("+5511999991234");
    expect(normalizePhone("+55 (11) 99999-1234")).toBe("+5511999991234");
    expect(normalizePhone("5511999991234")).toBe("+5511999991234");
    expect(normalizePhone("+14155552671")).toBe("+14155552671");
  });
  it("rejects invalid, overlong, and non-phone input", () => {
    expect(normalizePhone("12abc345678")).toBeNull();
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone("1234567890123456")).toBeNull();
    expect(normalizePhone("141555526711")).toBeNull();
  });
});
