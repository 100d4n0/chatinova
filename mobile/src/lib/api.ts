import { createTRPCClient, httpBatchLink } from "@trpc/client";
import AsyncStorage from "@react-native-async-storage/async-storage";
import superjson from "superjson";
import * as SecureStore from "expo-secure-store";
import { getApiConfig } from "./config";
import type { MobileRouter } from "./contract";
import { AppError, isUnauthorized, toAppError } from "./errors";

export const TOKEN_KEY = "nexo-session-token";
export const PENDING_OTP_KEY = "nexo-pending-otp";
/** Compatibilidade para telas que precisam exibir a origem embutida no build. */
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL || "https://api.example.com/api/trpc").replace(/\/api\/trpc\/?$/, "");

let unauthorizedHandler: (() => void) | null = null;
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

/** Recria o cliente quando o servidor selecionado no aparelho muda. */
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
              return { "x-client-platform": "mobile", ...(token ? { "x-nexo-token": token } : {}) };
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

/**
 * Proxy para as telas da branch (stories, áudio, contatos, pastas, tópicos e
 * segurança). As chamadas continuam usando a URL dinâmica, o token seguro e
 * o mesmo tratamento centralizado de sessão expirada das operações tipadas.
 */
function makeTrpcProxy(path: string[]): any {
  return new Proxy(function () {}, {
    get(target, property) {
      if (property === "then") return undefined;
      if (typeof property === "symbol") return Reflect.get(target, property);
      return makeTrpcProxy([...path, String(property)]);
    },
    apply(_target, _thisArg, args) {
      const method = path[path.length - 1];
      const procedurePath = path.slice(0, -1);
      return call(async trpcClient => {
        let procedure: any = trpcClient;
        for (const part of procedurePath) procedure = procedure[part];
        if (!method || typeof procedure[method] !== "function") {
          throw new AppError(`Procedimento mobile inválido: ${procedurePath.join(".")}.${method ?? ""}`);
        }
        return procedure[method](...args);
      });
    },
  });
}

export const trpc: any = makeTrpcProxy([]);

/** Operações principais com contrato local tipado e erros normalizados. */
export const api = {
  me: () => call(trpcClient => trpcClient.auth.me.query()),
  requestOtp: (phone: string) => call(trpcClient => trpcClient.auth.requestOtp.mutate({ phone })),
  verifyOtp: (phone: string, code: string, name?: string) =>
    call(trpcClient => trpcClient.auth.verifyOtp.mutate({ phone, code, ...(name ? { name } : {}) })),
  logout: () => call(trpcClient => trpcClient.auth.logout.mutate()),
  conversations: () => call(trpcClient => trpcClient.chat.conversations.query()),
  searchUsers: (query: string) => call(trpcClient => trpcClient.chat.searchUsers.query({ query })),
  startDirect: (peerId: number) => call(trpcClient => trpcClient.chat.startDirect.mutate({ peerId })),
  header: (conversationId: number) => call(trpcClient => trpcClient.chat.header.query({ conversationId })),
  callHistory: (conversationId: number, limit = 30) => call(trpcClient => trpcClient.chat.callHistory.query({ conversationId, limit })),
  messages: (conversationId: number, beforeId?: number) =>
    call(trpcClient => trpcClient.chat.messages.query({ conversationId, limit: 100, ...(beforeId ? { beforeId } : {}) })),
  send: (conversationId: number, body: string) =>
    call(trpcClient => trpcClient.chat.send.mutate({ conversationId, body, kind: "text" })),
  react: (messageId: number, emoji: string) => call(trpcClient => trpcClient.chat.react.mutate({ messageId, emoji })),
  markRead: (conversationId: number) => call(trpcClient => trpcClient.chat.markRead.mutate({ conversationId })),
};

/** Upload autenticado compatível com endpoints HTTP que exigem token. */
export async function uploadWithToken(
  url: string,
  body: BodyInit,
  contentType?: string,
  method: "POST" | "PUT" = "PUT",
) {
  const token = await readToken();
  return fetch(url, {
    method,
    body,
    headers: {
      ...(token ? { "x-nexo-token": token } : {}),
      ...(contentType ? { "Content-Type": contentType } : {}),
    },
  });
}
