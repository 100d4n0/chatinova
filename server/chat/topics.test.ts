import { describe, expect, it } from "vitest";
import { normalizeTopicName, TOPIC_NAME_MAX } from "./topics";

describe("normalizeTopicName", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeTopicName("  Lançamento   v2 ")).toBe("Lançamento v2");
  });

  it("rejects empty names", () => {
    expect(() => normalizeTopicName("  ")).toThrow("Dê um nome para o tópico");
  });

  it("respects the size limit", () => {
    expect(() => normalizeTopicName("x".repeat(TOPIC_NAME_MAX + 1))).toThrow(
      `O nome do tópico pode ter até ${TOPIC_NAME_MAX} caracteres`
    );
    expect(normalizeTopicName("x".repeat(TOPIC_NAME_MAX))).toHaveLength(TOPIC_NAME_MAX);
  });
});
