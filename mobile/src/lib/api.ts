import { createTRPCClient, httpBatchLink } from '@trpc/client';
import superjson from 'superjson';
import * as SecureStore from 'expo-secure-store';

// Tipagem manual deliberadamente pequena: importar o router do servidor arrastaria
// dependências Node/Drizzle para o grafo de tipos do app nativo.
export type MobileRouter = any;
export const API_URL = process.env.EXPO_PUBLIC_API_URL;
export const API_BASE_URL = (API_URL || 'https://api.example.com/api/trpc').replace(/\/api\/trpc\/?$/, '');
export const TOKEN_KEY = 'nexo-session-token';

export const trpc: any = createTRPCClient<MobileRouter>({
  links: [httpBatchLink({
    url: API_URL || 'https://api.example.com/api/trpc',
    transformer: superjson,
    headers: async () => {
      const token = await SecureStore.getItemAsync(TOKEN_KEY);
      return token ? { 'x-nexo-token': token } : {};
    },
  })],
});

export async function uploadWithToken(
  url: string,
  body: BodyInit,
  contentType?: string,
  method: 'POST' | 'PUT' = 'PUT',
) {
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  return fetch(url, { method, body, headers: {
    ...(token ? { 'x-nexo-token': token } : {}),
    ...(contentType ? { 'Content-Type': contentType } : {}),
  } });
}
