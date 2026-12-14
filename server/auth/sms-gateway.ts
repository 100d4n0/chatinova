export class SmsGatewayOperationalError extends Error {
  constructor(message = "Gateway SMS indisponível; configure SMS_GATEWAY_URL e SMS_GATEWAY_API_KEY no servidor.") {
    super(message);
    this.name = "SmsGatewayOperationalError";
  }
}

export function getSmsGatewayConfig(env: NodeJS.ProcessEnv = process.env) {
  const baseUrl = env.SMS_GATEWAY_URL?.trim().replace(/\/$/, "");
  const apiKey = env.SMS_GATEWAY_API_KEY?.trim();
  if (!baseUrl || !apiKey) throw new SmsGatewayOperationalError();
  let parsed: URL;
  try { parsed = new URL(baseUrl); } catch { throw new SmsGatewayOperationalError("SMS_GATEWAY_URL inválida."); }
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1")
    throw new SmsGatewayOperationalError("SMS_GATEWAY_URL deve usar HTTPS.");
  return { baseUrl, apiKey };
}

export async function sendSms(to: string, text: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const { baseUrl, apiKey } = getSmsGatewayConfig();
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/messages`, {
      method: "POST",
      headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ to, text }),
    });
  } catch {
    throw new SmsGatewayOperationalError("Não foi possível alcançar o gateway SMS.");
  }
  if (response.status !== 202) throw new SmsGatewayOperationalError(`Gateway SMS recusou a solicitação (HTTP ${response.status}).`);
}
