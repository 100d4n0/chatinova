import { describe, expect, it } from "vitest";
import { normalizeClientPlatform } from "./operation-metrics";

describe("normalizeClientPlatform", () => {
  it("accepts only the supported low-cardinality platform values", () => {
    expect(normalizeClientPlatform("web")).toBe("web");
    expect(normalizeClientPlatform("mobile")).toBe("mobile");
    expect(normalizeClientPlatform(" WEB ")).toBe("web");
    expect(normalizeClientPlatform("tablet")).toBe("unknown");
    expect(normalizeClientPlatform(undefined)).toBe("unknown");
    expect(normalizeClientPlatform(["mobile", "web"])).toBe("mobile");
  });
});
