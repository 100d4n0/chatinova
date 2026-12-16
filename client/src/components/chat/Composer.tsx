import { EmojiPicker } from "@/components/chat/EmojiPicker";
import { LiveLocationPanel } from "@/components/chat/LiveLocationPanel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { audioDurationSeconds, chooseAudioRecordingMimeType, normalizeAudioMimeType } from "@shared/audio";
import type { MessageView } from "@/lib/format";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Camera, Clock3, FileText, Image as ImageIcon, Loader2, MapPin, Mic, Paperclip, Plus, Send, Square, Timer, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type ComposerProps = {
  conversationId: number;
  conversationKind: string;
  disappearingTtlSeconds: number | null;
  onSetDisappearing: (ttlSeconds: number | null) => Promise<unknown>;
  text: string;
  onTextChange: (value: string) => void;
  replyTo: MessageView | null;
  onCancelReply: () => void;
  onSendText: (text: string) => Promise<unknown>;
  onSendAttachment: (file: File, kind: "image" | "video" | "file") => Promise<unknown>;
  onSendAudio: (blob: Blob, durationSec: number) => Promise<unknown>;
  allowPolls: boolean;
  onCreatePoll: (question: string, options: string[]) => Promise<unknown>;
  scheduledMessages: Array<{ id: number; body: string; scheduledAt: string; status: "scheduled" | "failed"; lastError: string | null }>;
  onScheduleText: (text: string, scheduledAt: string) => Promise<unknown>;
  onCancelScheduled: (scheduledId: number) => Promise<unknown>;
  readOnly: boolean;
  readOnlyLabel?: string;
  onTyping: () => void;
};

