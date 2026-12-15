const TRPC_PATH = "/api/trpc";

export type ApiConfig = {
  /** URL normalizada, terminando em /api/trpc, ou null quando ainda não configurada. */
  url: string | null;
  /** Explicação pronta para exibir quando url é null. */
  error: string | null;
};

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|10\.0\.2\.2|10\.0\.3\.2|\[::1\])(:\d+)?$/i;
const PRIVATE_HOST =
  /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/;
const ABSOLUTE_URL = /^(https?):\/\/([^/?#\s]+)([^?#\s]*)$/;

/** Valida o texto digitado pelo usuário (ou embutido no build) como URL tRPC. */
export function parseApiUrl(raw: string): ApiConfig {
  const value = raw.trim();
  if (!value) {
    return { url: null, error: "Informe o endereço do servidor." };
  }
  if (value.includes("example.com")) {
    return {
      url: null,
      error: "Troque o endereço de exemplo pelo endereço real do seu servidor.",
    };
  }

  const match = ABSOLUTE_URL.exec(value);
  if (!match) {
    return {
      url: null,
      error: `Endereço inválido: "${value}". Use o formato https://seu-dominio.com/api/trpc.`,
    };
  }

  const [, protocol, host, rawPath] = match;
  const path = rawPath.replace(/\/+$/, "");
  if (path !== TRPC_PATH) {
    return {
      url: null,
      error: `O endereço precisa terminar em ${TRPC_PATH}. Exemplo: https://seu-dominio.com${TRPC_PATH}.`,
    };
  }
  // HTTP é aceito em desenvolvimento e em endereços locais/privados (testes de rede);
  // para qualquer domínio público o token só trafega por HTTPS.
  const localHost = LOOPBACK_HOST.test(host) || PRIVATE_HOST.test(host);
  if (protocol === "http" && !__DEV__ && !localHost) {
    return {
      url: null,
      error:
        "Em builds de produção o servidor precisa usar HTTPS. HTTP só é aceito em localhost ou em endereços de rede privada.",
    };
  }

  return { url: `${protocol}://${host}${TRPC_PATH}`, error: null };
}

/** URL padrão embutida no build (EXPO_PUBLIC_API_URL). Vazio = configurar no aparelho. */
export const buildApiConfig: ApiConfig = process.env.EXPO_PUBLIC_API_URL?.trim()
  ? parseApiUrl(process.env.EXPO_PUBLIC_API_URL)
  : { url: null, error: null };

let activeConfig: ApiConfig = buildApiConfig;

/** Configuração em uso: padrão do build ou a salva pelo usuário no aparelho. */
export function getApiConfig(): ApiConfig {
  return activeConfig;
}

/** Resolve uma rota HTTP usando sempre o host selecionado no momento da chamada. */
export function getApiHttpUrl(path: string): string {
  const { url, error } = getApiConfig();
  if (!url) throw new Error(error ?? "Informe o endereço do servidor.");
  const origin = new URL(url).origin;
  return new URL(path, `${origin}/`).toString();
}

export function setApiConfig(config: ApiConfig): void {
  activeConfig = config;
}

/** Usado para validar textos antigos salvos no aparelho. */
export function isApiUrl(value: string | null | undefined): boolean {
  return Boolean(value && parseApiUrl(value).url);
}

/** Host exibido na interface, sem protocolo nem caminho. */
export function apiHost(config: ApiConfig = activeConfig): string {
  if (!config.url) return "";
  return config.url.replace(/^https?:\/\//, "").replace(/\/api\/trpc$/, "");
}
