import { describe, expect, it } from "vitest";
import { assertValidAudioDuration } from "./audio";

describe("audio message duration", () => {
  it("accepts valid integer durations from 1 second to 1 hour", () => {
    expect(() => assertValidAudioDuration("audio", 1)).not.toThrow();
    expect(() => assertValidAudioDuration("audio", 37)).not.toThrow();
    expect(() => assertValidAudioDuration("audio", 3600)).not.toThrow();
  });

  it("rejects missing, zero, negative, fractional, non-finite and over-one-hour durations", () => {
    for (const duration of [null, 0, -1, 0.5, 3601, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assertValidAudioDuration("audio", duration)).toThrow("A duração do áudio");
    }
  });

  it("ignores duration metadata on non-audio messages", () => {
    expect(() => assertValidAudioDuration("text", 0)).not.toThrow();
  });
});
