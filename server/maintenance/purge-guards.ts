export const PURGE_CONFIRMATION_FLAG = "--confirm-delete-unverified-accounts";
export type PurgeOptions = { apply: boolean; expectedHash?: string; backupRef?: string; confirm: boolean; help: boolean };

export function parsePurgeArgs(args: string[]): PurgeOptions {
  const result: PurgeOptions = { apply: false, confirm: false, help: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (i === 0 && arg === "--") continue;
    if (arg === "--help" || arg === "-h") result.help = true;
    else if (arg === "--apply") result.apply = true;
    else if (arg === PURGE_CONFIRMATION_FLAG) result.confirm = true;
    else if (arg === "--expected-plan-hash" || arg === "--backup-ref") {
      const value = args[++i];
      if (!value || value.startsWith("--")) throw new Error("Parâmetro obrigatório ausente");
      if (arg === "--expected-plan-hash") result.expectedHash = value;
      else result.backupRef = value;
    } else throw new Error("Argumento desconhecido");
  }
  return result;
}

export function validatePurgeOptions(options: PurgeOptions): void {
  if (!options.apply && (options.expectedHash || options.backupRef || options.confirm)) {
    throw new Error("As opções de execução exigem --apply");
  }
  if (options.apply && (!options.expectedHash || !/^[a-f0-9]{64}$/i.test(options.expectedHash) || !options.backupRef?.trim() || !options.confirm)) {
    throw new Error("Aplicação exige --expected-plan-hash, --backup-ref e a confirmação literal");
  }
}
