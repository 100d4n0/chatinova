import { EmojiPicker } from "@/components/chat/EmojiPicker";
import { Button } from "@/components/ui/button";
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
import { Image as ImageIcon, Loader2, Mic, Paperclip, Send, Square, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type ComposerProps = {
  text: string;
  onTextChange: (value: string) => void;
  replyTo: MessageView | null;
  onCancelReply: () => void;
  onSendText: (text: string) => Promise<unknown>;
  onSendAttachment: (file: File, kind: "image" | "video" | "file") => Promise<unknown>;
  onSendAudio: (blob: Blob, durationSec: number) => Promise<unknown>;
  readOnly: boolean;
  readOnlyLabel?: string;
  onTyping: () => void;
};

export function Composer({
  text,
  onTextChange,
  replyTo,
  onCancelReply,
  onSendText,
  onSendAttachment,
  onSendAudio,
  readOnly,
  readOnlyLabel,
  onTyping,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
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
      if (typeof MediaRecorder === "undefined") {
        toast.error("Este navegador não oferece gravação de áudio");
        return;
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
        const mimeType = normalizeAudioMimeType(reportedMimeType);
        const duration = audioDurationSeconds(startedAt, performance.now());
        setRecording(false);
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setElapsed(0);
        if (!mimeType.startsWith("audio/")) {
          toast.error("O navegador não informou um formato de áudio válido");
          return;
        }
        const blob = new Blob(chunks, { type: reportedMimeType });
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
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      setRecording(false);
      toast.error("Não foi possível acessar o microfone");
    }
  };

  const stopRecording = () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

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
          <DropdownMenuContent align="start" className="border-cyan-200/15 bg-[#0c2038]">
            <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
              <ImageIcon className="mr-2 h-4 w-4" /> Foto ou vídeo
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
              <Paperclip className="mr-2 h-4 w-4" /> Documento
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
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
        ) : (
          <button
            type="button"
            onClick={startRecording}
            className="shrink-0 rounded-full p-2 text-muted-foreground transition hover:bg-white/5 hover:text-cyan-200"
            aria-label="Gravar áudio"
            disabled={Boolean(uploading)}
          >
            <Mic className="h-5 w-5" />
          </button>
        )}

        <Button
          type="button"
          size="icon"
          onClick={() => void submit()}
          disabled={!text.trim() || sending}
          className="h-9 w-9 shrink-0 rounded-full bg-cyan-400 text-[#04121f] hover:bg-cyan-300 disabled:opacity-40"
          aria-label="Enviar mensagem"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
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
    </div>
  );
}
