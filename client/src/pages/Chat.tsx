import { AssistantPanel } from "@/components/chat/AssistantPanel";
import { ChatAvatar } from "@/components/chat/ChatAvatar";
import { CallManager } from "@/components/chat/CallManager";
import { GroupCallManager } from "@/components/chat/GroupCallManager";
import { ConversationList } from "@/components/chat/ConversationList";
import { ConversationView } from "@/components/chat/ConversationView";
import { DetailsPanel } from "@/components/chat/DetailsPanel";
import {
  AddMembersDialog,
  CreateConversationDialog,
  EditMessageDialog,
  ForwardDialog,
  JoinDialog,
  NewChatDialog,
  ProfileDialog,
} from "@/components/chat/Dialogs";
import { MobileNav, SideRail } from "@/components/chat/SideRail";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/_core/hooks/useAuth";
import Login from "@/pages/Login";
import { formatListTime, type MemberView, type MessageView } from "@/lib/format";
import { getSessionToken } from "@/lib/session";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { Bell, Loader2, MessageSquarePlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

function mimeForFile(file: File): string {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  const byExtension: Record<string, string> = {
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    csv: "text/csv",
    txt: "text/plain",
    zip: "application/zip",
  };
  return (extension && byExtension[extension]) || "application/octet-stream";
}

export default function Chat() {
  const { user, loading, logout } = useAuth();
  const utils = trpc.useUtils();

  const [activeId, setActiveId] = useState<number | null>(null);
  const [mobileChat, setMobileChat] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [createMode, setCreateMode] = useState<"group" | "channel" | null>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [forwardTarget, setForwardTarget] = useState<MessageView | null>(null);
  const [editTarget, setEditTarget] = useState<MessageView | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const lastUnreadRef = useRef(0);
  const readTimerRef = useRef<number | null>(null);
  const lastMarkedMessageRef = useRef<number | null>(null);

  const conversationsQuery = trpc.chat.conversations.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
  });
  const headerQuery = trpc.chat.header.useQuery(
    { conversationId: activeId ?? 0 },
    { enabled: Boolean(user && activeId), refetchInterval: 6000 }
  );
  const messagesQuery = trpc.chat.messages.useQuery(
    { conversationId: activeId ?? 0, limit: 60 },
    { enabled: Boolean(user && activeId), refetchInterval: 2200, refetchIntervalInBackground: false }
  );
  const membersQuery = trpc.chat.members.useQuery(
    { conversationId: activeId ?? 0 },
    { enabled: Boolean(user && activeId), refetchInterval: 20000 }
  );
  const typingQuery = trpc.chat.typing.useQuery(
    { conversationId: activeId ?? 0 },
    { enabled: Boolean(user && activeId), refetchInterval: 2500 }
  );
  const notificationsQuery = trpc.chat.notifications.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 8000,
  });
  const unreadQuery = trpc.chat.unreadTotal.useQuery(undefined, { enabled: Boolean(user), refetchInterval: 6000 });

  const send = trpc.chat.send.useMutation();
  const markRead = trpc.chat.markRead.useMutation();
  const ping = trpc.chat.ping.useMutation();
  const conversations = conversationsQuery.data ?? [];
  const messages = useMemo(() => messagesQuery.data?.messages ?? [], [messagesQuery.data]);
  const activeConversation = conversations.find(item => item.id === activeId) ?? null;

  useEffect(() => {
    if (!activeId) return;
    setDraft("");
    setReplyTo(null);
    setSearchOpen(false);
    setSearchTerm("");
    setDetailsOpen(false);
  }, [activeId]);

  // Mark the open conversation once per latest message, without invalidating
  // the whole chat cache on every polling response.
  useEffect(() => {
    const latestMessageId = messages[messages.length - 1]?.id ?? null;
    if (!activeId || latestMessageId === null || latestMessageId === lastMarkedMessageRef.current) return;
    if (readTimerRef.current !== null) window.clearTimeout(readTimerRef.current);
    readTimerRef.current = window.setTimeout(() => {
      lastMarkedMessageRef.current = latestMessageId;
      markRead.mutateAsync({ conversationId: activeId })
        .then(() => {
          utils.chat.unreadTotal.invalidate();
          utils.chat.notifications.invalidate();
        })
        .catch(() => undefined);
    }, 700);
    return () => {
      if (readTimerRef.current !== null) {
        window.clearTimeout(readTimerRef.current);
        readTimerRef.current = null;
      }
    };
  }, [activeId, messages, markRead, utils]);

  // Desktop notification when a message arrives while the tab is hidden.
  useEffect(() => {
    const unread = unreadQuery.data ?? 0;
    if (unread > lastUnreadRef.current && document.hidden && typeof Notification !== "undefined") {
      if (Notification.permission === "granted") {
        new Notification("Nexo Chat", { body: "Você tem novas mensagens." });
      }
    }
    lastUnreadRef.current = unread;
  }, [unreadQuery.data]);

  const refreshChat = useCallback(() => {
    utils.chat.conversations.invalidate();
    utils.chat.messages.invalidate();
    utils.chat.header.invalidate();
    utils.chat.unreadTotal.invalidate();
  }, [utils]);

  const react = trpc.chat.react.useMutation();
  const pin = trpc.chat.pin.useMutation();
  const edit = trpc.chat.edit.useMutation();
  const remove = trpc.chat.remove.useMutation();
  const leave = trpc.chat.leave.useMutation();
  const flags = trpc.chat.setFlags.useMutation();
  const updateConversation = trpc.chat.update.useMutation();
  const addMembers = trpc.chat.addMembers.useMutation();
  const removeMember = trpc.chat.removeMember.useMutation();
  const setRole = trpc.chat.setMemberRole.useMutation();
  const startDirect = trpc.chat.startDirect.useMutation();
  const markNotifications = trpc.chat.markNotificationsRead.useMutation();

  const ensureNotificationPermission = () => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission();
    }
  };

  const sendText = async (text: string) => {
    if (!activeId) return;
    ensureNotificationPermission();
    await send.mutateAsync({ conversationId: activeId, body: text, replyToId: replyTo?.id ?? null });
    setReplyTo(null);
    refreshChat();
  };

  const uploadAndSend = async (file: Blob, kind: "image" | "video" | "file" | "audio", name: string, mime: string, durationSec?: number) => {
    if (!activeId) return;
    const token = getSessionToken();
    const response = await fetch("/api/chat/upload", {
      method: "PUT",
      credentials: "include",
      headers: {
        "Content-Type": mime,
        "X-Nexo-Conversation": String(activeId),
        "X-Nexo-Filename": encodeURIComponent(name),
        ...(token ? { "x-nexo-token": token } : {}),
      },
      body: file,
    });
    const uploaded = (await response.json().catch(() => null)) as { key?: unknown; error?: unknown } | null;
    if (!response.ok || typeof uploaded?.key !== "string") {
      throw new Error(typeof uploaded?.error === "string" ? uploaded.error : "Falha no upload do arquivo");
    }
    await send.mutateAsync({
      conversationId: activeId,
      kind,
      attachmentKey: uploaded.key,
      attachmentName: name,
      attachmentMime: mime,
      attachmentSize: file.size,
      durationSec: durationSec ?? null,
      replyToId: replyTo?.id ?? null,
    });
    setReplyTo(null);
    refreshChat();
  };

  const sendAttachment = (file: File, kind: "image" | "video" | "file") =>
    uploadAndSend(file, kind, file.name, mimeForFile(file));

  const sendAudio = (blob: Blob, durationSec: number) =>
    uploadAndSend(blob, "audio", `audio-${Date.now()}.webm`, "audio/webm", durationSec);

  const openConversation = (id: number) => {
    setActiveId(id);
    setMobileChat(true);
    setNotificationsOpen(false);
  };

  const handleReact = async (message: MessageView, emoji: string) => {
    try {
      await react.mutateAsync({ messageId: message.id, emoji });
      utils.chat.messages.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível reagir");
    }
  };

  const handlePin = async (message: MessageView) => {
    try {
      await pin.mutateAsync({ messageId: message.id, pinned: !message.pinned });
      utils.chat.messages.invalidate();
      utils.chat.header.invalidate();
      utils.chat.conversations.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível fixar");
    }
  };

  const handleDelete = async (message: MessageView) => {
    if (!window.confirm("Apagar esta mensagem para todos?")) return;
    try {
      await remove.mutateAsync({ messageId: message.id });
      toast.success("Mensagem apagada");
      refreshChat();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível apagar");
    }
  };

  const handleLeave = async () => {
    if (!activeId) return;
    if (!window.confirm(activeConversation?.kind === "direct" ? "Apagar esta conversa?" : "Sair desta conversa?")) return;
    try {
      await leave.mutateAsync({ conversationId: activeId });
      setActiveId(null);
      setMobileChat(false);
      refreshChat();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível sair");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-cyan-300" />
      </div>
    );
  }

  if (!user) return <Login />;

  const typingNames = typingQuery.data ?? [];
  const members = (membersQuery.data ?? []) as MemberView[];
  const notificationCount = notificationsQuery.data?.unread ?? 0;

  return (
    <CallManager userId={user.id}>
    <GroupCallManager>
    <div className="flex h-[100dvh] w-full overflow-hidden">
      <SideRail
        account={user}
        unreadTotal={unreadQuery.data ?? 0}
        notifications={notificationsQuery.data}
        onNewChat={() => setNewChatOpen(true)}
        onOpenProfile={() => setProfileOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
        onMarkNotificationsRead={() => {
          markNotifications.mutate(undefined, { onSuccess: () => notificationsQuery.refetch() });
        }}
        onOpenConversation={openConversation}
      />

      <div
        className={cn(
          "w-full shrink-0 border-r border-cyan-200/10 bg-[#081829]/60 lg:block lg:w-[340px]",
          mobileChat ? "hidden" : "block"
        )}
      >
        <ConversationList
          conversations={conversations}
          activeId={activeId}
          loading={conversationsQuery.isLoading}
          onSelect={openConversation}
          onNewChat={() => setNewChatOpen(true)}
          onNewGroup={() => setCreateMode("group")}
          onNewChannel={() => setCreateMode("channel")}
          onJoin={() => setJoinOpen(true)}
        />
      </div>

      <main className={cn("min-w-0 flex-1 bg-[#061424]/40", mobileChat ? "block" : "hidden lg:block")}>
        {activeId ? (
          <ConversationView
            header={headerQuery.data}
            messages={messages}
            loading={messagesQuery.isLoading}
            hasMore={messagesQuery.data?.hasMore ?? false}
            loadingOlder={loadingOlder}
            onLoadOlder={() => {
              const first = messages[0];
              if (!first) return;
              setLoadingOlder(true);
              utils.chat.messages
                .fetch({ conversationId: activeId, beforeId: first.id, limit: 60 })
                .then(older => {
                  utils.chat.messages.setData({ conversationId: activeId, limit: 60 }, current =>
                    current ? { messages: [...older.messages, ...current.messages], hasMore: older.hasMore } : current
                  );
                })
                .catch(() => toast.error("Não foi possível carregar mensagens anteriores"))
                .finally(() => setLoadingOlder(false));
            }}
            typingNames={typingNames}
            meId={user.id}
            onBack={() => setMobileChat(false)}
            onOpenDetails={() => setDetailsOpen(open => !open)}
            onOpenAssistant={() => setAssistantOpen(true)}
            searchOpen={searchOpen}
            onToggleSearch={() => {
              setSearchOpen(open => !open);
              setSearchTerm("");
            }}
            searchTerm={searchTerm}
            onSearchTerm={setSearchTerm}
            draft={draft}
            onDraftChange={setDraft}
            replyTo={replyTo}
            onReply={setReplyTo}
            onCancelReply={() => setReplyTo(null)}
            onSendText={sendText}
            onSendAttachment={sendAttachment}
            onSendAudio={sendAudio}
            onTyping={() => {
              if (!activeId) return;
              ping.mutateAsync({ conversationId: activeId }).catch(() => undefined);
            }}
            onReact={handleReact}
            onTogglePin={handlePin}
            onForward={setForwardTarget}
            onEdit={setEditTarget}
            onDelete={handleDelete}
            onJumpToPinned={() => {
              const pinned = headerQuery.data?.pinned[0];
              if (!pinned) return;
              const element = document.querySelector(`[data-message-id="${pinned.id}"]`);
              element?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
          />
        ) : (
          <EmptyState onNewChat={() => setNewChatOpen(true)} onNewGroup={() => setCreateMode("group")} />
        )}
      </main>

      {detailsOpen && headerQuery.data && activeId ? (
        <div className="fixed inset-0 z-40 bg-[#04101d]/95 lg:static lg:z-auto lg:bg-transparent">
          <DetailsPanel
            header={headerQuery.data}
            members={members}
            meId={user.id}
            onClose={() => setDetailsOpen(false)}
            onAddMembers={() => setAddMembersOpen(true)}
            onRemoveMember={member => {
              if (!activeId || !window.confirm(`Remover ${member.name ?? member.username}?`)) return;
              removeMember.mutate(
                { conversationId: activeId, userId: member.id },
                {
                  onSuccess: () => {
                    membersQuery.refetch();
                    toast.success("Participante removido");
                  },
                  onError: error => toast.error(error.message),
                }
              );
            }}
            onSetRole={(member, role) => {
              if (!activeId) return;
              setRole.mutate(
                { conversationId: activeId, userId: member.id, role },
                {
                  onSuccess: () => {
                    membersQuery.refetch();
                    toast.success(role === "admin" ? "Promovido a administrador" : "Agora é membro");
                  },
                  onError: error => toast.error(error.message),
                }
              );
            }}
            onLeave={handleLeave}
            onToggleMute={() => {
              if (!activeId || !headerQuery.data) return;
              flags.mutate(
                { conversationId: activeId, muted: !headerQuery.data.conversation.muted },
                { onSuccess: () => refreshChat() }
              );
            }}
            onToggleArchive={() => {
              if (!activeId || !headerQuery.data) return;
              flags.mutate(
                { conversationId: activeId, archived: !headerQuery.data.conversation.archived },
                {
                  onSuccess: () => {
                    refreshChat();
                    toast.success(headerQuery.data?.conversation.archived ? "Conversa desarquivada" : "Conversa arquivada");
                  },
                }
              );
            }}
            onUpdate={input => {
              if (!activeId) return;
              updateConversation.mutate(
                { conversationId: activeId, ...input },
                {
                  onSuccess: () => {
                    toast.success("Conversa atualizada");
                    refreshChat();
                  },
                  onError: error => toast.error(error.message),
                }
              );
            }}
            onOpenDirect={member => {
              startDirect.mutate(
                { peerId: member.id },
                {
                  onSuccess: data => {
                    openConversation(data.conversationId);
                    refreshChat();
                  },
                  onError: error => toast.error(error.message),
                }
              );
            }}
          />
        </div>
      ) : null}

      <MobileNav
        account={user}
        unreadTotal={unreadQuery.data ?? 0}
        notificationCount={notificationCount}
        onNewChat={() => setNewChatOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
        onOpenProfile={() => setProfileOpen(true)}
      />

      <NewChatDialog open={newChatOpen} onOpenChange={setNewChatOpen} onStarted={id => { openConversation(id); refreshChat(); }} />
      <CreateConversationDialog
        open={createMode !== null}
        mode={createMode ?? "group"}
        onOpenChange={open => setCreateMode(open ? createMode : null)}
        onCreated={id => { openConversation(id); refreshChat(); }}
      />
      <JoinDialog open={joinOpen} onOpenChange={setJoinOpen} onJoined={id => { openConversation(id); refreshChat(); }} />
      <ProfileDialog
        open={profileOpen}
        onOpenChange={setProfileOpen}
        account={user}
        onSaved={() => utils.auth.me.invalidate()}
        onLogout={async () => {
          await logout();
          setProfileOpen(false);
        }}
      />
      <AddMembersDialog
        open={addMembersOpen}
        members={members}
        onOpenChange={setAddMembersOpen}
        onAdd={async memberIds => {
          if (!activeId) return;
          await addMembers.mutateAsync({ conversationId: activeId, memberIds });
          membersQuery.refetch();
          toast.success("Participantes adicionados");
        }}
      />
      <ForwardDialog
        open={Boolean(forwardTarget)}
        message={forwardTarget}
        conversations={conversations}
        onOpenChange={open => !open && setForwardTarget(null)}
        onForwarded={refreshChat}
      />
      <EditMessageDialog
        open={Boolean(editTarget)}
        message={editTarget}
        onOpenChange={open => !open && setEditTarget(null)}
        onSave={async body => {
          if (!editTarget) return;
          await edit.mutateAsync({ messageId: editTarget.id, body });
          utils.chat.messages.invalidate();
          toast.success("Mensagem editada");
        }}
      />
      <AssistantPanel
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        conversationId={activeId}
        conversationTitle={headerQuery.data?.conversation.title ?? "conversa"}
        onUseSuggestion={text => setDraft(text)}
      />

      <Dialog open={notificationsOpen} onOpenChange={setNotificationsOpen}>
        <DialogContent className="border-cyan-200/15 bg-[#0b1d33] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15px]">
              <Bell className="h-4 w-4 text-cyan-300" /> Alertas
            </DialogTitle>
          </DialogHeader>
          <div className="chat-scroll max-h-[60vh] overflow-y-auto">
            {(notificationsQuery.data?.items ?? []).length === 0 ? (
              <p className="py-8 text-center text-[12px] text-muted-foreground">Nenhum alerta por enquanto.</p>
            ) : (
              (notificationsQuery.data?.items ?? []).map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => item.conversationId && openConversation(item.conversationId)}
                  className={cn(
                    "flex w-full flex-col gap-0.5 border-b border-white/5 px-1 py-2.5 text-left",
                    !item.read && "bg-cyan-400/[0.04]"
                  )}
                >
                  <span className="flex items-center gap-1.5 text-[12px] font-medium">
                    <span className={cn("h-1.5 w-1.5 rounded-full", item.read ? "bg-white/20" : "bg-cyan-300")} />
                    {item.title}
                    <span className="ml-auto font-mono text-[9.5px] text-muted-foreground">{formatListTime(item.createdAt)}</span>
                  </span>
                  <span className="line-clamp-2 pl-3 text-[11px] text-muted-foreground">{item.body}</span>
                </button>
              ))
            )}
          </div>
          {notificationCount > 0 ? (
            <Button
              size="sm"
              onClick={() => markNotifications.mutate(undefined, { onSuccess: () => notificationsQuery.refetch() })}
              className="h-8 bg-cyan-400 text-[11.5px] text-[#04121f] hover:bg-cyan-300"
            >
              Marcar tudo como lido
            </Button>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
    </GroupCallManager>
    </CallManager>
  );
}

function EmptyState({ onNewChat, onNewGroup }: { onNewChat: () => void; onNewGroup: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <div className="relative mb-6 flex h-40 w-40 items-center justify-center">
        <span className="orbit-ring inset-0" />
        <span className="orbit-ring inset-6" />
        <span className="orbit-ring inset-12" />
        <ChatAvatar name="Nexo" size="lg" />
      </div>
      <h2 className="text-[18px] font-semibold tracking-tight">Escolha uma conversa para começar</h2>
      <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted-foreground">
        Suas conversas ficam à esquerda. Crie um canal para comunicados oficiais ou chame um colega para uma conversa
        direta.
      </p>
      <div className="mt-5 flex gap-2">
        <Button onClick={onNewChat} className="h-9 rounded-full bg-cyan-400 text-[12.5px] text-[#04121f] hover:bg-cyan-300">
          <MessageSquarePlus className="mr-2 h-4 w-4" /> Nova conversa
        </Button>
        <Button variant="outline" onClick={onNewGroup} className="h-9 rounded-full border-cyan-200/15 text-[12.5px]">
          Criar grupo
        </Button>
      </div>
    </div>
  );
}
