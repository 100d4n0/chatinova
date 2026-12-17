import { eq } from "drizzle-orm";
import { adminAuditLog, appSettings } from "../../drizzle/schema";
import { getDb } from "../db";
import { decryptSecret, encryptSecret, hasSecretEncryptionKey } from "./secrets";

const SETTINGS_ID = 1;
const MOBILE_API_PATH = "/api/trpc";
export const DEFAULT_SMS_MESSAGE_TEMPLATE = "Seu código Chatinova é {{code}}. Ele expira em 5 minutos.";

type SettingsRow = typeof appSettings.$inferSelect;
export type StoredSmsGatewayConfig = { baseUrl: string | null; apiKey: string | null };

export function validateSmsMessageTemplate(raw: string): string {
  const value = raw.trim();
  if (!value) return DEFAULT_SMS_MESSAGE_TEMPLATE;
  if (value.length > 320) throw new Error("A mensagem SMS pode ter no máximo 320 caracteres.");
  if (!value.includes("{{code}}")) throw new Error("A mensagem SMS precisa conter o marcador {{code}}.");
  return value;
}

export function renderSmsMessage(template: string, code: string): string {
  return template.replaceAll("{{code}}", code);
}

async function getSettingsRow(): Promise<SettingsRow | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, SETTINGS_ID))
    .limit(1);
  return row ?? null;
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db;
}

function localMobileHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1") return true;
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return parts[0] === 10 ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31);
}

