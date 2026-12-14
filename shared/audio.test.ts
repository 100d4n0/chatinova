import { describe, expect, it } from "vitest";
import {
  audioDurationSeconds,
  audioFileExtension,
  chooseAudioRecordingMimeType,
  normalizeAudioMimeType,
} from "./audio";

describe("audio recording metadata", () => {
  it("selects a browser-supported recording format", () => {
    const selected = chooseAudioRecordingMimeType(mimeType => mimeType.startsWith("audio/mp4"));
    expect(selected).toBe("audio/mp4;codecs=mp4a.40.2");
  });

  it("lets the browser choose its default when no preferred format is reported", () => {
    expect(chooseAudioRecordingMimeType(() => false)).toBeUndefined();
  });

  it("normalizes codec parameters for upload metadata", () => {
    expect(normalizeAudioMimeType(" Audio/WebM;codecs=opus ")).toBe("audio/webm");
  });

  it.each([
    ["audio/webm;codecs=opus", "webm"],
    ["audio/mp4;codecs=mp4a.40.2", "m4a"],
    ["audio/ogg;codecs=opus", "ogg"],
  ])("uses the matching extension for %s", (mimeType, extension) => {
    expect(audioFileExtension(mimeType)).toBe(extension);
  });

  it("calculates duration from elapsed time and never reports zero", () => {
    expect(audioDurationSeconds(100, 10_700)).toBe(11);
    expect(audioDurationSeconds(100, 101)).toBe(1);
    expect(audioDurationSeconds(Number.NaN, 101)).toBe(1);
  });
});
