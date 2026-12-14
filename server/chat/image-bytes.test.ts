import { describe, expect, it } from "vitest";
import { looksLikeImageBuffer } from "./storage";

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const gif = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00", "latin1");
const webp = Buffer.concat([
  Buffer.from("RIFF", "latin1"),
  Buffer.from([0x24, 0, 0, 0]),
  Buffer.from("WEBPVP8 ", "latin1"),
]);
const html = Buffer.from("<!doctype html><script>alert(1)</script>", "latin1");

describe("looksLikeImageBuffer", () => {
  it("accepts the four avatar formats by their magic bytes", () => {
    expect(looksLikeImageBuffer(jpeg, "image/jpeg")).toBe(true);
    expect(looksLikeImageBuffer(jpeg, "image/jpg")).toBe(true);
    expect(looksLikeImageBuffer(png, "image/png")).toBe(true);
    expect(looksLikeImageBuffer(gif, "image/gif")).toBe(true);
    expect(looksLikeImageBuffer(webp, "image/webp")).toBe(true);
  });

  it("rejects payloads whose bytes do not match the declared type", () => {
    expect(looksLikeImageBuffer(html, "image/jpeg")).toBe(false);
    expect(looksLikeImageBuffer(html, "image/png")).toBe(false);
    expect(looksLikeImageBuffer(png, "image/jpeg")).toBe(false);
    expect(looksLikeImageBuffer(jpeg, "image/webp")).toBe(false);
    expect(looksLikeImageBuffer(Buffer.alloc(3), "image/png")).toBe(false);
    expect(looksLikeImageBuffer(html, "text/html")).toBe(false);
  });
});
