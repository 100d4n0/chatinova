import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const VERSION = "v1";
const AAD = Buffer.from("chatinova:admin-settings:v1", "utf8");

function masterSecret(override?: string): string {
  if (override !== undefined) {
    if (!override) throw new Error("Chave de criptografia vazia.");
    return override;
  }
  const secret = process.env.ADMIN_SETTINGS_ENCRYPTION_KEY?.trim() || process.env.MANUS_JWT_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (!secret) throw new Error("Armazenamento seguro indisponível. Configure ADMIN_SETTINGS_ENCRYPTION_KEY ou um segredo estável do servidor.");
  return secret;
}

function deriveKey(secret: string): Buffer {
  return createHash("sha256")
    .update("chatinova/admin-settings/encryption-key/v1\0", "utf8")
    .update(secret, "utf8")
    .digest();
}

export function hasSecretEncryptionKey(): boolean {
  return Boolean(process.env.ADMIN_SETTINGS_ENCRYPTION_KEY?.trim() || process.env.MANUS_JWT_SECRET?.trim() || process.env.SESSION_SECRET?.trim());
}

/** AES-256-GCM; o formato versionado guarda apenas IV, tag e ciphertext. */
export function encryptSecret(plaintext: string, secretOverride?: string): string {
  if (!plaintext) throw new Error("Informe uma chave de API válida.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(masterSecret(secretOverride)), iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptSecret(envelope: string, secretOverride?: string): string {
  const [version, ivText, tagText, ciphertextText, extra] = envelope.split(".");
  if (version !== VERSION || !ivText || !tagText || ciphertextText === undefined || extra !== undefined) {
    throw new Error("Formato de segredo criptografado inválido.");
  }
  try {
    const iv = Buffer.from(ivText, "base64url");
    const tag = Buffer.from(tagText, "base64url");
    const ciphertext = Buffer.from(ciphertextText, "base64url");
    if (iv.length !== 12 || tag.length !== 16) throw new Error("invalid envelope");
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(masterSecret(secretOverride)), iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("Não foi possível decifrar a chave do gateway SMS. Verifique a chave estável de criptografia do servidor ou substitua a chave no painel.");
  }
}
