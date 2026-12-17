import { ChatAvatar } from "@/components/chat/ChatAvatar";
import { Composer } from "@/components/chat/Composer";
import { MessageBubble } from "@/components/chat/MessageBubble";
import { Button } from "@/components/ui/button";
import { useCallStart } from "@/components/chat/CallManager";
import { GroupCallControls } from "@/components/chat/GroupCallManager";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  dayKey,
  formatDayLabel,
  type ConversationHeader,
  type MessageView,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { ArrowLeft, Info, Loader2, Pin, Phone, Search, Sparkles, Video, X } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";

type ConversationViewProps = {
  header: ConversationHeader | undefined;
  topics: Array<{ id: number; name: string }>;
  activeTopicId: number | null;
  onSelectTopic: (topicId: number | null) => void;
  onCreateTopic: (name: string) => Promise<unknown>;
  messages: MessageView[];
  loading: boolean;
  hasMore: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  typingNames: string[];
  meId: number;
  onBack: () => void;
  onOpenDetails: () => void;
  onOpenAssistant: () => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  searchTerm: string;
  onSearchTerm: (value: string) => void;
  searchResults: Array<{ id: number; body: string; createdAt: string; mine: boolean }>;
  searchingMessages: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  replyTo: MessageView | null;
  onReply: (message: MessageView) => void;
  onCancelReply: () => void;
  onSendText: (text: string) => Promise<unknown>;
  onSendAttachment: (file: File, kind: "image" | "video" | "file") => Promise<unknown>;
  onSendAudio: (blob: Blob, durationSec: number) => Promise<unknown>;
  allowPolls: boolean;
  onCreatePoll: (question: string, options: string[]) => Promise<unknown>;
  scheduledMessages: Array<{ id: number; body: string; scheduledAt: string; status: "scheduled" | "failed"; lastError: string | null }>;
  onScheduleText: (text: string, scheduledAt: string) => Promise<unknown>;
  onCancelScheduled: (scheduledId: number) => Promise<unknown>;
  onSetDisappearing: (ttlSeconds: number | null) => Promise<unknown>;
  onTyping: () => void;
  onReact: (message: MessageView, emoji: string) => void;
  onTogglePin: (message: MessageView) => void;
  onForward: (message: MessageView) => void;
  onEdit: (message: MessageView) => void;
  onDelete: (message: MessageView) => void;
  onDeleteForMe: (message: MessageView) => void;
  onReportMessage: (message: MessageView) => void;
  onVotePoll: (message: MessageView, optionId: number) => void;
  onClosePoll: (message: MessageView) => void;
  onJumpToPinned: () => void;
};

