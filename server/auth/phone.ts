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
