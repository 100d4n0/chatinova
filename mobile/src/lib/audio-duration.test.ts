import { describe, expect, it } from "vitest";
import { calculateAudioDurationSeconds } from "./audio-duration";

describe("calculateAudioDurationSeconds", () => {
  it("returns at least one second for a very short recording with stale zero status", () => {
    expect(calculateAudioDurationSeconds(10_000, 0, 10_120)).toBe(1);
  });

  it("uses the greater of elapsed wall time and recorder status after stop", () => {
    expect(calculateAudioDurationSeconds(10_000, 0, 12_050)).toBe(3);
    expect(calculateAudioDurationSeconds(10_000, 5_100, 12_000)).toBe(6);
  });

  it("clamps invalid or excessive times into the supported range", () => {
    expect(calculateAudioDurationSeconds(null, 0, 100)).toBe(1);
    expect(calculateAudioDurationSeconds(10_000, Number.NaN, 10_000)).toBe(1);
    expect(calculateAudioDurationSeconds(0, 4_000_000, 4_000_000)).toBe(3600);
  });
});
