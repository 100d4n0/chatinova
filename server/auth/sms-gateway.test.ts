import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../admin/settings", () => ({
  getStoredSmsGatewayConfig: vi.fn(async () => null),
}));

import { getStoredSmsGatewayConfig } from "../admin/settings";
import { getSmsGatewayConfig, sendSms, SmsGatewayOperationalError } from "./sms-gateway";

const storedConfig = vi.mocked(getStoredSmsGatewayConfig);

afterEach(() => {
  vi.unstubAllEnvs();
  storedConfig.mockReset().mockResolvedValue(null);
});

describe("SMS gateway adapter", () => {
  it("fails clearly when server credentials are absent", async () => {
    await expect(getSmsGatewayConfig({} as NodeJS.ProcessEnv)).rejects.toThrow(SmsGatewayOperationalError);
  });

  it("posts E.164 destination and text using the documented auth headers", async () => {
    vi.stubEnv("SMS_GATEWAY_URL", "https://sms.example.test/");
    vi.stubEnv("SMS_GATEWAY_API_KEY", "test-only-env-key");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 202 }));
    await sendSms("+5511999999999", "Código", fetchMock);
    expect(fetchMock).toHaveBeenCalledWith("https://sms.example.test/api/v1/messages", expect.objectContaining({
      method: "POST",
      redirect: "error",
      headers: { "X-API-Key": "test-only-env-key", "Content-Type": "application/json" },
      body: JSON.stringify({ to: "+5511999999999", text: "Código" }),
    }));
  });

  it("uses the saved panel pair instead of mixing it with environment values", async () => {
    vi.stubEnv("SMS_GATEWAY_URL", "https://env.example.test");
    vi.stubEnv("SMS_GATEWAY_API_KEY", "test-only-env-key");
    storedConfig.mockResolvedValue({ baseUrl: "https://panel.example.test", apiKey: "test-only-panel-key" });
    await expect(getSmsGatewayConfig()).resolves.toEqual({
      baseUrl: "https://panel.example.test",
      apiKey: "test-only-panel-key",
    });
  });

  it("uses the complete environment pair when the saved panel pair is incomplete", async () => {
    vi.stubEnv("SMS_GATEWAY_URL", "https://env.example.test");
    vi.stubEnv("SMS_GATEWAY_API_KEY", "test-only-env-key");
    storedConfig.mockResolvedValue({ baseUrl: "https://panel.example.test", apiKey: null });
    await expect(getSmsGatewayConfig()).resolves.toEqual({
      baseUrl: "https://env.example.test",
      apiKey: "test-only-env-key",
    });
  });

  it("does not fall back to environment credentials when the saved settings cannot be read", async () => {
    vi.stubEnv("SMS_GATEWAY_URL", "https://env.example.test");
    vi.stubEnv("SMS_GATEWAY_API_KEY", "test-only-env-key");
    storedConfig.mockRejectedValue(new Error("database unavailable"));
    await expect(getSmsGatewayConfig()).rejects.toThrow(/Não foi possível carregar a configuração segura/i);
  });

  it("does not treat non-202 responses as queued", async () => {
    vi.stubEnv("SMS_GATEWAY_URL", "https://sms.example.test");
    vi.stubEnv("SMS_GATEWAY_API_KEY", "test-only-env-key");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    await expect(sendSms("+5511999999999", "Código", fetchMock)).rejects.toThrow(/HTTP 200/);
  });
});
