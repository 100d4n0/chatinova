import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff, Volume2, VolumeX } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

type CallMode = "audio" | "video";
type CallStart = (conversationId: number, mode: CallMode) => Promise<void>;
const CallStartContext = createContext<CallStart | null>(null);

export function useCallStart(): CallStart {
  const start = useContext(CallStartContext);
  if (!start) throw new Error("useCallStart precisa estar dentro de CallManager");
  return start;
}

export function CallManager({ userId, children }: { userId: number; children: ReactNode }) {
  const utils = trpc.useUtils();
  const activeQuery = trpc.chat.callActive.useQuery(undefined, {
    enabled: userId > 0,
    refetchInterval: 1200,
    refetchIntervalInBackground: false,
  });
  const active = activeQuery.data;
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [lastSignalId, setLastSignalId] = useState(0);
  const [microphoneOn, setMicrophoneOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(true);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const activeSeenRef = useRef<string | null>(null);
  const pendingCallRef = useRef(false);
  const processedRef = useRef(new Set<number>());
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const startMutation = trpc.chat.callStart.useMutation();
  const acceptMutation = trpc.chat.callAccept.useMutation();
  const pingMutation = trpc.chat.callPing.useMutation();
  const pingRef = useRef(pingMutation.mutate);
  pingRef.current = pingMutation.mutate;
  const finishMutation = trpc.chat.callFinish.useMutation();
  const signalMutation = trpc.chat.callSignal.useMutation();

  const releaseMedia = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    localStream?.getTracks().forEach(track => track.stop());
    setLocalStream(null);
    setRemoteStream(null);
    setMicrophoneOn(true);
    setCameraOn(true);
    setSpeakerOn(true);
    pendingCandidatesRef.current = [];
    processedRef.current.clear();
    setLastSignalId(0);
    activeIdRef.current = null;
    activeSeenRef.current = null;
    pendingCallRef.current = false;
  }, [localStream]);

  useEffect(() => {
    if (localVideoRef.current && localStream) localVideoRef.current.srcObject = localStream;
  }, [localStream]);
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) remoteVideoRef.current.srcObject = remoteStream;
  }, [remoteStream]);
  useEffect(() => {
    remoteStream?.getAudioTracks().forEach(track => { track.enabled = speakerOn; });
  }, [remoteStream, speakerOn]);

  // If a peer hangs up, both clients see the active call disappear and release devices.
  useEffect(() => {
    if (active) {
      activeSeenRef.current = active.id;
      if (activeIdRef.current === active.id) pendingCallRef.current = false;
      return;
    }
    if (activeSeenRef.current && !pendingCallRef.current) {
      activeSeenRef.current = null;
      releaseMedia();
    }
  }, [active, releaseMedia]);

  const startCall = useCallback<CallStart>(async (conversationId, mode) => {
    if (active) {
      toast.error("Já existe uma chamada em andamento");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error("Este navegador não permite chamadas. Abra o Nexo Chat em HTTPS ou no navegador do celular.");
      return;
    }
    try {
      // Request media immediately from the click gesture so the browser can show its permission prompt.
      pendingCallRef.current = true;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: mode === "video" });
      setLocalStream(stream);
      setMicrophoneOn(stream.getAudioTracks().some(track => track.enabled));
      setCameraOn(mode === "video" && stream.getVideoTracks().some(track => track.enabled));
      setSpeakerOn(true);
      const result = await startMutation.mutateAsync({ conversationId, mode });
      activeIdRef.current = result.id;
      await utils.chat.callActive.invalidate();
    } catch (error) {
      pendingCallRef.current = false;
      toast.error(error instanceof Error ? error.message : "Não foi possível iniciar a chamada");
      setLocalStream(current => {
        current?.getTracks().forEach(track => track.stop());
        return null;
      });
      setMicrophoneOn(true);
      setCameraOn(true);
      setSpeakerOn(true);
    }
  }, [active, startMutation, utils.chat.callActive]);

  const accept = useCallback(async () => {
    if (!active || active.calleeId !== userId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: active.mode === "video" });
      setLocalStream(stream);
      setMicrophoneOn(stream.getAudioTracks().some(track => track.enabled));
      setCameraOn(active.mode === "video" && stream.getVideoTracks().some(track => track.enabled));
      setSpeakerOn(true);
      await acceptMutation.mutateAsync({ callId: active.id });
      await utils.chat.callActive.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atender a chamada");
    }
  }, [active, acceptMutation, userId, utils.chat.callActive]);

  const finish = useCallback(async (status: "declined" | "ended") => {
    if (!active) return;
    try {
      await finishMutation.mutateAsync({ callId: active.id, status });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível encerrar a chamada");
    } finally {
      releaseMedia();
      await utils.chat.callActive.invalidate();
    }
  }, [active, finishMutation, releaseMedia, utils.chat.callActive]);

  useEffect(() => {
    if (!active || (active.status !== "accepted" && active.status !== "ringing")) return;
    const timer = window.setInterval(() => pingRef.current({ callId: active.id }), 20_000);
    return () => window.clearInterval(timer);
  }, [active?.id, active?.status]);

  const callStateQuery = trpc.chat.callState.useQuery(
    { callId: active?.id ?? "", afterSignalId: lastSignalId },
    { enabled: Boolean(active?.id), refetchInterval: 800, refetchIntervalInBackground: false, retry: false }
  );

  // Make exactly one peer connection per call. STUN helps most home/mobile networks;
  // enterprise firewalls may still require a TURN relay, which is a deployment setting.
  useEffect(() => {
    if (!active || !localStream || active.status !== "accepted" || activeIdRef.current === active.id && !pcRef.current) {
      if (!active || !localStream || active.status !== "accepted") return;
    }
    if (activeIdRef.current && activeIdRef.current !== active.id) return;
    activeIdRef.current = active.id;
    if (pcRef.current) return;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    pcRef.current = pc;
    localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    pc.ontrack = event => {
      const stream = event.streams[0];
      if (stream) setRemoteStream(stream);
    };
    pc.onicecandidate = event => {
      if (event.candidate) signalMutation.mutate({ callId: active.id, kind: "ice", payload: event.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") toast.error("A conexão direta falhou. Esta rede pode exigir um relé TURN.");
    };
    if (active.callerId === userId) {
      void (async () => {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await signalMutation.mutateAsync({ callId: active.id, kind: "offer", payload: offer });
        } catch {
          toast.error("Não foi possível iniciar o áudio/vídeo da chamada");
        }
      })();
    }
  }, [active, localStream, userId, signalMutation]);

  useEffect(() => {
    const state = callStateQuery.data;
    const pc = pcRef.current;
    if (!active || !state || !pc) return;
    void (async () => {
      for (const signal of state.signals) {
        if (signal.senderId === userId || processedRef.current.has(signal.id)) continue;
        try {
          if (signal.kind === "offer" && active.calleeId === userId && !pc.remoteDescription) {
            const offer = signal.payload as RTCSessionDescriptionInit;
            await pc.setRemoteDescription(offer);
            for (const candidate of pendingCandidatesRef.current.splice(0)) await pc.addIceCandidate(candidate);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await signalMutation.mutateAsync({ callId: active.id, kind: "answer", payload: answer });
          } else if (signal.kind === "answer" && active.callerId === userId && !pc.remoteDescription) {
            await pc.setRemoteDescription(signal.payload as RTCSessionDescriptionInit);
            for (const candidate of pendingCandidatesRef.current.splice(0)) await pc.addIceCandidate(candidate);
          } else if (signal.kind === "ice") {
            const candidate = signal.payload as RTCIceCandidateInit;
            if (pc.remoteDescription) await pc.addIceCandidate(candidate);
            else pendingCandidatesRef.current.push(candidate);
          }
          processedRef.current.add(signal.id);
          setLastSignalId(signal.id);
        } catch {
          processedRef.current.add(signal.id);
          setLastSignalId(signal.id);
        }
      }
    })();
  }, [active, callStateQuery.data, signalMutation, userId]);

  const toggleMicrophone = () => {
    const tracks = localStream?.getAudioTracks() ?? [];
    if (!tracks.length) {
      toast.error("O microfone não está disponível nesta chamada");
      return;
    }
    const next = !microphoneOn;
    tracks.forEach(track => { track.enabled = next; });
    setMicrophoneOn(next);
  };

  const toggleCamera = () => {
    const tracks = localStream?.getVideoTracks() ?? [];
    if (!tracks.length) {
      toast.error("A câmera não está disponível nesta chamada");
      return;
    }
    const next = !cameraOn;
    tracks.forEach(track => { track.enabled = next; });
    setCameraOn(next);
  };

  useEffect(() => () => {
    pcRef.current?.close();
    localStream?.getTracks().forEach(track => track.stop());
  }, [localStream]);

  const isIncoming = Boolean(active && active.calleeId === userId && active.status === "ringing");
  const isOutgoing = Boolean(active && active.callerId === userId && active.status === "ringing");
  const title = active?.peer.name || active?.peer.username || "Contato";

  return (
    <CallStartContext.Provider value={startCall}>
      {children}
      {active ? (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#020a13]/85 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={isIncoming ? "Chamada recebida" : "Chamada"}>
          <div className="relative flex w-full max-w-sm flex-col items-center overflow-hidden rounded-3xl border border-cyan-300/20 bg-[#0b1b30] p-6 text-center shadow-2xl shadow-black/50">
            {active.mode === "video" && remoteStream ? (
              <video ref={remoteVideoRef} autoPlay playsInline className="mb-5 aspect-video w-full rounded-2xl bg-black object-cover" />
            ) : (
              <div className="mb-5 flex h-28 w-28 items-center justify-center rounded-full border border-cyan-300/30 bg-cyan-400/10 text-cyan-100">
                {active.mode === "video" ? <Video className="h-10 w-10" /> : <Phone className="h-10 w-10" />}
              </div>
            )}
            {active.mode === "video" && localStream?.getVideoTracks().length ? (
              <video ref={localVideoRef} autoPlay playsInline muted className="absolute right-5 top-5 w-24 rounded-xl border border-cyan-200/40 bg-black object-cover" />
            ) : null}
            {active.mode === "audio" && remoteStream ? <audio autoPlay ref={node => { if (node) node.srcObject = remoteStream; }} /> : null}
            <h2 className="text-xl font-semibold text-slate-100">{title}</h2>
            <p className="mt-1 text-sm text-slate-400">
              {isIncoming ? `Chamada de ${active.mode === "video" ? "vídeo" : "áudio"} recebida` : isOutgoing ? "Chamando…" : "Em chamada"}
            </p>
            {active.status === "accepted" ? (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant={microphoneOn ? "outline" : "destructive"}
                  className="h-14 w-[68px] flex-col gap-1 rounded-2xl px-1"
                  onClick={toggleMicrophone}
                  aria-label={microphoneOn ? "Silenciar microfone" : "Ativar microfone"}
                  aria-pressed={microphoneOn}
                  title={microphoneOn ? "Silenciar microfone" : "Ativar microfone"}
                >
                  {microphoneOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                  <span className="text-[9px]">Microfone</span>
                </Button>
                {active.mode === "video" ? (
                  <Button
                    variant={cameraOn ? "outline" : "destructive"}
                    className="h-14 w-[68px] flex-col gap-1 rounded-2xl px-1"
                    onClick={toggleCamera}
                    aria-label={cameraOn ? "Desligar câmera" : "Ligar câmera"}
                    aria-pressed={cameraOn}
                    title={cameraOn ? "Desligar câmera" : "Ligar câmera"}
                  >
                    {cameraOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                    <span className="text-[9px]">Câmera</span>
                  </Button>
                ) : null}
                <Button
                  variant={speakerOn ? "outline" : "destructive"}
                  className="h-14 w-[68px] flex-col gap-1 rounded-2xl px-1"
                  onClick={() => setSpeakerOn(value => !value)}
                  aria-label={speakerOn ? "Silenciar som recebido" : "Ativar som recebido"}
                  aria-pressed={speakerOn}
                  title={speakerOn ? "Silenciar som recebido" : "Ativar som recebido"}
                >
                  {speakerOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  <span className="text-[9px]">Som</span>
                </Button>
                <Button variant="destructive" size="icon" className="h-12 w-12 rounded-full" onClick={() => void finish("ended")} aria-label="Encerrar chamada" title="Encerrar chamada"><PhoneOff className="h-5 w-5" /></Button>
              </div>
            ) : isIncoming ? (
              <div className="mt-5 flex items-center gap-4">
                <Button variant="destructive" size="icon" className="h-12 w-12 rounded-full" onClick={() => void finish("declined")} aria-label="Recusar chamada"><PhoneOff className="h-5 w-5" /></Button>
                <Button size="icon" className="h-12 w-12 rounded-full bg-emerald-500 text-white hover:bg-emerald-400" onClick={() => void accept()} aria-label="Atender chamada"><Phone className="h-5 w-5" /></Button>
              </div>
            ) : (
              <Button variant="destructive" size="icon" className="mt-5 h-12 w-12 rounded-full" onClick={() => void finish("ended")} aria-label="Cancelar chamada"><PhoneOff className="h-5 w-5" /></Button>
            )}
            <p className="mt-4 text-[11px] text-slate-500">Use HTTPS e permita microfone{active.mode === "video" ? " e câmera" : ""} no navegador.</p>
          </div>
        </div>
      ) : null}
    </CallStartContext.Provider>
  );
}
