export function normalizePhone(value: string): string | null {
  const input = value.trim();
  if (!input || !/^[+0-9() .-]+$/.test(input)) return null;
  const digits = input.replace(/\D/g, "");
  // A local 10/11-digit number is Brazilian by default. An explicit +E.164
  // value remains international; a typed 55 country code is accepted as-is.
  let international: string;
  if (input.startsWith("+")) international = digits;
  else if (
    digits.startsWith("55") &&
    (digits.length === 12 || digits.length === 13)
  )
    international = digits;
  else if (digits.length === 10 || digits.length === 11)
    international = `55${digits}`;
  else return null;
  if (
    international.length < 8 ||
    international.length > 15 ||
    international.startsWith("0")
  )
    return null;
  return `+${international}`;
}

export function normalizePhoneSearch(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function normalizeUsernameSearch(value: string): string | null {
  const term = value.trim().replace(/^@/, "").toLowerCase();
  const isHandle = /^[a-z0-9._]{3,24}$/.test(term);
  const isPhoneHandle = /^\+[1-9]\d{7,14}$/.test(term);
  return isHandle || isPhoneHandle ? term : null;
}

export function isPhoneColumnMissing(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth++) {
    const item = current as {
      code?: unknown;
      errno?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    const message = String(item.message ?? current).toLowerCase();
    if (
      (item.code === "ER_BAD_FIELD_ERROR" || Number(item.errno) === 1054) &&
      message.includes("phone")
    )
      return true;
    if (
      /unknown column[^\n]*phone|phone[^\n]*(doesn't exist|does not exist)/i.test(
        message
      )
    )
      return true;
    current = item.cause;
  }
  return false;
}
