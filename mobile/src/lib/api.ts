import { createTRPCClient, httpBatchLink } from "@trpc/client";
import AsyncStorage from "@react-native-async-storage/async-storage";
import superjson from "superjson";
import * as SecureStore from "expo-secure-store";
import { getApiConfig } from "./config";
import type { MobileRouter } from "./contract";
import { AppError, isUnauthorized, toAppError } from "./errors";

export const TOKEN_KEY = "nexo-session-token";
export const PENDING_OTP_KEY = "nexo-pending-otp";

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

export async function readPendingOtp(): Promise<{ phone: string; cooldownUntil: number } | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_OTP_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { phone?: unknown; createdAt?: unknown; cooldownUntil?: unknown };
    if (typeof value.phone !== "string" || typeof value.createdAt !== "number" || Date.now() - value.createdAt > 10 * 60 * 1000) {
      await AsyncStorage.removeItem(PENDING_OTP_KEY);
      return null;
    }
    return { phone: value.phone, cooldownUntil: typeof value.cooldownUntil === "number" ? value.cooldownUntil : 0 };
  } catch {
    return null;
  }
}

export async function writePendingOtp(phone: string, cooldownUntil = 0): Promise<void> {
  await AsyncStorage.setItem(PENDING_OTP_KEY, JSON.stringify({ phone, cooldownUntil, createdAt: Date.now() }));
}

export async function clearPendingOtp(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_OTP_KEY);
  } catch {
    // Um OTP antigo nunca deve bloquear a tela de login.
  }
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

  requestOtp: (phone: string) => call(trpc => trpc.auth.requestOtp.mutate({ phone })),

  verifyOtp: (phone: string, code: string, name?: string) =>
    call(trpc => trpc.auth.verifyOtp.mutate({ phone, code, ...(name ? { name } : {}) })),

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

  react: (messageId: number, emoji: string) => call(trpc => trpc.chat.react.mutate({ messageId, emoji })),

  markRead: (conversationId: number) => call(trpc => trpc.chat.markRead.mutate({ conversationId })),
};
