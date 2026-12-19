import { BrandMark, ChatAvatar } from "@/components/chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Account, NotificationItem } from "@/lib/format";
import { cn } from "@/lib/utils";
import { formatListTime } from "@/lib/format";
import { Bell, BellRing, Bot, LayoutDashboard, MessageSquare, Phone, Settings2, User, Users } from "lucide-react";
import { Link } from "wouter";

type SideRailProps = {
  account: Account;
  unreadTotal: number;
  notifications: { unread: number; items: NotificationItem[] } | undefined;
  onOpenContacts: () => void;
  onOpenCalls: () => void;
  onOpenProfile: () => void;
  onOpenNotifications: () => void;
  onMarkNotificationsRead: () => void;
  onOpenConversation: (id: number) => void;
};

export function SideRail({
  account,
  unreadTotal,
  notifications,
  onOpenContacts,
  onOpenCalls,
  onOpenProfile,
  onMarkNotificationsRead,
  onOpenConversation,
}: SideRailProps) {
  return (
    <nav className="hidden h-full w-[74px] flex-col items-center justify-between border-r border-cyan-200/10 bg-[#07182b]/80 py-4 lg:flex">
      <div className="flex flex-col items-center gap-5">
        <Link href="/" aria-label="Nexo Chat">
          <BrandMark />
        </Link>
        <div className="relative">
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10 rounded-xl bg-cyan-400/10 text-cyan-200 hover:bg-cyan-400/15"
            aria-label="Conversas"
          >
            <MessageSquare className="h-5 w-5" />
          </Button>
          {unreadTotal > 0 ? (
            <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-cyan-400 px-1 font-mono text-[10px] font-semibold text-[#04121f]">
              {unreadTotal > 99 ? "99+" : unreadTotal}
            </span>
          ) : null}
        </div>

        <Button
          variant="ghost"
          size="icon"
          onClick={onOpenContacts}
          className="h-10 w-10 rounded-xl text-muted-foreground hover:bg-white/5 hover:text-cyan-200"
          aria-label="Contatos"
          title="Contatos"
        >
          <Users className="h-5 w-5" />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={onOpenCalls}
          className="h-10 w-10 rounded-xl text-muted-foreground hover:bg-white/5 hover:text-cyan-200"
          aria-label="Ligações"
          title="Ligações"
        >
          <Phone className="h-5 w-5" />
        </Button>

        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="relative flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-white/5 hover:text-cyan-200"
              aria-label="Notificações"
            >
              <Bell className="h-5 w-5" />
              {(notifications?.unread ?? 0) > 0 ? (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-300" />
              ) : null}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" side="right" className="w-[320px] border-cyan-200/15 bg-[#0b1d33] p-0">
            <div className="flex items-center justify-between border-b border-white/8 px-3 py-2.5">
              <span className="flex items-center gap-1.5 text-[12.5px] font-medium">
                <BellRing className="h-3.5 w-3.5 text-cyan-300" /> Alertas
              </span>
              {(notifications?.unread ?? 0) > 0 ? (
                <button type="button" onClick={onMarkNotificationsRead} className="text-[11px] text-cyan-200 hover:text-cyan-100">
                  Marcar como lidos
                </button>
              ) : null}
            </div>
            <div className="chat-scroll max-h-80 overflow-y-auto">
              {(notifications?.items ?? []).length === 0 ? (
                <p className="px-3 py-8 text-center text-[12px] text-muted-foreground">Nenhum alerta por enquanto.</p>
              ) : (
                (notifications?.items ?? []).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => item.conversationId && onOpenConversation(item.conversationId)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 border-b border-white/5 px-3 py-2.5 text-left transition hover:bg-white/[0.03]",
                      !item.read && "bg-cyan-400/[0.04]"
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className={cn("h-1.5 w-1.5 rounded-full", item.read ? "bg-white/20" : "bg-cyan-300")} />
                      <span className="truncate text-[12px] font-medium">{item.title}</span>
                      <span className="ml-auto shrink-0 font-mono text-[9.5px] text-muted-foreground">
                        {formatListTime(item.createdAt)}
                      </span>
                    </span>
                    <span className="line-clamp-2 pl-3 text-[11px] text-muted-foreground">{item.body}</span>
                  </button>
                ))
              )}
            </div>
          </PopoverContent>
        </Popover>

        {account.role === "admin" ? (
          <Link
            href="/admin"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-white/5 hover:text-cyan-200"
            aria-label="Painel administrativo"
            title="Painel administrativo"
          >
            <LayoutDashboard className="h-5 w-5" />
          </Link>
        ) : null}
        <Link href="/bots" className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-white/5 hover:text-cyan-200" aria-label="Gerenciar bots" title="Gerenciar bots">
          <Bot className="h-5 w-5" />
        </Link>
      </div>

      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={onOpenProfile}
          className="rounded-full ring-2 ring-transparent transition hover:ring-cyan-300/40"
          aria-label="Seu perfil"
        >
          <ChatAvatar name={account.name ?? account.username} src={account.avatarUrl} size="md" />
        </button>
        <Button variant="ghost" size="icon" onClick={onOpenProfile} className="h-8 w-8 text-muted-foreground" aria-label="Configurações">
          <Settings2 className="h-4 w-4" />
        </Button>
      </div>
    </nav>
  );
}

