import { describe, expect, it } from "vitest";
import { isAllowedWebViewUrl, resolveWebViewTarget } from "./webview";

describe("WebView URL security", () => {
  it("uses the configured UI URL or falls back to the API base URL", () => {
    expect(
      resolveWebViewTarget(undefined, "https://chat.example.test/")
    ).toEqual({
      url: "https://chat.example.test",
      origin: "https://chat.example.test",
    });
    expect(
      resolveWebViewTarget(
        "https://web.example.test/chat/",
        "https://api.example.test"
      )
    ).toEqual({
      url: "https://web.example.test/chat",
      origin: "https://web.example.test",
    });
  });

  it("resolves the administrative path without changing the allowed origin", () => {
    expect(
      resolveWebViewTarget(undefined, "https://chat.example.test", "/admin")
    ).toEqual({
      url: "https://chat.example.test/admin",
      origin: "https://chat.example.test",
    });
  });

  it.each([
    "http://chat.example.test",
    "javascript:alert(1)",
    "not a URL",
    "https://user:password@chat.example.test",
    "https://chat.example.test/?token=secret",
    "https://chat.example.test/#fragment",
  ])("rejects unsafe WebView target %s", value => {
    expect(() =>
      resolveWebViewTarget(value, "https://api.example.test")
    ).toThrow();
  });

  it("allows only HTTPS navigations on the configured origin", () => {
    expect(
      isAllowedWebViewUrl(
        "https://chat.example.test/conversations",
        "https://chat.example.test"
      )
    ).toBe(true);
    expect(
      isAllowedWebViewUrl(
        "http://chat.example.test",
        "https://chat.example.test"
      )
    ).toBe(false);
    expect(
      isAllowedWebViewUrl(
        "https://chat.example.test.evil.test",
        "https://chat.example.test"
      )
    ).toBe(false);
    expect(
      isAllowedWebViewUrl(
        "https://other.example.test",
        "https://chat.example.test"
      )
    ).toBe(false);
    expect(
      isAllowedWebViewUrl("javascript:alert(1)", "https://chat.example.test")
    ).toBe(false);
  });
});
