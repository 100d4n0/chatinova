import { trpc } from "@/lib/trpc";
import { getServerOrigin, getSessionToken } from "@/lib/session";
import { isSupportedStoryMediaMimeType } from "@shared/story-media";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

const MAX_STORY_FILE_BYTES = 25 * 1024 * 1024;
const STORY_DURATIONS = [
  { hours: 1, label: "1 hora" },
  { hours: 6, label: "6 horas" },
  { hours: 12, label: "12 horas" },
  { hours: 24, label: "1 dia" },
  { hours: 168, label: "7 dias" },
  { hours: 720, label: "30 dias" },
] as const;

function storyExpiryLabel(expiresAt: string | Date): string {
  const remainingMs = new Date(expiresAt).getTime() - Date.now();
  if (remainingMs <= 0) return "Story expirado";
  const minutes = Math.ceil(remainingMs / 60_000);
  if (minutes < 60) return `Expira em ${minutes} min`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) return `Expira em ${hours} h`;
  const days = Math.ceil(hours / 24);
  return `Expira em ${days} ${days === 1 ? "dia" : "dias"}`;
}

export function StoriesTray() {
  const utils = trpc.useUtils();
  const { data = [], isLoading } = trpc.chat.stories.useQuery(undefined, {
    refetchInterval: 60_000,
  });
  const presign = trpc.files.presignStory.useMutation();
  const create = trpc.chat.createStory.useMutation({
    onSuccess: () => {
      setBody("");
      setFile(null);
      setDurationHours(24);
      setComposerOpen(false);
      void utils.chat.stories.invalidate();
    },
  });
  const remove = trpc.chat.deleteStory.useMutation({
    onSuccess: () => {
      setActive(null);
      void utils.chat.stories.invalidate();
    },
  });
  const viewStory = trpc.chat.viewStory.useMutation();
  const reportStory = trpc.chat.reportUser.useMutation();
  const blockUser = trpc.chat.blockUser.useMutation({
    onSuccess: () => {
      setActive(null);
      void utils.chat.stories.invalidate();
    },
  });
  const unblockUser = trpc.chat.unblockUser.useMutation({
    onSuccess: () => void utils.chat.stories.invalidate(),
  });
  const [composerOpen, setComposerOpen] = useState(false);
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [durationHours, setDurationHours] = useState(24);
  const [error, setError] = useState("");
  const [active, setActive] = useState<{ ownerId: number; index: number } | null>(null);
  const groups = data as Array<{ user: { id: number; name: string; username: string; avatarUrl: string | null; isOwn: boolean }; stories: Array<{ id: number; kind: "text" | "image" | "video"; body: string | null; createdAt: Date; expiresAt: Date; durationHours: number; viewCount: number | null }> }>;
  const activeGroup = active ? groups.find(group => group.user.id === active.ownerId) : null;
  const activeStory = activeGroup?.stories[active?.index ?? 0];
  const blockStatus = trpc.chat.blockStatus.useQuery(
    { targetUserId: activeGroup && !activeGroup.user.isOwn ? activeGroup.user.id : 0 },
    { enabled: Boolean(activeGroup && !activeGroup.user.isOwn) }
  );
  const media = trpc.chat.storyMedia.useQuery(
    { storyId: activeStory?.id ?? 0 },
    { enabled: Boolean(activeStory && activeStory.kind !== "text"), retry: false }
  );
  const orderedGroups = useMemo(() => groups, [groups]);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [mediaSource, setMediaSource] = useState<string | null>(null);
  const [proxyFallback, setProxyFallback] = useState(false);

  useEffect(() => {
    setMediaFailed(false);
    setMediaSource(null);
    setProxyFallback(false);
  }, [activeStory?.id]);

  useEffect(() => {
    const mediaData = media.data;
    const url = mediaData?.url;
    if (!url) { setMediaSource(null); return; }
    const requiresAuth = mediaData.requiresAuth;
    if (!requiresAuth && !proxyFallback) { setMediaSource(url); return; }
    let cancelled = false;
    let objectUrl: string | undefined;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    const token = getSessionToken();
    const proxyUrl = requiresAuth ? url : `/api/stories/${activeStory?.id}/media`;
    const mediaUrl = proxyUrl.startsWith("/") ? `${getServerOrigin()}${proxyUrl}` : proxyUrl;
    void fetch(mediaUrl, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
      headers: { "x-client-platform": "web", ...(token ? { "x-nexo-token": token } : {}) },
    }).then(response => {
      if (!response.ok) throw new Error("Mídia não autorizada ou indisponível");
      const contentType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
      if (!contentType || !isSupportedStoryMediaMimeType(contentType)) throw new Error("O servidor não retornou uma mídia de Story válida");
      return response.blob();
    }).then(blob => {
      if (cancelled) return;
      if (blob.size === 0) throw new Error("O servidor retornou uma mídia vazia");
      objectUrl = URL.createObjectURL(blob);
      setMediaSource(objectUrl);
    }).catch(() => {
      if (!cancelled) setMediaFailed(true);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeStory?.id, media.data?.url, media.data?.requiresAuth, proxyFallback]);

  const handleMediaError = () => {
    if (!media.data?.requiresAuth && !proxyFallback) {
      setMediaSource(null);
      setProxyFallback(true);
      return;
    }
    setMediaFailed(true);
  };

  useEffect(() => {
    if (!activeGroup || !active || active.index >= activeGroup.stories.length) setActive(null);
  }, [active, activeGroup]);
  useEffect(() => {
    if (!activeStory || activeGroup?.user.isOwn) return;
    viewStory.mutate({ storyId: activeStory.id });
  }, [activeStory?.id, activeGroup?.user.isOwn]);

  const publish = async () => {
    setError("");
    try {
      let attachmentKey: string | undefined;
      let attachmentMime: string | undefined;
      if (file) {
        if (!isSupportedStoryMediaMimeType(file.type)) throw new Error("Formato não suportado. Use JPG, PNG, WebP, GIF, MP4 ou WebM.");
        if (file.size <= 0 || file.size > MAX_STORY_FILE_BYTES) throw new Error("A foto ou vídeo pode ter até 25 MB.");
        const signed = await presign.mutateAsync({ fileName: file.name, mimeType: file.type, size: file.size, serverUpload: true });
        let response: Response;
        if (signed.uploadMode !== "s3") {
          const token = getSessionToken();
          const uploadUrl = new URL(signed.uploadUrl, getServerOrigin()).toString();
          response = await fetch(uploadUrl, {
            method: "POST",
            credentials: "include",
            headers: {
              "content-type": signed.mimeType,
              "x-client-platform": "web",
              "x-story-key": signed.key,
              ...(token ? { "x-nexo-token": token } : {}),
            },
            body: file,
          });
        } else {
          const form = new FormData();
          Object.entries(signed.uploadFields).forEach(([key, value]) => form.append(key, value));
          form.append("file", file);
          response = await fetch(signed.uploadUrl, { method: "POST", body: form });
        }
        if (!response.ok) {
          let serverMessage = "";
          try {
            const result = await response.json() as { error?: unknown };
            if (typeof result.error === "string") serverMessage = result.error;
          } catch { /* Keep the user-facing fallback message for non-JSON responses. */ }
          throw new Error(serverMessage || "Não foi possível enviar a mídia do Story.");
        }
        attachmentKey = signed.key;
        attachmentMime = signed.mimeType;
      }
      if (!body.trim() && !attachmentKey) throw new Error("Escreva uma mensagem ou escolha uma foto/vídeo.");
      await create.mutateAsync({ body: body.trim() || undefined, attachmentKey, attachmentMime, durationHours });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar o Story.");
    }
  };

  const advance = () => {
    if (!active || !activeGroup) return;
    if (active.index + 1 < activeGroup.stories.length) setActive({ ...active, index: active.index + 1 });
    else {
      const next = orderedGroups[orderedGroups.findIndex(group => group.user.id === active.ownerId) + 1];
      setActive(next ? { ownerId: next.user.id, index: 0 } : null);
    }
  };
  const toggleBlock = async () => {
    if (!activeGroup || activeGroup.user.isOwn) return;
    const blocked = blockStatus.data?.blockedByMe ?? false;
    if (!window.confirm(blocked ? "Desbloquear esta pessoa?" : "Bloquear esta pessoa? Vocês deixarão de ver os Stories um do outro.")) return;
    try {
      if (blocked) await unblockUser.mutateAsync({ targetUserId: activeGroup.user.id });
      else await blockUser.mutateAsync({ targetUserId: activeGroup.user.id });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível alterar o bloqueio");
    }
  };

  return (
    <>
      <section aria-label="Stories" className="chat-scroll flex gap-3 overflow-x-auto px-4 py-3">
        <button type="button" onClick={() => { setError(""); setComposerOpen(true); }} className="flex w-16 shrink-0 flex-col items-center gap-1 text-[11px] text-muted-foreground">
          <span className="grid h-12 w-12 place-items-center rounded-full border-2 border-dashed border-cyan-300/60 text-xl text-cyan-200">＋</span>
          Seu Story
        </button>
        {isLoading ? <span className="self-center text-xs text-muted-foreground">Carregando Stories…</span> : null}
        {orderedGroups.map(group => (
          <button key={group.user.id} type="button" onClick={() => setActive({ ownerId: group.user.id, index: 0 })} className="flex w-16 shrink-0 flex-col items-center gap-1 text-[11px] text-muted-foreground">
            <span className="h-12 w-12 rounded-full bg-gradient-to-br from-cyan-300 to-violet-500 p-[2px]">
              <span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-[#0b1b30] text-sm font-semibold text-white">
                {group.user.avatarUrl ? <img src={group.user.avatarUrl} alt="" className="h-full w-full object-cover" /> : group.user.name.slice(0, 1).toUpperCase()}
              </span>
            </span>
            <span className="max-w-16 truncate">{group.user.name}</span>
          </button>
        ))}
      </section>

      {composerOpen ? <div className="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Criar Story">
        <div className="chat-scroll max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-[#0c2038] p-5 text-white">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">Novo Story</h2><button type="button" onClick={() => setComposerOpen(false)} aria-label="Fechar">✕</button></div>
          <p className="mb-3 text-xs text-slate-300">Fica publicado pelo período escolhido para pessoas com quem você já tem uma conversa direta.</p>
          <textarea value={body} onChange={event => setBody(event.target.value)} maxLength={500} placeholder="Escreva algo…" className="min-h-28 w-full resize-y rounded-xl border border-white/10 bg-[#071629] p-3 text-sm outline-none focus:border-cyan-300/50" />
          <label className="mt-3 block text-sm text-cyan-100">Adicionar foto ou vídeo (até 25 MB)<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" onChange={event => setFile(event.target.files?.[0] ?? null)} className="mt-2 block w-full text-xs text-slate-300" /></label>
          {file ? <p className="mt-1 truncate text-xs text-slate-400">{file.name}</p> : null}
          <label className="mt-3 block text-sm text-cyan-100" htmlFor="story-duration">Fica publicado por
            <select id="story-duration" value={durationHours} onChange={event => setDurationHours(Number(event.target.value))} className="mt-2 block w-full rounded-xl border border-white/10 bg-[#071629] p-3 text-sm text-white outline-none focus:border-cyan-300/50">
              {STORY_DURATIONS.map(option => <option key={option.hours} value={option.hours} className="bg-[#071629] text-white">{option.label}</option>)}
            </select>
          </label>
          {error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}
          <button type="button" disabled={create.isPending || presign.isPending} onClick={() => void publish()} className="mt-4 w-full rounded-xl bg-cyan-300 px-4 py-2.5 font-semibold text-slate-950 disabled:opacity-50">{create.isPending || presign.isPending ? "Publicando…" : "Publicar Story"}</button>
        </div>
      </div> : null}

      {active && activeGroup && activeStory ? <div className="fixed inset-0 z-[90] grid place-items-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label={`Story de ${activeGroup.user.name}`} onClick={advance}>
        <div className="relative flex h-[min(80vh,720px)] w-full max-w-md flex-col items-center justify-center overflow-hidden rounded-2xl bg-[#101923] p-5 text-center text-white" onClick={event => event.stopPropagation()}>
          <div className="absolute left-4 right-4 top-4 flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-sm font-semibold">{activeGroup.user.name}</span>
              {activeGroup.user.isOwn && activeStory.viewCount !== null ? <span className="text-[10px] text-slate-300">{activeStory.viewCount} {activeStory.viewCount === 1 ? "pessoa visualizou" : "pessoas visualizaram"}</span> : null}
            </div>
            <div className="flex items-center gap-3">
              {!activeGroup.user.isOwn ? <button type="button" onClick={() => void toggleBlock()} disabled={blockUser.isPending || unblockUser.isPending} className="text-[11px] text-rose-200 disabled:opacity-50">{blockStatus.data?.blockedByMe ? "Desbloquear" : "Bloquear"}</button> : null}
              {!activeGroup.user.isOwn ? <button type="button" onClick={() => { const details = window.prompt("Descreva por que este Story deve ser analisado (opcional):"); if (details === null) return; reportStory.mutate({ targetUserId: activeGroup.user.id, storyId: activeStory.id, reason: "other", details }, { onSuccess: () => toast.success("Story denunciado para análise"), onError: error => toast.error(error.message) }); }} disabled={reportStory.isPending} className="text-[11px] text-amber-200 disabled:opacity-50">Denunciar</button> : null}
              <button type="button" onClick={() => setActive(null)} aria-label="Fechar Story">✕</button>
            </div>
          </div>
          {activeStory.kind === "text" ? <p className="whitespace-pre-wrap break-words text-2xl">{activeStory.body}</p> : media.isError ? <p role="alert" className="max-w-xs text-sm text-red-200">Etapa 1: não foi possível obter o endereço da mídia do Story pela API.</p> : mediaFailed ? <p role="alert" className="max-w-xs text-sm text-red-200">Etapa 2: o navegador não conseguiu carregar a mídia do storage.</p> : mediaSource ? activeStory.kind === "video" ? <video src={mediaSource} controls autoPlay playsInline onError={handleMediaError} className="max-h-full max-w-full" /> : <img src={mediaSource} alt="Mídia do Story" onError={handleMediaError} className="max-h-full max-w-full object-contain" /> : <p className="text-sm text-slate-300">Carregando mídia…</p>}
          {activeStory.body && activeStory.kind !== "text" ? <p className="mt-3 whitespace-pre-wrap">{activeStory.body}</p> : null}
          <p className="absolute bottom-4 text-xs text-slate-400">{storyExpiryLabel(activeStory.expiresAt)}</p>
          {activeGroup.user.isOwn ? <button type="button" onClick={() => remove.mutate({ storyId: activeStory.id })} className="absolute bottom-4 right-4 text-xs text-red-300">Excluir</button> : null}
          <button type="button" onClick={advance} className="absolute inset-y-16 right-0 w-1/4" aria-label="Próximo Story" />
        </div>
      </div> : null}
    </>
  );
}
