import * as SecureStore from "expo-secure-store";
import { getApiConfig, parseApiUrl, setApiConfig } from "./config";

const SERVER_KEY = "nexo-server-url";

/** Endereço salvo pelo usuário na primeira configuração ou ao trocar de servidor. */
export async function readServerUrl(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(SERVER_KEY);
  } catch {
    return null;
  }
}

export async function writeServerUrl(url: string | null): Promise<void> {
  if (url) await SecureStore.setItemAsync(SERVER_KEY, url);
  else await SecureStore.deleteItemAsync(SERVER_KEY);
}

/** Persiste e ativa uma URL admin somente após validar o endpoint tRPC. */
export async function applyGlobalServerUrl(
  rawUrl: string,
  persist: (url: string | null) => Promise<void> = writeServerUrl
): Promise<boolean> {
  const parsed = parseApiUrl(rawUrl);
  if (!parsed.url || parsed.url === getApiConfig().url) return false;
  await persist(parsed.url);
  setApiConfig(parsed);
  return true;
}
