import { ChatAvatar } from "@/components/chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { conversationSubtitle, formatListTime, type ConversationSummary } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BellOff, Link2, MoreHorizontal, Pin, Radio, Search, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

type Filter = "all" | "unread" | "groups" | "channels" | "archived";

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "Todas" },
  { id: "unread", label: "Não lidas" },
  { id: "groups", label: "Grupos" },
  { id: "channels", label: "Canais" },
  { id: "archived", label: "Arquivadas" },
];

type ConversationListProps = {
  conversations: ConversationSummary[];
  activeId: number | null;
  loading: boolean;
  loadError: boolean;
  onSelect: (id: number) => void;
  onOpenContacts: () => void;
  onRetry: () => void;
  onNewGroup: () => void;
  onNewChannel: () => void;
  onJoin: () => void;
};

export function ConversationList({
  conversations,
  activeId,
  loading,
  loadError,
  onSelect,
  onOpenContacts,
  onRetry,
  onNewGroup,
  onNewChannel,
  onJoin,
}: ConversationListProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [slowLoading, setSlowLoading] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!loading) {
      setSlowLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoading(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [loading, retryCount]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return conversations.filter(conversation => {
      if (filter === "archived") {
        if (!conversation.archived) return false;
      } else if (conversation.archived) {
        return false;
      }
      if (filter === "unread" && conversation.unread === 0) return false;
      if (filter === "groups" && conversation.kind !== "group") return false;
      if (filter === "channels" && conversation.kind !== "channel") return false;
      if (!term) return true;
      return (
        conversation.title.toLowerCase().includes(term) ||
        (conversation.lastMessage?.preview.toLowerCase().includes(term) ?? false) ||
        (conversation.peer?.username.toLowerCase().includes(term) ?? false)
      );
    });
  }, [conversations, filter, query]);

  const unreadTotal = conversations.reduce((sum, item) => sum + (item.archived ? 0 : item.unread), 0);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between px-4 pb-2 pt-4">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight">Conversas</h1>
          <p className="text-[11.5px] text-muted-foreground">
            {unreadTotal > 0 ? `${unreadTotal} não lidas` : "Tudo em dia por aqui"}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            onClick={onOpenContacts}
            className="h-9 rounded-full bg-cyan-400 px-3 text-[12px] text-[#04121f] hover:bg-cyan-300"
            aria-label="Abrir Contatos"
          >
            <Users className="mr-1.5 h-4 w-4" /> Contatos
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 rounded-full text-muted-foreground hover:bg-white/5 hover:text-cyan-100"
                aria-label="Mais opções de conversa"
                title="Mais opções"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 border-cyan-200/15 bg-[#0c2038]">
            <DropdownMenuItem onClick={onNewGroup}>
              <Users className="mr-2 h-4 w-4" /> Novo grupo
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onNewChannel}>
              <Radio className="mr-2 h-4 w-4" /> Novo canal
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onJoin}>
              <Link2 className="mr-2 h-4 w-4" /> Entrar por convite
            </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="px-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Buscar conversa ou pessoa"
            className="h-9 border-cyan-200/10 bg-[#0e2239]/70 pl-9 text-[13px] placeholder:text-muted-foreground/70"
            aria-label="Buscar conversas"
          />
        </div>
        <div className="chat-scroll mt-2 flex gap-1 overflow-x-auto pb-1">
          {FILTERS.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-[11px] transition",
                filter === item.id
                  ? "border-cyan-300/50 bg-cyan-400/15 text-cyan-100"
                  : "border-white/8 bg-white/[0.02] text-muted-foreground hover:border-cyan-300/25 hover:text-cyan-100"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="chat-scroll mt-1 flex-1 overflow-y-auto px-2 pb-24 lg:pb-4">
        {loading ? slowLoading ? (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <p className="text-[13px] font-medium">As conversas estão demorando para carregar.</p>
            <p className="mt-1 text-[12px] text-muted-foreground">Confira a conexão e tente novamente.</p>
            <Button
              onClick={() => {
                setSlowLoading(false);
                setRetryCount(count => count + 1);
                onRetry();
              }}
              className="mt-4 h-9 rounded-full bg-cyan-400 text-[12px] text-[#04121f] hover:bg-cyan-300"
            >
              Tentar novamente
            </Button>
          </div>
        ) : (
          <div className="space-y-2 p-2">
            {[0, 1, 2, 3, 4].map(item => (
              <div key={item} className="flex items-center gap-3 rounded-2xl p-2">
                <div className="h-10 w-10 animate-pulse rounded-full bg-white/5" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-1/2 animate-pulse rounded bg-white/5" />
                  <div className="h-2.5 w-3/4 animate-pulse rounded bg-white/5" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <p className="text-[13px] font-medium">Não foi possível carregar as conversas.</p>
            <p className="mt-1 text-[12px] text-muted-foreground">Verifique a conexão e tente novamente.</p>
            <Button
              onClick={onRetry}
              className="mt-4 h-9 rounded-full bg-cyan-400 text-[12px] text-[#04121f] hover:bg-cyan-300"
            >
              Tentar novamente
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <div className="relative mb-4 flex h-24 w-24 items-center justify-center">
              <span className="orbit-ring inset-0" />
              <span className="orbit-ring inset-3" />
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-cyan-400/15 text-cyan-200">
                <Search className="h-5 w-5" />
              </span>
            </div>
            <p className="text-[13.5px] font-medium">
              {conversations.length === 0 ? "Nenhuma conversa ainda" : "Nada encontrado"}
            </p>
            <p className="mt-1 text-[12px] text-muted-foreground">
              {conversations.length === 0
                ? "Comece com um colega ou crie um grupo para o time."
                : "Ajuste a busca ou troque o filtro."}
            </p>
            {conversations.length === 0 ? (
              <Button onClick={onOpenContacts} className="mt-4 h-9 rounded-full bg-cyan-400 text-[#04121f] hover:bg-cyan-300">
                <Users className="mr-2 h-4 w-4" /> Contatos
              </Button>
            ) : null}
          </div>
        ) : (
          <ul className="space-y-0.5">
            {filtered.map(conversation => {
              const active = conversation.id === activeId;
              return (
                <li key={conversation.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(conversation.id)}
                    className={cn(
                      "group relative flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition",
                      active ? "bg-cyan-400/10" : "hover:bg-white/[0.04]"
                    )}
                  >
                    {active ? <span className="absolute left-0 top-3 bottom-3 w-0.5 rounded-full bg-cyan-300" /> : null}
                    <ChatAvatar
                      name={conversation.title}
                      src={conversation.avatarUrl}
                      kind={conversation.kind}
                      online={conversation.kind === "direct" ? conversation.peer?.online : undefined}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={cn("truncate text-[13.5px]", conversation.unread > 0 ? "font-semibold text-cyan-50" : "font-medium text-slate-100")}>
                          {conversation.title}
                        </span>
                        {conversation.pinnedCount > 0 ? <Pin className="h-3 w-3 shrink-0 text-cyan-300/70" /> : null}
                        {conversation.muted ? <BellOff className="h-3 w-3 shrink-0 text-muted-foreground" /> : null}
                        <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">
                          {conversation.lastMessage ? formatListTime(conversation.lastMessage.createdAt) : ""}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <p
                          className={cn(
                            "truncate text-[12px]",
                            conversation.unread > 0 ? "text-slate-200" : "text-muted-foreground"
                          )}
                        >
                          {conversationSubtitle(conversation)}
                        </p>
                        {conversation.unread > 0 ? (
                          <span className="ml-auto flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-cyan-400 px-1 font-mono text-[10px] font-semibold text-[#04121f]">
                            {conversation.unread > 99 ? "99+" : conversation.unread}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
