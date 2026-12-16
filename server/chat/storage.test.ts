import { afterEach, describe, expect, it, vi } from "vitest";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import {
  assertStorageKey,
  avatarKey,
  chatAttachmentKey,
  getAttachmentObject,
  getPreviewStoryObject,
  getStoryMediaObject,
  getPublicAvatarObject,
  MAX_ATTACHMENT_BYTES,
  presignUpload,
  presignDownload,
  publicAvatarUrl,
  putAttachmentObject,
  putPreviewStoryObject,
  putPublicAvatarObject,
  safeExtension,
  storyAttachmentKey,
} from "./storage";

const envNames = ["S3_ENDPOINT", "S3_INTERNAL_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "APP_DOMAIN", "APP_ORIGIN", "ALLOW_INSECURE_LOCAL_HTTP"];
const saved = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
const savedNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  for (const name of envNames) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedNodeEnv;
});

function configureS3() {
  process.env.S3_ENDPOINT = "https://chat.example.test";
  process.env.S3_INTERNAL_ENDPOINT = "http://minio.internal:9000";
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

  it.each(["../../outside", "/private/chat/x", "private/chat/../outside", "private/chat//x", "private/other/x", "public/elsewhere/x"])(
    "rejects out-of-namespace or traversal key %s",
    key => expect(() => assertStorageKey(key)).toThrow()
  );

  it("preserves signed PUT URLs and signs size/MIME-limited POST policies", async () => {
    configureS3();
    const legacyUpload = await presignUpload("private/chat/42/doc.txt", "text/plain");
    const putUrl = new URL(legacyUpload);
    expect(putUrl.pathname).toBe("/nexochat-files/private/chat/42/doc.txt");
    expect(putUrl.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type");

    const upload = await presignUpload("private/chat/42/doc.txt", "text/plain", 25 * 1024 * 1024);
    const uploadUrl = new URL(upload.url);
    expect(uploadUrl.origin).toBe("https://chat.example.test");
    expect(uploadUrl.pathname).toBe("/nexochat-files");
    expect(upload.fields.key).toBe("private/chat/42/doc.txt");
    const policy = JSON.parse(Buffer.from(upload.fields.Policy, "base64").toString("utf8")) as {
      conditions: Array<unknown>;
    };
    expect(policy.conditions).toContainEqual(["content-length-range", 1, 25 * 1024 * 1024]);
    expect(policy.conditions).toContainEqual(["eq", "$Content-Type", "text/plain"]);

    const download = new URL(await presignDownload("private/chat/42/doc.txt", 90));
    expect(download.pathname).toBe("/nexochat-files/private/chat/42/doc.txt");
    expect(download.searchParams.get("X-Amz-Expires")).toBe("90");
  });

  it("keeps attachment storage restricted to the private chat namespace", async () => {
    await expect(getAttachmentObject("private/stories/7/a.jpg")).rejects.toThrow("Chave de anexo inválida");
  });

  it("rejects empty and over-limit attachment bodies before storage", async () => {
    const key = "private/chat/42/1234567890123-0123456789abcdef.txt";
    await expect(putAttachmentObject(key, Buffer.alloc(0), "text/plain")).rejects.toThrow("Tamanho de anexo inválido");
    await expect(putAttachmentObject(key, Buffer.alloc(MAX_ATTACHMENT_BYTES + 1), "text/plain")).rejects.toThrow("Tamanho de anexo inválido");
  });

  it("rejects invalid upload limits before signing", async () => {
    configureS3();
    await expect(presignUpload("private/chat/42/doc.txt", "text/plain", 0)).rejects.toThrow("Limite de upload inválido");
  });

  it("preserves the legacy signed PUT origin for local HTTP deployments", async () => {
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

  it("maps audio codec MIME types to matching storage extensions", () => {
    expect(safeExtension("recording", "audio/webm;codecs=opus")).toBe("webm");
    expect(safeExtension("recording", "audio/mp4;codecs=mp4a.40.2")).toBe("m4a");
  });

  it("stores and reads preview avatars locally in development", async () => {
    process.env.NODE_ENV = "development";
    const key = avatarKey(7, "face.png", "image/png");
    const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const filePath = join(tmpdir(), "chatinova-preview-avatars", basename(key));
    try {
      await putPublicAvatarObject(key, bytes, "image/png");
      const object = await getPublicAvatarObject(key);
      expect(object.ContentType).toBe("image/png");
      expect(object.ContentLength).toBe(bytes.length);
      if (!object.Body) throw new Error("Avatar body ausente");
      const chunks: Buffer[] = [];
      for await (const chunk of object.Body) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks)).toEqual(bytes);
    } finally {
      await Promise.all([
        rm(filePath, { force: true }),
        rm(`${filePath}.mime`, { force: true }),
      ]);
    }
  });

  it("stores and reads private Story media locally in development", async () => {
    process.env.NODE_ENV = "development";
    const key = storyAttachmentKey(7, "story.jpg", "image/jpeg");
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const filePath = join(tmpdir(), "chatinova-preview-stories", "7", basename(key));
    try {
      await putPreviewStoryObject(key, bytes, "image/jpeg");
      const object = await getStoryMediaObject(key, "image/jpeg");
      expect(object.ContentType).toBe("image/jpeg");
      expect(object.ContentLength).toBe(bytes.length);
      if (!object.Body) throw new Error("Story body ausente");
      const chunks: Buffer[] = [];
      for await (const chunk of object.Body) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks)).toEqual(bytes);
    } finally {
      await Promise.all([
        rm(filePath, { force: true }),
        rm(`${filePath}.mime`, { force: true }),
      ]);
    }
  });

  it("streams Story media from the internal S3 endpoint in production", async () => {
    configureS3();
    process.env.NODE_ENV = "production";
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    let requestEndpoint = "";
    let requestCommand: unknown;
    const send = vi.spyOn(S3Client.prototype, "send").mockImplementation((async function (
      this: S3Client,
      command: unknown,
    ) {
      requestCommand = command;
      const endpoint = await this.config.endpoint();
      requestEndpoint = `${endpoint.protocol}//${endpoint.hostname}:${endpoint.port}`;
      return {
        Body: Readable.from(bytes),
        ContentType: "image/jpeg",
        ContentLength: bytes.length,
      };
    }) as never);

    try {
      const object = await getStoryMediaObject("private/stories/7/1234567890123-0123456789abcdef.jpg", "image/jpeg");
      expect(requestEndpoint).toBe("http://minio.internal:9000");
      expect(requestCommand).toBeInstanceOf(GetObjectCommand);
      expect(object.ContentType).toBe("image/jpeg");
      expect(object.ContentLength).toBe(bytes.length);
      if (!object.Body) throw new Error("Story body ausente");
      const chunks: Buffer[] = [];
      for await (const chunk of object.Body) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks)).toEqual(bytes);
    } finally {
      send.mockRestore();
    }
  });

  it("rejects invalid, public, SVG and oversized local Story objects", async () => {
    process.env.NODE_ENV = "development";
    const valid = storyAttachmentKey(7, "story.png", "image/png");
    await expect(putPreviewStoryObject("private/stories/7/../outside.png", Buffer.from("x"), "image/png")).rejects.toThrow();
    await expect(putPreviewStoryObject("public/avatars/7.png", Buffer.from("x"), "image/png")).rejects.toThrow();
    await expect(putPreviewStoryObject(valid, Buffer.from("x"), "image/svg+xml")).rejects.toThrow("Formato de mídia de Story inválido");
    await expect(putPreviewStoryObject(valid, Buffer.alloc(MAX_ATTACHMENT_BYTES + 1), "image/png")).rejects.toThrow("Tamanho de mídia de Story inválido");
    await expect(getPreviewStoryObject("private/stories/7/../outside.png")).rejects.toThrow();
  });

  it("constructs an absolute public avatar URL only for the avatar prefix", () => {
    configureS3();
    expect(publicAvatarUrl("public/avatars/7-a.png")).toBe(
      "https://chat.example.test/nexochat-files/public/avatars/7-a.png"
    );
    expect(() => publicAvatarUrl("private/chat/7/a.png")).toThrow();
  });

  it("uses the configured local HTTP origin including its port for public avatars", () => {
    configureS3();
    process.env.APP_ORIGIN = "http://192.168.1.20:8080";
    process.env.ALLOW_INSECURE_LOCAL_HTTP = "true";
    expect(publicAvatarUrl("public/avatars/7-a.png")).toBe(
      "http://192.168.1.20:8080/nexochat-files/public/avatars/7-a.png"
    );
  });
});
