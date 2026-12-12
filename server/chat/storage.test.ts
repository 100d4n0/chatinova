import { afterEach, describe, expect, it } from "vitest";
import {
  assertStorageKey,
  avatarKey,
  chatAttachmentKey,
  isAllowedAvatarUrl,
  presignUpload,
  presignDownload,
  publicAvatarUrl,
} from "./storage";

const envNames = [
  "S3_ENDPOINT",
  "S3_REGION",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "APP_DOMAIN",
  "MANUS_API_URL",
  "MANUS_API_KEY",
];
const saved = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
const savedFetch = globalThis.fetch;

afterEach(() => {
  for (const name of envNames) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  globalThis.fetch = savedFetch;
});

function configureS3() {
  delete process.env.MANUS_API_URL;
  delete process.env.MANUS_API_KEY;
  process.env.S3_ENDPOINT = "https://chat.example.test";
  process.env.S3_REGION = "us-east-1";
  process.env.S3_BUCKET = "nexochat-files";
  process.env.S3_ACCESS_KEY_ID = "unit-test-access";
  process.env.S3_SECRET_ACCESS_KEY = "unit-test-secret-value";
  process.env.APP_DOMAIN = "chat.example.test";
}

describe("S3 storage keys and authorization boundaries", () => {
  it("generates keys only in private chat and public avatar namespaces", () => {
    expect(chatAttachmentKey(42, "photo.png", "image/png")).toMatch(/^private\/chat\/42\//);
    expect(avatarKey(9, "face.jpg", "image/jpeg")).toMatch(/^public\/avatars\/9-/);
    expect(() => assertStorageKey("private/chat/42/a.png")).not.toThrow();
    expect(() => assertStorageKey("public/avatars/a.png")).not.toThrow();
  });

  it.each(["../../outside", "/private/chat/x", "private/chat/../outside", "private/chat//x", "private/other/x", "public/elsewhere/x"])(
    "rejects out-of-namespace or traversal key %s",
    key => expect(() => assertStorageKey(key)).toThrow()
  );

  it("signs path-style PUT and GET URLs without making a network request", async () => {
    configureS3();
    const upload = new URL(await presignUpload("private/chat/42/doc.txt", "text/plain"));
    expect(upload.origin).toBe("https://chat.example.test");
    expect(upload.pathname).toBe("/nexochat-files/private/chat/42/doc.txt");
    expect(upload.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type");

    const download = new URL(await presignDownload("private/chat/42/doc.txt", 90));
    expect(download.pathname).toBe("/nexochat-files/private/chat/42/doc.txt");
    expect(download.searchParams.get("X-Amz-Expires")).toBe("90");
  });

  it("constructs an absolute public avatar URL only for the avatar prefix", () => {
    configureS3();
    expect(publicAvatarUrl("public/avatars/7-a.png")).toBe(
      "https://chat.example.test/nexochat-files/public/avatars/7-a.png"
    );
    expect(() => publicAvatarUrl("private/chat/7/a.png")).toThrow();
  });
});

describe("Webdev managed storage", () => {
  it("requests managed PUT and GET URLs with the server-only API key", async () => {
    process.env.MANUS_API_URL = "https://api.manus.example/";
    process.env.MANUS_API_KEY = "server-only-key";
    const requests: string[] = [];
    globalThis.fetch = (async (input, init) => {
      requests.push(`${String(input)}|${String(init?.headers && (init.headers as Record<string, string>).Authorization)}`);
      return new Response(JSON.stringify({ url: "https://signed.example/upload" }), { status: 200 });
    }) as typeof fetch;

    expect(await presignUpload("private/chat/42/doc.txt", "text/plain")).toBe("https://signed.example/upload");
    expect(await presignDownload("private/chat/42/doc.txt", 90)).toBe("https://signed.example/upload");
    expect(requests).toEqual([
      "https://api.manus.example/v1/storage/presign/put?path=private%2Fchat%2F42%2Fdoc.txt|Bearer server-only-key",
      "https://api.manus.example/v1/storage/presign/get?path=private%2Fchat%2F42%2Fdoc.txt&expires=90|Bearer server-only-key",
    ]);
  });

  it("uses the stable public path for avatars without exposing S3 credentials", () => {
    process.env.MANUS_API_URL = "https://api.manus.example";
    process.env.MANUS_API_KEY = "server-only-key";
    expect(publicAvatarUrl("public/avatars/7-a.png")).toBe("/manus-storage/public/avatars/7-a.png");
    expect(isAllowedAvatarUrl("/manus-storage/public/avatars/7-a.png")).toBe(true);
    expect(isAllowedAvatarUrl("/manus-storage/private/chat/7/a.png")).toBe(false);
  });
});
