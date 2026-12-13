import { describe, expect, it } from "vitest";
import { firstName, formatDayLabel, formatListDate, formatTime, initials } from "./format";

const now = new Date(2025, 2, 10, 12, 0, 0); // 10/03/2025 12:00 (horário local)

describe("formatTime", () => {
  it("usa dois dígitos", () => {
    expect(formatTime(new Date(2025, 2, 10, 9, 5).toISOString())).toBe("09:05");
    expect(formatTime(new Date(2025, 2, 10, 18, 42).toISOString())).toBe("18:42");
  });

  it("ignora data inválida", () => {
    expect(formatTime("não é data")).toBe("");
  });
});

describe("formatListDate", () => {
  it("mostra a hora de hoje", () => {
    expect(formatListDate(new Date(2025, 2, 10, 8, 3).toISOString(), now)).toBe("08:03");
  });

  it("mostra Ontem", () => {
    expect(formatListDate(new Date(2025, 2, 9, 23, 59).toISOString(), now)).toBe("Ontem");
  });

  it("mostra dia/mês no mesmo ano", () => {
    expect(formatListDate(new Date(2025, 1, 1, 10, 0).toISOString(), now)).toBe("01/02");
  });

  it("mostra dia/mês/ano em outro ano", () => {
    expect(formatListDate(new Date(2024, 1, 1, 10, 0).toISOString(), now)).toBe("01/02/2024");
  });
});

describe("formatDayLabel", () => {
  it("rotula hoje e ontem", () => {
    expect(formatDayLabel(new Date(2025, 2, 10, 1, 0).toISOString(), now)).toBe("Hoje");
    expect(formatDayLabel(new Date(2025, 2, 9, 1, 0).toISOString(), now)).toBe("Ontem");
    expect(formatDayLabel(new Date(2025, 0, 2, 1, 0).toISOString(), now)).toBe("02/01/2025");
  });
});

describe("nome e iniciais", () => {
  it("extrai o primeiro nome", () => {
    expect(firstName("Maria da Silva")).toBe("Maria");
    expect(firstName(null, "fallback")).toBe("fallback");
  });

  it("extrai iniciais", () => {
    expect(initials("Maria da Silva")).toBe("MS");
    expect(initials("Ana")).toBe("A");
    expect(initials("")).toBe("?");
  });
});
