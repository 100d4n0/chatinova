import { EmojiPicker } from "@/components/chat/EmojiPicker";
import { formatBytes, formatDuration, formatTime, type MessageView } from "@/lib/format";
import { attachmentUrl, getServerOrigin, getSessionToken } from "@/lib/session";
import { cn } from "@/lib/utils";
import {
  CornerUpLeft,
  CheckCheck,
  Download,
  FileText,
  Flag,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Share2,
  Timer,
  Trash2,
} from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type MessageBubbleProps = {
  message: MessageView;
  showAuthor: boolean;
  canModerate: boolean;
  searchTerm?: string;
  onReply: () => void;
  onReact: (emoji: string) => void;
  onTogglePin: () => void;
  onForward: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDeleteForMe: () => void;
  onReport: () => void;
  onVotePoll: (optionId: number) => void;
  onClosePoll: () => void;
};

const URL_REGEX = /(https?:\/\/[^\s]+)/g;

function useAuthenticatedMedia(url: string, enabled: boolean) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setObjectUrl(null);
      setFailed(false);
      return;
    }
    let active = true;
    let createdObjectUrl: string | null = null;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    setObjectUrl(null);
    setFailed(false);
    const token = getSessionToken();
    fetch(url, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
      headers: token ? { "x-nexo-token": token } : undefined,
    })
      .then(response => {
        if (!response.ok) throw new Error(`media-${response.status}`);
        return response.blob();
      })
      .then(blob => {
        if (!active) return;
        createdObjectUrl = URL.createObjectURL(blob);
        setObjectUrl(createdObjectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [url, enabled]);

  return { objectUrl, failed };
}

function renderText(text: string, searchTerm?: string): ReactNode {
  const term = searchTerm?.trim();
  return text.split("\n").map((line, lineIndex) => {
    const withLinks = line.split(URL_REGEX).map((chunk, index) => {
      if (URL_REGEX.test(chunk)) {
        URL_REGEX.lastIndex = 0;
        return (
          <a
            key={`link-${index}`}
            href={chunk}
            target="_blank"
            rel="noreferrer noopener"
            className="text-cyan-300 underline decoration-cyan-300/40 underline-offset-2 hover:text-cyan-200"
          >
            {chunk}
          </a>
        );
      }
      URL_REGEX.lastIndex = 0;
      if (!term) return <Fragment key={`text-${index}`}>{chunk}</Fragment>;
      const pieces = chunk.split(new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"));
      return (
        <Fragment key={`text-${index}`}>
          {pieces.map((piece, pieceIndex) =>
            piece.toLowerCase() === term.toLowerCase() ? (
              <mark key={pieceIndex} className="rounded bg-cyan-400/30 px-0.5 text-cyan-50">
                {piece}
              </mark>
            ) : (
              <Fragment key={pieceIndex}>{piece}</Fragment>
            )
          )}
        </Fragment>
      );
    });
    return (
      <Fragment key={`line-${lineIndex}`}>
        {withLinks}
        {lineIndex < text.split("\n").length - 1 ? <br /> : null}
      </Fragment>
    );
  });
}

export function MessageBubble({
  message,
  showAuthor,
  canModerate,
  searchTerm,
  onReply,
  onReact,
  onTogglePin,
  onForward,
  onEdit,
  onDelete,
  onDeleteForMe,
  onReport,
  onVotePoll,
  onClosePoll,
}: MessageBubbleProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playbackRateIndex, setPlaybackRateIndex] = useState(0);
  const playbackRates = [1, 1.5, 2] as const;
  const playbackRate = playbackRates[playbackRateIndex];
  const fileUrl = attachmentUrl(message);
  // A consulta de mensagens renova o fileToken periodicamente. Para players,
  // use uma URL estável e autentique pelo cabeçalho da sessão, evitando reinício.
  const mediaUrl = `${getServerOrigin()}/api/files/${message.id}`;
  const media = useAuthenticatedMedia(mediaUrl, Boolean(message.attachmentMime && message.kind !== "file"));
  if (message.kind === "system") {
    return (
      <div className="flex justify-center py-1">
        <span className="rounded-full border border-cyan-200/10 bg-cyan-400/5 px-3 py-1 text-[11px] text-cyan-100/70">
          {message.body}
        </span>
      </div>
    );
  }

  const own = message.mine;
  return (
    <div className={cn("group flex w-full gap-2", own ? "flex-row-reverse" : "flex-row")}>
      <div className={cn("flex max-w-[86%] flex-col sm:max-w-[72%]", own ? "items-end" : "items-start")}>
        {showAuthor && !own ? (
          <span className="mb-1 pl-1 text-[11px] font-medium text-cyan-200/70">
            {message.senderName ?? "Participante"}
          </span>
        ) : null}

        <div
          className={cn(
            "animate-rise relative rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed shadow-sm",
            own ? "bubble-own rounded-br-md text-cyan-50" : "bubble-other rounded-bl-md text-slate-100"
          )}
        >
          {message.forwardedFromTitle ? (
            <div className="mb-1 flex items-center gap-1 text-[11px] text-cyan-200/70">
              <Share2 className="h-3 w-3" /> Encaminhada de {message.forwardedFromTitle}
            </div>
          ) : null}

          {message.pinned ? (
            <div className="mb-1 flex items-center gap-1 text-[11px] text-amber-200/80">
              <Pin className="h-3 w-3" /> Fixada
            </div>
          ) : null}

          {message.replyTo ? (
            <div className="mb-2 rounded-lg border-l-2 border-cyan-300/60 bg-black/20 px-2 py-1 text-[11.5px] text-cyan-100/75">
              <span className="font-medium">{message.replyTo.senderName ?? "Mensagem"}</span>
              <p className="line-clamp-2">{message.replyTo.body}</p>
            </div>
          ) : null}

          {message.deleted ? (
            <p className="italic text-muted-foreground">Mensagem apagada</p>
          ) : (
            <>
              {message.kind === "image" && message.attachmentMime ? (
                media.objectUrl ? (
                  <a href={media.objectUrl} target="_blank" rel="noreferrer" className="block">
                    <img
                      src={media.objectUrl}
                      alt={message.body || "Imagem enviada"}
                      className="mb-1.5 max-h-72 w-auto max-w-full rounded-xl border border-white/10 object-cover"
                    />
                  </a>
                ) : (
                  <div className="mb-1.5 rounded-xl border border-white/10 bg-black/15 px-3 py-2 text-[11px] text-muted-foreground">
                    {media.failed ? "Não foi possível carregar a imagem" : "Carregando imagem…"}
                  </div>
                )
              ) : null}

              {message.kind === "video" && message.attachmentMime ? (
                media.objectUrl ? (
                  <video src={media.objectUrl} controls preload="none" className="mb-1.5 max-h-72 w-full max-w-sm rounded-xl border border-white/10" />
                ) : (
                  <div className="mb-1.5 rounded-xl border border-white/10 bg-black/15 px-3 py-2 text-[11px] text-muted-foreground">
                    {media.failed ? "Não foi possível carregar o vídeo" : "Carregando vídeo…"}
                  </div>
                )
              ) : null}

              {message.kind === "audio" && message.attachmentMime ? (
                <div className="mb-1 flex items-center gap-2">
                  {media.objectUrl ? (
                    <audio ref={audioRef} src={media.objectUrl} controls preload="none" className="h-9 max-w-[240px]" />
                  ) : (
                    <span className="text-[11px] text-muted-foreground">
                      {media.failed ? "Não foi possível carregar o áudio" : "Carregando áudio…"}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const nextIndex = (playbackRateIndex + 1) % playbackRates.length;
                      setPlaybackRateIndex(nextIndex);
                      if (audioRef.current) audioRef.current.playbackRate = playbackRates[nextIndex];
                    }}
                    className="rounded-md border border-cyan-200/15 px-2 py-1 font-mono text-[10px] text-cyan-100 hover:bg-cyan-300/10"
                    aria-label={`Velocidade do áudio: ${playbackRate}×; alterar velocidade`}
                    title="Alterar velocidade do áudio"
                  >
                    {playbackRate}×
                  </button>
                  <span className="font-mono text-[10px] text-cyan-100/60">{formatDuration(message.durationSec)}</span>
                </div>
              ) : null}

              {message.kind === "file" && message.attachmentMime ? (
                <a
                  href={fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mb-1.5 flex items-center gap-3 rounded-xl border border-white/10 bg-black/15 px-3 py-2 transition hover:border-cyan-300/30"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-400/10">
                    <FileText className="h-4 w-4 text-cyan-200" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] font-medium text-slate-100">
                      {message.attachmentName ?? "Arquivo"}
                    </span>
                    <span className="block font-mono text-[10px] text-muted-foreground">
                      {formatBytes(message.attachmentSize)}
                    </span>
                  </span>
                  <Download className="ml-auto h-4 w-4 text-cyan-200/70" />
                </a>
              ) : null}

              {message.kind === "poll" && message.poll ? (
                <section className="min-w-[220px] space-y-2" aria-label="Enquete">
                  <p className="font-semibold text-cyan-50">{message.body}</p>
                  {message.poll.options.map(option => (
                    <div key={option.id} className="space-y-0.5">
                      <button
                        type="button"
                        disabled={Boolean(message.poll?.closedAt)}
                        onClick={() => onVotePoll(option.id)}
                        className={cn("w-full rounded-lg border px-2.5 py-2 text-left transition", message.poll?.myOptionId === option.id ? "border-cyan-300/60 bg-cyan-300/15" : "border-white/10 bg-black/10 hover:border-cyan-300/30", message.poll?.closedAt && "cursor-default")}
                      >
                        <span className="flex justify-between gap-3 text-[12px]">
                          <span>{option.label}{message.poll?.myOptionId === option.id ? " · seu voto" : ""}</span>
                          <span className="font-mono text-cyan-100/70">{option.voteCount}</span>
                        </span>
                      </button>
                      {option.voters.length ? <p className="px-1 text-[10px] text-cyan-100/60">Votaram: {option.voters.map(voter => voter.name).join(", ")}</p> : null}
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-2 text-[10px] text-cyan-100/60">
                    <span>{message.poll.totalVotes} voto(s) · {message.poll.closedAt ? "encerrada" : "aberta"}</span>
                    {(own || canModerate) && !message.poll.closedAt ? <button type="button" onClick={onClosePoll} className="underline hover:text-cyan-100">Encerrar</button> : null}
                  </div>
                </section>
              ) : null}

              {message.body && message.kind !== "poll" ? (
                <p className="whitespace-pre-wrap break-words">{renderText(message.body, searchTerm)}</p>
              ) : null}
            </>
          )}

          <div className={cn("mt-1 flex items-center gap-1.5 text-[10px]", own ? "justify-end text-cyan-100/60" : "text-muted-foreground")}>
            <span className="font-mono">{formatTime(message.createdAt)}</span>
            {message.edited ? <span>editada</span> : null}
            {message.expiresAt ? <span className="inline-flex items-center gap-0.5" title={`Expira em ${new Date(message.expiresAt).toLocaleString("pt-BR")}`}><Timer className="h-3 w-3" /> temporária</span> : null}
            {own && message.readByPeer !== null ? (
              <span aria-label={message.readByPeer ? "Lida" : "Enviada"} title={message.readByPeer ? "Lida" : "Enviada"}>
                <CheckCheck className={cn("h-3 w-3", message.readByPeer ? "text-cyan-200" : "text-cyan-100/40")} />
              </span>
            ) : null}
          </div>
        </div>

        {message.reactions.length > 0 ? (
          <div className={cn("mt-1 flex flex-wrap gap-1", own ? "justify-end" : "justify-start")}>
            {message.reactions.map(reaction => (
              <button
                key={reaction.emoji}
                type="button"
                onClick={() => onReact(reaction.emoji)}
                className={cn(
                  "flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] transition",
                  reaction.mine
                    ? "border-cyan-300/50 bg-cyan-400/15 text-cyan-100"
                    : "border-white/10 bg-white/5 text-slate-300 hover:border-cyan-300/30"
                )}
                aria-label={`Reagir com ${reaction.emoji}`}
              >
                <span>{reaction.emoji}</span>
                <span className="font-mono">{reaction.count}</span>
              </button>
            ))}
          </div>
        ) : null}

        {!message.deleted ? (
          <div className={cn("mt-1 flex w-full items-center", own ? "justify-end" : "justify-start")}>
          <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-[#0c2038]/90 px-1 py-0.5 shadow-lg">
            <button
              type="button"
              onClick={onReply}
              className="rounded-full p-1.5 text-muted-foreground hover:text-cyan-200"
              aria-label="Responder"
            >
              <CornerUpLeft className="h-3.5 w-3.5" />
            </button>
            <EmojiPicker onPick={onReact} align={own ? "end" : "start"}>
              <button
                type="button"
                className="rounded-full px-1.5 py-1 text-[13px] leading-none text-muted-foreground hover:text-cyan-200"
                aria-label="Reagir"
              >
                ☺
              </button>
            </EmojiPicker>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="rounded-full p-1.5 text-muted-foreground hover:text-cyan-200"
                  aria-label="Mais ações"
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align={own ? "end" : "start"} className="border-cyan-200/15 bg-[#0c2038]">
                {message.kind !== "poll" ? (
                  <DropdownMenuItem onClick={onForward}>
                    <Share2 className="mr-2 h-4 w-4" /> Encaminhar
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onClick={onDeleteForMe}>
                  <Trash2 className="mr-2 h-4 w-4" /> Apagar para mim
                </DropdownMenuItem>
                {!own ? <DropdownMenuItem onClick={onReport}><Flag className="mr-2 h-4 w-4" />Denunciar mensagem</DropdownMenuItem> : null}
                <DropdownMenuItem onClick={onTogglePin}>
                  {message.pinned ? (
                    <>
                      <PinOff className="mr-2 h-4 w-4" /> Desafixar
                    </>
                  ) : (
                    <>
                      <Pin className="mr-2 h-4 w-4" /> Fixar mensagem
                    </>
                  )}
                </DropdownMenuItem>
                {own && message.kind === "text" ? (
                  <DropdownMenuItem onClick={onEdit}>
                    <Pencil className="mr-2 h-4 w-4" /> Editar
                  </DropdownMenuItem>
                ) : null}
                {own || canModerate ? (
                  <>
                    <DropdownMenuSeparator className="bg-white/10" />
                    <DropdownMenuItem onClick={onDelete} className="text-rose-300 focus:text-rose-200">
                      <Trash2 className="mr-2 h-4 w-4" /> Apagar
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
