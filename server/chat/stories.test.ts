import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_STORY_DURATION_HOURS, MAX_STORY_DURATION_HOURS, resolveStoryDurationHours, storyExpiresAt, storyUpload } from "./stories";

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

  it("uses the authenticated server upload for the web when requested in production", async () => {
    process.env.NODE_ENV = "production";
    for (const name of envNames) delete process.env[name];

    const result = await storyUpload(12, "photo.png", "image/png", 128, true);

    expect(result.uploadMode).toBe("server");
    expect(result.uploadUrl).toBe("/api/stories/upload");
    expect(result.uploadFields).toEqual({});
    expect(result.key).toMatch(/^private\/stories\/12\//);
  });

  it("rejects a Story image format the browser viewer does not support", async () => {
    process.env.NODE_ENV = "development";
    await expect(storyUpload(7, "photo.heic", "image/heic", 128)).rejects.toThrow(
      "Formato não suportado. Use JPG, PNG, WebP, GIF, MP4 ou WebM."
    );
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

describe("Story duration", () => {
  it("keeps 24 hours as the default for older clients", () => {
    expect(resolveStoryDurationHours()).toBe(DEFAULT_STORY_DURATION_HOURS);
    expect(DEFAULT_STORY_DURATION_HOURS).toBe(24);
  });

  it("accepts the supported range from 1 hour to 30 days", () => {
    expect(resolveStoryDurationHours(1)).toBe(1);
    expect(resolveStoryDurationHours(6)).toBe(6);
    expect(resolveStoryDurationHours(24)).toBe(24);
    expect(resolveStoryDurationHours(7 * 24)).toBe(168);
    expect(resolveStoryDurationHours(MAX_STORY_DURATION_HOURS)).toBe(720);
  });

  it("rejects zero, fractions, more than 30 days, and non-finite values", () => {
    for (const invalid of [0, -1, 1.5, 721, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => resolveStoryDurationHours(invalid)).toThrow("Escolha uma validade entre 1 hora e 30 dias para o Story");
    }
  });

  it("calculates expiration from the chosen number of hours", () => {
    const createdAt = new Date("2026-01-01T12:00:00.000Z");
    expect(storyExpiresAt(createdAt, 1).toISOString()).toBe("2026-01-01T13:00:00.000Z");
    expect(storyExpiresAt(createdAt, 720).toISOString()).toBe("2026-01-31T12:00:00.000Z");
  });
});
