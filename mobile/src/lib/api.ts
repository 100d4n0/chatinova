import { createTRPCClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";
import * as SecureStore from "expo-secure-store";
import { getApiConfig } from "./config";
import type { MobileRouter, RegisterInput } from "./contract";
import { AppError, isUnauthorized, toAppError } from "./errors";

export const TOKEN_KEY = "nexo-session-token";

let unauthorizedHandler: (() => void) | null = null;

/** Registra o tratamento de sessão expirada (limpa o token e volta ao login). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export async function readToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function writeToken(token: string | null): Promise<void> {
  if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

type Client = ReturnType<typeof createTRPCClient<MobileRouter>>;

let cached: { url: string; client: Client } | null = null;

/**
 * O servidor pode ser trocado no aparelho, então o cliente é recriado quando a URL muda.
 * O tRPC v11 exige a URL no momento da criação do link.
 */
function client(): Client {
  const { url, error } = getApiConfig();
  if (!url) throw new AppError(error ?? "Informe o endereço do servidor.");
  if (cached?.url !== url) {
    cached = {
      url,
      client: createTRPCClient<MobileRouter>({
        links: [
          httpBatchLink({
            url,
            transformer: superjson,
            headers: async () => {
              const token = await readToken();
              return token ? { "x-nexo-token": token } : {};
            },
          }),
        ],
      }),
    };
  }
  return cached.client;
}

async function call<T>(operation: (trpc: Client) => Promise<T>): Promise<T> {
  try {
    return await operation(client());
  } catch (error) {
    if (isUnauthorized(error)) unauthorizedHandler?.();
    throw toAppError(error);
  }
}

/** Operações usadas pelo app, já com tipos, erros normalizados e sessão tratada. */
export const api = {
  me: () => call(trpc => trpc.auth.me.query()),

  login: (email: string, password: string) => call(trpc => trpc.auth.login.mutate({ email, password })),

  register: (input: RegisterInput) => call(trpc => trpc.auth.register.mutate(input)),

  recover: (email: string, recoveryCode: string, newPassword: string) =>
    call(trpc => trpc.auth.recover.mutate({ email, recoveryCode, newPassword })),

  logout: () => call(trpc => trpc.auth.logout.mutate()),

  conversations: () => call(trpc => trpc.chat.conversations.query()),

  searchUsers: (query: string) => call(trpc => trpc.chat.searchUsers.query({ query })),

  startDirect: (peerId: number) => call(trpc => trpc.chat.startDirect.mutate({ peerId })),

  header: (conversationId: number) => call(trpc => trpc.chat.header.query({ conversationId })),

  messages: (conversationId: number, beforeId?: number) =>
    call(trpc =>
      trpc.chat.messages.query({
        conversationId,
        limit: 100,
        ...(beforeId ? { beforeId } : {}),
      })
    ),

  send: (conversationId: number, body: string) =>
    call(trpc => trpc.chat.send.mutate({ conversationId, body, kind: "text" })),

  markRead: (conversationId: number) => call(trpc => trpc.chat.markRead.mutate({ conversationId })),
};