function parseAdminUrl(raw: string, label: string): URL | null {
  const value = raw.trim();
  if (!value) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label}: informe uma URL absoluta válida.`);
  }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(`${label}: use uma URL HTTP/HTTPS sem credenciais, parâmetros ou fragmento.`);
  }
  return parsed;
}

/** URL tRPC que poderá ser anunciada publicamente aos apps móveis. */
export function validateMobileApiUrl(raw: string): string | null {
  const parsed = parseAdminUrl(raw, "URL da API móvel");
  if (!parsed) return null;
  const path = parsed.pathname.replace(/\/+$/, "");
  if (path !== MOBILE_API_PATH) {
    throw new Error(`URL da API móvel: o caminho deve terminar em ${MOBILE_API_PATH}.`);
  }
  if (parsed.protocol === "http:" && !localMobileHost(parsed.hostname)) {
    throw new Error("URL da API móvel: HTTP só é permitido para endereços locais ou privados; use HTTPS para domínios públicos.");
  }
  return `${parsed.origin}${MOBILE_API_PATH}`;
}

/** URL-base do gateway; sendSms acrescenta /api/v1/messages. */
export function validateSmsGatewayUrl(raw: string): string | null {
  const parsed = parseAdminUrl(raw, "URL do gateway SMS");
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && (host === "localhost" || host === "127.0.0.1" || host === "::1"))) {
    throw new Error("URL do gateway SMS: use HTTPS; HTTP só é permitido em localhost.");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function validEnvironmentMobileUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env.MOBILE_API_URL?.trim();
  if (!value) return null;
  try {
    return validateMobileApiUrl(value);
  } catch {
    return null;
  }
}

/** Configuração pública, sem dados de autenticação do gateway. */
export async function getMobileApiUrl(): Promise<string | null> {
  const row = await getSettingsRow();
  return row?.mobileApiUrl ?? validEnvironmentMobileUrl();
}

/** Esta função é somente server-side; nunca serializar o valor devolvido ao cliente. */
export async function getStoredSmsGatewayConfig(): Promise<StoredSmsGatewayConfig | null> {
  const row = await getSettingsRow();
  if (!row) return null;
  const apiKey = row.smsGatewayApiKeyEncrypted
    ? decryptSecret(row.smsGatewayApiKeyEncrypted)
    : null;
  return { baseUrl: row.smsGatewayUrl, apiKey };
}

/** Projeção sem ciphertext ou chave clara, testável sem conexão com o banco. */
export function presentAdminSettings(row: SettingsRow | null, env: NodeJS.ProcessEnv = process.env) {
  const mobileApiUrl = row?.mobileApiUrl ?? validEnvironmentMobileUrl(env);
  const hasDatabaseGateway = Boolean(row?.smsGatewayUrl || row?.smsGatewayApiKeyEncrypted);
  const environmentHasSmsPair = Boolean(env.SMS_GATEWAY_URL?.trim() && env.SMS_GATEWAY_API_KEY?.trim());
  const smsGatewayUrl = hasDatabaseGateway
    ? row?.smsGatewayUrl ?? ""
    : env.SMS_GATEWAY_URL?.trim() ?? "";
  const smsApiKeyConfigured = Boolean(row?.smsGatewayApiKeyEncrypted || (!hasDatabaseGateway && environmentHasSmsPair));
  return {
    mobileApiUrl: mobileApiUrl ?? "",
    mobileApiUrlSource: row?.mobileApiUrl ? "admin" as const : mobileApiUrl ? "environment" as const : "none" as const,
    smsGatewayUrl,
    smsGatewayUrlSource: row?.smsGatewayUrl ? "admin" as const : !hasDatabaseGateway && env.SMS_GATEWAY_URL?.trim() ? "environment" as const : "none" as const,
    smsApiKeyConfigured,
    smsApiKeySource: row?.smsGatewayApiKeyEncrypted ? "admin" as const : !hasDatabaseGateway && environmentHasSmsPair ? "environment" as const : "none" as const,
    smsMessageTemplate: row?.smsMessageTemplate || DEFAULT_SMS_MESSAGE_TEMPLATE,
    secretStorageReady: hasSecretEncryptionKey(),
    updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}

/** O painel recebe apenas URLs e indicadores de presença; jamais ciphertext ou chave. */
export async function getAdminSettings() {
  const db = await requireDb();
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, SETTINGS_ID))
    .limit(1);
  return presentAdminSettings(row ?? null);
}

export async function getSmsMessageTemplate(): Promise<string> {
  const row = await getSettingsRow();
  return row?.smsMessageTemplate || DEFAULT_SMS_MESSAGE_TEMPLATE;
}

export type AdminSettingsInput = {
  mobileApiUrl?: string;
  smsGatewayUrl?: string;
  smsApiKey?: string;
  smsMessageTemplate?: string;
  useEnvironmentSms?: boolean;
};

export async function updateAdminSettings(actorId: number, input: AdminSettingsInput) {
  const db = await requireDb();
  const [existing] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, SETTINGS_ID))
    .limit(1);

  const mobileApiUrl = input.mobileApiUrl === undefined
    ? existing?.mobileApiUrl ?? null
    : validateMobileApiUrl(input.mobileApiUrl);
  let smsGatewayUrl = input.useEnvironmentSms
    ? null
    : input.smsGatewayUrl === undefined
      ? existing?.smsGatewayUrl ?? null
      : validateSmsGatewayUrl(input.smsGatewayUrl);
  let encryptedKey = input.useEnvironmentSms
    ? null
    : existing?.smsGatewayApiKeyEncrypted ?? null;

  const newKey = input.smsApiKey?.trim();
  const smsMessageTemplate = input.smsMessageTemplate === undefined
    ? existing?.smsMessageTemplate || DEFAULT_SMS_MESSAGE_TEMPLATE
    : validateSmsMessageTemplate(input.smsMessageTemplate);
  if (!input.useEnvironmentSms && newKey) encryptedKey = encryptSecret(newKey);
  if (!smsGatewayUrl) encryptedKey = null;
  if (smsGatewayUrl && !encryptedKey) {
    throw new Error("Informe a API key do gateway SMS. Deixe o campo em branco somente quando já houver uma chave salva no painel.");
  }

  const now = new Date();
  await db.transaction(async tx => {
    await tx
      .insert(appSettings)
      .values({
        id: SETTINGS_ID,
        mobileApiUrl,
        smsGatewayUrl,
        smsGatewayApiKeyEncrypted: encryptedKey,
        smsMessageTemplate,
        updatedBy: actorId,
        updatedAt: now,
      })
      .onDuplicateKeyUpdate({
        set: {
          mobileApiUrl,
          smsGatewayUrl,
          smsGatewayApiKeyEncrypted: encryptedKey,
          smsMessageTemplate,
          updatedBy: actorId,
          updatedAt: now,
        },
      });
    await tx.insert(adminAuditLog).values({
      actorId,
      action: "settings.update",
      detail: "Atualizou configurações da API móvel e do gateway SMS",
    });
  });

  return getAdminSettings();
}
