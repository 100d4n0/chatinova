import { ChatAvatar } from "@/components/chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import type {
  Account,
  ConversationSummary,
  MemberView,
  MessageView,
  PublicUser,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { Bell, Check, CircleUserRound, Copy, Download, KeyRound, Keyboard, Loader2, LockKeyhole, MessageSquareText, Search, Upload, Users, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { toast } from "sonner";

// A versão também pode ser sobrescrita no deploy por VITE_APP_VERSION.
// O fallback acompanha cada release publicada para nunca exibir uma versão antiga.
const WEB_VERSION = import.meta.env.VITE_APP_VERSION ?? "1.0.2";

function PeoplePicker({
  selected,
  onChange,
  excludeIds = [],
}: {
  selected: PublicUser[];
  onChange: (users: PublicUser[]) => void;
  excludeIds?: number[];
}) {
  const [query, setQuery] = useState("");
  const usersQuery = trpc.chat.searchUsers.useQuery(
    { query },
    { staleTime: 10_000 }
  );
  const options = (usersQuery.data ?? []).filter(
    user => !excludeIds.includes(user.id)
  );

  const toggle = (user: PublicUser) => {
    if (selected.some(item => item.id === user.id)) {
      onChange(selected.filter(item => item.id !== user.id));
    } else {
      onChange([...selected, user]);
    }
  };

  return (
    <div className="space-y-2">
      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {selected.map(user => (
            <span
              key={user.id}
              className="flex items-center gap-1 rounded-full border border-cyan-300/30 bg-cyan-400/10 py-0.5 pl-2 pr-1 text-[11px] text-cyan-100"
            >
              {user.name ?? user.username}
              <button
                type="button"
                onClick={() => toggle(user)}
                aria-label={`Remover ${user.name ?? user.username}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Buscar por nome, usuário ou e-mail"
          className="h-9 border-cyan-200/10 bg-[#0e2239]/70 pl-9 text-[12.5px]"
        />
      </div>
      <div className="chat-scroll max-h-52 overflow-y-auto rounded-xl border border-white/8">
        {usersQuery.isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
          </div>
        ) : options.length === 0 ? (
          <p className="px-3 py-6 text-center text-[12px] text-muted-foreground">
            Nenhuma pessoa encontrada. Convide colegas para criar conta.
          </p>
        ) : (
          options.map(user => {
            const active = selected.some(item => item.id === user.id);
            return (
              <button
                key={user.id}
                type="button"
                onClick={() => toggle(user)}
                className={cn(
                  "flex w-full items-center gap-2.5 px-3 py-2 text-left transition hover:bg-white/[0.04]",
                  active && "bg-cyan-400/5"
                )}
              >
                <ChatAvatar
                  name={user.name ?? user.username}
                  src={user.avatarUrl}
                  size="sm"
                  online={user.online}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px]">
                    {user.name ?? user.username}
                  </span>
                  <span className="block truncate font-mono text-[10px] text-muted-foreground">
                    @{user.username}
                  </span>
                </span>
                {active ? <Check className="h-4 w-4 text-cyan-300" /> : null}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

function canSearchContactTerm(value: string): boolean {
  const term = value.trim();
  if (term.startsWith("@")) return term.slice(1).length >= 3;
  if (/^[+\d\s().-]+$/.test(term)) return term.replace(/\D/g, "").length >= 8;
  return term.length >= 3;
}

export function ContactsDialog({
  open,
  onOpenChange,
  conversations,
  onStarted,
  onOpenConversation,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversations: ConversationSummary[];
  onStarted: (conversationId: number) => void;
  onOpenConversation: (conversationId: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    if (!open) {
      setQuery("");
      setDebouncedQuery("");
    }
  }, [open]);

  const directContacts = useMemo(
    () => conversations.filter(conversation => conversation.kind === "direct" && conversation.peer),
    [conversations]
  );
  const visibleContacts = useMemo(() => {
    const term = query.trim().replace(/^@/, "").toLocaleLowerCase("pt-BR");
    if (!term) return directContacts;
    return directContacts.filter(conversation =>
      [conversation.title, conversation.peer?.name, conversation.peer?.username]
        .some(value => value?.toLocaleLowerCase("pt-BR").includes(term))
    );
  }, [directContacts, query]);
  const usersQuery = trpc.chat.searchUsers.useQuery(
    { query: debouncedQuery },
    { enabled: open && canSearchContactTerm(debouncedQuery), staleTime: 5_000 }
  );
  const searching = query.trim() !== debouncedQuery || usersQuery.isFetching;
  const directContactIds = new Set(directContacts.map(conversation => conversation.peer?.id));
  const discoveredUsers = (usersQuery.data ?? []).filter(user => !directContactIds.has(user.id));
  const start = trpc.chat.startDirect.useMutation({
    onSuccess: data => {
      onStarted(data.conversationId);
      onOpenChange(false);
      setQuery("");
      setDebouncedQuery("");
    },
    onError: error => toast.error(error.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-cyan-200/15 bg-[#0b1d33] sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Users className="h-4 w-4 text-cyan-300" /> Contatos</DialogTitle>
          <DialogDescription>
            Suas conversas diretas e contas do Chatinova encontradas por @usuário ou telefone completo. A agenda do aparelho não é importada.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="@usuário ou telefone completo"
            aria-label="Buscar contatos por usuário ou telefone"
            className="h-9 border-cyan-200/10 bg-[#0e2239]/70 pl-9 text-[12.5px]"
          />
        </div>
        <div className="chat-scroll max-h-[52vh] space-y-4 overflow-y-auto pr-1">
          {canSearchContactTerm(query) ? (
            <section>
              <h3 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Encontrar no Chatinova</h3>
              <div className="overflow-hidden rounded-xl border border-white/8">
                {searching ? (
                  <div className="flex items-center justify-center py-5"><Loader2 className="h-4 w-4 animate-spin text-cyan-300" /></div>
                ) : usersQuery.error ? (
                  <p className="px-3 py-5 text-center text-[12px] text-rose-200">{usersQuery.error.message}</p>
                ) : discoveredUsers.length === 0 ? (
                  <p className="px-3 py-5 text-center text-[12px] text-muted-foreground">Nenhuma conta encontrada para esse @usuário ou telefone.</p>
                ) : discoveredUsers.map(user => (
                  <button
                    key={user.id}
                    type="button"
                    disabled={start.isPending}
                    onClick={() => start.mutate({ peerId: user.id })}
                    className="flex w-full items-center gap-2.5 border-b border-white/5 px-3 py-2.5 text-left transition last:border-0 hover:bg-white/[0.04] disabled:opacity-50"
                  >
                    <ChatAvatar name={user.name ?? user.username} src={user.avatarUrl} size="sm" online={user.online} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px]">{user.name ?? user.username}</span>
                      <span className="block truncate font-mono text-[10px] text-muted-foreground">@{user.username} · {user.online ? "online" : user.lastSeenLabel}</span>
                    </span>
                    <span className="text-[11px] font-medium text-cyan-200">Conversar</span>
                  </button>
                ))}
              </div>
            </section>
          ) : (
            <p className="px-1 text-[11px] text-muted-foreground">Digite pelo menos 3 caracteres de um @usuário ou o telefone completo com DDD.</p>
          )}
          <section>
            <h3 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Seus contatos</h3>
            <div className="overflow-hidden rounded-xl border border-white/8">
              {visibleContacts.length === 0 ? (
                <p className="px-3 py-5 text-center text-[12px] text-muted-foreground">{directContacts.length ? "Nenhum contato corresponde ao filtro." : "Suas conversas diretas aparecerão aqui."}</p>
              ) : visibleContacts.map(conversation => {
                const peer = conversation.peer!;
                return (
                  <button
                    key={conversation.id}
                    type="button"
                    onClick={() => {
                      onOpenConversation(conversation.id);
                      onOpenChange(false);
                      setQuery("");
                      setDebouncedQuery("");
                    }}
                    className="flex w-full items-center gap-2.5 border-b border-white/5 px-3 py-2.5 text-left transition last:border-0 hover:bg-white/[0.04]"
                  >
                    <ChatAvatar name={peer.name ?? peer.username} src={peer.avatarUrl} size="sm" online={peer.online} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px]">{conversation.title}</span>
                      <span className="block truncate font-mono text-[10px] text-muted-foreground">@{peer.username} · {peer.online ? "online" : peer.lastSeenLabel}</span>
                    </span>
                    <span className="text-[11px] text-muted-foreground">Abrir</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CreateConversationDialog({
  open,
  mode,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  mode: "group" | "channel";
  onOpenChange: (open: boolean) => void;
  onCreated: (conversationId: number) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [members, setMembers] = useState<PublicUser[]>([]);
  const createGroup = trpc.chat.createGroup.useMutation();
  const createChannel = trpc.chat.createChannel.useMutation();

  useEffect(() => {
    if (!open) {
      setTitle("");
      setDescription("");
      setMembers([]);
    }
  }, [open]);

  const submit = async () => {
    const payload = {
      title,
      description,
      memberIds: members.map(user => user.id),
    };
    try {
      const result =
        mode === "group"
          ? await createGroup.mutateAsync(payload)
          : await createChannel.mutateAsync(payload);
      toast.success(mode === "group" ? "Grupo criado" : "Canal criado");
      onCreated(result.conversationId);
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível criar"
      );
    }
  };

  const pending = createGroup.isPending || createChannel.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-cyan-200/15 bg-[#0b1d33] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {mode === "group" ? "Novo grupo" : "Novo canal"}
          </DialogTitle>
          <DialogDescription>
            {mode === "group"
              ? "Converse com o time e defina administradores depois."
              : "Canal de transmissão: só administradores publicam."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input
            value={title}
            onChange={event => setTitle(event.target.value)}
            placeholder={mode === "group" ? "Nome do grupo" : "Nome do canal"}
            className="h-9 border-cyan-200/10 bg-[#0e2239]/70 text-[13px]"
          />
          <Textarea
            value={description}
            onChange={event => setDescription(event.target.value)}
            rows={2}
            placeholder="Descrição (opcional)"
            className="resize-none border-cyan-200/10 bg-[#0e2239]/70 text-[12.5px]"
          />
          <div>
            <p className="mb-1 text-[11px] uppercase tracking-wider text-muted-foreground">
              Participantes
            </p>
            <PeoplePicker selected={members} onChange={setMembers} />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="h-9"
          >
            Cancelar
          </Button>
          <Button
            onClick={submit}
            disabled={pending || title.trim().length < 2}
            className="h-9 bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
          >
            {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Criar {mode === "group" ? "grupo" : "canal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function JoinDialog({
  open,
  onOpenChange,
  onJoined,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onJoined: (conversationId: number) => void;
}) {
  const [code, setCode] = useState("");
  const join = trpc.chat.join.useMutation({
    onSuccess: data => {
      if (data.status === "pending") {
        toast.success("Solicitação enviada. Aguarde a aprovação de um administrador.");
      } else {
        toast.success("Você entrou na conversa");
      }
      onJoined(data.conversationId);
      onOpenChange(false);
      setCode("");
    },
    onError: error => toast.error(error.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-cyan-200/15 bg-[#0b1d33] sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Entrar por convite</DialogTitle>
          <DialogDescription>
            Cole o código que a administração compartilhou.
          </DialogDescription>
        </DialogHeader>
        <Input
          value={code}
          onChange={event => setCode(event.target.value)}
          placeholder="Código de convite"
          className="h-10 border-cyan-200/10 bg-[#0e2239]/70 font-mono text-[13px]"
        />
        <DialogFooter>
          <Button
            onClick={() => join.mutate({ code })}
            disabled={code.trim().length < 4 || join.isPending}
            className="h-9 bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
          >
            {join.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : null}
            Entrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ForwardDialog({
  open,
  message,
  conversations,
  onOpenChange,
  onForwarded,
}: {
  open: boolean;
  message: MessageView | null;
  conversations: ConversationSummary[];
  onOpenChange: (open: boolean) => void;
  onForwarded: () => void;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const forward = trpc.chat.forward.useMutation({
    onSuccess: data => {
      toast.success(`Encaminhada para ${data.forwarded} conversa(s)`);
      onForwarded();
      onOpenChange(false);
      setSelected([]);
    },
    onError: error => toast.error(error.message),
  });

  const targets = conversations.filter(item => item.kind !== "direct" || true);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-cyan-200/15 bg-[#0b1d33] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Encaminhar mensagem</DialogTitle>
          <DialogDescription>
            {message?.body?.slice(0, 120) ?? "Anexo"}
          </DialogDescription>
        </DialogHeader>
        <div className="chat-scroll max-h-72 overflow-y-auto rounded-xl border border-white/8">
          {targets.map(conversation => {
            const active = selected.includes(conversation.id);
            return (
              <button
                key={conversation.id}
                type="button"
                onClick={() =>
                  setSelected(current =>
                    current.includes(conversation.id)
                      ? current.filter(id => id !== conversation.id)
                      : [...current, conversation.id]
                  )
                }
                className={cn(
                  "flex w-full items-center gap-2.5 px-3 py-2 text-left transition hover:bg-white/[0.04]",
                  active && "bg-cyan-400/5"
                )}
              >
                <ChatAvatar
                  name={conversation.title}
                  src={conversation.avatarUrl}
                  kind={conversation.kind}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate text-[12.5px]">
                  {conversation.title}
                </span>
                {active ? <Check className="h-4 w-4 text-cyan-300" /> : null}
              </button>
            );
          })}
        </div>
        <DialogFooter>
          <Button
            onClick={() =>
              message &&
              forward.mutate({
                messageId: message.id,
                targetConversationIds: selected,
              })
            }
            disabled={selected.length === 0 || forward.isPending}
            className="h-9 bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
          >
            {forward.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : null}
            Encaminhar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditMessageDialog({
  open,
  message,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  message: MessageView | null;
  onOpenChange: (open: boolean) => void;
  onSave: (body: string) => Promise<unknown>;
}) {
  const [body, setBody] = useState(message?.body ?? "");
  useEffect(() => setBody(message?.body ?? ""), [message]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-cyan-200/15 bg-[#0b1d33] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Editar mensagem</DialogTitle>
        </DialogHeader>
        <Textarea
          value={body}
          onChange={event => setBody(event.target.value)}
          rows={4}
          className="resize-none border-cyan-200/10 bg-[#0e2239]/70 text-[13px]"
        />
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="h-9"
          >
            Cancelar
          </Button>
          <Button
            onClick={async () => {
              await onSave(body);
              onOpenChange(false);
            }}
            disabled={!body.trim()}
            className="h-9 bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
          >
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AddMembersDialog({
  open,
  members,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  members: MemberView[];
  onOpenChange: (open: boolean) => void;
  onAdd: (memberIds: number[]) => Promise<unknown>;
}) {
  const [selected, setSelected] = useState<PublicUser[]>([]);
  useEffect(() => {
    if (!open) setSelected([]);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-cyan-200/15 bg-[#0b1d33] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adicionar participantes</DialogTitle>
        </DialogHeader>
        <PeoplePicker
          selected={selected}
          onChange={setSelected}
          excludeIds={members.map(member => member.id)}
        />
        <DialogFooter>
          <Button
            onClick={async () => {
              await onAdd(selected.map(user => user.id));
              onOpenChange(false);
            }}
            disabled={selected.length === 0}
            className="h-9 bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
          >
            Adicionar {selected.length > 0 ? `(${selected.length})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function readLocalBoolean(key: string, fallback: boolean): boolean {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value === "true";
  } catch {
    return fallback;
  }
}

function writeLocalBoolean(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Preferência opcional; a aplicação continua funcionando sem armazenamento local.
  }
}

function AccountOption({
  icon: Icon,
  title,
  subtitle,
  active,
  onClick,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex w-full items-center gap-3 border-b border-white/5 px-3 py-3 text-left transition last:border-0 hover:bg-white/[0.05]", active && "bg-cyan-400/[0.06]")}
    >
      <Icon className={cn("h-5 w-5 shrink-0", active ? "text-cyan-300" : "text-slate-400")} />
      <span className="min-w-0">
        <span className="block text-[12.5px] font-medium text-slate-100">{title}</span>
        <span className="mt-0.5 block text-[10.5px] leading-4 text-muted-foreground">{subtitle}</span>
      </span>
    </button>
  );
}

export function ProfileDialog({
  open,
  onOpenChange,
  account,
  onSaved,
  onLogout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: Account;
  onSaved: () => void;
  onLogout: () => void;
}) {
  const generatedName = `Usuário ${account.username.slice(1, 7)}`;
  const isPhoneFallback = Boolean(
    account.phone &&
      (!account.name ||
        account.name === account.phone ||
        account.name === generatedName)
  );
  const [name, setName] = useState(isPhoneFallback ? "" : (account.name ?? ""));
  const [username, setUsername] = useState(account.username);
  const [bio, setBio] = useState(account.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState(account.avatarUrl ?? "");
  const [hidePhoneFromNonContacts, setHidePhoneFromNonContacts] = useState(
    account.hidePhoneFromNonContacts
  );
  const [uploading, setUploading] = useState(false);
  const [accountSection, setAccountSection] = useState<"profile" | "account" | "privacy" | "conversations" | "notifications" | "payments" | "shortcuts">("profile");
  const [enterToSend, setEnterToSend] = useState(() => readLocalBoolean("nexo.enterToSend", true));
  const [desktopNotifications, setDesktopNotifications] = useState(() => readLocalBoolean("nexo.desktopNotifications", true));
  const [notificationSound, setNotificationSound] = useState(() => readLocalBoolean("nexo.notificationSound", true));
  const [notificationPermission, setNotificationPermission] = useState(() => typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const update = trpc.auth.updateProfile.useMutation({
    onSuccess: () => {
      toast.success("Perfil atualizado");
      onSaved();
    },
    onError: error => toast.error(error.message),
  });
  const logoutOthers = trpc.auth.logoutOtherSessions.useMutation({
    onSuccess: () => toast.success("As outras sessões foram encerradas"),
    onError: error => toast.error(error.message),
  });
  const exportData = trpc.auth.exportData.useMutation();
  const downloadExport = async () => {
    if (
      !window.confirm(
        "Gerar uma exportação pontual do seu perfil e das conversas que você ainda pode acessar? O arquivo não inclui anexos e não serve como backup nem pode restaurar a conta."
      )
    )
      return;
    try {
      const data = await exportData.mutateAsync();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `chatinova-exportacao-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      toast.success("Exportação JSON baixada neste dispositivo");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível exportar seus dados"
      );
    }
  };
  useEffect(() => {
    setName(
      account.phone &&
        (!account.name ||
          account.name === account.phone ||
          account.name === generatedName)
        ? ""
        : (account.name ?? "")
    );
    setUsername(account.username);
    setBio(account.bio ?? "");
    setAvatarUrl(account.avatarUrl ?? "");
    setHidePhoneFromNonContacts(account.hidePhoneFromNonContacts);
  }, [account]);

  const uploadAvatar = async (file: File) => {
    if (file.size > 4 * 1024 * 1024) {
      toast.error("A foto pode ter até 4 MB");
      return;
    }
    const extension = file.name.toLowerCase().split(".").pop();
    const fallbackMime = extension === "jpg" || extension === "jpeg"
      ? "image/jpeg"
      : extension === "png"
        ? "image/png"
        : extension === "webp"
          ? "image/webp"
          : extension === "gif"
            ? "image/gif"
            : "";
    const mimeType = (file.type || fallbackMime).toLowerCase();
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"].includes(mimeType)) {
      toast.error("Escolha uma foto JPG, PNG, WebP ou GIF");
      return;
    }
    setUploading(true);
    try {
      const response = await fetch("/api/avatars/upload", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": mimeType },
        body: file,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result?.error || "Falha no upload da foto");
      if (typeof result.publicUrl !== "string")
        throw new Error("O servidor não confirmou o envio da foto");
      setAvatarUrl(result.publicUrl);
      toast.success("Foto pronta. Salve para confirmar.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no upload");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="profile-dialog-content max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain border-cyan-200/15 bg-[#0b1d33] pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-h-[calc(100dvh-2rem)] sm:max-w-md">
        <DialogHeader className="text-center sm:text-center">
          <DialogTitle>Seu perfil</DialogTitle>
          <DialogDescription>
            {isPhoneFallback
              ? "Escolha um nome para aparecer no Chatinova. Até lá, seu telefone fica visível para as pessoas que podem encontrar sua conta."
              : "Como o seu time vê você no Chatinova."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col items-center gap-2 text-center">
          <ChatAvatar name={name || username} src={avatarUrl} size="xl" />
          <p className="text-[16px] font-semibold">{name || "Seu nome"}</p>
          <p className="font-mono text-[11px] text-muted-foreground">{username}</p>
          <div className="min-w-0 space-y-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="h-8 border-cyan-200/15 bg-white/[0.02] text-[11.5px]"
            >
              {uploading ? (
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="mr-2 h-3.5 w-3.5" />
              )}
              Trocar foto
            </Button>
            <p className="text-[10.5px] leading-4 text-muted-foreground">JPG, PNG, WebP ou GIF até 4 MB</p>
          </div>
          <p className="font-mono text-[10px] text-muted-foreground">Web v{WEB_VERSION}</p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) void uploadAvatar(file);
            }}
          />
        </div>

        <div className="mt-3 overflow-hidden rounded-2xl border border-cyan-200/10 bg-white/[0.02]">
          <AccountOption icon={CircleUserRound} title="Perfil" subtitle="Nome, foto do perfil, nome de usuário" active={accountSection === "profile"} onClick={() => setAccountSection("profile")} />
          <AccountOption icon={KeyRound} title="Conta" subtitle="Notificações de segurança, dados da conta" active={accountSection === "account"} onClick={() => setAccountSection("account")} />
          <AccountOption icon={LockKeyhole} title="Privacidade" subtitle="Contatos bloqueados, mensagens temporárias" active={accountSection === "privacy"} onClick={() => setAccountSection("privacy")} />
          <AccountOption icon={MessageSquareText} title="Conversas" subtitle="Configurações de envio e conversas" active={accountSection === "conversations"} onClick={() => setAccountSection("conversations")} />
          <AccountOption icon={Bell} title="Notificações" subtitle="Mensagens, alertas e sons" active={accountSection === "notifications"} onClick={() => setAccountSection("notifications")} />
          <AccountOption icon={KeyRound} title="Pagamentos" subtitle="Transações e informações de pagamento" active={accountSection === "payments"} onClick={() => { setAccountSection("payments"); toast.info("Pagamentos ainda não estão disponíveis no Chatinova."); }} />
          <AccountOption icon={Keyboard} title="Atalhos do teclado" subtitle="Ações rápidas" active={accountSection === "shortcuts"} onClick={() => { setAccountSection("shortcuts"); toast.info("Os atalhos serão adicionados nesta seção."); }} />
        </div>

        {accountSection === "profile" ? <section className="space-y-2.5 rounded-2xl border border-cyan-200/10 bg-white/[0.02] p-3">
          <div className="mb-1">
            <h3 className="text-[13px] font-semibold text-slate-100">Perfil</h3>
            <p className="mt-0.5 text-[10.5px] text-muted-foreground">Essas informações aparecem para seus contatos no Chatinova.</p>
          </div>
          <div>
            <label
              className="text-[11px] uppercase tracking-wider text-muted-foreground"
              htmlFor="profile-name"
            >
              Nome de exibição
            </label>
            <Input
              id="profile-name"
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder="Ex.: Maria Silva"
              maxLength={80}
              className="mt-1 h-9 border-cyan-200/10 bg-[#0e2239]/70 text-[13px]"
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider text-muted-foreground" htmlFor="profile-phone">Número de telefone</label>
            <Input
              id="profile-phone"
              value={account.phone ?? "Não informado"}
              readOnly
              className="mt-1 h-9 border-cyan-200/10 bg-black/10 text-[13px] text-muted-foreground"
            />
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">O número é usado para entrar na conta e não pode ser alterado nesta tela.</p>
          </div>
          <div>
            <label
              className="text-[11px] uppercase tracking-wider text-muted-foreground"
              htmlFor="profile-username"
            >
              Nome de usuário
            </label>
            <Input
              id="profile-username"
              value={username}
              onChange={event => setUsername(event.target.value.toLowerCase())}
              className="mt-1 h-9 border-cyan-200/10 bg-[#0e2239]/70 font-mono text-[12.5px]"
            />
            {username.startsWith("+") ? (
              <p className="mt-1 text-[10.5px] leading-relaxed text-amber-200/80">
                Seu telefone ficará visível como @ para todas as pessoas, inclusive não contatos; a opção de ocultar o telefone não oculta este @.
              </p>
            ) : null}
          </div>
          <div>
            <label
              className="text-[11px] uppercase tracking-wider text-muted-foreground"
              htmlFor="profile-bio"
            >
              Recado
            </label>
            <Input
              id="profile-bio"
              value={bio}
              onChange={event => setBio(event.target.value)}
              placeholder="Ex.: Suporte nível 1 · das 9h às 18h"
              maxLength={160}
              className="mt-1 h-9 border-cyan-200/10 bg-[#0e2239]/70 text-[12.5px]"
            />
          </div>
        </section> : null}

        {accountSection === "account" ? <section className="space-y-3 rounded-2xl border border-cyan-200/10 bg-white/[0.02] p-3">
          <div><h3 className="text-[13px] font-semibold">Conta</h3><p className="mt-0.5 text-[10.5px] text-muted-foreground">Segurança e dados da sua conta.</p></div>
          <div className="rounded-xl border border-white/8 bg-black/10 p-3"><p className="text-[11px] uppercase tracking-wider text-muted-foreground">Identificação</p><p className="mt-1 text-[12.5px]">{account.phone ?? "Telefone não informado"}</p><p className="mt-1 font-mono text-[11px] text-muted-foreground">ID da conta: {account.id}</p></div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-cyan-200/10 bg-white/[0.02] p-3"><div><p className="text-[12.5px] font-medium">Exportar meus dados</p><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">Baixa um JSON com seu perfil e conversas acessíveis. Anexos não são incluídos.</p></div><Button type="button" variant="outline" className="shrink-0 text-[11px]" disabled={exportData.isPending} onClick={() => void downloadExport()}>{exportData.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-2 h-3.5 w-3.5" />}{exportData.isPending ? "Preparando…" : "Baixar JSON"}</Button></div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-rose-300/10 bg-rose-300/[0.03] p-3"><div><p className="text-[12.5px] font-medium">Outras sessões</p><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">Encerra o acesso em outros dispositivos; esta sessão permanece aberta.</p></div><Button type="button" variant="outline" className="shrink-0 border-rose-300/20 text-[11px] text-rose-200" disabled={logoutOthers.isPending} onClick={() => { if (window.confirm("Encerrar o acesso do Chatinova em todos os outros dispositivos? Esta sessão continuará aberta.")) logoutOthers.mutate(); }}>{logoutOthers.isPending ? "Encerrando…" : "Encerrar"}</Button></div>
        </section> : null}

        {accountSection === "privacy" ? <section className="space-y-3 rounded-2xl border border-cyan-200/10 bg-white/[0.02] p-3">
          <div><h3 className="text-[13px] font-semibold">Privacidade</h3><p className="mt-0.5 text-[10.5px] text-muted-foreground">Controle quem pode encontrar e identificar você.</p></div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-cyan-200/10 bg-white/[0.02] p-3"><div className="min-w-0"><p className="text-[12.5px] font-medium">Ocultar meu telefone</p><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">Quem não tem conversa direta verá “Pessoa do Chatinova” quando o telefone for seu nome.</p></div><Switch checked={hidePhoneFromNonContacts} onCheckedChange={setHidePhoneFromNonContacts} aria-label="Ocultar telefone de quem não tem conversa direta" /></div>
          <div className="rounded-xl border border-white/8 bg-black/10 p-3"><p className="text-[12.5px] font-medium">Mensagens temporárias</p><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">Essa configuração é definida por conversa e pode ser alterada no perfil de cada conversa.</p></div>
          <div className="rounded-xl border border-white/8 bg-black/10 p-3"><p className="text-[12.5px] font-medium">Contatos bloqueados</p><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">O bloqueio já pode ser gerenciado dentro do perfil de cada conversa. Uma lista geral será adicionada depois.</p></div>
        </section> : null}

        {accountSection === "conversations" ? <section className="space-y-3 rounded-2xl border border-cyan-200/10 bg-white/[0.02] p-3">
          <div><h3 className="text-[13px] font-semibold">Conversas</h3><p className="mt-0.5 text-[10.5px] text-muted-foreground">Preferências aplicadas neste navegador.</p></div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-cyan-200/10 bg-white/[0.02] p-3"><div><p className="text-[12.5px] font-medium">Enviar com Enter</p><p className="mt-1 text-[11px] text-muted-foreground">Enter envia a mensagem; Shift + Enter cria uma nova linha.</p></div><Switch checked={enterToSend} onCheckedChange={value => { setEnterToSend(value); writeLocalBoolean("nexo.enterToSend", value); }} aria-label="Enviar mensagens com Enter" /></div>
          <div className="rounded-xl border border-white/8 bg-black/10 p-3"><p className="text-[12.5px] font-medium">Mensagens temporárias</p><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">O tempo é configurado por conversa no perfil da conversa e já é aplicado ao envio de novas mensagens.</p></div>
        </section> : null}

        {accountSection === "notifications" ? <section className="space-y-3 rounded-2xl border border-cyan-200/10 bg-white/[0.02] p-3">
          <div><h3 className="text-[13px] font-semibold">Notificações</h3><p className="mt-0.5 text-[10.5px] text-muted-foreground">Controles reais para este navegador.</p></div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-cyan-200/10 bg-white/[0.02] p-3"><div><p className="text-[12.5px] font-medium">Notificações na área de trabalho</p><p className="mt-1 text-[11px] text-muted-foreground">Receba um alerta quando chegar mensagem com o Chatinova em segundo plano.</p></div><Switch checked={desktopNotifications} onCheckedChange={value => { setDesktopNotifications(value); writeLocalBoolean("nexo.desktopNotifications", value); if (value && typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission().then(setNotificationPermission); }} aria-label="Ativar notificações na área de trabalho" /></div>
          <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-black/10 p-3"><Bell className="h-4 w-4 text-cyan-300" /><span className="flex-1 text-[11px] text-muted-foreground">Permissão do navegador: <strong className="text-slate-200">{notificationPermission === "granted" ? "permitida" : notificationPermission === "denied" ? "bloqueada no navegador" : notificationPermission === "unsupported" ? "não disponível" : "não solicitada"}</strong></span>{notificationPermission === "default" ? <Button type="button" variant="outline" className="h-8 text-[11px]" onClick={() => void Notification.requestPermission().then(setNotificationPermission)}>Permitir</Button> : null}</div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-cyan-200/10 bg-white/[0.02] p-3"><div><p className="text-[12.5px] font-medium">Som de novas mensagens</p><p className="mt-1 text-[11px] text-muted-foreground">Reproduz um aviso sonoro quando uma mensagem chega em segundo plano.</p></div><Switch checked={notificationSound} onCheckedChange={value => { setNotificationSound(value); writeLocalBoolean("nexo.notificationSound", value); }} aria-label="Ativar som de novas mensagens" /></div>
          <div className="flex items-center gap-2 text-[10.5px] text-muted-foreground">{notificationSound ? <Volume2 className="h-3.5 w-3.5 text-cyan-300" /> : <VolumeX className="h-3.5 w-3.5" />} A preferência é salva neste navegador.</div>
        </section> : null}

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button
            variant="ghost"
            onClick={onLogout}
            className="h-9 text-rose-200 hover:text-rose-100"
          >
            Sair da conta
          </Button>
          <Button
            onClick={() =>
              update.mutate({
                ...(name.trim() ? { name: name.trim() } : {}),
                username,
                bio,
                avatarUrl,
                hidePhoneFromNonContacts,
              })
            }
            disabled={update.isPending || name.trim().length === 1}
            className="h-9 bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
          >
            {update.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : null}
            Salvar perfil
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function InviteCodeBox({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-lg border border-cyan-200/15 bg-cyan-400/5 px-2 py-1">
      <code className="font-mono text-[11.5px] text-cyan-100">{code}</code>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        aria-label="Copiar código"
        className="text-cyan-200/70 hover:text-cyan-100"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
}
