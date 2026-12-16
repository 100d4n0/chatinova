import { describe, expect, it } from "vitest";
import {
  isSupportedStoryMediaMimeType,
  normalizeStoryMediaMimeType,
  SUPPORTED_STORY_MEDIA_MIME_TYPES,
} from "./story-media";

describe("Story media MIME types", () => {
  it("supports the formats exposed by the Story picker", () => {
    for (const mimeType of SUPPORTED_STORY_MEDIA_MIME_TYPES) {
      expect(isSupportedStoryMediaMimeType(mimeType)).toBe(true);
    }
  });

  it("normalizes JPEG aliases and MIME parameters", () => {
    expect(normalizeStoryMediaMimeType("IMAGE/JPG; charset=binary")).toBe("image/jpeg");
    expect(isSupportedStoryMediaMimeType("video/webm;codecs=vp9")).toBe(true);
  });

  it("rejects formats the browser viewer does not advertise", () => {
    for (const mimeType of ["image/svg+xml", "image/heic", "image/bmp", "video/quicktime", "application/octet-stream"]) {
      expect(isSupportedStoryMediaMimeType(mimeType)).toBe(false);
    }
  });
});
