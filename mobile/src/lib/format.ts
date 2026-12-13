function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function parse(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "14:05" */
export function formatTime(iso: string): string {
  const date = parse(iso);
  if (!date) return "";
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "14:05" hoje, "Ontem" ontem, "12/03" no ano corrente, "12/03/2025" antes. */
export function formatListDate(iso: string, now: Date = new Date()): string {
  const date = parse(iso);
  if (!date) return "";
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  const time = date.getTime();
  if (time >= startOfToday) return formatTime(iso);
  if (time >= startOfToday - day) return "Ontem";
  const dayMonth = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
  return date.getFullYear() === now.getFullYear() ? dayMonth : `${dayMonth}/${date.getFullYear()}`;
}

/** Separa a data da mensagem para os divisores do chat. */
export function formatDayLabel(iso: string, now: Date = new Date()): string {
  const date = parse(iso);
  if (!date) return "";
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  const time = date.getTime();
  if (time >= startOfToday) return "Hoje";
  if (time >= startOfToday - day) return "Ontem";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function dayKey(iso: string): string {
  const date = parse(iso);
  if (!date) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function firstName(name: string | null | undefined, fallback = ""): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return fallback;
  return trimmed.split(/\s+/)[0];
}

export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? "" : "";
  return `${first}${last}`.toUpperCase();
}
