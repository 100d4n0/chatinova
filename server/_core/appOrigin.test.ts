import { afterEach, describe, expect, it } from "vitest";
import { getAppOrigin } from "./appOrigin";

const saved = {
  APP_DOMAIN: process.env.APP_DOMAIN,
  APP_ORIGIN: process.env.APP_ORIGIN,
  ALLOW_INSECURE_LOCAL_HTTP: process.env.ALLOW_INSECURE_LOCAL_HTTP,
};

afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("getAppOrigin", () => {
  it("defaults to HTTPS from APP_DOMAIN", () => {
    process.env.APP_DOMAIN = "chat.example.test";
    delete process.env.APP_ORIGIN;
    delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
    expect(getAppOrigin()).toBe("https://chat.example.test");
  });

  it("allows a local HTTP origin only when explicitly enabled", () => {
    process.env.APP_ORIGIN = "http://192.168.1.20:8080";
    process.env.ALLOW_INSECURE_LOCAL_HTTP = "true";
    expect(getAppOrigin()).toBe("http://192.168.1.20:8080");
  });

  it("rejects HTTP when local mode is disabled", () => {
    process.env.APP_ORIGIN = "http://192.168.1.20:8080";
    process.env.ALLOW_INSECURE_LOCAL_HTTP = "false";
    expect(() => getAppOrigin()).toThrow(/HTTPS/);
  });

  it("rejects a configured path instead of a pure origin", () => {
    process.env.APP_ORIGIN = "https://chat.example.test/path";
    delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
    expect(() => getAppOrigin()).toThrow(/only an origin/);
  });
});