type MobileNavProps = {
  account: Account;
  unreadTotal: number;
  notificationCount: number;
  chatOpen?: boolean;
  onOpenContacts: () => void;
  onOpenCalls: () => void;
  onOpenBots: () => void;
  onOpenNotifications: () => void;
  onOpenProfile: () => void;
};

export function MobileNav({ account, unreadTotal, notificationCount, chatOpen, onOpenContacts, onOpenCalls, onOpenBots, onOpenNotifications, onOpenProfile }: MobileNavProps) {
  return (
    <nav className={cn("fixed inset-x-0 bottom-0 z-30 items-center justify-around border-t border-cyan-200/10 bg-[#07182b]/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1.5 backdrop-blur lg:hidden", chatOpen ? "hidden" : "flex")}>
      <button type="button" className="flex flex-col items-center gap-0.5 px-4 py-1.5 text-cyan-200" aria-label="Conversas">
        <span className="relative">
          <MessageSquare className="h-5 w-5" />
          {unreadTotal > 0 ? (
            <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan-400 px-1 font-mono text-[9px] font-semibold text-[#04121f]">
              {unreadTotal > 99 ? "99+" : unreadTotal}
            </span>
          ) : null}
        </span>
        <span className="text-[9.5px]">Conversas</span>
      </button>
      <button
        type="button"
        onClick={onOpenContacts}
        className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-400 text-[#04121f] shadow-lg shadow-cyan-500/20"
        aria-label="Contatos"
        title="Contatos"
      >
        <Users className="h-5 w-5" />
      </button>
      <button
        type="button"
        onClick={onOpenCalls}
        className="flex flex-col items-center gap-0.5 px-3 py-1.5 text-muted-foreground"
        aria-label="Ligações"
      >
        <Phone className="h-5 w-5" />
        <span className="text-[9.5px]">Ligações</span>
      </button>
      <button
        type="button"
        onClick={onOpenBots}
        className="flex flex-col items-center gap-0.5 px-3 py-1.5 text-muted-foreground"
        aria-label="Bots"
        title="Bots"
      >
        <Bot className="h-5 w-5" />
        <span className="text-[9.5px]">Bots</span>
      </button>
      <button
        type="button"
        onClick={onOpenNotifications}
        className="relative flex flex-col items-center gap-0.5 px-4 py-1.5 text-muted-foreground"
        aria-label="Alertas"
      >
        <Bell className="h-5 w-5" />
        {notificationCount > 0 ? <span className="absolute right-3 top-1 h-2 w-2 rounded-full bg-amber-300" /> : null}
        <span className="text-[9.5px]">Alertas</span>
      </button>
      <button type="button" onClick={onOpenProfile} className="flex flex-col items-center gap-0.5 px-4 py-1.5 text-muted-foreground" aria-label="Perfil">
        {account.avatarUrl ? (
          <ChatAvatar name={account.name ?? account.username} src={account.avatarUrl} size="sm" />
        ) : (
          <User className="h-5 w-5" />
        )}
        <span className="text-[9.5px]">Perfil</span>
      </button>
    </nav>
  );
}
