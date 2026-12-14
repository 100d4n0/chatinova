import { describe, expect, it } from "vitest";
import {
  DEFAULT_STORY_DURATION_HOURS,
  MAX_STORY_DURATION_HOURS,
  resolveStoryDurationHours,
  storyExpiresAt,
} from "./stories";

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
      expect(() => resolveStoryDurationHours(invalid)).toThrow(
        "Escolha uma validade entre 1 hora e 30 dias para o Story"
      );
    }
  });

  it("calculates expiration from the chosen number of hours", () => {
    const createdAt = new Date("2026-01-01T12:00:00.000Z");
    expect(storyExpiresAt(createdAt, 1).toISOString()).toBe("2026-01-01T13:00:00.000Z");
    expect(storyExpiresAt(createdAt, 720).toISOString()).toBe("2026-01-31T12:00:00.000Z");
  });
});
