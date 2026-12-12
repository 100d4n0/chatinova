export function normalizePhone(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

export function normalizePhoneSearch(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function normalizeUsernameSearch(value: string): string | null {
  const term = value.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{3,24}$/.test(term) ? term : null;
}

export function isPhoneColumnMissing(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth++) {
    const item = current as { code?: unknown; errno?: unknown; message?: unknown; cause?: unknown };
    const message = String(item.message ?? current).toLowerCase();
    if ((item.code === "ER_BAD_FIELD_ERROR" || Number(item.errno) === 1054) && message.includes("phone")) return true;
    if (/unknown column[^\n]*phone|phone[^\n]*(doesn't exist|does not exist)/i.test(message)) return true;
    current = item.cause;
  }
  return false;
}
