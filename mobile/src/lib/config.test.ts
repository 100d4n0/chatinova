import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiHost, getApiConfig, getApiHttpUrl, parseApiUrl, setApiConfig } from "./config";

beforeEach(() => {
  vi.stubGlobal("__DEV__", false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getApiHttpUrl", () => {
  it("segue o host selecionado ao trocar de servidor para endpoints protegidos", () => {
    const originalConfig = getApiConfig();
    try {
      setApiConfig(parseApiUrl("https://antigo.empresa.com/api/trpc"));
      expect(getApiHttpUrl("/api/avatars/upload")).toBe("https://antigo.empresa.com/api/avatars/upload");

      setApiConfig(parseApiUrl("https://novo.empresa.com/api/trpc"));
      expect(getApiHttpUrl("/api/avatars/upload")).toBe("https://novo.empresa.com/api/avatars/upload");
      expect(getApiHttpUrl("/api/files/42?url=1")).toBe("https://novo.empresa.com/api/files/42?url=1");
      expect(getApiHttpUrl("/api/files/43?url=1")).toBe("https://novo.empresa.com/api/files/43?url=1");
    } finally {
      setApiConfig(originalConfig);
    }
  });

  it("não monta URL HTTP sem servidor configurado", () => {
    const originalConfig = getApiConfig();
    try {
      setApiConfig({ url: null, error: null });
      expect(() => getApiHttpUrl("/api/files/42?url=1")).toThrow(/Informe o endereço/);
    } finally {
      setApiConfig(originalConfig);
    }
  });
});

describe("parseApiUrl", () => {
  it("aceita e normaliza HTTPS terminando em /api/trpc", () => {
    expect(parseApiUrl("https://chat.empresa.com/api/trpc").url).toBe("https://chat.empresa.com/api/trpc");
  });

  it("remove barras finais", () => {
    expect(parseApiUrl("https://chat.empresa.com/api/trpc///").url).toBe("https://chat.empresa.com/api/trpc");
  });

  it("aceita porta explícita", () => {
    expect(parseApiUrl("https://chat.empresa.com:8443/api/trpc").url).toBe(
      "https://chat.empresa.com:8443/api/trpc"
    );
  });

  it("rejeita endereço vazio", () => {
    const result = parseApiUrl("   ");
    expect(result.url).toBeNull();
    expect(result.error).toMatch(/Informe o endereço/);
  });

  it("rejeita endereço sem /api/trpc", () => {
    const result = parseApiUrl("https://chat.empresa.com/");
    expect(result.url).toBeNull();
    expect(result.error).toMatch(/terminar em \/api\/trpc/);
  });

  it("rejeita caminho tRPC incorreto", () => {
    expect(parseApiUrl("https://chat.empresa.com/api/outra").url).toBeNull();
  });

  it("rejeita placeholder example.com", () => {
    const result = parseApiUrl("https://api.example.com/api/trpc");
    expect(result.url).toBeNull();
    expect(result.error).toMatch(/exemplo/);
  });

  it("rejeita texto que não é URL absoluta", () => {
    expect(parseApiUrl("chat.empresa.com/api/trpc").url).toBeNull();
    expect(parseApiUrl("ftp://chat.empresa.com/api/trpc").url).toBeNull();
  });

  it("rejeita query string ou fragmento", () => {
    expect(parseApiUrl("https://chat.empresa.com/api/trpc?token=1").url).toBeNull();
    expect(parseApiUrl("https://chat.empresa.com/api/trpc#x").url).toBeNull();
  });

  it("bloqueia HTTP público em produção", () => {
    const result = parseApiUrl("http://chat.empresa.com/api/trpc");
    expect(result.url).toBeNull();
    expect(result.error).toMatch(/HTTPS/);
  });

  it("permite HTTP em localhost e rede privada", () => {
    expect(parseApiUrl("http://localhost:3000/api/trpc").url).toBe("http://localhost:3000/api/trpc");
    expect(parseApiUrl("http://10.0.2.2:3000/api/trpc").url).toBe("http://10.0.2.2:3000/api/trpc");
    expect(parseApiUrl("http://192.168.1.15/api/trpc").url).toBe("http://192.168.1.15/api/trpc");
    expect(parseApiUrl("http://172.20.0.5/api/trpc").url).toBe("http://172.20.0.5/api/trpc");
  });

  it("não confunde 172.32 com rede privada", () => {
    expect(parseApiUrl("http://172.32.0.5/api/trpc").url).toBeNull();
  });

  it("permite HTTP público em desenvolvimento", () => {
    vi.stubGlobal("__DEV__", true);
    expect(parseApiUrl("http://chat.empresa.com/api/trpc").url).toBe("http://chat.empresa.com/api/trpc");
  });
});

describe("apiHost", () => {
  it("mostra apenas o host configurado", () => {
    expect(apiHost({ url: "https://chat.empresa.com/api/trpc", error: null })).toBe("chat.empresa.com");
    expect(apiHost({ url: null, error: null })).toBe("");
  });
});
