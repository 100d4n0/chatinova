import * as SecureStore from "expo-secure-store";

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
