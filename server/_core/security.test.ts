import { afterEach, describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { securityHeaders } from "./security";

const envNames = ["NODE_ENV", "S3_ENDPOINT", "CSP_CONNECT_SRC", "FRAME_ANCESTORS"];
const saved = Object.fromEntries(envNames.map(name => [name, process.env[name]]));

afterEach(() => {
  for (const name of envNames) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

function getCsp(): string {
  const headers = new Map<string, string>();
  const req = { secure: false, headers: {} } as Request;
  const res = { setHeader: (name: string, value: string) => headers.set(name, value) } as unknown as Response;
  securityHeaders(req, res, () => {});
  return headers.get("Content-Security-Policy") ?? "";
}

describe("Content Security Policy for Story media", () => {
  it("allows only the configured S3 origin for images and videos", () => {
    process.env.NODE_ENV = "production";
    process.env.S3_ENDPOINT = "https://cdn.example.test/s3-proxy";

    const csp = getCsp();

    expect(csp).toContain("img-src 'self' data: blob: https://cdn.example.test");
    expect(csp).toContain("media-src 'self' blob: https://cdn.example.test");
    expect(csp).not.toContain("/s3-proxy");
  });

  it("does not add a malformed or non-HTTP storage endpoint", () => {
    process.env.NODE_ENV = "production";
    process.env.S3_ENDPOINT = "javascript:alert(1)";

    const csp = getCsp();

    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).not.toContain("javascript:");
  });
});
