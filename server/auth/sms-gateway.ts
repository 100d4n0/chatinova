import { getStoredSmsGatewayConfig } from "../admin/settings";

export class SmsGatewayOperationalError extends Error {
  constructor(message = "Gateway SMS indisponível; configure a URL e a chave no painel administrativo ou no servidor.") {
    super(message);
    this.name = "SmsGatewayOperationalError";
  }
}

export type SmsGatewayConfig = { baseUrl: string; apiKey: string };

function validateConfig(baseUrlValue: string, apiKeyValue: string): SmsGatewayConfig {
  const baseUrl = baseUrlValue.trim().replace(/\/+$/, "");
  const apiKey = apiKeyValue.trim();
  if (!baseUrl || !apiKey) throw new SmsGatewayOperationalError();
  let parsed: URL;
  try { parsed = new URL(baseUrl); } catch { throw new SmsGatewayOperationalError("URL do gateway SMS inválida."); }
  if ((parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname.replace(/^\[|\]$/g, "")))) || parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new SmsGatewayOperationalError("URL do gateway SMS deve usar HTTPS (HTTP só é permitido em localhost).");
  }
  return { baseUrl, apiKey };
}

/** Configuração do painel tem precedência como par completo; nunca combinar URL e chave de fontes distintas. */
export async function getSmsGatewayConfig(env: NodeJS.ProcessEnv = process.env): Promise<SmsGatewayConfig> {
  let stored;
  try {
    stored = await getStoredSmsGatewayConfig();
  } catch (error) {
    if (error instanceof Error && /decifrar|criptograf/i.test(error.message)) {
      throw new SmsGatewayOperationalError("A chave SMS salva não pode ser lida. Substitua-a no painel administrativo ou restaure a chave de criptografia do servidor.");
    }
    throw new SmsGatewayOperationalError("Não foi possível carregar a configuração segura do gateway SMS.");
  }

  if (stored && (stored.baseUrl || stored.apiKey)) {
    if (!stored.baseUrl || !stored.apiKey) {
      const environmentUrl = env.SMS_GATEWAY_URL?.trim() ?? "";
      const environmentKey = env.SMS_GATEWAY_API_KEY?.trim() ?? "";
      if (environmentUrl && environmentKey) return validateConfig(environmentUrl, environmentKey);
      throw new SmsGatewayOperationalError("A configuração SMS do painel está incompleta. Informe URL e chave ou volte à configuração do servidor.");
    }
    return validateConfig(stored.baseUrl, stored.apiKey);
  }

  return validateConfig(env.SMS_GATEWAY_URL ?? "", env.SMS_GATEWAY_API_KEY ?? "");
}

export async function sendSms(to: string, text: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const { baseUrl, apiKey } = await getSmsGatewayConfig();
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/messages`, {
      method: "POST",
      redirect: "error",
      headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ to, text }),
    });
  } catch {
    throw new SmsGatewayOperationalError("Não foi possível alcançar o gateway SMS.");
  }
  if (response.status !== 202) throw new SmsGatewayOperationalError(`Gateway SMS recusou a solicitação (HTTP ${response.status}).`);
}
