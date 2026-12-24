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
  ContactsDialog,
  ProfileDialog,
} from "@/components/chat/Dialogs";
import { MobileNav, SideRail } from "@/components/chat/SideRail";
import { CallHistoryDialog } from "@/components/chat/CallHistoryDialog";
import { MobilePreviewPanel } from "@/components/chat/MobilePreviewPanel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/_core/hooks/useAuth";
import Login from "@/pages/Login";
import { formatListTime, type MemberView, type MessageView } from "@/lib/format";
import { audioFileExtension, normalizeAudioMimeType } from "@shared/audio";
import { trpc } from "@/lib/trpc";
import { getServerOrigin, getSessionToken } from "@/lib/session";
import { cn } from "@/lib/utils";
import { Bell, Loader2, Smartphone } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

export default function Chat() {
  const { user, loading, logout } = useAuth();
  const utils = trpc.useUtils();

  const [activeId, setActiveId] = useState<number | null>(null);
  const [activeFolderId, setActiveFolderId] = useState<number | null>(null);
  const [activeTopicId, setActiveTopicId] = useState<number | null>(null);
  const [mobileChat, setMobileChat] = useState(false);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [contactsOpen, setContactsOpen] = useState(false);
  const [callsOpen, setCallsOpen] = useState(false);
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

  useEffect(() => {
    const generatedName = user ? `Usuário ${user.username.slice(1, 7)}` : "";
    if (
      user?.phone &&
      (!user.name || user.name === user.phone || user.name === generatedName)
    )
      setProfileOpen(true);
  }, [user?.id, user?.name, user?.phone]);

  const conversationsQuery = trpc.chat.conversations.useQuery(undefined, {
    enabled: Boolean(user),
    retry: 1,
    refetchInterval: query => query.state.status === "error" ? false : 4000,
    refetchIntervalInBackground: false,
  });
  const headerQuery = trpc.chat.header.useQuery(
    { conversationId: activeId ?? 0 },
    { enabled: Boolean(user && activeId), refetchInterval: 6000 }
  );
  const blockStatusQuery = trpc.chat.blockStatus.useQuery(
    { targetUserId: headerQuery.data?.peer?.id ?? 0 },
    { enabled: Boolean(user && activeId && headerQuery.data?.peer?.id) }
  );
  const activeIsGroup =
    conversationsQuery.data?.find(item => item.id === activeId)?.kind === "group";
  const topicsQuery = trpc.topics.list.useQuery(
    { conversationId: activeId ?? 0 },
    { enabled: Boolean(user && activeId && activeIsGroup) }
  );
  const createTopicMutation = trpc.topics.create.useMutation();

  const messagesQuery = trpc.chat.messages.useQuery(
    {
      conversationId: activeId ?? 0,
      limit: 60,
      ...(activeIsGroup ? { topicId: activeTopicId } : {}),
    },
    { enabled: Boolean(user && activeId), refetchInterval: 2200, refetchIntervalInBackground: false }
  );
  const scheduledMessagesQuery = trpc.chat.scheduledMessages.useQuery(
    { conversationId: activeId ?? 0 },
    { enabled: Boolean(user && activeId), refetchInterval: 15000, refetchIntervalInBackground: false }
  );
  const messageSearchQuery = trpc.chat.searchMessages.useQuery(
    { conversationId: activeId ?? 0, query: searchTerm.trim() },
    { enabled: Boolean(user && activeId && searchOpen && searchTerm.trim().length >= 2), staleTime: 10_000 }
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
  const foldersQuery = trpc.folders.list.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });
  const createFolderMutation = trpc.folders.create.useMutation();
  const renameFolderMutation = trpc.folders.rename.useMutation();
  const deleteFolderMutation = trpc.folders.remove.useMutation();
  const moveToFolderMutation = trpc.folders.moveConversation.useMutation();

  const send = trpc.chat.send.useMutation();
  const createPollMutation = trpc.chat.pollCreate.useMutation();
  const votePollMutation = trpc.chat.pollVote.useMutation();
  const closePollMutation = trpc.chat.pollClose.useMutation();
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

  // Mark the open conversation as read shortly after new messages arrive.
  useEffect(() => {
    if (!activeId || !messages.length) return;
    if (readTimerRef.current) window.clearTimeout(readTimerRef.current);
    readTimerRef.current = window.setTimeout(() => {
      markRead.mutateAsync({ conversationId: activeId })
        .then(() => {
          utils.chat.conversations.invalidate();
          utils.chat.unreadTotal.invalidate();
          utils.chat.notifications.invalidate();
        })
        .catch(() => undefined);
    }, 700);
  }, [activeId, messages.length, utils]);

  // Desktop notification when a message arrives while the tab is hidden.
  useEffect(() => {
    const unread = unreadQuery.data ?? 0;
    if (unread > lastUnreadRef.current && document.hidden && typeof Notification !== "undefined") {
      const desktopNotifications = window.localStorage.getItem("nexo.desktopNotifications") !== "false";
      const notificationSound = window.localStorage.getItem("nexo.notificationSound") !== "false";
      if (desktopNotifications && Notification.permission === "granted") {
        new Notification("Nexo Chat", { body: "Você tem novas mensagens." });
      }
      if (notificationSound) {
        try {
          const AudioContextClass = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioContextClass) {
            const context = new AudioContextClass();
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.type = "sine";
            oscillator.frequency.value = 740;
            gain.gain.setValueAtTime(0.0001, context.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.06, context.currentTime + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.16);
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.start();
            oscillator.stop(context.currentTime + 0.17);
            oscillator.addEventListener("ended", () => void context.close(), { once: true });
          }
        } catch {
          // O navegador pode bloquear áudio sem gesto; a notificação visual continua funcionando.
        }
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
  const removeForMe = trpc.chat.removeForMe.useMutation();
  const leave = trpc.chat.leave.useMutation();
  const flags = trpc.chat.setFlags.useMutation();
  const setDisappearing = trpc.chat.setDisappearing.useMutation();
  const scheduleMessage = trpc.chat.scheduleMessage.useMutation();
  const cancelScheduled = trpc.chat.cancelScheduledMessage.useMutation();
  const updateConversation = trpc.chat.update.useMutation();
  const addMembers = trpc.chat.addMembers.useMutation();
  const removeMember = trpc.chat.removeMember.useMutation();
  const setRole = trpc.chat.setMemberRole.useMutation();
  const startDirect = trpc.chat.startDirect.useMutation();
  const blockUser = trpc.chat.blockUser.useMutation();
  const unblockUser = trpc.chat.unblockUser.useMutation();
  const reportUser = trpc.chat.reportUser.useMutation();
  const markNotifications = trpc.chat.markNotificationsRead.useMutation();

  const ensureNotificationPermission = () => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission();
    }
  };

  const sendText = async (text: string) => {
    if (!activeId) return;
    ensureNotificationPermission();
    await send.mutateAsync({
      conversationId: activeId,
      body: text,
      replyToId: replyTo?.id ?? null,
      ...(activeIsGroup ? { topicId: activeTopicId } : {}),
    });
    setReplyTo(null);
    refreshChat();
  };

  const scheduleText = async (text: string, scheduledAt: string) => {
    if (!activeId) return;
    await scheduleMessage.mutateAsync({ conversationId: activeId, body: text, scheduledAt });
    await utils.chat.scheduledMessages.invalidate({ conversationId: activeId });
    setReplyTo(null);
  };

  const cancelScheduledText = async (scheduledId: number) => {
    if (!activeId) return;
    await cancelScheduled.mutateAsync({ scheduledId });
    await utils.chat.scheduledMessages.invalidate({ conversationId: activeId });
    toast.success("Agendamento cancelado");
  };

  const uploadAndSend = async (file: Blob, kind: "image" | "video" | "file" | "audio", name: string, mime: string, durationSec?: number) => {
    if (!activeId) return;
    if (file.size > 25 * 1024 * 1024) throw new Error("O arquivo pode ter até 25 MB");
    const serverOrigin = getServerOrigin();
    const response = await fetch(`${serverOrigin}/api/files/upload/${activeId}`, {
      method: "PUT",
      headers: {
        "Content-Type": mime,
        "x-nexo-token": getSessionToken() ?? "",
        "x-file-name": encodeURIComponent(name),
      },
      body: file,
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(payload?.error ?? "Falha no upload do arquivo");
    }
    const uploaded = (await response.json()) as { key?: string };
    if (!uploaded.key) throw new Error("O servidor não retornou o arquivo enviado");
    await send.mutateAsync({
      conversationId: activeId,
      kind,
      attachmentKey: uploaded.key,
      attachmentName: name,
      attachmentMime: mime,
      attachmentSize: file.size,
      durationSec: durationSec ?? null,
      replyToId: replyTo?.id ?? null,
      ...(activeIsGroup ? { topicId: activeTopicId } : {}),
    });
    setReplyTo(null);
    await Promise.all([
      utils.chat.messages.invalidate({ conversationId: activeId }),
      utils.chat.conversations.invalidate(),
    ]);
  };

  const sendAttachment = (file: File, kind: "image" | "video" | "file") =>
    uploadAndSend(file, kind, file.name, file.type || "application/octet-stream");

  const sendAudio = (blob: Blob, durationSec: number) => {
    const mimeType = normalizeAudioMimeType(blob.type);
    if (!mimeType.startsWith("audio/")) {
      throw new Error("Não foi possível identificar o formato do áudio gravado");
    }
    const extension = audioFileExtension(mimeType);
    return uploadAndSend(blob, "audio", `audio-${Date.now()}.${extension}`, mimeType, durationSec);
  };

  const openConversation = (id: number) => {
    setActiveId(id);
    setActiveTopicId(null);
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

  const createPollInChat = async (question: string, options: string[]) => {
    if (!activeId) return;
    await createPollMutation.mutateAsync({ conversationId: activeId, question, options });
    refreshChat();
  };

  const handlePollVote = async (message: MessageView, optionId: number) => {
    try {
      await votePollMutation.mutateAsync({ messageId: message.id, optionId });
      await utils.chat.messages.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível registrar o voto");
    }
  };

  const handlePollClose = async (message: MessageView) => {
    try {
      await closePollMutation.mutateAsync({ messageId: message.id });
      await utils.chat.messages.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível encerrar a enquete");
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

  const handleDeleteForMe = async (message: MessageView) => {
    if (!window.confirm("Esta mensagem será ocultada apenas para você. Continuará visível para as outras pessoas. Continuar?")) return;
    try {
      await removeForMe.mutateAsync({ messageId: message.id });
      toast.success("Mensagem apagada para você");
      refreshChat();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível apagar para você");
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

  const handleBlockToggle = async () => {
    const targetUserId = headerQuery.data?.peer?.id;
    if (!targetUserId) return;
    const isBlocked = blockStatusQuery.data?.blockedByMe ?? false;
    if (!window.confirm(isBlocked ? "Desbloquear esta pessoa?" : "Bloquear esta pessoa? Ela não poderá continuar falando com você nesta conversa.")) return;
    try {
      if (isBlocked) await unblockUser.mutateAsync({ targetUserId });
      else await blockUser.mutateAsync({ targetUserId });
      await blockStatusQuery.refetch();
      toast.success(isBlocked ? "Pessoa desbloqueada" : "Pessoa bloqueada");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o bloqueio");
    }
  };

  const handleReport = async () => {
    const targetUserId = headerQuery.data?.peer?.id;
    if (!targetUserId || !activeId) return;
    const details = window.prompt("Conte brevemente por que você está denunciando esta pessoa (opcional):");
    if (details === null) return;
    try {
      await reportUser.mutateAsync({ targetUserId, conversationId: activeId, reason: "other", details });
      toast.success("Denúncia enviada para análise");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a denúncia");
    }
  };

  const handleReportMessage = async (message: MessageView) => {
    if (!activeId || !message.senderId || message.senderId === user?.id) return;
    const details = window.prompt("Descreva por que esta mensagem deve ser analisada (opcional):");
    if (details === null) return;
    try {
      await reportUser.mutateAsync({ targetUserId: message.senderId, conversationId: activeId, messageId: message.id, reason: "other", details });
      toast.success("Mensagem denunciada para análise");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a denúncia");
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

  const embeddedPreview = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("preview") === "android";

  const typingNames = typingQuery.data ?? [];
  const members = (membersQuery.data ?? []) as MemberView[];
  const notificationCount = notificationsQuery.data?.unread ?? 0;

  return (
    <CallManager userId={user.id}>
    <GroupCallManager>
      <div className="flex h-[100dvh] min-h-0 w-full overflow-hidden overscroll-none">
      <SideRail
        account={user}
        unreadTotal={unreadQuery.data ?? 0}
        notifications={notificationsQuery.data}
        onOpenContacts={() => setContactsOpen(true)}
        onOpenCalls={() => setCallsOpen(true)}
        onOpenProfile={() => setProfileOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
        onMarkNotificationsRead={() => {
          markNotifications.mutate(undefined, { onSuccess: () => notificationsQuery.refetch() });
        }}
        onOpenConversation={openConversation}
      />

      <div
        className={cn(
          "min-h-0 w-full shrink-0 border-r border-cyan-200/10 bg-[#081829]/60 lg:block lg:w-[340px]",
          mobileChat ? "hidden" : "block"
        )}
      >
        <ConversationList
          conversations={conversations}
          folders={foldersQuery.data ?? []}
          activeFolderId={activeFolderId}
          onSelectFolder={setActiveFolderId}
          onCreateFolder={name => {
            createFolderMutation.mutate(
              { name },
              {
                onSuccess: () => void foldersQuery.refetch(),
                onError: error => toast.error(error.message),
              }
            );
          }}
          onRenameFolder={(folderId, name) => {
            renameFolderMutation.mutate(
              { folderId, name },
              {
                onSuccess: () => void foldersQuery.refetch(),
                onError: error => toast.error(error.message),
              }
            );
          }}
          onDeleteFolder={folderId => {
            deleteFolderMutation.mutate(
              { folderId },
              {
                onSuccess: () => void foldersQuery.refetch(),
                onError: error => toast.error(error.message),
              }
            );
          }}
          onMoveToFolder={(conversationId, folderId) => {
            moveToFolderMutation.mutate(
              { conversationId, folderId },
              {
                onSuccess: () => {
                  void foldersQuery.refetch();
                  toast.success(folderId ? "Conversa movida para a pasta" : "Conversa removida da pasta");
                },
                onError: error => toast.error(error.message),
              }
            );
          }}
          activeId={activeId}
          loading={conversationsQuery.isLoading}
          loadError={conversationsQuery.isError}
          onSelect={openConversation}
          onRetry={() => { void conversationsQuery.refetch(); }}
          onNewGroup={() => setCreateMode("group")}
          onNewChannel={() => setCreateMode("channel")}
          onJoin={() => setJoinOpen(true)}
        />
      </div>

      <main className={cn("nexo-chat-main min-h-0 min-w-0 flex-1 flex-col bg-[#061424]/40 pb-0 lg:pb-0", mobileChat ? "flex" : "hidden lg:flex")}>
        {activeId ? (
          <ConversationView
            header={headerQuery.data}
            messages={messages}
            loading={messagesQuery.isLoading}
            hasMore={messagesQuery.data?.hasMore ?? false}
            topics={activeIsGroup ? topicsQuery.data ?? [] : []}
            activeTopicId={activeTopicId}
            onSelectTopic={setActiveTopicId}
            onCreateTopic={name => {
              if (!activeId) return Promise.reject(new Error("Nenhuma conversa aberta"));
              return createTopicMutation.mutateAsync(
                { conversationId: activeId, name },
                {
                  onSuccess: () => void topicsQuery.refetch(),
                  onError: error => toast.error(error.message),
                }
              );
            }}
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
            onBack={() => {
              setMobileChat(false);
              setActiveId(null);
            }}
            onOpenDetails={() => setDetailsOpen(open => !open)}
            onOpenAssistant={() => setAssistantOpen(true)}
            searchOpen={searchOpen}
            onToggleSearch={() => {
              setSearchOpen(open => !open);
              setSearchTerm("");
            }}
            searchTerm={searchTerm}
            onSearchTerm={setSearchTerm}
            searchResults={messageSearchQuery.data ?? []}
            searchingMessages={messageSearchQuery.isFetching}
            draft={draft}
            onDraftChange={setDraft}
            replyTo={replyTo}
            onReply={setReplyTo}
            onCancelReply={() => setReplyTo(null)}
            onSendText={sendText}
            onSendAttachment={sendAttachment}
            onSendAudio={sendAudio}
            allowPolls={activeConversation?.kind === "group" || activeConversation?.kind === "channel"}
            onCreatePoll={createPollInChat}
            scheduledMessages={scheduledMessagesQuery.data ?? []}
            onScheduleText={scheduleText}
            onCancelScheduled={cancelScheduledText}
            onSetDisappearing={async ttlSeconds => {
              if (!activeId) throw new Error("Nenhuma conversa selecionada");
              await setDisappearing.mutateAsync({ conversationId: activeId, ttlSeconds: ttlSeconds as 86_400 | 604_800 | 7_776_000 | null });
              refreshChat();
            }}
            onTyping={() => {
              if (!activeId) return;
              ping.mutateAsync({ conversationId: activeId }).catch(() => undefined);
            }}
            onReact={handleReact}
            onTogglePin={handlePin}
            onForward={setForwardTarget}
            onEdit={setEditTarget}
            onDelete={handleDelete}
            onDeleteForMe={handleDeleteForMe}
            onReportMessage={handleReportMessage}
            onVotePoll={handlePollVote}
            onClosePoll={handlePollClose}
            onJumpToPinned={() => {
              const pinned = headerQuery.data?.pinned[0];
              if (!pinned) return;
              const element = document.querySelector(`[data-message-id="${pinned.id}"]`);
              element?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
          />
        ) : (
          <EmptyState onNewGroup={() => setCreateMode("group")} />
        )}
      </main>

      {!embeddedPreview && !mobilePreviewOpen ? (
        <Button
          type="button"
          onClick={() => setMobilePreviewOpen(true)}
          className="fixed bottom-5 right-5 z-30 h-10 rounded-full border border-cyan-200/20 bg-cyan-400 px-4 text-[11px] font-semibold text-[#04121f] shadow-lg shadow-cyan-950/40 hover:bg-cyan-300"
          title="Visualizar aplicativo Android"
        >
          <Smartphone className="mr-1.5 h-4 w-4" /> Android
        </Button>
      ) : null}

      {!embeddedPreview && mobilePreviewOpen ? (
        <div className="fixed inset-0 z-50 flex bg-[#04101d]/95 lg:static lg:inset-auto lg:z-auto lg:bg-transparent">
          <MobilePreviewPanel onClose={() => setMobilePreviewOpen(false)} />
        </div>
      ) : null}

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
            onOpenSearch={() => {
              setDetailsOpen(false);
              setSearchOpen(true);
              setSearchTerm("");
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
            onSetDisappearing={ttlSeconds => {
              if (!activeId) return;
              setDisappearing.mutate(
                { conversationId: activeId, ttlSeconds: ttlSeconds as 86_400 | 604_800 | 7_776_000 | null },
                {
                  onSuccess: () => {
                    refreshChat();
                    toast.success(ttlSeconds ? "Mensagens temporárias atualizadas" : "Mensagens temporárias desativadas");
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
            blockedByMe={blockStatusQuery.data?.blockedByMe ?? false}
            onBlockToggle={() => void handleBlockToggle()}
            onReport={() => void handleReport()}
          />
        </div>
      ) : null}

      {!mobileChat && !activeId ? (
        <MobileNav
          account={user}
          unreadTotal={unreadQuery.data ?? 0}
          notificationCount={notificationCount}
          onOpenContacts={() => setContactsOpen(true)}
          onOpenCalls={() => setCallsOpen(true)}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenProfile={() => setProfileOpen(true)}
        />
      ) : null}

      <CallHistoryDialog
        open={callsOpen}
        onOpenChange={setCallsOpen}
        onOpenConversation={openConversation}
      />
      <ContactsDialog
        open={contactsOpen}
        onOpenChange={setContactsOpen}
        conversations={conversations}
        onStarted={id => { openConversation(id); refreshChat(); }}
        onOpenConversation={openConversation}
      />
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
        onSaved={() => {
          setProfileOpen(false);
          void utils.auth.me.invalidate();
        }}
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

function EmptyState({ onNewGroup }: { onNewGroup: () => void }) {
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
        <Button variant="outline" onClick={onNewGroup} className="h-9 rounded-full border-cyan-200/15 text-[12.5px]">
          Criar grupo
        </Button>
      </div>
    </div>
  );
}
