import { ChatAvatar } from "@/components/chat/ChatAvatar";
import { useCallStart } from "@/components/chat/CallManager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import type { ConversationHeader, MemberView } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  Archive,
  BellOff,
  BellRing,
  Ban,
  Check,
  Copy,
  Crown,
  Flag,
  LogOut,
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  Search,
  Shield,
  ShieldOff,
  UserPlus,
  Video,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type DetailsPanelProps = {
  header: ConversationHeader;
  members: MemberView[];
  meId: number;
  onClose: () => void;
  onAddMembers: () => void;
  onRemoveMember: (member: MemberView) => void;
  onSetRole: (member: MemberView, role: "admin" | "member") => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleArchive: () => void;
  onOpenSearch: () => void;
  onUpdate: (input: { title?: string; description?: string | null }) => void;
  onSetDisappearing: (ttlSeconds: number | null) => void;
  onOpenDirect: (member: MemberView) => void;
  blockedByMe: boolean;
  onBlockToggle: () => void;
  onReport: () => void;
};

function GroupPermissionControls({ conversationId }: { conversationId: number }) {
  const policy = trpc.chat.groupPolicy.useQuery({ conversationId });
  const requests = trpc.chat.groupJoinRequests.useQuery({ conversationId });
  const update = trpc.chat.updateGroupPolicy.useMutation({ onSuccess: () => void policy.refetch(), onError: error => toast.error(error.message) });
  const createInvite = trpc.chat.createGroupInvite.useMutation({ onSuccess: data => { void navigator.clipboard?.writeText(data.code); toast.success("Convite temporário criado e copiado"); }, onError: error => toast.error(error.message) });
  const review = trpc.chat.reviewGroupJoinRequest.useMutation({ onSuccess: () => void requests.refetch(), onError: error => toast.error(error.message) });
  const settings = policy.data?.settings;
  if (policy.isLoading) return <p className="mt-4 text-[11px] text-muted-foreground">Carregando permissões do grupo…</p>;
  if (policy.isError || !settings) return <p className="mt-4 text-[11px] text-rose-200">Não foi possível carregar as permissões.</p>;
  return (
    <div className="mt-4 space-y-3 rounded-xl border border-cyan-200/15 bg-cyan-400/5 p-3">
      <div className="flex items-center justify-between"><p className="text-[10.5px] uppercase tracking-wider text-cyan-100/80">Permissões do grupo</p><Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => createInvite.mutate({ conversationId, expiresInSeconds: 86400, maxUses: 20 })} disabled={createInvite.isPending}>Convite 24h</Button></div>
      <label className="flex items-center justify-between gap-3 text-[11px]"><span>Aprovar novos participantes</span><input type="checkbox" checked={settings.approvalRequired} onChange={event => update.mutate({ conversationId, approvalRequired: event.target.checked })} /></label>
      <label className="flex items-center justify-between gap-3 text-[11px]"><span>Permitir links</span><input type="checkbox" checked={settings.allowLinks} onChange={event => update.mutate({ conversationId, allowLinks: event.target.checked })} /></label>
      <label className="flex items-center justify-between gap-3 text-[11px]"><span>Anti-spam</span><input type="checkbox" checked={settings.antiSpamEnabled} onChange={event => update.mutate({ conversationId, antiSpamEnabled: event.target.checked })} /></label>
      <label className="flex items-center justify-between gap-3 text-[11px]"><span>Aprovar arquivos e mídias</span><input type="checkbox" checked={settings.mediaApprovalRequired} onChange={event => update.mutate({ conversationId, mediaApprovalRequired: event.target.checked })} /></label>
      <div className="grid grid-cols-2 gap-2"><label className="text-[10px] text-muted-foreground">Mensagens por janela<input type="number" min={1} max={1000} defaultValue={settings.maxMessages} onBlur={event => update.mutate({ conversationId, maxMessages: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-md border border-cyan-200/10 bg-[#0e2239] px-2 text-[11px] text-white" /></label><label className="text-[10px] text-muted-foreground">Janela em segundos<input type="number" min={10} max={86400} defaultValue={settings.windowSeconds} onBlur={event => update.mutate({ conversationId, windowSeconds: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-md border border-cyan-200/10 bg-[#0e2239] px-2 text-[11px] text-white" /></label></div>
      {requests.data?.length ? <div className="border-t border-white/5 pt-2"><p className="mb-1 text-[10px] uppercase tracking-wider text-amber-100">Solicitações pendentes</p>{requests.data.map(item => <div key={item.request.id} className="flex items-center gap-2 py-1"><span className="min-w-0 flex-1 truncate text-[11px]">{item.name ?? item.username ?? `Usuário ${item.request.userId}`}</span><Button size="sm" className="h-7 px-2 text-[10px]" onClick={() => review.mutate({ conversationId, requestId: item.request.id, decision: "approved" })}>Aprovar</Button><Button size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={() => review.mutate({ conversationId, requestId: item.request.id, decision: "rejected" })}>Recusar</Button></div>)}</div> : null}
    </div>
  );
}

export function DetailsPanel({
  header,
  members,
  meId,
  onClose,
  onAddMembers,
  onRemoveMember,
  onSetRole,
  onLeave,
  onToggleMute,
  onToggleArchive,
  onOpenSearch,
  onUpdate,
  onSetDisappearing,
  onOpenDirect,
  blockedByMe,
  onBlockToggle,
  onReport,
}: DetailsPanelProps) {
  const { conversation } = header;
  const isAdmin = conversation.role === "owner" || conversation.role === "admin";
  const canEdit = isAdmin && conversation.kind !== "direct";
  const [title, setTitle] = useState(conversation.title);
  const [description, setDescription] = useState(conversation.description ?? "");
  const [copied, setCopied] = useState(false);
  const startCall = useCallStart();
  const callHistory = trpc.chat.callHistory.useQuery(
    { conversationId: conversation.id, limit: 30 },
    { enabled: conversation.kind === "direct" },
  );

  useEffect(() => {
    setTitle(conversation.title);
    setDescription(conversation.description ?? "");
  }, [conversation.id, conversation.title, conversation.description]);

  const copyInvite = async () => {
    if (!conversation.inviteCode) return;
    try {
      await navigator.clipboard.writeText(conversation.inviteCode);
      setCopied(true);
      toast.success("Código de convite copiado");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  return (
    <aside className="nexo-details-panel flex h-full max-h-[100dvh] w-full min-h-0 flex-col border-l border-cyan-200/10 bg-[#071827] lg:w-[360px]">
      <header className="nexo-details-header flex items-center justify-between border-b border-cyan-200/10 bg-[#0a2035] px-4 py-3">
        <h3 className="text-[13px] font-semibold tracking-tight text-slate-100">Perfil da conversa</h3>
        <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8" aria-label="Fechar detalhes">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="chat-scroll flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col items-center rounded-2xl bg-[#0b2137] px-4 py-5 text-center shadow-inner shadow-black/10">
          <ChatAvatar
            name={conversation.title}
            src={conversation.avatarUrl}
            kind={conversation.kind}
            online={conversation.kind === "direct" ? header.peer?.online : undefined}
            size="xl"
          />
          <h4 className="mt-3 text-[17px] font-semibold tracking-tight">{conversation.title}</h4>
          <p className="text-[11.5px] text-muted-foreground">
            {conversation.kind === "direct" && header.peer?.username
              ? `@${header.peer.username}`
              : conversation.kind === "channel"
              ? `Canal · ${conversation.memberCount} inscritos`
              : conversation.kind === "group"
                ? `Grupo · ${conversation.memberCount} membros`
                : header.peer?.lastSeenLabel}
          </p>
          {conversation.description ? (
            <p className="mt-2 text-[12px] leading-relaxed text-slate-300/80">{conversation.description}</p>
          ) : null}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 rounded-2xl bg-[#0b2137] p-2">
          <Button variant="ghost" size="sm" disabled={!header.peer} onClick={() => header.peer && void startCall(conversation.id, "audio")} className="h-16 flex-col gap-1 rounded-xl text-[10px] text-cyan-100 hover:bg-cyan-300/10">
            <Phone className="h-4 w-4 text-cyan-300" /> Ligar
          </Button>
          <Button variant="ghost" size="sm" disabled={!header.peer} onClick={() => header.peer && void startCall(conversation.id, "video")} className="h-16 flex-col gap-1 rounded-xl text-[10px] text-cyan-100 hover:bg-cyan-300/10">
            <Video className="h-4 w-4 text-cyan-300" /> Vídeo
          </Button>
          <Button variant="ghost" size="sm" onClick={onOpenSearch} className="h-16 flex-col gap-1 rounded-xl text-[10px] text-cyan-100 hover:bg-cyan-300/10">
            <Search className="h-4 w-4 text-cyan-300" /> Pesquisar
          </Button>
        </div>

        {conversation.kind === "direct" ? (
          <div className="mt-3 rounded-2xl bg-[#0b2137] p-3">
            <div className="flex items-center justify-between">
              <h5 className="text-[11px] uppercase tracking-wider text-muted-foreground">Histórico de ligações</h5>
              {callHistory.isFetching ? <span className="text-[10px] text-muted-foreground">Atualizando…</span> : null}
            </div>
            {callHistory.isError ? (
              <p className="mt-2 text-[11px] text-rose-200">Não foi possível carregar o histórico.</p>
            ) : callHistory.data?.length ? (
              <ul className="mt-2 space-y-1.5">
                {callHistory.data.map(call => {
                  const missed = call.status === "ringing" || call.status === "missed";
                  const label = missed ? "Não atendida" : call.status === "declined" ? "Recusada" : "Encerrada";
                  return (
                    <li key={call.id} className="flex items-center gap-2 rounded-xl bg-white/[0.03] px-2.5 py-2">
                      {call.direction === "incoming" ? <PhoneIncoming className={cn("h-3.5 w-3.5", missed ? "text-rose-300" : "text-emerald-300")} /> : <PhoneOutgoing className="h-3.5 w-3.5 text-cyan-300" />}
                      <span className="min-w-0 flex-1 text-[11px]">
                        <span className="block">{call.mode === "video" ? "Vídeo" : "Áudio"} · {label}</span>
                        <span className="block text-[10px] text-muted-foreground">{new Date(call.createdAt).toLocaleString("pt-BR")}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-[11px] text-muted-foreground">Nenhuma ligação registrada com este contato.</p>
            )}
          </div>
        ) : null}

        <div className="mt-3 overflow-hidden rounded-2xl bg-[#0b2137]">
          <button type="button" onClick={onToggleMute} className="flex h-12 w-full items-center gap-3 px-4 text-left text-[12px] hover:bg-white/[0.04]">
            {conversation.muted ? <BellRing className="h-4 w-4 text-slate-400" /> : <BellOff className="h-4 w-4 text-slate-400" />}
            Silenciar notificações
            <span className="ml-auto text-[10px] text-muted-foreground">{conversation.muted ? "Ativado" : "Desativado"}</span>
          </button>
          <button type="button" onClick={onToggleArchive} className="flex h-12 w-full items-center gap-3 border-t border-white/5 px-4 text-left text-[12px] hover:bg-white/[0.04]"><Archive className="h-4 w-4 text-slate-400" /> {conversation.archived ? "Desarquivar conversa" : "Arquivar conversa"}</button>
        </div>

        {conversation.kind !== "direct" && conversation.inviteCode ? (
          <div className="mt-4 rounded-xl border border-cyan-200/15 bg-cyan-400/5 p-3">
            <p className="text-[10.5px] uppercase tracking-wider text-cyan-200/70">Convite</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="flex-1 truncate font-mono text-[12.5px] text-cyan-100">{conversation.inviteCode}</code>
              <Button size="sm" variant="ghost" onClick={copyInvite} className="h-7 px-2 text-cyan-200" aria-label="Copiar convite">
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </Button>
            </div>
            <p className="mt-1 text-[10.5px] text-muted-foreground">Compartilhe este código para novos participantes entrarem.</p>
          </div>
        ) : null}

        {canEdit ? (
          <div className="mt-4 space-y-2 rounded-xl border border-white/8 bg-white/[0.02] p-3">
            <p className="text-[10.5px] uppercase tracking-wider text-muted-foreground">Administração</p>
            <Input
              value={title}
              onChange={event => setTitle(event.target.value)}
              className="h-8 border-cyan-200/10 bg-[#0e2239]/70 text-[12.5px]"
              aria-label="Nome da conversa"
            />
            <Textarea
              value={description}
              onChange={event => setDescription(event.target.value)}
              rows={2}
              placeholder="Descrição"
              className="resize-none border-cyan-200/10 bg-[#0e2239]/70 text-[12px]"
            />
            <Button
              size="sm"
              onClick={() => onUpdate({ title, description })}
              disabled={title.trim().length < 2}
              className="h-8 w-full rounded-lg bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
            >
              Salvar alterações
            </Button>
          </div>
        ) : null}

        {conversation.kind === "group" && isAdmin ? <GroupPermissionControls conversationId={conversation.id} /> : null}

        <div className="mt-4 rounded-xl border border-cyan-200/15 bg-cyan-400/5 p-3">
          <label htmlFor="disappearing-ttl" className="text-[10.5px] uppercase tracking-wider text-cyan-100/80">Mensagens temporárias</label>
          <select
            id="disappearing-ttl"
            value={conversation.disappearingTtlSeconds ?? ""}
            onChange={event => onSetDisappearing(event.target.value ? Number(event.target.value) : null)}
            className="mt-2 h-9 w-full rounded-lg border border-cyan-200/15 bg-[#0e2239] px-2 text-[12px] text-white outline-none focus:border-cyan-300/50"
          >
            <option value="">Desativadas</option>
            <option value={86400}>24 horas</option>
            <option value={604800}>7 dias</option>
            <option value={7776000}>90 dias</option>
          </select>
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">Aplica-se apenas às mensagens enviadas depois da alteração. Cópias e backups podem sobreviver.</p>
        </div>

        {conversation.kind === "direct" && header.peer ? (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button variant="outline" size="sm" onClick={onBlockToggle} className="h-9 justify-start border-rose-200/10 bg-rose-400/[0.03] text-[11.5px] text-rose-200">
              <Ban className="mr-2 h-3.5 w-3.5" /> {blockedByMe ? "Desbloquear" : "Bloquear"}
            </Button>
            <Button variant="outline" size="sm" onClick={onReport} className="h-9 justify-start border-amber-200/10 bg-amber-400/[0.03] text-[11.5px] text-amber-100">
              <Flag className="mr-2 h-3.5 w-3.5" /> Denunciar
            </Button>
          </div>
        ) : null}

        <div className="mt-5">
          <div className="flex items-center justify-between">
            <h5 className="text-[11px] uppercase tracking-wider text-muted-foreground">
              {conversation.kind === "channel" ? "Inscritos" : "Membros"} · {members.length}
            </h5>
            {isAdmin && conversation.kind !== "direct" ? (
              <Button variant="ghost" size="sm" onClick={onAddMembers} className="h-7 px-2 text-[11px] text-cyan-200">
                <UserPlus className="mr-1 h-3.5 w-3.5" /> Adicionar
              </Button>
            ) : null}
          </div>
          <ul className="mt-2 space-y-1">
            {members.map(member => {
              const roleLabel = member.role === "owner" ? "dono" : member.role === "admin" ? "admin" : member.role === "moderator" ? "moderador" : member.role === "guest" ? "convidado" : "membro";
              return (
                <li key={member.id} className="flex items-center gap-2 rounded-xl px-1.5 py-1.5 hover:bg-white/[0.03]">
                  <button
                    type="button"
                    onClick={() => member.id !== meId && conversation.kind !== "channel" && onOpenDirect(member)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <ChatAvatar name={member.name ?? member.username} src={member.avatarUrl} size="sm" online={member.online} />
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px]">
                        {member.name ?? member.username}
                        {member.id === meId ? <span className="ml-1 text-[10px] text-muted-foreground">(você)</span> : null}
                      </span>
                      <span className="block truncate font-mono text-[10px] text-muted-foreground">
                        @{member.username} · {roleLabel}
                      </span>
                    </span>
                  </button>
                  {conversation.role === "owner" && member.id !== meId && member.role !== "owner" ? (
                    <button
                      type="button"
                      onClick={() => onSetRole(member, member.role === "admin" ? "member" : "admin")}
                      className={cn("rounded-full p-1.5 transition", member.role === "admin" ? "text-cyan-300 hover:text-cyan-100" : "text-muted-foreground hover:text-cyan-200")}
                      aria-label={member.role === "admin" ? "Rebaixar para membro" : "Promover a administrador"}
                      title={member.role === "admin" ? "Rebaixar para membro" : "Promover a administrador"}
                    >
                      {member.role === "admin" ? <Shield className="h-3.5 w-3.5" /> : <ShieldOff className="h-3.5 w-3.5" />}
                    </button>
                  ) : member.role === "owner" ? (
                    <Crown className="mr-1 h-3.5 w-3.5 text-amber-300/80" aria-label="Dono" />
                  ) : null}
                  {isAdmin && member.id !== meId && member.role !== "owner" ? (
                    <button
                      type="button"
                      onClick={() => onRemoveMember(member)}
                      className="rounded-full p-1.5 text-muted-foreground hover:text-rose-300"
                      aria-label={`Remover ${member.name ?? member.username}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="nexo-details-footer border-t border-cyan-200/10 p-3">
        <Button
          variant="outline"
          onClick={onLeave}
          className="h-9 w-full justify-center border-rose-300/20 bg-rose-400/5 text-[12px] text-rose-200 hover:bg-rose-400/10"
        >
          <LogOut className="mr-2 h-3.5 w-3.5" />
          {conversation.kind === "direct" ? "Apagar conversa" : "Sair da conversa"}
        </Button>
      </div>
    </aside>
  );
}
