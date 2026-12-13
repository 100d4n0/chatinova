import { describe, expect, it } from "vitest";
import { resolveLoginDisplayName } from "./display-name";

describe("resolveLoginDisplayName", () => {
  const phone = "+5511999999999";
  const username = "uxmqjfiABC123";

  it("usa o telefone e sinaliza que falta escolher um nome em uma conta nova", () => {
    expect(
      resolveLoginDisplayName({ currentName: null, username, phone })
    ).toEqual({ name: phone, needsName: true });
  });

  it("usa o nome informado durante a verificação do SMS", () => {
    expect(
      resolveLoginDisplayName({
        currentName: null,
        username,
        phone,
        requestedName: "  Ana Souza  ",
      })
    ).toEqual({ name: "Ana Souza", needsName: false });
  });

  it("troca um nome automático antigo pelo telefone", () => {
    expect(
      resolveLoginDisplayName({
        currentName: "Usuário xmqjfi",
        username,
        phone,
      })
    ).toEqual({ name: phone, needsName: true });
  });

  it("preserva o nome escolhido anteriormente quando nenhum novo é informado", () => {
    expect(
      resolveLoginDisplayName({
        currentName: "Ana Souza",
        username,
        phone,
      })
    ).toEqual({ name: "Ana Souza", needsName: false });
  });

  it("permite atualizar um nome existente se a pessoa informar outro no login", () => {
    expect(
      resolveLoginDisplayName({
        currentName: "Ana Souza",
        username,
        phone,
        requestedName: "Maria Lima",
      })
    ).toEqual({ name: "Maria Lima", needsName: false });
  });
});