export function Composer({
  conversationId,
  conversationKind,
  disappearingTtlSeconds,
  onSetDisappearing,
  text,
  onTextChange,
  replyTo,
  onCancelReply,
  onSendText,
  onSendAttachment,
  onSendAudio,
  allowPolls,
  onCreatePoll,
  scheduledMessages,
  onScheduleText,
  onCancelScheduled,
  readOnly,
  readOnlyLabel,
  onTyping,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const stickerInputRef = useRef<HTMLInputElement | null>(null);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pollSending, setPollSending] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [temporaryOpen, setTemporaryOpen] = useState(false);
  const [scheduledAt, setScheduledAt] = useState(() => toLocalDateTimeInput(new Date(Date.now() + 60 * 60 * 1000)));
  const [scheduleSending, setScheduleSending] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 160)}px`;
  }, [text]);

  useEffect(() => {
    if (replyTo) textareaRef.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recorderRef.current?.stream.getTracks().forEach(track => track.stop());
    };
  }, []);

  const submit = async () => {
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    try {
      await onSendText(clean);
      onTextChange("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar");
    } finally {
      setSending(false);
    }
  };

  const handleFile = async (file: File) => {
    const kind = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : "file";
    if (file.size > 25 * 1024 * 1024) {
      toast.error("O arquivo pode ter até 25 MB");
      return;
    }
    setUploading(file.name);
    try {
      await onSendAttachment(file, kind);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no envio do arquivo");
    } finally {
      setUploading(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const startRecording = async () => {
    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Este navegador não oferece suporte à gravação de áudio.");
      }
      const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream = mediaStream;
      const preferredMimeType = typeof MediaRecorder.isTypeSupported === "function"
        ? chooseAudioRecordingMimeType(mimeType => MediaRecorder.isTypeSupported(mimeType))
        : undefined;
      const recorder = new MediaRecorder(mediaStream, preferredMimeType ? { mimeType: preferredMimeType } : undefined);
      const startedAt = performance.now();
      chunksRef.current = [];
      recorder.ondataavailable = event => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream?.getTracks().forEach(track => track.stop());
        if (recorderRef.current === recorder) recorderRef.current = null;
        const chunks = chunksRef.current;
        const reportedMimeType = recorder.mimeType || chunks.find(chunk => chunk.type)?.type || preferredMimeType || "";
        const normalizedMime = normalizeAudioMimeType(reportedMimeType);
        const duration = audioDurationSeconds(startedAt, performance.now());
        setRecording(false);
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setElapsed(0);
        if (!normalizedMime.startsWith("audio/")) {
          toast.error("O navegador não informou um formato de áudio válido");
          return;
        }
        const blob = new Blob(chunks, { type: normalizedMime });
        if (blob.size === 0) {
          toast.error("A gravação ficou vazia. Verifique o microfone e tente novamente");
          return;
        }
        setUploading("áudio");
        try {
          await onSendAudio(blob, duration);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Falha ao enviar o áudio");
        } finally {
          setUploading(null);
        }
      };
      recorder.start(1000);
      recorderRef.current = recorder;
      startedAtRef.current = startedAt;
      setRecording(true);
      setElapsed(0);
      timerRef.current = window.setInterval(() => {
        setElapsed(Math.floor((performance.now() - startedAtRef.current) / 1000));
      }, 500);
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      setRecording(false);
      toast.error(error instanceof Error ? error.message : "Não foi possível acessar o microfone");
    }
  };

  const stopRecording = () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };


  const submitPoll = async () => {
    const question = pollQuestion.trim();
    const options = pollOptions.map(option => option.trim()).filter(Boolean);
    if (!question || options.length < 2 || new Set(options.map(option => option.toLocaleLowerCase())).size !== options.length) {
      toast.error("Informe uma pergunta e pelo menos duas opções diferentes");
      return;
    }
    setPollSending(true);
    try {
      await onCreatePoll(question, options);
      setPollOpen(false);
      setPollQuestion("");
      setPollOptions(["", ""]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a enquete");
    } finally {
      setPollSending(false);
    }
  };

  const submitScheduled = async () => {
    const clean = text.trim();
    const when = new Date(scheduledAt);
    if (!clean) {
      toast.error("Escreva uma mensagem de texto para programar");
      return;
    }
    if (!Number.isFinite(when.getTime()) || when.getTime() <= Date.now()) {
      toast.error("Escolha um horário futuro");
      return;
    }
    setScheduleSending(true);
    try {
      await onScheduleText(clean, when.toISOString());
      onTextChange("");
      setScheduleOpen(false);
      toast.success("Mensagem programada");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível programar a mensagem");
    } finally {
      setScheduleSending(false);
    }
  };

  const hasText = Boolean(text.trim());

  if (readOnly) {
    return (
      <div className="border-t border-cyan-200/10 bg-[#0a1b2f]/80 px-4 py-3 text-center text-[12.5px] text-muted-foreground">
        {readOnlyLabel ?? "Somente administradores publicam neste canal."}
      </div>
    );
  }

  return (
    <div className="nexo-composer border-t border-cyan-200/10 bg-[#091a2d]/85 px-2 pb-2 pt-2 backdrop-blur sm:px-4 sm:pb-4">
      {replyTo ? (
        <div className="mb-2 flex items-start gap-2 rounded-xl border border-cyan-300/25 bg-cyan-400/5 px-3 py-2 text-[12px]">
          <div className="min-w-0 flex-1">
            <span className="block text-[11px] font-medium text-cyan-200">
              Respondendo {replyTo.senderName ?? "mensagem"}
            </span>
            <p className="line-clamp-1 text-muted-foreground">{replyTo.body || "Anexo"}</p>
          </div>
          <button type="button" onClick={onCancelReply} aria-label="Cancelar resposta" className="text-muted-foreground hover:text-cyan-200">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className="flex items-end gap-1.5 rounded-2xl border border-cyan-200/12 bg-[#0e2239]/90 p-1.5 shadow-inner shadow-black/30 focus-within:border-cyan-300/35">
        <EmojiPicker
          onPick={emoji => {
            onTextChange(`${text}${emoji}`);
            textareaRef.current?.focus();
          }}
        />

        {allowPolls ? (
          <button type="button" onClick={() => setPollOpen(true)} className="rounded-full p-2 text-muted-foreground transition hover:bg-white/5 hover:text-cyan-200" aria-label="Criar enquete">
            <span className="text-[11px] font-bold">ENQ</span>
          </button>
        ) : null}

        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <input
          ref={stickerInputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
            event.currentTarget.value = "";
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*,video/*"
          capture="environment"
          className="hidden"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
            event.currentTarget.value = "";
          }}
        />

        <Textarea
          ref={textareaRef}
          value={text}
          onChange={event => {
            onTextChange(event.target.value);
            onTyping();
          }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void submit();
            }
          }}
          rows={1}
          placeholder={recording ? "Gravando áudio…" : "Escreva uma mensagem"}
          className="min-w-0 max-h-40 min-h-[40px] flex-1 resize-none border-0 bg-transparent px-1 py-2.5 text-[13.5px] shadow-none focus-visible:ring-0"
          aria-label="Mensagem"
        />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Anexar arquivo"
              className="shrink-0 rounded-full p-2 text-muted-foreground transition hover:bg-white/5 hover:text-cyan-200"
            >
              <Paperclip className="h-5 w-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={10} className="grid w-[304px] grid-cols-3 gap-2 rounded-2xl border-cyan-200/15 bg-[#0b2036] p-3 shadow-2xl shadow-black/40">
            <DropdownMenuItem onClick={() => fileInputRef.current?.click()} className="h-[82px] flex-col justify-center gap-2 rounded-xl px-1 py-2 text-[10px] text-slate-200 transition-colors hover:bg-white/[0.06] focus:bg-white/[0.08]">
              <FileText className="h-10 w-10 rounded-full bg-sky-500/20 p-2 text-sky-300" /> Documento
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => stickerInputRef.current?.click()} className="h-[82px] flex-col justify-center gap-2 rounded-xl px-1 py-2 text-[10px] text-slate-200 transition-colors hover:bg-white/[0.06] focus:bg-white/[0.08]">
              <ImageIcon className="h-10 w-10 rounded-full bg-violet-500/20 p-2 text-violet-300" /> Galeria
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => cameraInputRef.current?.click()} className="h-[82px] flex-col justify-center gap-2 rounded-xl px-1 py-2 text-[10px] text-slate-200 transition-colors hover:bg-white/[0.06] focus:bg-white/[0.08]">
              <Camera className="h-10 w-10 rounded-full bg-rose-500/20 p-2 text-rose-300" /> Câmera
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void startRecording()} className="h-[82px] flex-col justify-center gap-2 rounded-xl px-1 py-2 text-[10px] text-slate-200 transition-colors hover:bg-white/[0.06] focus:bg-white/[0.08]">
              <Mic className="h-10 w-10 rounded-full bg-emerald-500/20 p-2 text-emerald-300" /> Áudio
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setLocationOpen(true)} className="h-[82px] flex-col justify-center gap-2 rounded-xl px-1 py-2 text-[10px] text-slate-200 transition-colors hover:bg-white/[0.06] focus:bg-white/[0.08]">
              <MapPin className="h-10 w-10 rounded-full bg-amber-500/20 p-2 text-amber-300" /> Localização
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTemporaryOpen(true)} className="h-[82px] flex-col justify-center gap-2 rounded-xl px-1 py-2 text-[10px] text-slate-200 transition-colors hover:bg-white/[0.06] focus:bg-white/[0.08]">
              <Timer className="h-10 w-10 rounded-full bg-orange-500/20 p-2 text-orange-300" /> Temporárias
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setScheduleOpen(true)} className="h-[82px] flex-col justify-center gap-2 rounded-xl px-1 py-2 text-[10px] text-slate-200 transition-colors hover:bg-white/[0.06] focus:bg-white/[0.08]">
              <Clock3 className="h-10 w-10 rounded-full bg-indigo-500/20 p-2 text-indigo-300" /> Agendar ({scheduledMessages.length})
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {recording ? (
          <Button
            type="button"
            size="icon"
            variant="destructive"
            onClick={stopRecording}
            className="h-9 w-9 shrink-0 rounded-full"
            aria-label="Parar gravação"
          >
            <Square className="h-4 w-4" />
          </Button>
        ) : !hasText ? (
          <button
            type="button"
            onClick={startRecording}
            className="shrink-0 rounded-full p-2 text-muted-foreground transition hover:bg-white/5 hover:text-cyan-200"
            aria-label="Gravar áudio"
            disabled={Boolean(uploading)}
          >
            <Mic className="h-5 w-5" />
          </button>
        ) : (
          <Button
            type="button"
            size="icon"
            onClick={() => void submit()}
            disabled={sending}
            className="h-9 w-9 shrink-0 rounded-full bg-cyan-400 text-[#04121f] hover:bg-cyan-300 disabled:opacity-40"
            aria-label="Enviar mensagem"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between px-1 text-[10px] text-muted-foreground">
        <span>
          {recording ? (
            <span className="flex items-center gap-1 text-rose-300">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> gravando {Math.floor(elapsed / 60)}:
              {(elapsed % 60).toString().padStart(2, "0")}
            </span>
          ) : uploading ? (
            <span className="flex items-center gap-1 text-cyan-200">
              <Loader2 className="h-3 w-3 animate-spin" /> enviando {uploading}
            </span>
          ) : (
            "Enter envia · Shift + Enter quebra linha"
          )}
        </span>
        <span className="hidden items-center gap-1 sm:flex">
          <Video className="h-3 w-3" /> até 25 MB por arquivo
        </span>
      </div>

      <Dialog open={pollOpen} onOpenChange={setPollOpen}>
        <DialogContent className="border-cyan-200/15 bg-[#0c2038] text-slate-100 sm:max-w-md">
          <DialogHeader><DialogTitle>Criar enquete</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input value={pollQuestion} onChange={event => setPollQuestion(event.target.value)} maxLength={280} placeholder="Faça uma pergunta" aria-label="Pergunta da enquete" />
            {pollOptions.map((option, index) => (
              <div key={index} className="flex gap-2">
                <Input value={option} onChange={event => setPollOptions(items => items.map((item, i) => i === index ? event.target.value : item))} maxLength={100} placeholder={`Opção ${index + 1}`} aria-label={`Opção ${index + 1}`} />
                {pollOptions.length > 2 ? <button type="button" onClick={() => setPollOptions(items => items.filter((_, i) => i !== index))} aria-label={`Remover opção ${index + 1}`}><X className="h-4 w-4" /></button> : null}
              </div>
            ))}
            {pollOptions.length < 10 ? <button type="button" onClick={() => setPollOptions(items => [...items, ""])} className="flex items-center gap-1 text-xs text-cyan-200"><Plus className="h-3.5 w-3.5" /> Adicionar opção</button> : null}
            <p className="text-[11px] text-muted-foreground">Voto único identificado; é possível alterar o voto enquanto a enquete estiver aberta.</p>
            <Button type="button" onClick={() => void submitPoll()} disabled={pollSending || !pollQuestion.trim() || pollOptions.filter(item => item.trim()).length < 2} className="w-full">
              {pollSending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Publicar enquete
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="border-cyan-200/15 bg-[#0c2038] text-slate-100 sm:max-w-md">
          <DialogHeader><DialogTitle>Mensagens programadas</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <label className="block text-xs text-muted-foreground" htmlFor="schedule-at">Enviar em</label>
            <Input
              id="schedule-at"
              type="datetime-local"
              value={scheduledAt}
              min={toLocalDateTimeInput(new Date(Date.now() + 60_000))}
              max={toLocalDateTimeInput(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))}
              onChange={event => setScheduledAt(event.target.value)}
              aria-label="Data e hora de envio"
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">Somente texto. É possível programar até 30 dias à frente e cancelar antes do envio.</p>
            <Button type="button" onClick={() => void submitScheduled()} disabled={scheduleSending || !text.trim()} className="w-full">
              {scheduleSending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Clock3 className="mr-2 h-4 w-4" />} Programar mensagem
            </Button>
            <div className="max-h-64 space-y-2 overflow-y-auto border-t border-white/10 pt-3">
              {scheduledMessages.length ? scheduledMessages.map(item => (
                <div key={item.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
                  <p className="whitespace-pre-wrap break-words text-xs">{item.body}</p>
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                    <span>{item.status === "failed" ? `Não enviada: ${item.lastError ?? "verifique as permissões"}` : new Date(item.scheduledAt).toLocaleString("pt-BR")}</span>
                    {item.status === "scheduled" ? <button type="button" className="text-rose-200 hover:text-rose-100" onClick={() => void onCancelScheduled(item.id).catch(error => toast.error(error instanceof Error ? error.message : "Não foi possível cancelar"))}>Cancelar</button> : null}
                  </div>
                </div>
              )) : <p className="text-xs text-muted-foreground">Nenhuma mensagem programada.</p>}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={locationOpen} onOpenChange={setLocationOpen}>
        <DialogContent className="border-cyan-200/15 bg-[#0c2038] text-slate-100 sm:max-w-lg">
          <DialogHeader><DialogTitle>Localização ao vivo</DialogTitle></DialogHeader>
          <LiveLocationPanel conversationId={conversationId} conversationKind={conversationKind} />
        </DialogContent>
      </Dialog>

      <Dialog open={temporaryOpen} onOpenChange={setTemporaryOpen}>
        <DialogContent className="border-cyan-200/15 bg-[#0c2038] text-slate-100 sm:max-w-md">
          <DialogHeader><DialogTitle>Mensagens temporárias</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">A configuração vale para mensagens novas nesta conversa. Cópias e backups podem sobreviver.</p>
          <select
            aria-label="Duração das mensagens temporárias"
            value={disappearingTtlSeconds ?? ""}
            onChange={event => {
              const value = event.target.value ? Number(event.target.value) : null;
              void onSetDisappearing(value).then(() => setTemporaryOpen(false)).catch(error => toast.error(error instanceof Error ? error.message : "Não foi possível atualizar a duração"));
            }}
            className="h-10 rounded-md border border-cyan-200/15 bg-[#091a2d] px-3 text-sm text-slate-100"
          >
            <option value="">Desativadas</option>
            <option value="86400">24 horas</option>
            <option value="604800">7 dias</option>
            <option value="7776000">90 dias</option>
          </select>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