export function ConversationView({
  header,
  topics,
  activeTopicId,
  onSelectTopic,
  onCreateTopic,
  messages,
  loading,
  hasMore,
  loadingOlder,
  onLoadOlder,
  typingNames,
  meId,
  onBack,
  onOpenDetails,
  onOpenAssistant,
  searchOpen,
  onToggleSearch,
  searchTerm,
  onSearchTerm,
  searchResults,
  searchingMessages,
  draft,
  onDraftChange,
  replyTo,
  onReply,
  onCancelReply,
  onSendText,
  onSendAttachment,
  onSendAudio,
  allowPolls,
  onCreatePoll,
  scheduledMessages,
  onScheduleText,
  onCancelScheduled,
  onSetDisappearing,
  onTyping,
  onReact,
  onTogglePin,
  onForward,
  onEdit,
  onDelete,
  onDeleteForMe,
  onReportMessage,
  onVotePoll,
  onClosePoll,
  onJumpToPinned,
}: ConversationViewProps) {
  const startCall = useCallStart();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastCountRef = useRef(0);

  const visibleMessages = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (term.length >= 2) return [];
    if (!term) return messages;
    return messages.filter(
      message => message.body?.toLowerCase().includes(term) || message.senderName?.toLowerCase().includes(term)
    );
  }, [messages, searchTerm]);
  const remoteSearchActive = searchTerm.trim().length >= 2;

  useEffect(() => {
    lastCountRef.current = 0;
  }, [header?.conversation.id]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const grew = messages.length > lastCountRef.current;
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 220;
    if (grew && (nearBottom || lastCountRef.current === 0)) {
      bottomRef.current?.scrollIntoView({ behavior: lastCountRef.current === 0 ? "auto" : "smooth" });
    }
    lastCountRef.current = messages.length;
  }, [messages.length]);

  if (!header) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-cyan-300" />
      </div>
    );
  }

  const { conversation, peer } = header;
  const readOnly = conversation.kind === "channel" && conversation.role === "member";
  const subtitle =
    conversation.kind === "direct"
      ? peer?.online
        ? "online"
        : peer?.lastSeenLabel ?? "offline"
      : conversation.kind === "channel"
        ? `${conversation.memberCount} inscritos · só admins publicam`
        : `${conversation.memberCount} membros`;
  const canModerate = conversation.kind !== "direct" && (conversation.role === "owner" || conversation.role === "admin");

  return (
    <div className="flex h-full flex-col">
      <header className="nexo-chat-header flex items-center gap-1 border-b border-cyan-200/10 bg-[#091a2d]/70 px-1.5 py-2 backdrop-blur sm:gap-2 sm:px-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={onBack}
          className="h-9 w-9 lg:hidden"
          aria-label="Voltar para conversas"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <button type="button" onClick={onOpenDetails} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <ChatAvatar
            name={conversation.title}
            src={conversation.avatarUrl}
            kind={conversation.kind}
            online={conversation.kind === "direct" ? peer?.online : undefined}
          />
          <div className="min-w-0">
            <h2 className="truncate text-[14.5px] font-semibold tracking-tight">{conversation.title}</h2>
            <p className={cn("truncate text-[11.5px]", peer?.online && conversation.kind === "direct" ? "text-emerald-300" : "text-muted-foreground")}>
              {typingNames.length > 0
                ? `${typingNames.slice(0, 2).join(", ")} ${typingNames.length > 1 ? "estão" : "está"} digitando…`
                : subtitle}
            </p>
          </div>
        </button>
        <div className="flex items-center gap-0.5">
          {conversation.kind === "direct" ? (
            <>
              <Button variant="ghost" size="icon" onClick={() => void startCall(conversation.id, "audio")} className="h-9 w-9 text-cyan-100" aria-label="Chamada de áudio">
                <Phone className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => void startCall(conversation.id, "video")} className="h-9 w-9 text-cyan-100" aria-label="Chamada de vídeo">
                <Video className="h-4 w-4" />
              </Button>
            </>
          ) : null}
          {conversation.kind === "group" ? <GroupCallControls conversationId={conversation.id} conversationTitle={conversation.title} /> : null}
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleSearch}
            className={cn("inline-flex h-9 w-9", searchOpen && "bg-cyan-400/10 text-cyan-200")}
            aria-label="Buscar na conversa"
          >
            <Search className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onOpenAssistant}
            className="hidden h-9 w-9 text-cyan-200/80 hover:text-cyan-200 sm:inline-flex"
            aria-label="Assistente de atendimento"
          >
            <Sparkles className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onOpenDetails} className="h-9 w-9 shrink-0" aria-label="Detalhes da conversa">
            <Info className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {searchOpen ? (
        <div className="flex items-center gap-2 border-b border-cyan-200/10 bg-[#0a1b2f]/60 px-3 py-2">
          <Search className="h-3.5 w-3.5 text-muted-foreground" />
          <Input
            autoFocus
            value={searchTerm}
            onChange={event => onSearchTerm(event.target.value)}
            placeholder="Buscar nesta conversa"
            className="h-8 border-0 bg-transparent px-0 text-[12.5px] shadow-none focus-visible:ring-0"
          />
          <span className="font-mono text-[10px] text-muted-foreground">
            {remoteSearchActive
              ? searchingMessages ? "buscando…" : `${searchResults.length} resultados`
              : `${visibleMessages.length}/${messages.length}`}
          </span>
          <button type="button" onClick={onToggleSearch} aria-label="Fechar busca" className="text-muted-foreground hover:text-cyan-200">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {header.pinned.length > 0 ? (
        <button
          type="button"
          onClick={onJumpToPinned}
          className="flex items-center gap-2 border-b border-amber-200/10 bg-amber-300/5 px-4 py-1.5 text-left text-[11.5px] text-amber-100/80 transition hover:bg-amber-300/10"
        >
          <Pin className="h-3 w-3 shrink-0" />
          <span className="truncate">{header.pinned[0].preview || "Mensagem fixada"}</span>
          {header.pinned.length > 1 ? <span className="ml-auto font-mono text-[10px]">+{header.pinned.length - 1}</span> : null}
        </button>
      ) : null}

      {topics.length > 0 || (header.conversation.kind === "group" && !readOnly) ? (
        <div className="chat-scroll flex items-center gap-1 overflow-x-auto border-b border-cyan-200/10 bg-[#081a2c]/60 px-3 py-1.5">
          <button
            type="button"
            onClick={() => onSelectTopic(null)}
            className={cn(
              "shrink-0 rounded-full border px-2.5 py-1 text-[11px] transition",
              activeTopicId === null
                ? "border-cyan-300/50 bg-cyan-400/15 text-cyan-100"
                : "border-white/8 bg-white/[0.02] text-muted-foreground hover:text-cyan-100"
            )}
          >
            Geral
          </button>
          {topics.map(topic => (
            <button
              key={topic.id}
              type="button"
              onClick={() => onSelectTopic(topic.id)}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-[11px] transition",
                activeTopicId === topic.id
                  ? "border-cyan-300/50 bg-cyan-400/15 text-cyan-100"
                  : "border-white/8 bg-white/[0.02] text-muted-foreground hover:text-cyan-100"
              )}
            >
              {topic.name}
            </button>
          ))}
          {header.conversation.kind === "group" && !readOnly ? (
            <form
              className="flex shrink-0 items-center gap-1"
              onSubmit={async event => {
                event.preventDefault();
                const input = event.currentTarget.elements.namedItem("topic") as HTMLInputElement | null;
                const name = input?.value.trim();
                if (!name) return;
                try {
                  await onCreateTopic(name);
                  if (input) input.value = "";
                } catch {
                  // The page already shows a toast with the server message.
                }
              }}
            >
              <Input
                name="topic"
                placeholder="Novo tópico"
                className="h-7 w-28 text-[11px]"
                aria-label="Nome do novo tópico"
              />
            </form>
          ) : null}
        </div>
      ) : null}

      <div ref={scrollRef} className="chat-scroll min-h-0 flex-1 overflow-y-auto px-2 py-3 sm:px-6">
        {loading ? (
          <div className="mx-auto max-w-3xl space-y-4 pt-6">
            {[0, 1, 2, 3].map(item => (
              <div key={item} className={cn("flex", item % 2 === 0 ? "justify-start" : "justify-end")}>
                <Skeleton className="h-14 w-2/3 rounded-2xl bg-white/5" />
              </div>
            ))}
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-2.5">
            {hasMore ? (
              <div className="flex justify-center pb-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onLoadOlder}
                  disabled={loadingOlder}
                  className="h-8 rounded-full text-[11.5px] text-muted-foreground hover:text-cyan-200"
                >
                  {loadingOlder ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
                  Carregar mensagens anteriores
                </Button>
              </div>
            ) : null}

            {visibleMessages.length === 0 && !searchTerm ? (
              <div className="flex flex-col items-center py-16 text-center">
                <div className="relative mb-4 flex h-28 w-28 items-center justify-center">
                  <span className="orbit-ring inset-0" />
                  <span className="orbit-ring inset-4" />
                  <ChatAvatar name={conversation.title} src={conversation.avatarUrl} kind={conversation.kind} size="lg" />
                </div>
                <p className="text-[14px] font-medium">Comece a conversa</p>
                <p className="mt-1 max-w-xs text-[12px] text-muted-foreground">
                  {readOnly
                    ? "Este canal ainda não tem publicações."
                    : `Envie a primeira mensagem para ${conversation.title}.`}
                </p>
              </div>
            ) : null}

            {remoteSearchActive ? (
              <div className="space-y-2 py-2">
                {!searchingMessages && searchResults.length === 0 ? (
                  <p className="py-6 text-center text-[12px] text-muted-foreground">Nenhuma mensagem encontrada no histórico.</p>
                ) : null}
                {searchResults.map(result => (
                  <article key={result.id} className="rounded-xl border border-cyan-200/10 bg-white/[0.03] px-3 py-2">
                    <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>{result.mine ? "Você" : "Mensagem"}</span>
                      <time>{new Date(result.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</time>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-[12.5px] text-slate-100">{result.body}</p>
                  </article>
                ))}
              </div>
            ) : visibleMessages.map((message, index) => {
              const previous = visibleMessages[index - 1];
              const showDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt);
              const showAuthor =
                message.kind !== "system" &&
                message.senderId !== meId &&
                (!previous || previous.senderId !== message.senderId || showDay);
              return (
                <div key={message.id} className="flex flex-col gap-2.5">
                  {showDay ? (
                    <div className="flex items-center gap-3 py-2">
                      <span className="h-px flex-1 bg-white/5" />
                      <span className="rounded-full border border-white/8 bg-white/[0.03] px-2.5 py-0.5 text-[10.5px] text-muted-foreground">
                        {formatDayLabel(message.createdAt)}
                      </span>
                      <span className="h-px flex-1 bg-white/5" />
                    </div>
                  ) : null}
                  <MessageBubble
                    message={message}
                    showAuthor={showAuthor}
                    canModerate={canModerate}
                    searchTerm={searchTerm}
                    onReply={() => onReply(message)}
                    onReact={emoji => onReact(message, emoji)}
                    onTogglePin={() => onTogglePin(message)}
                    onForward={() => onForward(message)}
                    onEdit={() => onEdit(message)}
                    onDelete={() => onDelete(message)}
                    onDeleteForMe={() => onDeleteForMe(message)}
                    onReport={() => onReportMessage(message)}
                    onVotePoll={optionId => onVotePoll(message, optionId)}
                    onClosePoll={() => onClosePoll(message)}
                  />
                </div>
              );
            })}

            {typingNames.length > 0 ? (
              <div className="flex items-center gap-2 pl-1 text-[11.5px] text-muted-foreground">
                <span className="flex gap-0.5">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cyan-300/70 [animation-delay:-0.2s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cyan-300/70 [animation-delay:-0.1s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cyan-300/70" />
                </span>
                {typingNames.slice(0, 2).join(", ")} digitando
              </div>
            ) : null}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {header?.peer?.username === "botnexo" && !readOnly ? (
        <div className="border-t border-cyan-300/15 bg-cyan-400/[0.04] px-3 py-2">
          <Button type="button" size="sm" className="h-8 rounded-full bg-cyan-500 px-5 text-xs font-semibold text-slate-950 hover:bg-cyan-400" onClick={() => void onSendText("/start")}>
            START
          </Button>
        </div>
      ) : null}
      <Composer
        conversationId={conversation.id}
        conversationKind={conversation.kind}
        disappearingTtlSeconds={conversation.disappearingTtlSeconds}
        onSetDisappearing={onSetDisappearing}
        text={draft}
        onTextChange={onDraftChange}
        replyTo={replyTo}
        onCancelReply={onCancelReply}
        onSendText={onSendText}
        onSendAttachment={onSendAttachment}
        onSendAudio={onSendAudio}
        allowPolls={allowPolls && !readOnly}
        onCreatePoll={onCreatePoll}
        scheduledMessages={scheduledMessages}
        onScheduleText={onScheduleText}
        onCancelScheduled={onCancelScheduled}
        readOnly={readOnly}
        onTyping={onTyping}
      />
    </div>
  );
}
