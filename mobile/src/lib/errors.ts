import { TRPCClientError } from "@trpc/client";

export class AppError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
  }
}

const NETWORK_FAILURE =
  /failed to fetch|network request failed|networkerror|load failed|timeout|timed out|aborted|unable to resolve host/i;

const OFFLINE_MESSAGE =
  "Sem conexão com o servidor. Verifique sua internet e tente novamente.";

function messageOf(error: unknown): string {
  if (error instanceof TRPCClientError) {
    const shape = error.shape as { message?: string } | undefined;
    return shape?.message || error.message || "";
  }
  if (error instanceof Error) return error.message || "";
  return "";
}

/** Converte qualquer erro em uma mensagem em português adequada à interface. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const code = error instanceof TRPCClientError ? error.data?.code : undefined;
  const message = messageOf(error);
  if (!message) return new AppError("Não foi possível concluir a operação.", code);
  if (NETWORK_FAILURE.test(message)) return new AppError(OFFLINE_MESSAGE, code);
  return new AppError(message, code);
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof TRPCClientError && error.data?.code === "UNAUTHORIZED";
}
