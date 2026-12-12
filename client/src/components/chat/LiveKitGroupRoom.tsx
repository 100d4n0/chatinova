import {
  AudioConference,
  LiveKitRoom,
  RoomAudioRenderer,
  VideoConference,
  useChat,
  useLocalParticipant,
  useParticipants,
} from "@livekit/components-react";
import "@livekit/components-styles";
import {
  Camera,
  CameraOff,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Share2,
  UsersRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

type LiveKitGroupRoomProps = {
  token: string;
  serverUrl: string;
  mode: "audio" | "video";
  canEndForAll: boolean;
  isEnding: boolean;
  onConnected: () => void;
  onDisconnected: () => void;
  onError: (error: Error) => void;
  onLeave: () => void;
  onEndForEveryone: () => void;
};

type CallActionProps = {
  label: string;
  caption: string;
  active?: boolean;
  muted?: boolean;
  danger?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
};

function CallAction({
  label,
  caption,
  active = false,
  muted = false,
  danger = false,
  disabled = false,
  pressed,
  onClick,
  children,
}: CallActionProps) {
  const tone = danger
    ? "bg-rose-600 text-white hover:bg-rose-500"
    : muted
      ? "bg-rose-950/90 text-rose-100 hover:bg-rose-900"
      : active
        ? "bg-cyan-400/20 text-cyan-100 ring-1 ring-cyan-300/40 hover:bg-cyan-400/30"
        : "bg-slate-700/80 text-slate-100 hover:bg-slate-600";

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-50 sm:h-16 sm:w-16 ${tone}`}
    >
      {children}
      <span className="max-w-full truncate px-1 text-[10px] leading-none">
        {caption}
      </span>
    </button>
  );
}

function LiveKitCallControls({
  mode,
  canEndForAll,
  isEnding,
  onError,
  onLeave,
  onEndForEveryone,
}: Pick<
  LiveKitGroupRoomProps,
  | "mode"
  | "canEndForAll"
  | "isEnding"
  | "onError"
  | "onLeave"
  | "onEndForEveryone"
>) {
  const {
    localParticipant,
    isMicrophoneEnabled,
    isCameraEnabled,
    isScreenShareEnabled,
  } = useLocalParticipant();
  const participants = useParticipants();
  const { chatMessages, send, isSending } = useChat();
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [panel, setPanel] = useState<"participants" | "chat" | null>(null);
  const [draft, setDraft] = useState("");
  const canShareScreen =
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getDisplayMedia === "function";

  const reportError = (error: unknown, fallback: string) => {
    onError(error instanceof Error ? error : new Error(fallback));
  };

  const toggleMicrophone = () => {
    void localParticipant
      .setMicrophoneEnabled(!isMicrophoneEnabled)
      .catch(error =>
        reportError(error, "Não foi possível alterar o microfone")
      );
  };

  const toggleCamera = () => {
    void localParticipant
      .setCameraEnabled(!isCameraEnabled)
      .catch(error => reportError(error, "Não foi possível alterar a câmera"));
  };

  const toggleScreenShare = () => {
    void localParticipant
      .setScreenShareEnabled(!isScreenShareEnabled)
      .catch(error => {
        if (error instanceof Error && error.name === "AbortError") return;
        reportError(error, "Não foi possível compartilhar a tela");
      });
  };

  const handleSend = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = draft.trim();
    if (!message || isSending) return;
    void send(message)
      .then(() => setDraft(""))
      .catch(error => reportError(error, "Não foi possível enviar a mensagem"));
  };

  const leaveOrEnd = () => {
    if (canEndForAll) onEndForEveryone();
    else onLeave();
  };

  return (
    <>
      <RoomAudioRenderer muted={speakerMuted} />
      <div className="nexo-call-room">
        <div className="nexo-call-stage">
          {mode === "video" ? <VideoConference /> : <AudioConference />}
        </div>

        <div
          className="nexo-call-toolbar"
          role="group"
          aria-label="Controles da chamada"
        >
          <CallAction
            label={
              isMicrophoneEnabled ? "Silenciar microfone" : "Ativar microfone"
            }
            caption="Mic"
            active={isMicrophoneEnabled}
            muted={!isMicrophoneEnabled}
            pressed={isMicrophoneEnabled}
            onClick={toggleMicrophone}
          >
            {isMicrophoneEnabled ? (
              <Mic className="h-5 w-5" />
            ) : (
              <MicOff className="h-5 w-5" />
            )}
          </CallAction>

          {mode === "video" ? (
            <CallAction
              label={isCameraEnabled ? "Desligar câmera" : "Ligar câmera"}
              caption="Câmera"
              active={isCameraEnabled}
              muted={!isCameraEnabled}
              pressed={isCameraEnabled}
              onClick={toggleCamera}
            >
              {isCameraEnabled ? (
                <Camera className="h-5 w-5" />
              ) : (
                <CameraOff className="h-5 w-5" />
              )}
            </CallAction>
          ) : null}

          {mode === "video" ? (
            <CallAction
              label={
                isScreenShareEnabled
                  ? "Parar compartilhamento de tela"
                  : "Compartilhar tela"
              }
              caption="Tela"
              active={isScreenShareEnabled}
              disabled={!canShareScreen}
              pressed={isScreenShareEnabled}
              onClick={toggleScreenShare}
            >
              <Share2 className="h-5 w-5" />
            </CallAction>
          ) : null}

          <CallAction
            label={
              speakerMuted
                ? "Ativar som dos participantes"
                : "Silenciar som dos participantes"
            }
            caption="Som"
            muted={speakerMuted}
            pressed={!speakerMuted}
            onClick={() => setSpeakerMuted(value => !value)}
          >
            {speakerMuted ? (
              <VolumeX className="h-5 w-5" />
            ) : (
              <Volume2 className="h-5 w-5" />
            )}
          </CallAction>

          <CallAction
            label={
              panel === "participants"
                ? "Fechar participantes"
                : `Ver participantes (${participants.length})`
            }
            caption="Pessoas"
            active={panel === "participants"}
            pressed={panel === "participants"}
            onClick={() =>
              setPanel(value =>
                value === "participants" ? null : "participants"
              )
            }
          >
            <span className="relative inline-flex">
              <UsersRound className="h-5 w-5" />
              <span className="absolute -right-3 -top-2 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-cyan-500 px-1 text-[9px] font-bold text-slate-950">
                {participants.length}
              </span>
            </span>
          </CallAction>

          <CallAction
            label={
              panel === "chat"
                ? "Fechar chat da chamada"
                : "Abrir chat da chamada"
            }
            caption="Chat"
            active={panel === "chat"}
            pressed={panel === "chat"}
            onClick={() =>
              setPanel(value => (value === "chat" ? null : "chat"))
            }
          >
            <MessageCircle className="h-5 w-5" />
          </CallAction>

          <CallAction
            label={
              canEndForAll ? "Encerrar chamada para todos" : "Sair da chamada"
            }
            caption={canEndForAll ? "Encerrar" : "Sair"}
            danger
            disabled={canEndForAll && isEnding}
            onClick={leaveOrEnd}
          >
            {canEndForAll && isEnding ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <PhoneOff className="h-5 w-5" />
            )}
          </CallAction>
        </div>

        {panel ? (
          <section
            className="nexo-call-panel"
            aria-label={
              panel === "participants"
                ? "Participantes da chamada"
                : "Chat da chamada"
            }
          >
            <header className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-100">
                {panel === "participants"
                  ? `Participantes (${participants.length})`
                  : "Chat da chamada"}
              </h2>
              <button
                type="button"
                aria-label="Fechar painel"
                onClick={() => setPanel(null)}
                className="rounded-full p-1.5 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            {panel === "participants" ? (
              <div className="nexo-call-panel-body flex-1">
                {participants.map(participant => {
                  const isLocal =
                    participant.identity === localParticipant.identity;
                  const name = participant.name?.trim() || participant.identity;
                  return (
                    <div
                      key={participant.identity}
                      className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-100"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cyan-400/15 text-xs font-semibold text-cyan-100">
                        {(isLocal ? "V" : name.slice(0, 1)).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {isLocal ? "Você" : name}
                      </span>
                      {isLocal ? (
                        <span className="text-xs text-slate-400">Você</span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                <div
                  className="nexo-call-panel-body flex-1"
                  role="log"
                  aria-live="polite"
                >
                  {chatMessages.length ? (
                    chatMessages.map((message, index) => {
                      const isLocal =
                        message.from?.identity === localParticipant.identity;
                      return (
                        <article
                          key={`${message.timestamp}-${index}`}
                          className={`mb-3 max-w-[90%] rounded-2xl px-3 py-2 ${isLocal ? "ml-auto bg-cyan-500/20 text-cyan-50" : "bg-white/10 text-slate-100"}`}
                        >
                          <p className="mb-1 text-[10px] font-semibold text-slate-300">
                            {isLocal
                              ? "Você"
                              : message.from?.identity || "Participante"}
                          </p>
                          <p className="whitespace-pre-wrap break-words text-sm">
                            {message.message}
                          </p>
                        </article>
                      );
                    })
                  ) : (
                    <p className="px-3 py-5 text-center text-xs text-slate-400">
                      As mensagens ficam disponíveis somente durante esta
                      chamada.
                    </p>
                  )}
                </div>
                <form
                  onSubmit={handleSend}
                  className="flex items-center gap-2 border-t border-white/10 p-3"
                >
                  <input
                    value={draft}
                    onChange={event => setDraft(event.target.value)}
                    aria-label="Mensagem para a chamada"
                    placeholder="Escreva uma mensagem…"
                    maxLength={2000}
                    className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-cyan-300/60"
                  />
                  <button
                    type="submit"
                    aria-label="Enviar mensagem"
                    disabled={!draft.trim() || isSending}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </form>
              </>
            )}
          </section>
        ) : null}
      </div>
    </>
  );
}

export default function LiveKitGroupRoom({
  token,
  serverUrl,
  mode,
  canEndForAll,
  isEnding,
  onConnected,
  onDisconnected,
  onError,
  onLeave,
  onEndForEveryone,
}: LiveKitGroupRoomProps) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect
      audio
      video={mode === "video"}
      onConnected={onConnected}
      onDisconnected={onDisconnected}
      onError={onError}
    >
      <LiveKitCallControls
        mode={mode}
        canEndForAll={canEndForAll}
        isEnding={isEnding}
        onError={onError}
        onLeave={onLeave}
        onEndForEveryone={onEndForEveryone}
      />
    </LiveKitRoom>
  );
}
