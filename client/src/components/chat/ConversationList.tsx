import { ChatAvatar } from "@/components/chat/ChatAvatar";
import { StoriesTray } from "@/components/chat/StoriesTray";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  conversationSubtitle,
  formatListTime,
  type ConversationSummary,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  BellOff,
  Folder,
  Link2,
  MessageSquarePlus,
  Pin,
  Plus,
  Radio,
  Search,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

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
  onSelect: (id: number) => void;
  onNewChat: () => void;
  onNewGroup: () => void;
  onNewChannel: () => void;
  onJoin: () => void;
};

export function ConversationList({
  conversations,
  activeId,
  loading,
  onSelect,
  onNewChat,
  onNewGroup,
  onNewChannel,
  onJoin,
}: ConversationListProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [folderFilter, setFolderFilter] = useState<"all" | "unfiled" | number>(
    "all"
  );
  const [newFolderName, setNewFolderName] = useState("");
  const utils = trpc.useUtils();
  const foldersQuery = trpc.chat.personalFolders.useQuery();
  const createFolder = trpc.chat.createPersonalFolder.useMutation({
    onSuccess: async () => {
      setNewFolderName("");
      await utils.chat.personalFolders.invalidate();
      toast.success("Pasta criada");
    },
    onError: error => toast.error(error.message),
  });
  const renameFolder = trpc.chat.renamePersonalFolder.useMutation({
    onSuccess: async () => {
      await utils.chat.personalFolders.invalidate();
      await utils.chat.conversations.invalidate();
      toast.success("Pasta renomeada");
    },
    onError: error => toast.error(error.message),
  });
  const deleteFolder = trpc.chat.deletePersonalFolder.useMutation({
    onSuccess: async () => {
      setFolderFilter("all");
      await utils.chat.personalFolders.invalidate();
      await utils.chat.conversations.invalidate();
      toast.success("Pasta excluída");
    },
    onError: error => toast.error(error.message),
  });
  const setConversationFolder =
    trpc.chat.setConversationPersonalFolder.useMutation({
      onSuccess: () => utils.chat.conversations.invalidate(),
      onError: error => toast.error(error.message),
    });
  const folders = foldersQuery.data ?? [];

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return conversations.filter(conversation => {
      if (folderFilter === "unfiled" && conversation.folderId !== null)
        return false;
      if (
        typeof folderFilter === "number" &&
        conversation.folderId !== folderFilter
      )
        return false;
      if (filter === "archived") {
        if (!conversation.archived) return false;
      } else if (conversation.archived) {
        return false;
      }
      if (filter === "unread" && conversation.unread === 0) return false;
      if (filter === "groups" && conversation.kind !== "group") return false;
      if (filter === "channels" && conversation.kind !== "channel")
        return false;
      if (!term) return true;
      return (
        conversation.title.toLowerCase().includes(term) ||
        (conversation.lastMessage?.preview.toLowerCase().includes(term) ??
          false) ||
        (conversation.peer?.username.toLowerCase().includes(term) ?? false)
      );
    });
  }, [conversations, filter, folderFilter, query]);

  const unreadTotal = conversations.reduce(
    (sum, item) => sum + (item.archived ? 0 : item.unread),
    0
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between px-4 pb-2 pt-4">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight">
            Conversas
          </h1>
          <p className="text-[11.5px] text-muted-foreground">
            {unreadTotal > 0
              ? `${unreadTotal} não lidas`
              : "Tudo em dia por aqui"}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              className="h-9 w-9 rounded-full bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
              aria-label="Nova conversa"
            >
              <Plus className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-52 border-cyan-200/15 bg-[#0c2038]"
          >
            <DropdownMenuItem onClick={onNewChat}>
              <MessageSquarePlus className="mr-2 h-4 w-4" /> Nova conversa
            </DropdownMenuItem>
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
      </header>

      <StoriesTray />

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
        <div
          className="chat-scroll mt-2 flex gap-1 overflow-x-auto pb-1"
          aria-label="Pastas pessoais"
        >
          {(["all", "unfiled"] as const).map(id => (
            <button
              key={id}
              type="button"
              onClick={() => setFolderFilter(id)}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-[11px]",
                folderFilter === id
                  ? "border-cyan-300/50 bg-cyan-400/15 text-cyan-100"
                  : "border-white/8 text-muted-foreground"
              )}
            >
              {id === "all" ? "Todas as pastas" : "Sem pasta"}
            </button>
          ))}
          {folders.map(folder => (
            <button
              key={folder.id}
              type="button"
              onClick={() => setFolderFilter(folder.id)}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-[11px]",
                folderFilter === folder.id
                  ? "border-cyan-300/50 bg-cyan-400/15 text-cyan-100"
                  : "border-white/8 text-muted-foreground"
              )}
            >
              <Folder className="mr-1 inline h-3 w-3" />
              {folder.name}
            </button>
          ))}
        </div>
        <div className="mt-1 flex items-center gap-1">
          <Input
            value={newFolderName}
            onChange={event => setNewFolderName(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && newFolderName.trim())
                createFolder.mutate({ name: newFolderName.trim() });
            }}
            placeholder="Nova pasta pessoal"
            maxLength={48}
            className="h-8 text-xs"
            aria-label="Nome da nova pasta"
          />
          <Button
            size="sm"
            className="h-8 px-2"
            disabled={!newFolderName.trim() || createFolder.isPending}
            onClick={() => createFolder.mutate({ name: newFolderName.trim() })}
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="sr-only">Criar pasta</span>
          </Button>
          {typeof folderFilter === "number" ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs"
                onClick={() => {
                  const folder = folders.find(item => item.id === folderFilter);
                  const name = window.prompt(
                    "Novo nome da pasta",
                    folder?.name ?? ""
                  );
                  if (name?.trim())
                    renameFolder.mutate({
                      folderId: folderFilter,
                      name: name.trim(),
                    });
                }}
              >
                Renomear
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs text-red-300"
                onClick={() => {
                  if (
                    window.confirm(
                      "Excluir esta pasta? As conversas ficarão sem pasta."
                    )
                  )
                    deleteFolder.mutate({ folderId: folderFilter });
                }}
              >
                Excluir
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="chat-scroll mt-1 flex-1 overflow-y-auto px-2 pb-24 lg:pb-4">
        {loading ? (
          <div className="space-y-2 p-2">
            {[0, 1, 2, 3, 4].map(item => (
              <div
                key={item}
                className="flex items-center gap-3 rounded-2xl p-2"
              >
                <div className="h-10 w-10 animate-pulse rounded-full bg-white/5" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-1/2 animate-pulse rounded bg-white/5" />
                  <div className="h-2.5 w-3/4 animate-pulse rounded bg-white/5" />
                </div>
              </div>
            ))}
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
              {conversations.length === 0
                ? "Nenhuma conversa ainda"
                : "Nada encontrado"}
            </p>
            <p className="mt-1 text-[12px] text-muted-foreground">
              {conversations.length === 0
                ? "Comece com um colega ou crie um grupo para o time."
                : "Ajuste a busca ou troque o filtro."}
            </p>
            {conversations.length === 0 ? (
              <Button
                onClick={onNewChat}
                className="mt-4 h-9 rounded-full bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
              >
                <MessageSquarePlus className="mr-2 h-4 w-4" /> Nova conversa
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
                    {active ? (
                      <span className="absolute left-0 top-3 bottom-3 w-0.5 rounded-full bg-cyan-300" />
                    ) : null}
                    <ChatAvatar
                      name={conversation.title}
                      src={conversation.avatarUrl}
                      kind={conversation.kind}
                      online={
                        conversation.kind === "direct"
                          ? conversation.peer?.online
                          : undefined
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "truncate text-[13.5px]",
                            conversation.unread > 0
                              ? "font-semibold text-cyan-50"
                              : "font-medium text-slate-100"
                          )}
                        >
                          {conversation.title}
                        </span>
                        {conversation.pinnedCount > 0 ? (
                          <Pin className="h-3 w-3 shrink-0 text-cyan-300/70" />
                        ) : null}
                        {conversation.muted ? (
                          <BellOff className="h-3 w-3 shrink-0 text-muted-foreground" />
                        ) : null}
                        <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">
                          {conversation.lastMessage
                            ? formatListTime(conversation.lastMessage.createdAt)
                            : ""}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <p
                          className={cn(
                            "truncate text-[12px]",
                            conversation.unread > 0
                              ? "text-slate-200"
                              : "text-muted-foreground"
                          )}
                        >
                          {conversationSubtitle(conversation)}
                        </p>
                        {conversation.unread > 0 ? (
                          <span className="ml-auto flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-cyan-400 px-1 font-mono text-[10px] font-semibold text-[#04121f]">
                            {conversation.unread > 99
                              ? "99+"
                              : conversation.unread}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                  <div className="-mt-1 px-3 pb-1 pl-[4.25rem]">
                    <label
                      className="sr-only"
                      htmlFor={`folder-${conversation.id}`}
                    >
                      Pasta de {conversation.title}
                    </label>
                    <select
                      id={`folder-${conversation.id}`}
                      value={conversation.folderId ?? ""}
                      disabled={setConversationFolder.isPending}
                      onChange={event =>
                        setConversationFolder.mutate({
                          conversationId: conversation.id,
                          folderId: event.target.value
                            ? Number(event.target.value)
                            : null,
                        })
                      }
                      className="max-w-full rounded-md border border-white/10 bg-[#0c2038] px-2 py-1 text-[10px] text-muted-foreground"
                    >
                      <option value="">Sem pasta</option>
                      {folders.map(folder => (
                        <option key={folder.id} value={folder.id}>
                          {folder.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
