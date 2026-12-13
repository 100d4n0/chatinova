import { afterEach, describe, expect, it, vi } from "vitest";
import { getSmsGatewayConfig, sendSms, SmsGatewayOperationalError } from "./sms-gateway";

afterEach(() => vi.unstubAllEnvs());

describe("SMS gateway adapter", () => {
  it("fails clearly when server credentials are absent", () => {
    expect(() => getSmsGatewayConfig({} as NodeJS.ProcessEnv)).toThrow(SmsGatewayOperationalError);
  });

  it("posts E.164 destination and text using the documented auth headers", async () => {
    vi.stubEnv("SMS_GATEWAY_URL", "https://sms.example.test/");
    vi.stubEnv("SMS_GATEWAY_API_KEY", "server-secret");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 202 }));
    await sendSms("+5511999999999", "Código", fetchMock);
    expect(fetchMock).toHaveBeenCalledWith("https://sms.example.test/api/v1/messages", expect.objectContaining({
      method: "POST",
      headers: { "X-API-Key": "server-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ to: "+5511999999999", text: "Código" }),
    }));
  });

  it("does not treat non-202 responses as queued", async () => {
    vi.stubEnv("SMS_GATEWAY_URL", "https://sms.example.test");
    vi.stubEnv("SMS_GATEWAY_API_KEY", "server-secret");
    await expect(sendSms("+5511999999999", "Código", vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }))))
      .rejects.toThrow(/HTTP 200/);
  });
});
