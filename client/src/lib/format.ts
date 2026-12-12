import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";

export type RouterOutputs = inferRouterOutputs<AppRouter>;
export type ConversationSummary = RouterOutputs["chat"]["conversations"][number];
export type MessageView = RouterOutputs["chat"]["messages"]["messages"][number];
export type ConversationHeader = RouterOutputs["chat"]["header"];
export type MemberView = RouterOutputs["chat"]["members"][number];
export type PublicUser = RouterOutputs["chat"]["searchUsers"][number];
export type Account = NonNullable<RouterOutputs["auth"]["me"]>;
export type NotificationItem = RouterOutputs["chat"]["notifications"]["items"][number];

const timeFormatter = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dayFormatter = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });
const fullDayFormatter = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "long" });

export function formatTime(iso: string): string {
  return timeFormatter.format(new Date(iso));
}

export function formatListTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return timeFormatter.format(date);
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
  if (diffDays < 7) return date.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return dayFormatter.format(date);
}

export function dayKey(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function formatDayLabel(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Hoje";
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (date.toDateString() === yesterday.toDateString()) return "Ontem";
  return fullDayFormatter.format(date);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.round(seconds ?? 0));
  const min = Math.floor(total / 60);
  const sec = total % 60;
  return `${min}:${sec.toString().padStart(2, "0")}`;
}

export function initials(name: string | null | undefined, fallback = "?"): string {
  const clean = (name ?? "").trim();
  if (!clean) return fallback.toUpperCase();
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function conversationSubtitle(conversation: ConversationSummary): string {
  const last = conversation.lastMessage;
  if (!last) {
    if (conversation.kind === "channel") return "Canal de transmissão";
    if (conversation.kind === "group") return `${conversation.memberCount} membros`;
    return conversation.peer?.online ? "online" : conversation.peer?.lastSeenLabel ?? "Conversa direta";
  }
  if (conversation.kind === "direct" || last.senderId === null) return last.preview;
  const firstName = last.senderName?.split(" ")[0];
  return firstName ? `${firstName}: ${last.preview}` : last.preview;
}

export const EMOJI_SET = [
  "👍", "❤️", "😂", "🔥", "🎉", "😮", "😢", "👏",
  "✅", "🚀", "👀", "🙏", "😊", "🤝", "💡", "📌",
  "😍", "🤔", "😅", "🙌", "💪", "⭐", "☕", "🌱",
];
