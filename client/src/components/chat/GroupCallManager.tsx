import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { Loader2, Phone, UsersRound, Video } from "lucide-react";
import { createContext, lazy, Suspense, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

const LiveKitGroupRoom = lazy(() => import("./LiveKitGroupRoom"));

type GroupCallMode = "audio" | "video";
type CallSession = {
  callId: string;
  conversationId: number;
  conversationTitle: string;
  token: string;
  serverUrl: string;
  mode: GroupCallMode;
  startedBy: number;
  canEndForAll: boolean;
};

type GroupCallActions = {
  start: (conversationId: number, mode: GroupCallMode, conversationTitle: string) => Promise<void>;
  join: (conversationId: number, mode: GroupCallMode, conversationTitle: string) => Promise<void>;
  session: CallSession | null;
  openingConversationId: number | null;
};

const GroupCallContext = createContext<GroupCallActions | null>(null);

function useGroupCallActions(): GroupCallActions {
  const context = useContext(GroupCallContext);
  if (!context) throw new Error("Chamadas em grupo precisam estar dentro de GroupCallManager");
  return context;
}

export function GroupCallManager({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  const startMutation = trpc.chat.groupCallStart.useMutation();
  const joinMutation = trpc.chat.groupCallJoin.useMutation();
  const endMutation = trpc.chat.groupCallEnd.useMutation();
  const [session, setSession] = useState<CallSession | null>(null);
  const [openingConversationId, setOpeningConversationId] = useState<number | null>(null);
  const sessionRef = useRef<CallSession | null>(null);
  const openingRef = useRef(false);
  sessionRef.current = session;

  const requestMediaPermission = useCallback(async (mode: GroupCallMode) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Este navegador não permite chamadas. Abra o Nexo Chat em HTTPS ou no navegador do celular.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: mode === "video" });
    stream.getTracks().forEach(track => track.stop());
  }, []);

  const begin = useCallback(async (conversationId: number, mode: GroupCallMode, conversationTitle: string, joinExisting: boolean) => {
    if (openingRef.current) return;
    if (sessionRef.current) {
      toast.error("Você já está em outra chamada. Saia dela antes de entrar em outra.");
      return;
    }

    openingRef.current = true;
    setOpeningConversationId(conversationId);
    try {
      // Ask for device access during the button gesture; LiveKit opens the tracks after token issuance.
      await requestMediaPermission(mode);
      const result = joinExisting
        ? await joinMutation.mutateAsync({ conversationId })
        : await startMutation.mutateAsync({ conversationId, mode });
      const nextSession: CallSession = { ...result, conversationId, conversationTitle };
      sessionRef.current = nextSession;
      setSession(nextSession);
      await utils.chat.groupCallActive.invalidate({ conversationId });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível abrir a chamada em grupo");
    } finally {
      openingRef.current = false;
      setOpeningConversationId(null);
    }
  }, [joinMutation, requestMediaPermission, startMutation, utils.chat.groupCallActive]);

  const start = useCallback((conversationId: number, mode: GroupCallMode, conversationTitle: string) => begin(conversationId, mode, conversationTitle, false), [begin]);
  const join = useCallback((conversationId: number, mode: GroupCallMode, conversationTitle: string) => begin(conversationId, mode, conversationTitle, true), [begin]);

  const leave = useCallback(() => {
    const current = sessionRef.current;
    sessionRef.current = null;
    setSession(null);
    if (current) void utils.chat.groupCallActive.invalidate({ conversationId: current.conversationId });
  }, [utils.chat.groupCallActive]);

  const endForEveryone = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || !current.canEndForAll) return;
    if (!window.confirm("Encerrar esta chamada para todas as pessoas do grupo?")) return;
    try {
      await endMutation.mutateAsync({ callId: current.callId });
      leave();
      toast.success("Chamada encerrada para todos");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível encerrar a chamada");
    }
  }, [endMutation, leave]);

  const handleDisconnected = useCallback(() => {
    const current = sessionRef.current;
    sessionRef.current = null;
    setSession(null);
    if (current) void utils.chat.groupCallActive.invalidate({ conversationId: current.conversationId });
  }, [utils.chat.groupCallActive]);

  const actions: GroupCallActions = { start, join, session, openingConversationId };

  return (
    <GroupCallContext.Provider value={actions}>
      {children}
      <Dialog
        open={Boolean(session)}
        onOpenChange={open => {
          if (!open) leave();
        }}
      >
        {session ? (
          <DialogContent
            showCloseButton={false}
            className="flex h-[min(92dvh,900px)] w-[calc(100vw-1rem)] max-w-6xl flex-col gap-0 overflow-hidden border-cyan-200/15 bg-[#071726] p-0 shadow-2xl"
            onPointerDownOutside={event => event.preventDefault()}
            onEscapeKeyDown={event => {
              event.preventDefault();
              leave();
            }}
          >
            <DialogHeader className="flex-row items-center justify-between gap-3 border-b border-cyan-200/10 px-4 py-3 text-left">
              <div className="min-w-0">
                <DialogTitle className="truncate text-sm font-semibold text-slate-100">{session.conversationTitle}</DialogTitle>
                <p className="text-[11px] text-slate-400">{session.mode === "video" ? "Áudio e vídeo" : "Áudio"} · até 32 participantes</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {session.canEndForAll ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    className="h-8 px-2.5 text-[11px] sm:px-3"
                    onClick={() => void endForEveryone()}
                    disabled={endMutation.isPending}
                  >
                    {endMutation.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                    Encerrar para todos
                  </Button>
                ) : null}
                <Button variant="outline" size="sm" className="h-8 px-3 text-[11px]" onClick={leave}>
                  Sair
                </Button>
              </div>
            </DialogHeader>
            <div data-lk-theme="default" className="nexo-livekit min-h-0 flex-1">
              <Suspense fallback={<div className="flex h-full items-center justify-center gap-2 text-sm text-slate-300"><Loader2 className="h-4 w-4 animate-spin" />Carregando chamada…</div>}>
                <LiveKitGroupRoom
                  token={session.token}
                  serverUrl={session.serverUrl}
                  mode={session.mode}
                  onConnected={() => void utils.chat.groupCallActive.invalidate({ conversationId: session.conversationId })}
                  onDisconnected={handleDisconnected}
                  onError={error => toast.error(error.message || "Falha na conexão com a sala LiveKit")}
                />
              </Suspense>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </GroupCallContext.Provider>
  );
}

export function GroupCallControls({ conversationId, conversationTitle }: { conversationId: number; conversationTitle: string }) {
  const actions = useGroupCallActions();
  const activeQuery = trpc.chat.groupCallActive.useQuery(
    { conversationId },
    { refetchInterval: 3500, refetchIntervalInBackground: false, refetchOnWindowFocus: true, retry: false }
  );
  const call = activeQuery.data?.call;
  const isOpening = actions.openingConversationId === conversationId;
  const isInThisCall = Boolean(call && actions.session?.callId === call.callId);
  const unavailable = activeQuery.data?.configured === false || Boolean(activeQuery.error);
  const disabled = isOpening || activeQuery.isLoading || unavailable;
  const setupHint = activeQuery.data?.configured === false
    ? "Configure LIVEKIT_URL, LIVEKIT_API_KEY e LIVEKIT_API_SECRET no servidor"
    : activeQuery.error?.message;

  if (call) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => call && void actions.join(conversationId, call.mode, conversationTitle)}
        disabled={disabled || isInThisCall}
        title={isInThisCall ? "Você já está nesta chamada" : call.joinedByMe ? "Reconectar nesta chamada" : "Entrar na chamada em andamento"}
        className="h-8 shrink-0 border-emerald-300/30 bg-emerald-300/10 px-2 text-[10.5px] text-emerald-100 hover:bg-emerald-300/15 sm:px-2.5"
      >
        {isOpening ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <UsersRound className="mr-1.5 h-3.5 w-3.5" />}
        {isInThisCall ? "Em chamada" : call.joinedByMe ? "Reentrar" : `Entrar · ${call.participantCount}`}
      </Button>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon"
        onClick={() => void actions.start(conversationId, "audio", conversationTitle)}
        disabled={disabled}
        title={setupHint ?? "Iniciar chamada de áudio em grupo"}
        className="h-9 w-9 text-cyan-100"
        aria-label="Iniciar chamada de áudio em grupo"
      >
        {isOpening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Phone className="h-4 w-4" />}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => void actions.start(conversationId, "video", conversationTitle)}
        disabled={disabled}
        title={setupHint ?? "Iniciar chamada de vídeo em grupo"}
        className="h-9 w-9 text-cyan-100"
        aria-label="Iniciar chamada de vídeo em grupo"
      >
        <Video className="h-4 w-4" />
      </Button>
    </div>
  );
}
