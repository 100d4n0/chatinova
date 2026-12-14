import { afterEach, describe, expect, it } from "vitest";
import {
  assertStorageKey,
  avatarKey,
  chatAttachmentKey,
  presignUpload,
  presignDownload,
  publicAvatarUrl,
  safeExtension,
} from "./storage";

const envNames = ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "APP_DOMAIN", "APP_ORIGIN", "ALLOW_INSECURE_LOCAL_HTTP"];
const saved = Object.fromEntries(envNames.map(name => [name, process.env[name]]));

afterEach(() => {
  for (const name of envNames) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

function configureS3() {
  process.env.S3_ENDPOINT = "https://chat.example.test";
  process.env.S3_REGION = "us-east-1";
  process.env.S3_BUCKET = "nexochat-files";
  process.env.S3_ACCESS_KEY_ID = "unit-test-access";
  process.env.S3_SECRET_ACCESS_KEY = "unit-test-secret-value";
  process.env.APP_DOMAIN = "chat.example.test";
  delete process.env.APP_ORIGIN;
  delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
}

describe("S3 storage keys and authorization boundaries", () => {
  it("generates keys only in private chat and public avatar namespaces", () => {
    expect(chatAttachmentKey(42, "photo.png", "image/png")).toMatch(/^private\/chat\/42\//);
    expect(avatarKey(9, "face.jpg", "image/jpeg")).toMatch(/^public\/avatars\/9-/);
    expect(() => assertStorageKey("private/chat/42/a.png")).not.toThrow();
    expect(() => assertStorageKey("public/avatars/a.png")).not.toThrow();
  });

  it("maps audio codec MIME types to matching storage extensions", () => {
    expect(safeExtension("recording", "audio/webm;codecs=opus")).toBe("webm");
    expect(safeExtension("recording", "audio/mp4;codecs=mp4a.40.2")).toBe("m4a");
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

  it("uses the configured local HTTP origin including its port for uploads and avatars", async () => {
    configureS3();
    process.env.APP_ORIGIN = "http://192.168.1.20:8080";
    process.env.ALLOW_INSECURE_LOCAL_HTTP = "true";
    process.env.S3_ENDPOINT = "http://192.168.1.20:8080";

    const upload = new URL(await presignUpload("private/chat/42/audio.webm", "audio/webm"));
    expect(upload.origin).toBe("http://192.168.1.20:8080");
    expect(publicAvatarUrl("public/avatars/7-a.png")).toBe(
      "http://192.168.1.20:8080/nexochat-files/public/avatars/7-a.png"
    );
  });
});
