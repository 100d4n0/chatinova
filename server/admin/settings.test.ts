import { describe, expect, it } from "vitest";
import { DEFAULT_SMS_MESSAGE_TEMPLATE, presentAdminSettings, renderSmsMessage, validateMobileApiUrl, validateSmsGatewayUrl, validateSmsMessageTemplate } from "./settings";

const row = (values: Record<string, unknown> = {}) => ({
  id: 1,
  mobileApiUrl: null,
  smsGatewayUrl: null,
  smsGatewayApiKeyEncrypted: null,
  smsMessageTemplate: null,
  updatedBy: null,
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  ...values,
}) as unknown as Parameters<typeof presentAdminSettings>[0];

describe("admin-managed connection settings", () => {
  it("normalizes an HTTPS tRPC URL and permits HTTP only for a private mobile host", () => {
    expect(validateMobileApiUrl("https://chat.example.test/api/trpc/")).toBe("https://chat.example.test/api/trpc");
    expect(validateMobileApiUrl("http://192.168.1.7/api/trpc")).toBe("http://192.168.1.7/api/trpc");
    expect(() => validateMobileApiUrl("http://chat.example.test/api/trpc")).toThrow(/HTTPS/i);
    expect(() => validateMobileApiUrl("https://chat.example.test/other")).toThrow(/\/api\/trpc/);
  });

  it("accepts secure SMS base URLs and rejects public HTTP, credentials, and query strings", () => {
    expect(validateSmsGatewayUrl("https://sms.example.test/")).toBe("https://sms.example.test");
    expect(() => validateSmsGatewayUrl("http://sms.example.test")).toThrow(/HTTPS/i);
    expect(() => validateSmsGatewayUrl("https://user:pass@sms.example.test")).toThrow(/sem credenciais/i);
    expect(() => validateSmsGatewayUrl("https://sms.example.test?key=secret")).toThrow(/sem credenciais/i);
  });

  it("validates and renders the configurable SMS message", () => {
    expect(validateSmsMessageTemplate("Login: {{code}}")) .toBe("Login: {{code}}");
    expect(renderSmsMessage("Login: {{code}}", "123456")).toBe("Login: 123456");
    expect(validateSmsMessageTemplate("   ")).toBe(DEFAULT_SMS_MESSAGE_TEMPLATE);
    expect(() => validateSmsMessageTemplate("sem código")).toThrow(/{{code}}/);
    expect(() => validateSmsMessageTemplate(`{{code}}${"x".repeat(320)}`)).toThrow(/320/);
  });

  it("returns only safe flags and URLs, never the encrypted or plaintext API key", () => {
    const secret = "test-only-secret-marker";
    const view = presentAdminSettings(row({
      mobileApiUrl: "https://chat.example.test/api/trpc",
      smsGatewayUrl: "https://sms.example.test",
      smsGatewayApiKeyEncrypted: `v1.${secret}`,
    }), {} as NodeJS.ProcessEnv);
    const serialized = JSON.stringify(view);
    expect(view.smsApiKeyConfigured).toBe(true);
    expect(view.smsApiKeySource).toBe("admin");
    expect(serialized).not.toContain(secret);
    expect(view).not.toHaveProperty("smsGatewayApiKeyEncrypted");
    expect(view).not.toHaveProperty("apiKey");
  });

  it("does not mix an incomplete database override with an environment API key", () => {
    const view = presentAdminSettings(row({ smsGatewayUrl: "https://panel.example.test" }), {
      SMS_GATEWAY_URL: "https://env.example.test",
      SMS_GATEWAY_API_KEY: "test-only-env-key",
    } as NodeJS.ProcessEnv);
    expect(view.smsGatewayUrl).toBe("https://panel.example.test");
    expect(view.smsApiKeyConfigured).toBe(false);
    expect(view.smsApiKeySource).toBe("none");
  });

  it("uses only a complete environment SMS pair when no database override exists", () => {
    const view = presentAdminSettings(null, {
      MOBILE_API_URL: "https://chat.example.test/api/trpc",
      SMS_GATEWAY_URL: "https://env.example.test",
      SMS_GATEWAY_API_KEY: "test-only-env-key",
    } as NodeJS.ProcessEnv);
    expect(view.mobileApiUrlSource).toBe("environment");
    expect(view.smsGatewayUrlSource).toBe("environment");
    expect(view.smsApiKeyConfigured).toBe(true);
    expect(view.smsApiKeySource).toBe("environment");
  });
});
