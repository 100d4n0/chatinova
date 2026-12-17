import { ChatAvatar } from "@/components/chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { Loader2, PhoneIncoming, PhoneOutgoing, Video, X } from "lucide-react";

type CallHistoryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenConversation: (id: number) => void;
};

export function CallHistoryDialog({ open, onOpenChange, onOpenConversation }: CallHistoryDialogProps) {
  const history = trpc.chat.callHistoryAll.useQuery(
    { limit: 200 },
    { enabled: open, refetchOnWindowFocus: false },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px] border-cyan-200/15 bg-[#081b2e] p-0 text-slate-100">
        <DialogHeader className="border-b border-white/8 px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <PhoneOutgoing className="h-4 w-4 text-cyan-300" /> Ligações
          </DialogTitle>
          <p className="text-[11px] text-muted-foreground">Histórico completo de ligações com seus contatos.</p>
        </DialogHeader>
        <div className="chat-scroll max-h-[min(620px,calc(100dvh-170px))] overflow-y-auto px-4 py-3">
          {history.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-300" /> Carregando histórico...
            </div>
          ) : history.isError ? (
            <p className="py-12 text-center text-[12px] text-rose-200">Não foi possível carregar o histórico de ligações.</p>
          ) : (history.data ?? []).length === 0 ? (
            <div className="py-12 text-center">
              <PhoneOutgoing className="mx-auto h-8 w-8 text-slate-500" />
              <p className="mt-3 text-[12px] text-muted-foreground">Nenhuma ligação registrada ainda.</p>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {(history.data ?? []).map(call => {
                const missed = call.status === "ringing" || call.status === "missed";
                const result = missed ? "Não atendida" : call.status === "declined" ? "Recusada" : "Encerrada";
                const title = call.peer?.name ?? call.peer?.username ?? "Contato";
                return (
                  <li key={call.id}>
                    <button
                      type="button"
                      onClick={() => { onOpenChange(false); onOpenConversation(call.conversationId); }}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-white/[0.05]"
                    >
                      <ChatAvatar name={title} src={call.peer?.avatarUrl} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium">{title}</span>
                        <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
                          {call.mode === "video" ? "Vídeo" : "Áudio"} · {result} · {new Date(call.createdAt).toLocaleString("pt-BR")}
                        </span>
                      </span>
                      {call.mode === "video" ? <Video className="h-4 w-4 text-cyan-300" /> : call.direction === "incoming" ? <PhoneIncoming className={cn("h-4 w-4", missed ? "text-rose-300" : "text-emerald-300")} /> : <PhoneOutgoing className="h-4 w-4 text-cyan-300" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="border-t border-white/8 px-4 py-3 text-right">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="h-8 text-[11px]">
            Fechar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
