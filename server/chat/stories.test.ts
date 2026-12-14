import { afterEach, describe, expect, it } from "vitest";
import { storyUpload } from "./stories";

const envNames = ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"];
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

describe("Story upload environment boundary", () => {
  it("uses the authenticated local endpoint only in development", async () => {
    process.env.NODE_ENV = "development";
    for (const name of envNames) delete process.env[name];

    const result = await storyUpload(7, "photo.jpg", "image/jpeg", 128);

    expect(result.uploadMode).toBe("local");
    expect(result.uploadUrl).toBe("/api/stories/upload");
    expect(result.uploadFields).toEqual({});
    expect(result.key).toMatch(/^private\/stories\/7\//);
  });

  it("continues to use a signed S3 upload outside development", async () => {
    process.env.NODE_ENV = "production";
    process.env.S3_ENDPOINT = "https://storage.example.test";
    process.env.S3_REGION = "us-east-1";
    process.env.S3_BUCKET = "chatinova";
    process.env.S3_ACCESS_KEY_ID = "test-access";
    process.env.S3_SECRET_ACCESS_KEY = "test-secret";

    const result = await storyUpload(9, "photo.jpg", "image/jpeg", 128);

    expect(result.uploadMode).toBe("s3");
    expect(new URL(result.uploadUrl).origin).toBe("https://storage.example.test");
    expect(result.uploadFields.key).toBe(result.key);
    expect(result.key).toMatch(/^private\/stories\/9\//);
  });
});
