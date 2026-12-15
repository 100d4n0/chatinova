import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {}),
}));

import { getApiConfig, setApiConfig } from "./config";
import { applyGlobalServerUrl } from "./settings";

afterEach(() => {
  setApiConfig({ url: null, error: null });
});

describe("global mobile server setting", () => {
  it("validates, persists, then activates the admin URL", async () => {
    setApiConfig({ url: "https://old.example/api/trpc", error: null });
    const persist = vi.fn(async (_url: string | null) => {});
    await expect(applyGlobalServerUrl("https://new.example/api/trpc", persist)).resolves.toBe(true);
    expect(persist).toHaveBeenCalledWith("https://new.example/api/trpc");
    expect(getApiConfig().url).toBe("https://new.example/api/trpc");
  });

  it("ignores invalid URLs and leaves the current server unchanged", async () => {
    setApiConfig({ url: "https://old.example/api/trpc", error: null });
    const persist = vi.fn(async (_url: string | null) => {});
    await expect(applyGlobalServerUrl("https://new.example/not-trpc", persist)).resolves.toBe(false);
    expect(persist).not.toHaveBeenCalled();
    expect(getApiConfig().url).toBe("https://old.example/api/trpc");
  });

  it("does not switch servers if secure persistence fails", async () => {
    setApiConfig({ url: "https://old.example/api/trpc", error: null });
    const persist = vi.fn(async (_url: string | null) => { throw new Error("storage unavailable"); });
    await expect(applyGlobalServerUrl("https://new.example/api/trpc", persist)).rejects.toThrow("storage unavailable");
    expect(getApiConfig().url).toBe("https://old.example/api/trpc");
  });
});
